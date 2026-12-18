// Board Game Sandbox — GM manager (Workstream A, option B).
//
// A D1-backed registry of which GM tables currently NEED a GM, plus a
// lease protocol that lets exactly one warm GM session claim a table
// at a time. The table's Durable Object recomputes "needs GM" from its
// own runtime on EVERY mutation (see TableObject.writeManagerRow) and
// upserts its row; this module holds the pure logic both the object
// and the Worker use, so the rules can be unit-tested without D1.
//
// NEEDS GM — exactly four sources of work, and nothing else:
//   (a) 'pending_turn' — a submitted (closed, status 'pending') turn
//       awaits a ruling;
//   (b) 'phase' — a declared simultaneous phase has at least one
//       submission awaiting a ruling (those submissions are pending
//       turns too; the reason is kept distinct so a claimer can tell
//       a phase ruling from a one-at-a-time ruling);
//   (c) 'startable' — the game has not started and a seated player
//       has pressed Start: the table's declared ready-to-start state
//       (the `ready_to_start` marker, written by the engine's
//       pressStart). Any seat count qualifies, solo included — the
//       press replaced the old "≥2 seats filled" inference, which a
//       variable-count game could never satisfy on purpose.
//   (d) 'chat' — a seated player has posted table chat that no GM
//       has addressed yet (see CHAT below), on a game that has
//       started and not finished. The lowest-priority need: a
//       question waits behind any amount of actual play.
// A FINISHED table (the winner marker is set) never needs a GM,
// whatever else its inputs say: game-over is a declared end state
// of the lifecycle (not started → ready-to-start → in play →
// finished), not merely the absence of waiting work.
// Need CLEARS only when that work resolves — a ruling posts (the
// pending entries leave 'pending'), the phase's submissions are all
// ruled on, the game starts, or a GM addresses the waiting chat.
// Time passing NEVER clears need: a lease expiring only makes the
// table claimable again (and raises its priority — work that already
// waited on one GM goes first).
//
// CHAT — the seen marker is DERIVED FROM THE LEDGER, never stored:
// chatFactsFromEntries walks the entries once and reports the newest
// seated-player chat seq and the newest such seq a GM has since
// ADDRESSED — addressed meaning the GM afterwards posted a chat reply
// or an annotation (a ruling's final say is an annotation, so rulings
// count; Tyler's definition, 17 Dec 2026: replied to, actioned, or
// annotated). Chat is unaddressed while latest > seen. Because the
// marker is a pure function of the ledger, it can never drift from
// the record, and it advances ONLY when a GM visibly responds — a
// claim that ends with no GM action on the table leaves the marker
// exactly where it was, so the need stands and the table is claimed
// again after the lease lapses: a retry for genuinely unanswered
// chat, never a hot loop (each cycle is separated by a full lease
// TTL plus a claim), and never a double spawn (one row per table,
// and no claim is ever granted while a lease is live).
//
// LEASES — a claim grants a lease identified by a random leaseId.
//   LEASE_TTL_MS         300_000  lease lifetime; heartbeat extends it
//   CLAIM_LONGPOLL_MS     25_000  max time a claim call holds open
//   CLAIM_POLL_MS          2_000  D1 re-check interval inside a claim
//   HEARTBEAT_EVERY_MS    30_000  recommended claimer heartbeat cadence
//                                 (advisory only — the server enforces
//                                 nothing but the TTL itself)
// A lease is LIVE while lease_expires_at > now. An expired lease never
// blocks a claim and never clears need.

// ---------------------------------------------------------------------------
// Constants (documented above — change them here only)
// ---------------------------------------------------------------------------

export const LEASE_TTL_MS = 300_000;
export const CLAIM_LONGPOLL_MS = 25_000;
export const CLAIM_POLL_MS = 2_000;
export const HEARTBEAT_EVERY_MS = 30_000;

// ---------------------------------------------------------------------------
// Assignment visibility (Tyler, 17 Dec 2026)
// ---------------------------------------------------------------------------
// The moment a claim GRANTS a lease, a system note lands on the table's
// ledger: an annotation action authored by GM_ASSIGNED_ACTOR carrying
// the reserved signal GM_ASSIGNED_SIGNAL. It is posted by the platform
// (the Worker asks the table object to append it at grant time), never
// by the spawned session — a claim whose session never materialises
// still leaves its trace, and a retry claim leaves another. Because it
// is not the GM speaking, the derivations treat it as invisible: the
// chat seen-marker (chatFactsFromEntries) skips signal-carrying
// actions outright, so an assignment note can never "address" the very
// chat that summoned the GM, and a session's takeover check ignores it
// (it is not prior GM service).

export const GM_ASSIGNED_ACTOR = 'system';
export const GM_ASSIGNED_SIGNAL = 'gm_assigned';
export const GM_ASSIGNED_TEXT = 'A GM has been assigned to this table.';

// ---------------------------------------------------------------------------
// Needs-GM computation
// ---------------------------------------------------------------------------

// The chat facts of a ledger (see CHAT in the header): the newest
// chat_posted seq from a SEATED player (a username holding a seat —
// never the GM user, never a spectator), when it was posted, and the
// newest such seq a GM has since addressed by posting a chat reply or
// an annotation of their own. Pure ledger derivation: callers pass the
// runtime's entries, the GM username and the seated usernames.
export function chatFactsFromEntries(entries, gmUsername, seatedUsernames) {
  const seated = new Set(seatedUsernames || []);
  let latestPlayerChatSeq = null;
  let latestPlayerChatAt = null;
  let gmSeenChatSeq = null;
  for (const e of entries || []) {
    for (const a of (e && e.actions) || []) {
      if (!a || typeof a.seq !== 'number') continue;
      if (a.type === 'chat_posted' && a.actor && a.actor !== gmUsername && seated.has(a.actor)) {
        latestPlayerChatSeq = a.seq;
        latestPlayerChatAt = typeof a.at === 'number' ? a.at : null;
      } else if (
        gmUsername &&
        a.actor === gmUsername &&
        (a.type === 'chat_posted' || a.type === 'annotation') &&
        // A system assignment note is never the GM addressing chat —
        // skip it by its reserved signal, whoever the ledger names as
        // its author (see Assignment visibility above).
        !(a.payload && a.payload.signal === GM_ASSIGNED_SIGNAL)
      ) {
        // A visible GM response addresses everything the players had
        // said up to this point — and nothing posted after it.
        if (latestPlayerChatSeq != null) gmSeenChatSeq = latestPlayerChatSeq;
      }
    }
  }
  return { latestPlayerChatSeq, latestPlayerChatAt, gmSeenChatSeq };
}

// From a runtime-shaped input (the Durable Object passes its runtime's
// facts; see TableObject). `submittedPendings` is the list of pending
// entries with status 'pending' and open === false, each carrying at
// least { id, actor, closedAt?, openedAt? }. `awaiting` is the
// engine's awaitingStatus shape ({ declared, submitted, remaining,
// locked } | null). `started` is whether a game start has EVER been
// recorded on the table (a current_turn or awaiting marker_set with a
// non-null value — the DO derives it from its ledger, so it stays
// true after the game-ending ruling clears current_turn).
// `readyToStart` is the declared Start press (the ready_to_start
// marker). The chat inputs are chatFactsFromEntries' output over the
// same ledger; `finished` is the winner marker being set. The result
// always carries `chatUnaddressedSeq` — the newest unaddressed
// seated-player chat seq, whatever the winning reason — so an
// arriving GM's seen state shows waiting chat even when it was
// summoned for a turn; only the NEED is gated (started, unfinished).
export function computeNeedsGm(input) {
  const {
    gmMode = false,
    gmUsername = null,
    submittedPendings = [],
    awaiting = null,
    playerCount = 0,
    started = false,
    readyToStart = false,
    finished = false,
    pendingVersion = 0,
    lastActivityAt = null,
    latestPlayerChatSeq = null,
    latestPlayerChatAt = null,
    gmSeenChatSeq = null,
  } = input || {};

  const chatUnaddressedSeq =
    typeof latestPlayerChatSeq === 'number' && latestPlayerChatSeq > (gmSeenChatSeq || 0)
      ? latestPlayerChatSeq
      : null;

  const empty = {
    needsGm: false,
    reason: null,
    pendingId: null,
    pendingIds: [],
    pendingVersion: pendingVersion || 0,
    pendingSince: null,
    playerCount: playerCount || 0,
    lastActivityAt: lastActivityAt ?? null,
    gmUsername: gmUsername || null,
    chatUnaddressedSeq,
  };
  if (!gmMode) return empty;

  // Finished is terminal in EVERY branch: a table whose winner is
  // declared never generates a need again — not for a leftover
  // pending, not for a Start press, not for chat. (The chat branch
  // gated this alone before the lifecycle build; the finished
  // Splendor tables being re-claimed as "startable" is why it now
  // gates everything.)
  if (finished) return empty;

  const pendings = (submittedPendings || []).filter(Boolean);
  if (pendings.length) {
    const pendingIds = pendings.map((p) => p.id);
    const times = pendings
      .map((p) => (typeof p.closedAt === 'number' ? p.closedAt : p.openedAt))
      .filter((t) => typeof t === 'number');
    // A phase submission is a pending turn whose actor is in the
    // phase's submitted set.
    const phaseSubmitted = awaiting && Array.isArray(awaiting.submitted) ? awaiting.submitted : [];
    const isPhase = pendings.some((p) => phaseSubmitted.includes(p.actor));
    return {
      ...empty,
      needsGm: true,
      reason: isPhase ? 'phase' : 'pending_turn',
      pendingId: pendingIds[0],
      pendingIds,
      pendingSince: times.length ? Math.min(...times) : (lastActivityAt ?? null),
    };
  }

  if (!started && readyToStart) {
    return {
      ...empty,
      needsGm: true,
      reason: 'startable',
      // No pending work exists yet; the "pending since" for a
      // startable table is when it last changed (in practice the
      // moment of the Start press — a press is an activity).
      pendingSince: lastActivityAt ?? null,
    };
  }

  // Chat last: it is only a need at all on a started, unfinished
  // game, and it ranks below every other reason (priorityTier) — a
  // turn or a start always masks it on the one per-table row, and
  // the GM that comes for that work sees the chat in its arrival
  // state (chatUnaddressedSeq above) and addresses it alongside.
  if (started && !finished && chatUnaddressedSeq != null) {
    return {
      ...empty,
      needsGm: true,
      reason: 'chat',
      pendingSince: latestPlayerChatAt ?? lastActivityAt ?? null,
    };
  }

  return empty;
}

// The same computation from a state SUMMARY (the Worker's stamp-repair
// path, which never holds the runtime). A summary's `pending` list is
// per-viewer filtered, so it cannot name the pending ids — the Worker
// therefore only ever writes a summary-derived row when no manager row
// exists yet or its pendingVersion is stale, and the ids it cannot
// know are carried over from the existing row by the caller when the
// version matches. The DO's runtime-derived row is authoritative and
// replaces this on the table's next mutation.
export function computeNeedsGmFromSummary(summary, pendingVersion) {
  if (!summary) return computeNeedsGm(null);
  const submitted = (summary.pending || []).filter(
    (p) => p && p.status === 'pending' && !p.open
  );
  // pendingCount is viewer-independent (see pendingTurnCount): when it
  // says work waits but this reader's filtered list is empty, still
  // record the need — with no ids the summary cannot name.
  const count = summary.pendingCount || submitted.length;
  const pendings = submitted.length
    ? submitted
    : Array.from({ length: count }, () => ({ id: null }));
  // The lifecycle facts ride the summary itself (the engine derives
  // them: ever-started from the ledger, finished and ready-to-start
  // from their markers). The marker-based fallbacks remain only for
  // summaries written before those fields existed.
  const started =
    summary.started != null
      ? !!summary.started
      : (summary.markers && summary.markers.current_turn != null) || !!summary.awaiting;
  const finished =
    summary.finished != null
      ? !!summary.finished
      : !!(summary.markers && summary.markers.winner != null);
  const readyToStart =
    summary.readyToStart != null
      ? !!summary.readyToStart
      : !!(summary.markers && summary.markers.ready_to_start != null);
  const out = computeNeedsGm({
    gmMode: !!summary.gmMode,
    gmUsername: summary.gmUsername || null,
    submittedPendings: pendings,
    awaiting: summary.awaiting || null,
    playerCount: (summary.seats || []).filter((s) => s && s.username).length,
    started,
    readyToStart,
    finished,
    pendingVersion: pendingVersion || 0,
    lastActivityAt: summary.lastActivityAt ?? null,
  });
  if (submitted.length === 0 && count > 0) {
    out.pendingId = null;
    out.pendingIds = [];
  }
  return out;
}

// Whether a game start has ever been recorded in a ledger's entries:
// a marker_set of current_turn or awaiting to a non-null value. (A
// marker only ever cleared still leaves the game unstarted.)
export function gameStartedFromEntries(entries) {
  for (const e of entries || []) {
    for (const a of (e && e.actions) || []) {
      if (a.type !== 'marker_set' || !a.payload) continue;
      if ((a.payload.key === 'current_turn' || a.payload.key === 'awaiting') && a.payload.value != null) {
        return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Lease + priority logic over manager rows
// ---------------------------------------------------------------------------
// A manager row, in JS shape (the D1 columns in schema.sql map 1:1):
// { tableId, needsGm, reason, pendingId, pendingIds, pendingVersion,
//   pendingSince, playerCount, lastActivityAt, gmUsername,
//   leaseOwner, leaseId, leaseExpiresAt, heartbeatAt, claimedAt,
//   updatedAt }

export function leaseIsLive(row, now) {
  return !!(row && row.leaseId && typeof row.leaseExpiresAt === 'number' && row.leaseExpiresAt > now);
}

// Claimable = needs a GM and no live lease stands in the way.
export function isClaimable(row, now) {
  return !!(row && row.needsGm) && !leaseIsLive(row, now);
}

// Priority tiers, best first:
//   0 — work waiting on a LAPSED GM: the row still carries a lease
//       that has expired (a GM held this table, went away, and the
//       work is still there). Any reason counts — a startable game
//       whose starter vanished waited on a GM too.
//   1 — pending work: a pending turn, or phase submissions, awaiting
//       a ruling (never leased, or a clean release handed it back).
//   2 — startable games (unstarted, Start pressed, never leased).
//   3 — chat: ALWAYS last (Tyler, 17 Dec 2026), even when its own
//       lease lapsed — an unanswered question waits behind lapsed-GM
//       work, rulings and starts alike; the lapsed boost never lifts
//       it, or a stale question would outrank somebody's actual turn.
export function priorityTier(row, now) {
  if (row && row.reason === 'chat') return 3;
  if (row && row.leaseId && !leaseIsLive(row, now)) return 0;
  if (row && (row.reason === 'pending_turn' || row.reason === 'phase')) return 1;
  return 2;
}

// Total order over claimable rows: tier first; inside a tier, the
// work that has waited longest first (pendingSince, falling back to
// lastActivityAt); then most recent activity first (the spec's final
// tiebreak); then tableId for determinism.
export function compareClaimPriority(a, b, now) {
  const ta = priorityTier(a, now);
  const tb = priorityTier(b, now);
  if (ta !== tb) return ta - tb;
  const sinceA = a.pendingSince ?? a.lastActivityAt ?? 0;
  const sinceB = b.pendingSince ?? b.lastActivityAt ?? 0;
  if (sinceA !== sinceB) return sinceA - sinceB;
  const actA = a.lastActivityAt ?? 0;
  const actB = b.lastActivityAt ?? 0;
  if (actA !== actB) return actB - actA;
  return String(a.tableId).localeCompare(String(b.tableId));
}

export function selectClaimCandidates(rows, now) {
  const claimable = (rows || []).filter((r) => isClaimable(r, now));
  claimable.sort((a, b) => compareClaimPriority(a, b, now));
  return claimable;
}

export function selectClaimCandidate(rows, now) {
  return selectClaimCandidates(rows, now)[0] || null;
}

// The read-only peek (POST /api/gm-manager/peek — the sleeping
// manager's wake check, 18 Dec 2026): every currently claimable need,
// in the order a claim would pick them, WITHOUT granting anything.
// A peek never writes a lease, never posts the assignment note and
// never mutates a row — the wake watcher polls it to decide whether
// a manager needs waking at all, and a table under a live lease is
// not claimable, so it never appears here while a GM serves it.
export function peekResponse(rows, now) {
  return {
    needs: selectClaimCandidates(rows, now).map((row) => ({
      tableId: row.tableId,
      reason: row.reason || null,
      pendingId: row.pendingId || null,
      pendingIds: row.pendingIds || [],
      pendingVersion: row.pendingVersion || 0,
      pendingSince: row.pendingSince ?? null,
      playerCount: row.playerCount || 0,
      lastActivityAt: row.lastActivityAt ?? null,
      gmUsername: row.gmUsername || null,
    })),
  };
}

// Apply a claim to a row (pure): returns the granted lease fields, or
// null when the row is not claimable at `now`.
export function applyClaim(row, { owner, leaseId, now, ttlMs = LEASE_TTL_MS }) {
  if (!isClaimable(row, now)) return null;
  return {
    leaseOwner: owner || null,
    leaseId,
    leaseExpiresAt: now + ttlMs,
    heartbeatAt: now,
    claimedAt: now,
  };
}

// Apply a heartbeat (pure): the lease must match and be the row's
// current lease. A heartbeat on a lease that has expired but was never
// taken by anyone else revives it — the holder is still there, which
// is exactly what a heartbeat proves. A heartbeat naming a superseded
// lease (someone else claimed after the lapse) is refused.
export function applyHeartbeat(row, { leaseId, now, ttlMs = LEASE_TTL_MS }) {
  if (!row || !leaseId || row.leaseId !== leaseId) return null;
  return { leaseExpiresAt: now + ttlMs, heartbeatAt: now };
}

// Apply a release (pure): the lease must match; the lease fields clear
// so the table is claimable again immediately. Need is untouched —
// releasing a table whose work is unresolved leaves it needing a GM,
// now at the lapsed/handed-back priority its (absent) lease gives it:
// with no lease recorded it ranks by its reason tier, not tier 0.
export function applyRelease(row, { leaseId }) {
  if (!row || !leaseId || row.leaseId !== leaseId) return null;
  return { leaseOwner: null, leaseId: null, leaseExpiresAt: null, heartbeatAt: null, claimedAt: null };
}

// ---------------------------------------------------------------------------
// D1 row mapping + statements
// ---------------------------------------------------------------------------

export function managerRowFromDb(row) {
  if (!row) return null;
  let pendingIds = [];
  try {
    pendingIds = JSON.parse(row.pending_ids || '[]');
    if (!Array.isArray(pendingIds)) pendingIds = [];
  } catch {
    pendingIds = [];
  }
  return {
    tableId: row.table_id,
    needsGm: !!row.needs_gm,
    reason: row.reason || null,
    pendingId: row.pending_id || null,
    pendingIds,
    pendingVersion: row.pending_version || 0,
    pendingSince: row.pending_since ?? null,
    playerCount: row.player_count || 0,
    lastActivityAt: row.last_activity_at ?? null,
    gmUsername: row.gm_username || null,
    leaseOwner: row.lease_owner || null,
    leaseId: row.lease_id || null,
    leaseExpiresAt: row.lease_expires_at ?? null,
    heartbeatAt: row.heartbeat_at ?? null,
    claimedAt: row.claimed_at ?? null,
    updatedAt: row.updated_at || 0,
  };
}

// The needs-GM upsert. It writes ONLY the need/work columns (plus
// updated_at): lease columns are deliberately absent from the UPDATE
// set, so a recompute landing mid-lease can never steal or clear a
// live lease, and a recompute that clears need leaves the lease to be
// released or expire on its own.
export const GM_MANAGER_UPSERT_SQL =
  'INSERT INTO gm_manager (table_id, needs_gm, reason, pending_id, pending_ids, pending_version, pending_since, player_count, last_activity_at, gm_username, updated_at) ' +
  'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
  'ON CONFLICT(table_id) DO UPDATE SET needs_gm = excluded.needs_gm, reason = excluded.reason, ' +
  'pending_id = excluded.pending_id, pending_ids = excluded.pending_ids, pending_version = excluded.pending_version, ' +
  'pending_since = excluded.pending_since, player_count = excluded.player_count, last_activity_at = excluded.last_activity_at, ' +
  'gm_username = excluded.gm_username, updated_at = excluded.updated_at';

export function gmManagerUpsertValues(tableId, state, now) {
  return [
    tableId,
    state.needsGm ? 1 : 0,
    state.reason || null,
    state.pendingId || null,
    JSON.stringify(state.pendingIds || []),
    state.pendingVersion || 0,
    state.pendingSince ?? null,
    state.playerCount || 0,
    state.lastActivityAt ?? null,
    state.gmUsername || null,
    now,
  ];
}

// The public claim shape a claimer (and the GM prompt) works with.
export function claimResponse(row, lease) {
  return {
    claimed: true,
    tableId: row.tableId,
    leaseId: lease.leaseId,
    leaseOwner: lease.leaseOwner,
    leaseExpiresAt: lease.leaseExpiresAt,
    heartbeatAt: lease.heartbeatAt,
    gmUsername: row.gmUsername || null,
    reason: row.reason || null,
    pendingId: row.pendingId || null,
    pendingIds: row.pendingIds || [],
    pendingVersion: row.pendingVersion || 0,
    pendingSince: row.pendingSince ?? null,
    playerCount: row.playerCount || 0,
    lastActivityAt: row.lastActivityAt ?? null,
  };
}
