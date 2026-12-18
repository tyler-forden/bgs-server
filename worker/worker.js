// Board Game Sandbox — Worker entry point.
//
// Exposes exactly the same HTTP API as the local dev server
// (local/server.js):
//
//   GET  /api/setups                 bundled setup registry (id, name, brief)
//   GET  /api/setups/:id             the RESOLVED base setup, in full (the
//                                    editor's base: the published override
//                                    when one exists, else the bundled
//                                    setup) + its published marker
//   GET  /api/setup-drafts/:id       the caller's saved editor draft (?username=)
//   PUT  /api/setup-drafts/:id       save an editor draft (re-validated:
//                                    validateSetup + the presentation-only
//                                    locked-field diff, shared/setup-diff.js)
//   DELETE /api/setup-drafts/:id     delete the caller's editor draft
//   POST /api/setup-drafts/:id/play  play mode: a disposable preview table
//                                    created from the caller's saved draft
//                                    (full gate re-run first), auto-seating
//                                    the caller at the first seat
//   POST /api/setup-overrides/:id    publish the caller's saved draft as the
//                                    live setup (full gate re-run against
//                                    the current resolved base)
//   DELETE /api/setup-overrides/:id  revert to the bundled setup
//   POST /api/tables                 create a table from a setup (a setupId
//                                    resolves the published override when
//                                    one exists, else the bundled setup)
//   GET  /api/tables/:id             current state summary (stored state)
//   GET  /api/tables/:id/sync        the client's combined poll read: the
//                                    D1 stamp answers {changed:false}
//                                    without waking the object; otherwise
//                                    one object call returns state +
//                                    ledger delta + pending + new actions
//   GET  /api/tables/:id/ledger      per-turn ledger entries
//   GET  /api/tables/:id/events      actions since ?since=N (polling)
//   POST /api/tables/:id/events      append a generic movement
//   POST /api/tables/:id/submit-turn a player's locally-drafted turn,
//                                    submitted as one batch → pending entry
//   POST /api/tables/:id/start       a seated player presses Start: the
//                                    table's declared ready-to-start state
//   POST /api/tables/:id/end-turn    close the open ledger entry (on a GM
//                                    table, submits a player's pending turn)
//   POST /api/tables/:id/approve-turn  GM publishes a pending turn
//   POST /api/tables/:id/reject-turn   GM sends a pending turn back
//   GET  /api/tables/:id/gm-context  the single-trip ruling read: state
//                                    summary + the pending turn(s) awaiting
//                                    a ruling + the phase shape + the
//                                    eventCount version a plan is based on
//   POST /api/tables/:id/gm-rule     the single-trip ruling write: one
//                                    plan (verdict — or a verdicts list
//                                    ruling a whole phase — + bookkeeping
//                                    + final say + end turn), atomically
//   POST /api/tables/:id/undo        revert the most recent ledger entry
//   DELETE /api/tables/:id           remove the table entirely (Games page)
//
// Table creation writes a directory row to D1 (see schema.sql) and initialises
// the table's Durable Object; all per-table traffic is forwarded to that
// object. The front end in ../web/ is served by the same deployment via
// Workers Static Assets (see [assets] in wrangler.toml): requests matching a
// file in web/ never reach this code, everything else does.

import { TableObject } from './table-object.js';
import { hashToken, generateToken, bearerToken, pinActor } from '../shared/auth.js';
import { VAPID_PUBLIC_KEY } from '../shared/push.js';
import { stampFromSummary, validateSetup } from '../shared/engine.js';
import { checkDraftDiff, validateViewsSplit } from '../shared/setup-diff.js';
import {
  CLAIM_LONGPOLL_MS,
  CLAIM_POLL_MS,
  computeNeedsGm,
  managerRowFromDb,
  selectClaimCandidate,
  peekResponse,
  applyClaim,
  applyHeartbeat,
  applyRelease,
  claimResponse,
  GM_MANAGER_UPSERT_SQL,
  gmManagerUpsertValues,
} from '../shared/gm-manager.js';
import ticTacToe from '../setups/tic-tac-toe.json';
import splendor from '../setups/splendor.json';
import ninetyNine from '../setups/ninety-nine.json';
import ninetyNineDummy from '../setups/ninety-nine-dummy.json';
import yahtzee from '../setups/yahtzee.json';
import railroadInk from '../setups/railroad-ink.json';

export { TableObject };

// Bundled setup registry: game configs are DATA files (setups/*.json) —
// setup script + seats + a default brief. Adding a bundled game is adding
// a file and a line here; no engine code changes. The registry is listed
// via GET /api/setups so the front end's picker is data-driven too. (The
// D1 `setups` table remains the per-table directory copy it always was.)
const SETUPS = { 'tic-tac-toe': ticTacToe, splendor, 'ninety-nine': ninetyNine, 'ninety-nine-dummy': ninetyNineDummy, yahtzee, 'railroad-ink': railroadInk };

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function authUserFor(request, env) {
  const token = bearerToken(request.headers);
  if (!token || !env.DB) return null;
  const hash = await hashToken(token);
  const row = await env.DB.prepare('SELECT username FROM api_tokens WHERE token_hash = ?')
    .bind(hash)
    .first();
  return row ? row.username : null;
}

// --- Setup resolution (editor chunk 3: publish) ------------------------------
// A setup's RESOLVED BASE is its published override (D1 setup_overrides)
// when one exists, else the bundled setup. Table creation by setupId,
// the editor's base and every draft gate resolve through here, so a
// publish changes exactly one thing — what FUTURE tables and future
// draft saves are measured against. Existing tables never resolve
// anything: their setup snapshotted into their object at creation.
// Returns null when the setupId names no bundled setup. A missing
// overrides table (code deployed before its DDL) or a corrupt row
// falls back to the bundled setup rather than wedging creation.
async function resolveBaseSetup(env, setupId) {
  const bundled = SETUPS[setupId];
  if (!bundled) return null;
  if (env.DB) {
    const row = await env.DB.prepare(
      'SELECT setup, updated_at, by_user FROM setup_overrides WHERE setup_id = ?'
    )
      .bind(setupId)
      .first()
      .catch(() => null);
    if (row) {
      try {
        return {
          setup: JSON.parse(row.setup),
          published: { byUser: row.by_user, updatedAt: row.updated_at },
        };
      } catch {
        /* corrupt override row — the bundled setup stays the base */
      }
    }
  }
  return { setup: bundled, published: null };
}

// The full draft gate, shared by play mode and publish (the draft save
// runs the same three checks inline): the draft must be a valid setup
// (validateSetup), internally consistent in its views/panes
// (validateViewsSplit) and presentation-only against the CURRENT
// resolved base (checkDraftDiff). Returns a refusal Response, or null
// when the draft passes — a draft that couldn't save can't play or
// publish either, and a base that moved under a saved draft is caught
// here with the problem named.
function draftGateResponse(base, draft, setupId) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return json(400, { error: 'provide a "draft" setup object' });
  }
  if (draft.id !== setupId) {
    return json(400, { error: `the draft's "id" must be "${setupId}"` });
  }
  const viewProblems = validateViewsSplit(draft);
  if (viewProblems.length) {
    return json(400, {
      error: `the draft's views/panes do not hold together: ${viewProblems.join('; ')}`,
      problems: viewProblems,
    });
  }
  const errors = validateSetup(draft);
  if (errors.length) return json(400, { error: 'the draft is not a valid setup', errors });
  const check = checkDraftDiff(base, draft);
  if (!check.ok) {
    const named = check.violations.map((v) => `${v.path} (${v.reason})`).join('; ');
    return json(400, {
      error: `the draft changes locked fields: ${named}`,
      violations: check.violations,
    });
  }
  return null;
}

// --- Table stamps (D1) -----------------------------------------------------
// One row per table of PUBLIC metadata only (see schema.sql): the
// object's version counters, activity, seating and turn facts. The
// object rewrites its stamp after every mutation; the Worker reads
// stamps to answer the directory and no-change polls WITHOUT waking
// objects, and repairs/backfills a stamp whenever a read through the
// object reveals a missing or stale one. A stamp is never the record —
// state always comes from the object.

function stampRowFromSummary(summary, pendingVersion) {
  return stampFromSummary(summary, pendingVersion);
}

async function upsertStamp(env, s) {
  if (!env.DB || !s || !s.tableId) return;
  await env.DB.prepare(
    'INSERT INTO table_stamps (table_id, setup_id, setup_name, gm_mode, gm_username, players, player_count, current_turn, awaiting, open_entry, pending_count, pending_version, event_count, last_activity_at, started, finished, ready_to_start, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(table_id) DO UPDATE SET setup_id = excluded.setup_id, setup_name = excluded.setup_name, ' +
      'gm_mode = excluded.gm_mode, gm_username = excluded.gm_username, players = excluded.players, ' +
      'player_count = excluded.player_count, current_turn = excluded.current_turn, awaiting = excluded.awaiting, open_entry = excluded.open_entry, ' +
      'pending_count = excluded.pending_count, pending_version = excluded.pending_version, event_count = excluded.event_count, ' +
      'last_activity_at = excluded.last_activity_at, started = excluded.started, finished = excluded.finished, ' +
      'ready_to_start = excluded.ready_to_start, updated_at = excluded.updated_at'
  )
    .bind(
      s.tableId,
      s.setupId,
      s.setupName,
      s.gmMode ? 1 : 0,
      s.gmUsername,
      JSON.stringify(s.players || []),
      s.playerCount || 0,
      s.currentTurn ?? null,
      s.awaiting ? JSON.stringify(s.awaiting) : null,
      s.openEntry ? JSON.stringify(s.openEntry) : null,
      s.pendingCount || 0,
      s.pendingVersion || 0,
      s.eventCount || 0,
      s.lastActivityAt ?? null,
      s.started ? 1 : 0,
      s.finished ? 1 : 0,
      s.readyToStart ? 1 : 0,
      Date.now()
    )
    .run();
  await upsertManagerFromStamp(env, s);
}

// --- GM manager (D1 `gm_manager`) ------------------------------------------
// One row per GM table: whether it needs a GM and the lease a working
// GM holds (see shared/gm-manager.js for the rules and constants).
// The table's Durable Object recomputes the need columns on every
// mutation; the Worker's copy here is only the stamp-repair backfill
// (a table whose object has not run the new code yet), and it never
// overwrites a row whose pendingVersion already matches AND which
// carries the precise pending ids only the object can name.

async function upsertManagerFromStamp(env, s) {
  if (!env.DB || !s || !s.tableId || !s.gmMode) return;
  try {
    const existing = await env.DB.prepare('SELECT * FROM gm_manager WHERE table_id = ?')
      .bind(s.tableId)
      .first()
      .catch(() => null);
    if (
      existing &&
      (existing.pending_version || 0) === (s.pendingVersion || 0) &&
      existing.pending_ids &&
      existing.pending_ids !== '[]'
    ) {
      return; // the object's precise row stands
    }
    // A chat row is likewise the object's alone: the stamp carries
    // no chat facts (the seen marker lives in the ledger), so a
    // summary-derived write could only clear a need it cannot see.
    // Chat transitions are all object mutations, which rewrite the
    // row themselves — the backfill never needs to touch one.
    if (existing && existing.reason === 'chat') {
      return; // the object's chat row stands
    }
    // The lifecycle facts come FROM THE STAMP (18 Dec 2026): it
    // carries ever-started, finished and ready-to-start as the
    // object derived them, so this backfill judges the table exactly
    // as the object would. The previous approximation — "started"
    // meant a turn marker was set right now — read a finished game
    // (whose ending ruling had cleared current_turn) as never
    // started and resurrected it as startable; that is the bug this
    // build removes, and no current-state approximation may return
    // here.
    const count = s.pendingCount || 0;
    const state = computeNeedsGm({
      gmMode: true,
      gmUsername: s.gmUsername || null,
      // The stamp names no pending ids (they are not public metadata);
      // count-only placeholders record the need without inventing ids.
      submittedPendings: Array.from({ length: count }, () => ({ id: null })),
      awaiting: s.awaiting
        ? { declared: [], submitted: [], remaining: [...s.awaiting], locked: s.awaiting.length === 0 }
        : null,
      playerCount: s.playerCount || 0,
      started: !!s.started,
      readyToStart: !!s.readyToStart,
      finished: !!s.finished,
      pendingVersion: s.pendingVersion || 0,
      lastActivityAt: s.lastActivityAt ?? null,
    });
    if (count > 0) {
      state.pendingId = null;
      state.pendingIds = [];
      state.pendingSince = existing && existing.pending_since != null ? existing.pending_since : (s.lastActivityAt ?? null);
    }
    await env.DB.prepare(GM_MANAGER_UPSERT_SQL)
      .bind(...gmManagerUpsertValues(s.tableId, state, Date.now()))
      .run();
  } catch {
    // Backfill is best-effort, exactly like the stamp itself.
  }
}

// The needing rows, in D1 order (callers apply the pure priority
// ordering from shared/gm-manager.js). Shared by the claim attempt
// and the read-only peek, so both see exactly the same needs.
async function readNeedingRows(env) {
  const rowsRes = await env.DB.prepare('SELECT * FROM gm_manager WHERE needs_gm = 1').all();
  return (rowsRes.results || []).map(managerRowFromDb).filter(Boolean);
}

// One claim attempt: read the needing rows, pick the highest-priority
// claimable one with the pure ordering, then grant the lease with a
// CONDITIONAL update — the grant lands only if the row still needs a
// GM and still carries the lease state the selection saw (no lease, or
// the same expired lease). A lost race changes 0 rows and the caller
// re-selects. Returns the claim response, or null when nothing was
// granted on this attempt.
async function tryClaimOnce(env, owner, now) {
  const rows = await readNeedingRows(env);
  const candidate = selectClaimCandidate(rows, now);
  if (!candidate) return null;
  const lease = applyClaim(candidate, {
    owner,
    leaseId: 'lease-' + crypto.randomUUID(),
    now,
  });
  if (!lease) return null;
  const res = await env.DB.prepare(
    'UPDATE gm_manager SET lease_owner = ?, lease_id = ?, lease_expires_at = ?, heartbeat_at = ?, claimed_at = ? ' +
      'WHERE table_id = ? AND needs_gm = 1 AND (lease_id IS NULL OR lease_expires_at IS NULL OR lease_expires_at <= ? OR lease_id = ?)'
  )
    .bind(
      lease.leaseOwner,
      lease.leaseId,
      lease.leaseExpiresAt,
      lease.heartbeatAt,
      lease.claimedAt,
      candidate.tableId,
      now,
      candidate.leaseId
    )
    .run();
  if (!res || !res.meta || res.meta.changes !== 1) return null;
  return claimResponse(candidate, lease);
}

// Assignment visibility (Tyler, 17 Dec 2026): ask the table object to
// append the system assignment note for a just-granted lease. Called
// exactly once per successful grant (the conditional UPDATE above is
// the grant's single atomic point), so the ledger gains exactly one
// note per claim — retries included, which is the visibility wanted:
// a claim whose session never materialises still leaves its trace.
// Best-effort by design: the lease is already granted, so a failed
// note must never fail the claim.
async function postGmAssignedNote(env, tableId, leaseId) {
  const stub = env.TABLE.getByName(tableId);
  const res = await stub.fetch('https://table/gm-assigned', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ leaseId }),
  });
  if (!res.ok) throw new Error(`gm-assigned note for ${tableId} failed: ${res.status}`);
}

function directoryRowFromStamp(row) {
  let players = [];
  let openEntry = null;
  let awaiting = null;
  try {
    players = JSON.parse(row.players || '[]');
  } catch {
    players = [];
  }
  try {
    openEntry = row.open_entry ? JSON.parse(row.open_entry) : null;
  } catch {
    openEntry = null;
  }
  try {
    awaiting = row.awaiting ? JSON.parse(row.awaiting) : null;
  } catch {
    awaiting = null;
  }
  return {
    tableId: row.table_id,
    setupId: row.setup_id,
    setupName: row.setup_name,
    gmMode: !!row.gm_mode,
    gmUsername: row.gm_username,
    players,
    currentTurn: row.current_turn ?? null,
    // The phase's still-to-act list ([] = a declared phase with every
    // submission in; null = no phase). Stamps written before the
    // column existed read as null.
    awaiting,
    openEntry,
    pendingCount: row.pending_count || 0,
    // The declared lifecycle, as the stamp carries it (stamps written
    // before the columns existed read as false).
    started: !!row.started,
    finished: !!row.finished,
    readyToStart: !!row.ready_to_start,
    lastActivityAt: row.last_activity_at ?? null,
  };
}

function directoryRowFromSummary(tableId, s) {
  return {
    tableId,
    setupId: s.setupId,
    setupName: s.setupName,
    gmMode: s.gmMode,
    gmUsername: s.gmUsername,
    players: s.seats.filter((x) => x.username).map((x) => x.username),
    currentTurn: s.markers.current_turn ?? null,
    awaiting: s.awaiting ? [...s.awaiting.remaining] : null,
    openEntry: s.ledger.openEntry,
    // The summary's viewer-independent count of turns awaiting the
    // GM — NOT s.pending.length: that list is filtered to what THIS
    // reader may see, so it read 0 for everyone but the GM while a
    // turn genuinely waited.
    pendingCount: s.pendingCount,
    started: !!s.started,
    finished: !!s.finished,
    readyToStart: !!s.readyToStart,
    lastActivityAt: s.lastActivityAt,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // --- POST /api/tokens — issue a token for a username -------------------
    // Returns the plaintext token ONCE; only its SHA-256 hash is stored in
    // D1 (api_tokens). Re-issuing for a username revokes the previous token.
    if (request.method === 'POST' && url.pathname === '/api/tokens') {
      if (!env.DB) return json(503, { error: 'token store (D1) is not available' });
      const body = await request.json().catch(() => ({}));
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return json(400, { error: 'provide a "username"' });
      const token = generateToken();
      const hash = await hashToken(token);
      await env.DB.prepare(
        'INSERT INTO api_tokens (username, token_hash, created_at) VALUES (?, ?, ?) ' +
          'ON CONFLICT(username) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at'
      )
        .bind(username, hash, Date.now())
        .run();
      return json(201, { username, token });
    }

    // --- Push notifications (Phase 2, 16 Dec 2026) -------------------------
    // Subscriptions are USER-level (see shared/push.js): the client
    // registers its anonymous push subscription under the username it
    // plays as. No table binding is stored — send selection happens
    // in the table's Durable Object at the moment play passes.
    if (request.method === 'GET' && url.pathname === '/api/push/vapid-public-key') {
      return json(200, { publicKey: env.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY });
    }
    if (request.method === 'POST' && url.pathname === '/api/push/subscribe') {
      if (!env.DB) return json(503, { error: 'subscription store (D1) is not available' });
      const body = await request.json().catch(() => ({}));
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const sub = body.subscription || {};
      const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint : '';
      const p256dh = sub.keys && typeof sub.keys.p256dh === 'string' ? sub.keys.p256dh : '';
      const auth = sub.keys && typeof sub.keys.auth === 'string' ? sub.keys.auth : '';
      if (!username || !endpoint || !p256dh || !auth) {
        return json(400, { error: 'provide a "username" and a push "subscription" (endpoint + keys)' });
      }
      await env.DB.prepare(
        'INSERT INTO push_subscriptions (endpoint, username, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT(endpoint) DO UPDATE SET username = excluded.username, p256dh = excluded.p256dh, ' +
          'auth = excluded.auth, created_at = excluded.created_at'
      )
        .bind(endpoint, username, p256dh, auth, Date.now())
        .run();
      return json(201, { username, endpoint });
    }
    if (request.method === 'DELETE' && url.pathname === '/api/push/subscribe') {
      if (!env.DB) return json(503, { error: 'subscription store (D1) is not available' });
      const body = await request.json().catch(() => ({}));
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
      if (!username || !endpoint) {
        return json(400, { error: 'provide a "username" and an "endpoint"' });
      }
      // Scoped to the username: a device can only remove its own
      // registration, never another player's.
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND username = ?')
        .bind(endpoint, username)
        .run();
      return json(200, { deleted: true });
    }

    const presented = bearerToken(request.headers);
    const authUser = presented ? await authUserFor(request, env) : null;
    if (presented && !authUser) return json(401, { error: 'unknown or revoked API token' });

    // --- GM manager endpoints ------------------------------------------------
    // GM-token auth, exactly as the rest of the GM API: a bearer token
    // verified against D1 `api_tokens` (above). Unlike the username-
    // trusting table routes, the manager requires a token: a lease is
    // a real lock, so claiming one is never anonymous.
    //   POST /api/gm-manager/claim     {} — long-polls up to ~25s for
    //     the highest-priority claimable table and grants its lease.
    //     An optional { waitSeconds } (0–25) shortens the hold.
    //   POST /api/gm-manager/peek      {} — READ-ONLY: the currently
    //     claimable needs (tableId + reason, in claim order). Grants
    //     no lease, posts no assignment note, mutates nothing — the
    //     sleeping manager's wake watcher polls it (18 Dec 2026).
    //   POST /api/gm-manager/heartbeat { tableId, leaseId }
    //   POST /api/gm-manager/release   { tableId, leaseId }
    if (request.method === 'POST' && url.pathname.startsWith('/api/gm-manager/')) {
      if (!env.DB) return json(503, { error: 'GM manager store (D1) is not available' });
      if (!authUser) return json(401, { error: 'the GM manager needs a GM API token' });
      const body = await request.json().catch(() => ({}));

      if (url.pathname === '/api/gm-manager/peek') {
        const rows = await readNeedingRows(env);
        return json(200, peekResponse(rows, Date.now()));
      }

      if (url.pathname === '/api/gm-manager/claim') {
        const pinned = pinActor(authUser, typeof body.owner === 'string' ? body.owner : null);
        if (!pinned.ok) return json(403, { error: pinned.error });
        const waitRaw = body.waitSeconds == null ? null : Number(body.waitSeconds);
        const waitMs =
          waitRaw == null || !Number.isFinite(waitRaw)
            ? CLAIM_LONGPOLL_MS
            : Math.min(CLAIM_LONGPOLL_MS, Math.max(0, Math.floor(waitRaw * 1000)));
        const deadline = Date.now() + waitMs;
        for (;;) {
          const now = Date.now();
          const granted = await tryClaimOnce(env, authUser, now).catch(() => null);
          if (granted) {
            await postGmAssignedNote(env, granted.tableId, granted.leaseId).catch(() => {});
            return json(200, granted);
          }
          const remaining = deadline - Date.now();
          if (remaining <= 0) return json(200, { claimed: false });
          await new Promise((r) => setTimeout(r, Math.min(CLAIM_POLL_MS, remaining)));
        }
      }

      if (url.pathname === '/api/gm-manager/heartbeat' || url.pathname === '/api/gm-manager/release') {
        const tableId = typeof body.tableId === 'string' ? body.tableId : '';
        const leaseId = typeof body.leaseId === 'string' ? body.leaseId : '';
        if (!tableId || !leaseId) return json(400, { error: 'provide "tableId" and "leaseId"' });
        const row = await env.DB.prepare('SELECT * FROM gm_manager WHERE table_id = ?')
          .bind(tableId)
          .first();
        if (!row) return json(404, { error: `no GM-managed table "${tableId}"` });
        const mgr = managerRowFromDb(row);
        if (url.pathname === '/api/gm-manager/heartbeat') {
          const now = Date.now();
          const applied = applyHeartbeat(mgr, { leaseId, now });
          if (!applied) {
            return json(409, { error: 'that lease is not the current lease for this table' });
          }
          const res = await env.DB.prepare(
            'UPDATE gm_manager SET lease_expires_at = ?, heartbeat_at = ? WHERE table_id = ? AND lease_id = ?'
          )
            .bind(applied.leaseExpiresAt, applied.heartbeatAt, tableId, leaseId)
            .run();
          if (!res || !res.meta || res.meta.changes !== 1) {
            return json(409, { error: 'that lease is not the current lease for this table' });
          }
          return json(200, {
            ok: true,
            tableId,
            leaseId,
            leaseExpiresAt: applied.leaseExpiresAt,
            heartbeatAt: applied.heartbeatAt,
          });
        }
        const applied = applyRelease(mgr, { leaseId });
        if (!applied) {
          return json(409, { error: 'that lease is not the current lease for this table' });
        }
        const res = await env.DB.prepare(
          'UPDATE gm_manager SET lease_owner = NULL, lease_id = NULL, lease_expires_at = NULL, heartbeat_at = NULL, claimed_at = NULL ' +
            'WHERE table_id = ? AND lease_id = ?'
        )
          .bind(tableId, leaseId)
          .run();
        if (!res || !res.meta || res.meta.changes !== 1) {
          return json(409, { error: 'that lease is not the current lease for this table' });
        }
        return json(200, { ok: true, released: true, tableId });
      }

      return json(404, { error: 'no such route' });
    }

    // --- GET /api/setups — the bundled setup registry (for the picker) -----
    // Public data: id, display name, and the config's default brief (the
    // front end pre-fills the GM brief box from it).
    if (request.method === 'GET' && url.pathname === '/api/setups') {
      return json(200, {
        setups: Object.values(SETUPS).map((s) => ({
          id: s.id,
          name: s.name,
          brief: s.brief || null,
        })),
      });
    }

    // --- GET /api/setups/:id — the resolved base setup, in full -------------
    // The setup editor's base declaration: the published override when
    // one exists, else the bundled setup (which is never written by
    // any route). `published` names the override's publisher and time,
    // or is null on the bundled setup.
    const setupMatch = url.pathname.match(/^\/api\/setups\/([a-z0-9-]+)$/);
    if (request.method === 'GET' && setupMatch) {
      const resolved = await resolveBaseSetup(env, setupMatch[1]);
      if (!resolved) return json(404, { error: `no bundled setup "${setupMatch[1]}"` });
      return json(200, { setup: resolved.setup, published: resolved.published });
    }

    // --- Setup editor drafts (item 3c, chunk 1) ------------------------------
    // One draft per (setup, username), keyed by the player name the
    // client plays as — the same username-trusting pattern as push
    // subscriptions. A draft never reaches ordinary table creation:
    // creation resolves the published override or the bundled setup,
    // never a draft. The only other reader is play mode (below), which
    // turns a draft into a clearly-marked disposable preview table.
    // The save re-validates before storing: the draft must pass the
    // engine's validateSetup AND its diff against the RESOLVED base
    // (the published override when one exists, else bundled) must
    // stay inside the presentation allowlist (shared/setup-diff.js) —
    // ids, types, counts and every gameplay property are locked,
    // enforced here, not just in the editor UI.
    const draftMatch = url.pathname.match(/^\/api\/setup-drafts\/([a-z0-9-]+)$/);
    if (draftMatch && (request.method === 'GET' || request.method === 'PUT' || request.method === 'DELETE')) {
      if (!env.DB) return json(503, { error: 'draft store (D1) is not available' });
      const setupId = draftMatch[1];
      const resolved = await resolveBaseSetup(env, setupId);
      if (!resolved) return json(404, { error: `no bundled setup "${setupId}"` });
      const base = resolved.setup;

      if (request.method === 'GET') {
        const username = (url.searchParams.get('username') || '').trim();
        if (!username) return json(400, { error: 'provide a "username"' });
        const row = await env.DB.prepare(
          'SELECT draft, updated_at FROM setup_drafts WHERE setup_id = ? AND username = ?'
        ).bind(setupId, username).first();
        if (!row) return json(404, { error: `no saved draft of "${setupId}" for "${username}"` });
        return json(200, { setupId, username, draft: JSON.parse(row.draft), updatedAt: row.updated_at });
      }

      const body = await request.json().catch(() => ({}));
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return json(400, { error: 'provide a "username"' });

      if (request.method === 'DELETE') {
        // Scoped to the username: an editor can only delete its own draft.
        await env.DB.prepare('DELETE FROM setup_drafts WHERE setup_id = ? AND username = ?')
          .bind(setupId, username)
          .run();
        return json(200, { deleted: true });
      }

      // PUT — save the draft, re-validated.
      const draft = body.draft;
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
        return json(400, { error: 'provide a "draft" setup object' });
      }
      if (draft.id !== setupId) {
        return json(400, { error: `the draft's "id" must be "${setupId}"` });
      }
      const viewProblems = validateViewsSplit(draft);
      if (viewProblems.length) {
        return json(400, {
          error: `the draft's views/panes do not hold together: ${viewProblems.join('; ')}`,
          problems: viewProblems,
        });
      }
      const errors = validateSetup(draft);
      if (errors.length) return json(400, { error: 'the draft is not a valid setup', errors });
      const check = checkDraftDiff(base, draft);
      if (!check.ok) {
        const named = check.violations.map((v) => `${v.path} (${v.reason})`).join('; ');
        return json(400, {
          error: `the draft changes locked fields: ${named}`,
          violations: check.violations,
        });
      }
      const now = Date.now();
      await env.DB.prepare(
        'INSERT INTO setup_drafts (setup_id, username, draft, updated_at) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT(setup_id, username) DO UPDATE SET draft = excluded.draft, updated_at = excluded.updated_at'
      ).bind(setupId, username, JSON.stringify(draft), now).run();
      return json(200, { ok: true, setupId, username, updatedAt: now });
    }

    // --- POST /api/setup-drafts/:id/play — play mode (item 3c, chunk 3) -----
    // Creates a DISPOSABLE preview table from the caller's SAVED draft:
    // the draft passes the full gate against the current resolved base
    // first (a base that moved under the draft refuses, naming the
    // problem), then the table is created from the draft itself — the
    // creation path takes the setup object, exactly as a bundled
    // creation hands over its setup. The table is marked in its
    // config (preview) and titled "Preview — <Setup name>", GM mode
    // is off, and the editor is auto-seated at the first seat so split
    // view and Mine work on arrival. Otherwise it is an ordinary
    // table: it snapshots the draft at creation (later draft edits
    // never reach it) and deletes from the Games list as usual.
    const playMatch = url.pathname.match(/^\/api\/setup-drafts\/([a-z0-9-]+)\/play$/);
    if (request.method === 'POST' && playMatch) {
      if (!env.DB) return json(503, { error: 'draft store (D1) is not available' });
      const setupId = playMatch[1];
      const resolved = await resolveBaseSetup(env, setupId);
      if (!resolved) return json(404, { error: `no bundled setup "${setupId}"` });
      const body = await request.json().catch(() => ({}));
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return json(400, { error: 'provide a "username"' });
      const row = await env.DB.prepare(
        'SELECT draft FROM setup_drafts WHERE setup_id = ? AND username = ?'
      )
        .bind(setupId, username)
        .first();
      if (!row) {
        return json(404, {
          error: `no saved draft of "${setupId}" for "${username}" — save the draft before playing it`,
        });
      }
      const draft = JSON.parse(row.draft);
      const refusal = draftGateResponse(resolved.setup, draft, setupId);
      if (refusal) return refusal;
      const previewSetup = { ...draft, name: `Preview — ${draft.name}` };
      const tableId = 't-' + crypto.randomUUID().slice(0, 8);
      const stub = env.TABLE.getByName(tableId);
      const init = await stub.fetch('https://table/init', {
        method: 'POST',
        body: JSON.stringify({
          tableId,
          setup: previewSetup,
          gm: false,
          gmUsername: null,
          brief: null,
          preview: true,
        }),
      });
      if (!init.ok) return init;
      // Directory rows, mirroring ordinary creation — except the
      // setups directory copy stays the RESOLVED BASE (the preview's
      // retitled copy is the table's own snapshot, not a new base).
      await env.DB.prepare(
        'INSERT OR IGNORE INTO setups (id, name, setup, updated_at) VALUES (?, ?, ?, ?)'
      )
        .bind(resolved.setup.id, resolved.setup.name, JSON.stringify(resolved.setup), Date.now())
        .run();
      await env.DB.prepare(
        'INSERT INTO tables (id, setup_id, setup_name, created_at) VALUES (?, ?, ?, ?)'
      )
        .bind(tableId, previewSetup.id, previewSetup.name, Date.now())
        .run();
      // Auto-seat the editor at the first seat.
      let seat = null;
      const stateRes = await stub.fetch(`https://table/state?table=${tableId}`, { method: 'GET' });
      if (stateRes.ok) {
        const st = await stateRes.json().catch(() => null);
        const first = st && Array.isArray(st.seats) ? st.seats[0] : null;
        if (first && first.id) {
          const claim = await stub.fetch(`https://table/events?table=${tableId}`, {
            method: 'POST',
            body: JSON.stringify({
              type: 'seat_claimed',
              actor: username,
              payload: { seat: first.id, username },
            }),
          });
          if (claim.ok) seat = first.id;
        }
      }
      return json(201, { tableId, preview: true, seat });
    }

    // --- Setup overrides — publish / revert (item 3c, chunk 3) --------------
    // POST promotes the caller's SAVED draft to the live setup for
    // that setupId (a row in setup_overrides): the full gate runs
    // again against the CURRENT resolved base, so a draft that
    // couldn't save can't publish, and a base that moved under the
    // draft refuses by name. DELETE removes the row — the bundled
    // setup is live again. Neither touches drafts or existing tables:
    // publishing changes only what future creation resolves.
    const overrideMatch = url.pathname.match(/^\/api\/setup-overrides\/([a-z0-9-]+)$/);
    if (overrideMatch && (request.method === 'POST' || request.method === 'DELETE')) {
      if (!env.DB) return json(503, { error: 'override store (D1) is not available' });
      const setupId = overrideMatch[1];
      if (!SETUPS[setupId]) return json(404, { error: `no bundled setup "${setupId}"` });
      const body = await request.json().catch(() => ({}));
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return json(400, { error: 'provide a "username"' });

      if (request.method === 'DELETE') {
        const res = await env.DB.prepare('DELETE FROM setup_overrides WHERE setup_id = ?')
          .bind(setupId)
          .run();
        return json(200, { ok: true, setupId, reverted: !!(res.meta && res.meta.changes) });
      }

      // POST — publish the caller's saved draft.
      const row = await env.DB.prepare(
        'SELECT draft FROM setup_drafts WHERE setup_id = ? AND username = ?'
      )
        .bind(setupId, username)
        .first();
      if (!row) {
        return json(404, {
          error: `no saved draft of "${setupId}" for "${username}" — save a draft before publishing it`,
        });
      }
      const draft = JSON.parse(row.draft);
      const resolved = await resolveBaseSetup(env, setupId);
      const refusal = draftGateResponse(resolved.setup, draft, setupId);
      if (refusal) return refusal;
      const now = Date.now();
      await env.DB.prepare(
        'INSERT INTO setup_overrides (setup_id, setup, updated_at, by_user) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT(setup_id) DO UPDATE SET setup = excluded.setup, updated_at = excluded.updated_at, by_user = excluded.by_user'
      )
        .bind(setupId, JSON.stringify(draft), now, username)
        .run();
      return json(200, { ok: true, setupId, byUser: username, updatedAt: now });
    }

    // --- GET /api/tables — table directory (summaries, for the GM CLI) -----
    // Served from the D1 table_stamps rows wherever they exist (the
    // normal case: every object's mutations rewrite its stamp), so a
    // directory read wakes NO Durable Object. Tables without a stamp
    // yet (created before stamps, or whose stamp write was lost) fall
    // back to the per-object read, and that read backfills the stamp.
    // The response shape is exactly what it has always been.
    if (request.method === 'GET' && url.pathname === '/api/tables') {
      const pinned = pinActor(authUser, url.searchParams.get('as'));
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (!env.DB) return json(200, { tables: [] });
      const rows = await env.DB.prepare('SELECT id FROM tables ORDER BY created_at').all();
      const stampRows = await env.DB.prepare('SELECT * FROM table_stamps').all();
      const stamps = new Map((stampRows.results || []).map((r) => [r.table_id, r]));
      const tables = [];
      for (const row of rows.results || []) {
        const stamp = stamps.get(row.id);
        if (stamp) {
          tables.push(directoryRowFromStamp(stamp));
          continue;
        }
        const stub = env.TABLE.getByName(row.id);
        const target = new URL('https://table/state');
        target.searchParams.set('table', row.id);
        if (pinned.username) target.searchParams.set('as', pinned.username);
        const res = await stub.fetch(target.toString(), { method: 'GET' });
        if (!res.ok) continue;
        const s = await res.json();
        tables.push(directoryRowFromSummary(row.id, s));
        // Backfill: the summary carries no pendingVersion (that lives
        // on the events feed), so the stamp starts at 0 for it — a
        // sync read repairs it from the object's own response the
        // first time a poll actually reaches the object.
        await upsertStamp(env, stampRowFromSummary(s, 0)).catch(() => {});
      }
      return json(200, { tables });
    }

    if (request.method === 'POST' && url.pathname === '/api/tables') {
      const body = await request.json().catch(() => ({}));
      // A setupId resolves the published override when one exists,
      // else the bundled setup; an explicit setup object is used as
      // given (its own validateSetup runs in the object's init).
      let setup = body.setup || null;
      if (!setup && body.setupId) {
        const resolved = await resolveBaseSetup(env, body.setupId);
        setup = resolved ? resolved.setup : null;
      }
      if (!setup) {
        return json(400, { error: 'provide "setupId" (bundled setup) or "setup"' });
      }
      // Optional GM-run table: { gm: true, gmUsername, brief }.
      if (body.gm && !body.gmUsername) {
        return json(400, { error: 'a GM-run table needs a "gmUsername"' });
      }
      const tableId = 't-' + crypto.randomUUID().slice(0, 8);
      const stub = env.TABLE.getByName(tableId);
      const init = await stub.fetch('https://table/init', {
        method: 'POST',
        body: JSON.stringify({
          tableId,
          setup,
          gm: !!body.gm,
          gmUsername: body.gmUsername || null,
          // A setup config may bundle a default brief; an explicit brief in
          // the request wins, otherwise a GM table starts from the config's.
          brief: body.brief || setup.brief || null,
        }),
      });
      if (!init.ok) return init;
      // Directory rows (who/what/where) — the table's own data lives in its
      // DO. The setup row is upserted first so the directory is complete and
      // tables.setup_id has its referenced setups row.
      if (env.DB) {
        await env.DB.prepare(
          'INSERT OR IGNORE INTO setups (id, name, setup, updated_at) VALUES (?, ?, ?, ?)'
        )
          .bind(setup.id, setup.name, JSON.stringify(setup), Date.now())
          .run();
        await env.DB.prepare(
          'INSERT INTO tables (id, setup_id, setup_name, created_at) VALUES (?, ?, ?, ?)'
        )
          .bind(tableId, setup.id, setup.name, Date.now())
          .run();
      }
      return json(201, { tableId });
    }

    // --- DELETE /api/tables/:id — remove a table entirely -------------------
    // The Games page's tidy-up; explicit DELETE only (never a GET).
    // Existence is the D1 directory row. The DO's stored state is
    // wiped first, then the row is removed, so the table leaves the
    // directory and direct reads together. (A leftover row whose DO
    // is gone would also be skipped by the directory fan-out, whose
    // state fetch would 404 — never served.)
    if (request.method === 'DELETE') {
      const dm = url.pathname.match(/^\/api\/tables\/([^/]+)$/);
      if (dm) {
        const tableId = dm[1];
        if (env.DB) {
          const row = await env.DB.prepare('SELECT id FROM tables WHERE id = ?')
            .bind(tableId)
            .first();
          if (!row) return json(404, { error: `no such table "${tableId}"` });
        }
        const stub = env.TABLE.getByName(tableId);
        const wipe = await stub.fetch('https://table/delete', { method: 'POST' });
        if (!wipe.ok) return json(502, { error: 'the table storage could not be cleared' });
        if (env.DB) {
          await env.DB.prepare('DELETE FROM tables WHERE id = ?').bind(tableId).run();
          await env.DB.prepare('DELETE FROM table_stamps WHERE table_id = ?').bind(tableId).run();
          await env.DB.prepare('DELETE FROM gm_manager WHERE table_id = ?').bind(tableId).run();
        }
        return json(200, { deleted: tableId });
      }
    }

    // --- GET /api/tables/:id/sync — the client's combined poll read --------
    // ?since=<eventCount>&pv=<pendingVersion>&user=<name>. The STAMP
    // answers the common case: when the table's eventCount (and the
    // pending version, when the client sends one) match the client's,
    // nothing the client renders has changed — a submission moves only
    // the pending version, an approval moves both — so the Worker
    // replies {changed:false} from D1 alone and the Durable Object is
    // never woken. On any mismatch (or no stamp), ONE object call
    // returns state + ledger delta + pending + new actions, and the
    // Worker's copy of the stamp is repaired from that response.
    //
    // ?wait=<seconds> (16 Dec 2026) asks for TRUE long polling: with a
    // version that already differs, the answer is today's immediate
    // delta, unchanged; with a MATCHING version, the no-change answer
    // is not sent at once — the request is handed to the table's
    // object, which holds it until the table next changes (the reply
    // is then the ordinary changed-sync payload for this reader) or
    // the wait elapses (the reply is the same {changed:false}). The
    // wait is clamped to 1–25 seconds; absent or 0 keeps today's
    // behaviour exactly.
    const syncMatch = url.pathname.match(/^\/api\/tables\/([^/]+)\/sync$/);
    if (request.method === 'GET' && syncMatch) {
      const tableId = syncMatch[1];
      const pinned = pinActor(
        authUser,
        url.searchParams.get('user') ?? url.searchParams.get('as')
      );
      if (!pinned.ok) return json(403, { error: pinned.error });
      const sinceRaw = url.searchParams.get('since');
      const since = sinceRaw === null ? NaN : Number(sinceRaw);
      const pvRaw = url.searchParams.get('pv');
      const pv = pvRaw === null ? null : Number(pvRaw);
      const waitRaw = url.searchParams.get('wait');
      const waitNum = waitRaw === null ? 0 : Number(waitRaw);
      const wait =
        Number.isFinite(waitNum) && waitNum > 0
          ? Math.min(25, Math.max(1, Math.floor(waitNum)))
          : 0;
      if (env.DB && Number.isFinite(since) && since >= 0) {
        const stamp = await env.DB.prepare('SELECT * FROM table_stamps WHERE table_id = ?')
          .bind(tableId)
          .first()
          .catch(() => null);
        if (
          stamp &&
          stamp.event_count === since &&
          (pv === null || stamp.pending_version === pv)
        ) {
          if (wait > 0) {
            // Long poll: the object holds the request (its /sync-wait
            // route re-checks the version against the runtime, so a
            // change that landed after this stamp read still answers
            // at once). A woken reply carries the new state — repair
            // the stamp from it, exactly as the changed path below
            // does. A 404 means the object still runs pre-long-poll
            // code (object code rolls out as instances reload after a
            // deploy): fall through to the no-change answer this
            // stamp already justifies, and the reader's next poll
            // retries the hold.
            const stub = env.TABLE.getByName(tableId);
            const headers = { 'content-type': 'application/json' };
            if (authUser) headers['x-bgs-auth-user'] = authUser;
            const target = new URL('https://table/sync-wait');
            target.searchParams.set('table', tableId);
            target.searchParams.set('since', String(since));
            if (pv !== null) target.searchParams.set('pv', String(pv));
            target.searchParams.set('wait', String(wait));
            if (pinned.username) target.searchParams.set('as', pinned.username);
            const held = await stub.fetch(target.toString(), { method: 'GET', headers });
            if (held.status !== 404) {
              if (held.ok && env.DB) {
                const body = await held.clone().json().catch(() => null);
                if (body && body.state) {
                  await upsertStamp(env, stampRowFromSummary(body.state, body.pendingVersion)).catch(() => {});
                }
              }
              return held;
            }
          }
          return json(200, {
            changed: false,
            eventCount: stamp.event_count,
            pendingVersion: stamp.pending_version,
          });
        }
      }
      const stub = env.TABLE.getByName(tableId);
      const headers = { 'content-type': 'application/json' };
      if (authUser) headers['x-bgs-auth-user'] = authUser;
      const target = new URL('https://table/sync');
      target.searchParams.set('table', tableId);
      if (Number.isFinite(since)) target.searchParams.set('since', String(since));
      if (pinned.username) target.searchParams.set('as', pinned.username);
      let res = await stub.fetch(target.toString(), { method: 'GET', headers });
      if (res.status === 404) {
        // Either the table does not exist (the object's own 404 names
        // that) or its object is still running pre-sync code (object
        // code rolls out as instances reload after a deploy). Tell the
        // two apart with the plain state read: a live table gets its
        // sync response composed from the long-standing routes; a
        // missing table keeps the 404.
        const probe = new URL('https://table/state');
        probe.searchParams.set('table', tableId);
        if (pinned.username) probe.searchParams.set('as', pinned.username);
        const probeRes = await stub.fetch(probe.toString(), { method: 'GET', headers });
        if (probeRes.ok) {
          const state = await probeRes.json();
          const current = state.eventCount || 0;
          const full = !Number.isFinite(since) || since < 0 || since > current;
          const watermark = Number.isFinite(since) && since > 0 ? since - 1 : -1;
          const ledgerUrl = new URL('https://table/ledger');
          ledgerUrl.searchParams.set('table', tableId);
          if (!full) ledgerUrl.searchParams.set('since', String(watermark));
          if (pinned.username) ledgerUrl.searchParams.set('as', pinned.username);
          const eventsUrl = new URL('https://table/events');
          eventsUrl.searchParams.set('table', tableId);
          eventsUrl.searchParams.set('since', String(watermark));
          if (pinned.username) eventsUrl.searchParams.set('as', pinned.username);
          const [ledgerRes, eventsRes] = await Promise.all([
            stub.fetch(ledgerUrl.toString(), { method: 'GET', headers }),
            stub.fetch(eventsUrl.toString(), { method: 'GET', headers }),
          ]);
          const ledger = await ledgerRes.json();
          const feed = await eventsRes.json();
          const composed = {
            changed: true,
            state,
            entries: ledger.entries || [],
            pending: ledger.pending || [],
            events: feed.events || [],
            latest: feed.latest,
            pendingVersion: feed.pendingVersion,
            fullLedger: full,
          };
          if (env.DB) {
            await upsertStamp(env, stampRowFromSummary(state, feed.pendingVersion)).catch(() => {});
          }
          return json(200, composed);
        }
      }
      if (res.ok && env.DB) {
        const body = await res.clone().json().catch(() => null);
        if (body && body.state) {
          await upsertStamp(env, stampRowFromSummary(body.state, body.pendingVersion)).catch(() => {});
        }
      }
      return res;
    }

    const m = url.pathname.match(/^\/api\/tables\/([^/]+)(\/(events|ledger|chat|start|end-turn|submit-turn|approve-turn|reject-turn|gm-context|gm-rule|gm-batch|undo|roll))?$/);
    if (m) {
      const [, tableId, , sub] = m;
      const stub = env.TABLE.getByName(tableId);
      const route = sub ? `/${sub}` : '/state';
      const target = new URL(`https://table${route}`);
      target.search = url.search;
      target.searchParams.set('table', tableId);
      // The DO trusts only this internal header, set here after the token
      // check — any client-supplied copy is overwritten/discarded.
      const headers = { 'content-type': 'application/json' };
      if (authUser) headers['x-bgs-auth-user'] = authUser;
      return stub.fetch(target.toString(), {
        method: request.method,
        body: request.method === 'POST' ? await request.text() : undefined,
        headers,
      });
    }

    return json(404, { error: 'no such route' });
  },
};
