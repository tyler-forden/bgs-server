// Board Game Sandbox — TableObject Durable Object.
//
// One Durable Object instance per table (addressed by table id via
// getByName). Persistence is "ledger + current state", NOT event sourcing:
//
//   - `state`   — the table's CURRENT STATE, a first-class stored object,
//                 updated incrementally as each movement is appended and
//                 loaded directly on wake. Reads never fold/replay the log.
//   - `entry:<i>` — the per-turn LEDGER, ONE STORAGE KEY PER ENTRY:
//                 entries of { actor, actions[], prevState? }. It exists for
//                 history, catch-up, replay for humans/GM, per-turn
//                 verification and undo. Per-entry keys are load-bearing,
//                 not a style choice: an entry with a full prevState
//                 snapshot is ~50 KB on Splendor, so the old single `entries`
//                 value crossed SQLite's max string/blob size at ~200
//                 entries and EVERY write then failed with SQLITE_TOOBIG —
//                 after the in-memory mutation had landed, so clients saw
//                 "500 but applied" (live incident, table t-0287ee4d,
//                 15 Dec 2026). `entriesCount` records how many entry keys
//                 exist; a legacy single `entries` value (pre-fix tables)
//                 is read once on load and migrated on the next persist.
//                 Since ledger checkpointing (15 Dec 2026), prevState is
//                 stored ONLY on checkpoint entries (every 20th, from
//                 entry 0); other before-states are reconstructed
//                 server-side by the engine's stateAtEntry and attached
//                 to served entries at read time, and pre-checkpoint
//                 tables convert on load via the engine's
//                 derive-then-drop migration (restoreRuntime) — so a
//                 stored entry value is now ~1–2 KB of actions,
//                 checkpoint entries excepted.
//   - `idem` / `nextActionSeq` — idempotency map and the action counter.
//
// The engine code is shared verbatim with the local dev server
// (shared/engine.js), so behaviour cannot drift between runtimes.

import {
  validateSetup,
  createRuntime,
  restoreRuntime,
  appendAction,
  appendLedgerNote,
  postChat,
  pressStart,
  submitTurnBatch,
  endTurn,
  approveTurn,
  rejectTurn,
  gmContext,
  gmRule,
  gmBatch,
  undoLastEntry,
  rollDiceInZone,
  sealRoll,
  rollIsSealed,
  summarize,
  awaitingStatus,
  stampFromSummary,
  visiblePending,
  allActions,
  ledgerEntriesSince,
  redactEntries,
  redactPending,
  redactAction,
} from '../shared/engine.js';
import { pinActor } from '../shared/auth.js';
import {
  computeNeedsGm,
  chatFactsFromEntries,
  gameStartedFromEntries,
  GM_MANAGER_UPSERT_SQL,
  gmManagerUpsertValues,
  GM_ASSIGNED_ACTOR,
  GM_ASSIGNED_SIGNAL,
  GM_ASSIGNED_TEXT,
} from '../shared/gm-manager.js';
import {
  rulingPushTarget,
  endTurnPushTarget,
  gameStartPushTarget,
  phasePushTargets,
  newlyAwaitingPlayers,
  turnPassPayload,
  rejectionPayload,
  deliverPush,
  pushStoreForDb,
} from '../shared/push.js';

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export class TableObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.setup = null;
    this.runtime = null;
    // Long-poll waiters (see the /sync-wait route): holds registered by
    // sync readers whose version still matches, settled by persist()
    // when a mutation moves the version, or by their own timeout.
    // In-memory only — a waiter is a pending promise, never a record.
    this.waiters = new Set();
  }

  async load() {
    if (this.runtime) return true;
    const stored = await this.ctx.storage.get([
      'setup',
      'config',
      'state',
      'entriesCount',
      'entries',
      'pending',
      'nextPendingSeq',
      'pendingVersion',
      'sealedRolls',
      'nextSealedRollSeq',
      'idem',
      'nextActionSeq',
    ]);
    if (!stored.get('setup') || !stored.get('state')) return false;
    this.setup = stored.get('setup');
    // The ledger: per-entry keys when they exist, else the legacy single
    // `entries` value a pre-fix table still holds. The cache of what
    // storage holds (entryJson) lets persist() rewrite only the entries
    // that changed — in practice the tail, since only the open/last entry
    // ever mutates and undo only ever drops entries off the end.
    let entries;
    if (stored.get('entriesCount') != null) {
      const count = stored.get('entriesCount');
      entries = [];
      const keys = Array.from({ length: count }, (_, i) => `entry:${i}`);
      for (let i = 0; i < keys.length; i += 50) {
        const batch = await this.ctx.storage.get(keys.slice(i, i + 50));
        for (const k of keys.slice(i, i + 50)) entries.push(batch.get(k));
      }
      this.persistedEntryJson = entries.map((e) => JSON.stringify(e));
      this.hasLegacyEntries = false;
    } else {
      entries = stored.get('entries') || [];
      this.persistedEntryJson = null; // nothing per-entry in storage yet
      this.hasLegacyEntries = stored.has('entries');
    }
    // The stored current state is used as-is — no replay on wake. Tables
    // persisted before GM tables existed have no config/pending keys and
    // restore as open tables (restoreRuntime defaults them); tables
    // persisted before sealed rolls existed restore with none.
    this.runtime = restoreRuntime(this.setup, {
      config: stored.get('config'),
      state: stored.get('state'),
      entries,
      pending: stored.get('pending') || [],
      nextPendingSeq: stored.get('nextPendingSeq') || 1,
      pendingVersion: stored.get('pendingVersion') || 0,
      sealedRolls: stored.get('sealedRolls') || [],
      nextSealedRollSeq: stored.get('nextSealedRollSeq') || 1,
      idem: stored.get('idem') || {},
      nextActionSeq: stored.get('nextActionSeq') || 0,
    });
    return true;
  }

  async persist() {
    const rt = this.runtime;
    await this.ctx.storage.put({
      config: rt.config,
      state: rt.state,
      pending: rt.pending,
      nextPendingSeq: rt.nextPendingSeq,
      pendingVersion: rt.pendingVersion,
      sealedRolls: rt.sealedRolls,
      nextSealedRollSeq: rt.nextSealedRollSeq,
      idem: rt.idem,
      nextActionSeq: rt.nextActionSeq,
    });
    // Ledger, one key per entry (see the header note): write only the
    // entries whose serialisation differs from what storage already
    // holds, drop keys past the end after an undo shrinks the ledger,
    // and keep `entriesCount` in step. Batches keep any single storage
    // call modest; every individual value stays ~one entry (~50 KB).
    const prev = this.persistedEntryJson || [];
    const changed = {};
    const now = rt.entries.map((e, i) => {
      const s = JSON.stringify(e);
      if (s !== prev[i]) changed[`entry:${i}`] = e;
      return s;
    });
    const changedKeys = Object.keys(changed);
    for (let i = 0; i < changedKeys.length; i += 25) {
      const batch = {};
      for (const k of changedKeys.slice(i, i + 25)) batch[k] = changed[k];
      await this.ctx.storage.put(batch);
    }
    if (prev.length > now.length) {
      const stale = [];
      for (let i = now.length; i < prev.length; i++) stale.push(`entry:${i}`);
      await this.ctx.storage.delete(stale);
    }
    if (this.hasLegacyEntries) {
      await this.ctx.storage.delete('entries');
      this.hasLegacyEntries = false;
    }
    if (prev.length !== now.length || this.persistedEntryJson === null) {
      await this.ctx.storage.put({ entriesCount: now.length });
    }
    this.persistedEntryJson = now;
    // The mutation is durably stored — now refresh the D1 stamp, so the
    // Worker's directory and no-change polls see this version without
    // waking the object again. Inside the same request flow, AFTER the
    // storage writes, so the stamp never claims a version the object
    // did not store.
    await this.writeStamp();
    // …and wake any long-poll waiters this mutation moved past: their
    // hold ends with the same changed-sync response a fresh read would
    // now return for their version.
    this.settleWaiters();
  }

  // The combined sync payload — the same shape and watermark rules as
  // the /sync route has always served (see that route's note): `since`
  // is the EVENTCOUNT of the state the reader holds, so the action
  // watermark is since − 1; a missing/negative/ahead-of-table since
  // means the FULL ledger. Redaction is the ordinary per-reader one,
  // applied to every part. Shared by /sync, /sync-wait's immediate
  // answer, and the persist() wake, so a held reader can never receive
  // anything a plain sync read for the same user would not return.
  syncBody(asUser, since) {
    const runtime = this.runtime;
    const current = runtime.state.eventCount;
    const full = !Number.isFinite(since) || since < 0 || since > current;
    const watermark = Number.isFinite(since) && since > 0 ? since - 1 : -1;
    const actions = allActions(runtime);
    return {
      changed: true,
      state: summarize(runtime, asUser),
      entries: redactEntries(
        runtime,
        full ? runtime.entries : ledgerEntriesSince(runtime, watermark),
        asUser
      ),
      pending: redactPending(runtime, visiblePending(runtime, asUser), asUser),
      events: actions.filter((a) => a.seq > watermark).map((a) => redactAction(runtime, a, asUser)),
      latest: actions.length - 1,
      pendingVersion: runtime.pendingVersion,
      fullLedger: full,
    };
  }

  // A waiter is stale once the version it holds no longer matches the
  // table's — the exact condition under which a plain sync read for it
  // would answer changed:true (an eventCount move, or a pending-version
  // move when it named one).
  waiterStale(w) {
    const rt = this.runtime;
    return rt.state.eventCount !== w.since || (w.pv !== null && rt.pendingVersion !== w.pv);
  }

  // Settle every waiter whose version this moment has moved past, with
  // the changed-sync response for ITS reader and version. Waiters whose
  // version still matches keep waiting for their timeout.
  settleWaiters() {
    if (!this.runtime || this.waiters.size === 0) return;
    for (const w of [...this.waiters]) {
      if (this.waiterStale(w)) {
        this.waiters.delete(w);
        clearTimeout(w.timer);
        w.resolve(json(200, this.syncBody(w.asUser, w.since)));
      }
    }
  }

  // Rewrite this table's row in the D1 `table_stamps` directory from the
  // CURRENT runtime. Best-effort by design: the stamp is a read
  // accelerator, never the record — a failed stamp write must not fail
  // the mutation that triggered it (the SQLITE_TOOBIG lesson: never let
  // bookkeeping fail a write that already landed). A stale stamp only
  // costs extra object reads until the next mutation or a repair from
  // a changed sync read rewrites it.
  async writeStamp() {
    if (!this.env.DB || !this.runtime) return;
    try {
      const s = stampFromSummary(summarize(this.runtime), this.runtime.pendingVersion);
      await this.env.DB.prepare(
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
          JSON.stringify(s.players),
          s.playerCount,
          s.currentTurn,
          s.awaiting ? JSON.stringify(s.awaiting) : null,
          s.openEntry ? JSON.stringify(s.openEntry) : null,
          s.pendingCount,
          s.pendingVersion,
          s.eventCount,
          s.lastActivityAt,
          s.started ? 1 : 0,
          s.finished ? 1 : 0,
          s.readyToStart ? 1 : 0,
          Date.now()
        )
        .run();
      this.stampWritten = true;
      // The GM manager row rides the same moment: every mutation
      // funnels through persist() → writeStamp(), so recomputing the
      // needs-GM state here means it is refreshed on EVERY mutation,
      // exactly as the stamp is.
      await this.writeManagerRow(s);
    } catch {
      // Deliberately swallowed — see the note above.
    }
  }

  // Rewrite this table's GM-manager row (D1 `gm_manager`) from the
  // CURRENT runtime: whether the table needs a GM, why, and the
  // pending work the need is tied to (shared/gm-manager.js holds the
  // rules). The upsert writes ONLY the need columns — a lease granted
  // through the manager endpoints is never touched by a recompute, so
  // a mutation landing mid-lease cannot steal the table from its GM,
  // and a recompute that clears need (the ruling that just landed was
  // this very mutation) leaves the lease to be released or expire.
  // Best-effort like the stamp: a failed write must not fail the
  // mutation; the next mutation recomputes again. Non-GM tables get
  // no row.
  async writeManagerRow(stamp) {
    if (!this.env.DB || !this.runtime) return;
    if (!this.runtime.config || !this.runtime.config.gm) return;
    try {
      const rt = this.runtime;
      const submittedPendings = (rt.pending || []).filter(
        (p) => p.status === 'pending' && !p.open
      );
      // Chat need facts, derived from the ledger itself (the seen
      // marker is never stored — see chatFactsFromEntries): the
      // seated usernames, the newest seated-player message, and how
      // far the GM side has addressed. A chat post is itself a
      // mutation through persist(), so a question lands in this
      // recompute the moment it is posted.
      const seatedUsernames = Object.values((rt.state && rt.state.seats) || {})
        .filter((s) => s && s.username)
        .map((s) => s.username);
      const chat = chatFactsFromEntries(rt.entries, rt.config.gmUsername || null, seatedUsernames);
      const state = computeNeedsGm({
        gmMode: true,
        gmUsername: rt.config.gmUsername || null,
        submittedPendings,
        awaiting: awaitingStatus(rt),
        playerCount: stamp ? stamp.playerCount : 0,
        started: gameStartedFromEntries(rt.entries),
        readyToStart: !!(
          rt.state && rt.state.markers && rt.state.markers.ready_to_start != null
        ),
        finished: !!(
          rt.state && rt.state.markers && rt.state.markers.winner != null
        ),
        pendingVersion: rt.pendingVersion || 0,
        lastActivityAt: stamp ? stamp.lastActivityAt : null,
        latestPlayerChatSeq: chat.latestPlayerChatSeq,
        latestPlayerChatAt: chat.latestPlayerChatAt,
        gmSeenChatSeq: chat.gmSeenChatSeq,
      });
      const tableId = rt.state ? rt.state.tableId : null;
      if (!tableId) return;
      await this.env.DB.prepare(GM_MANAGER_UPSERT_SQL)
        .bind(...gmManagerUpsertValues(tableId, state, Date.now()))
        .run();
    } catch {
      // Deliberately swallowed — see the note above.
    }
  }

  // Push notifications (Phase 2): when play passes to a player, ping
  // every device registered under their username. Fire-and-forget by
  // design — a push must never fail or delay the move that triggered
  // it, so the send rides waitUntil and swallows its own errors.
  // Without a VAPID key configured, deliverPush is a no-op.
  notifyTurnPassed(target, kind, actor) {
    if (!target || !this.runtime) return;
    try {
      const payload = turnPassPayload({
        kind,
        setupName: this.runtime.state ? this.runtime.state.setupName : null,
        tableId: this.runtime.state ? this.runtime.state.tableId : null,
        username: target,
        actor,
      });
      const send = deliverPush({
        store: this.env.DB ? pushStoreForDb(this.env.DB) : null,
        env: this.env,
        username: target,
        payload,
      }).catch(() => {});
      if (this.ctx && typeof this.ctx.waitUntil === 'function') this.ctx.waitUntil(send);
    } catch {
      // Deliberately swallowed — see the note above.
    }
  }

  // Push: a REJECTED turn pings the player it belonged to, with
  // the GM's reason — same fire-and-forget discipline as
  // notifyTurnPassed.
  notifyRejected(target, reason) {
    if (!target || !this.runtime) return;
    try {
      const payload = rejectionPayload({
        setupName: this.runtime.state ? this.runtime.state.setupName : null,
        tableId: this.runtime.state ? this.runtime.state.tableId : null,
        username: target,
        reason,
      });
      const send = deliverPush({
        store: this.env.DB ? pushStoreForDb(this.env.DB) : null,
        env: this.env,
        username: target,
        payload,
      }).catch(() => {});
      if (this.ctx && typeof this.ctx.waitUntil === 'function') this.ctx.waitUntil(send);
    } catch {
      // Deliberately swallowed — see the note on notifyTurnPassed.
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const route = url.pathname; // '/init' | '/state' | '/events' | '/ledger' | '/end-turn' | '/undo'

    if (route === '/init' && request.method === 'POST') {
      const body = await request.json();
      const { tableId, setup } = body;
      const errors = validateSetup(setup);
      if (errors.length) return json(400, { error: 'invalid setup', errors });
      this.setup = setup;
      this.runtime = createRuntime(setup, tableId, {
        gm: !!body.gm,
        gmUsername: body.gmUsername || null,
        brief: body.brief || null,
        // Editor play mode (worker.js's play route only): the table
        // is a disposable preview of an editor draft.
        preview: body.preview === true,
      });
      await this.ctx.storage.put({ setup });
      await this.persist();
      return json(201, { tableId });
    }

    // Table deletion (the Games page's tidy-up): wipe every stored key
    // and drop the in-memory runtime, so this DO can never serve the
    // game again. Only worker.js calls this route, after it has
    // checked the D1 directory row exists; it removes that row once
    // the wipe lands.
    if (route === '/delete' && request.method === 'POST') {
      // Release any held long-poll waiters first: they answer as a
      // timed-out hold would (no change at the version they hold), and
      // their next poll meets the missing table properly.
      if (this.runtime) {
        for (const w of [...this.waiters]) {
          clearTimeout(w.timer);
          w.resolve(
            json(200, {
              changed: false,
              eventCount: this.runtime.state.eventCount,
              pendingVersion: this.runtime.pendingVersion,
            })
          );
        }
        this.waiters.clear();
      }
      await this.ctx.storage.deleteAll();
      this.setup = null;
      this.runtime = null;
      return json(200, { deleted: true });
    }

    if (!(await this.load())) return json(404, { error: 'table not initialised' });
    const runtime = this.runtime;
    // A table created before stamps existed gets one the first time its
    // object wakes under the new code — the directory and sync paths
    // then stop fanning out to it. Once per instance is enough: every
    // mutation rewrites the stamp via persist() anyway.
    if (!this.stampWritten) await this.writeStamp();
    // Set by worker.js only, after it verified a bearer token against D1.
    const authUser = request.headers.get('x-bgs-auth-user');
    // Reads may name a reader (?as=<username>): on GM tables it decides
    // which pending entries that reader can see. A token pins the reader.
    const pinnedRead = pinActor(authUser, url.searchParams.get('as'));
    if (!pinnedRead.ok) return json(403, { error: pinnedRead.error });
    const asUser = pinnedRead.username;

    // Assignment visibility (Tyler, 17 Dec 2026): worker.js calls this
    // route exactly once per granted GM-manager lease, and the system
    // note lands on the ledger at grant time — before any session
    // exists, and even if none ever materialises. Worker-only by
    // construction (the object is reachable solely through the
    // Worker's stub), like /init and /delete: no credential of its
    // own. The note is a plain annotation entry authored by the
    // platform actor with the reserved gm_assigned signal, so the
    // chat derivation skips it and no reader mistakes it for the GM
    // speaking (see shared/gm-manager.js).
    if (route === '/gm-assigned' && request.method === 'POST') {
      const res = appendLedgerNote(runtime, {
        actor: GM_ASSIGNED_ACTOR,
        text: GM_ASSIGNED_TEXT,
        signal: GM_ASSIGNED_SIGNAL,
        at: Date.now(),
      });
      if (!res.ok) return json(500, { error: res.error || 'assignment note failed' });
      await this.persist();
      return json(200, { ok: true, entrySeq: res.entrySeq });
    }

    if (route === '/state' && request.method === 'GET') {
      return json(200, summarize(runtime, asUser));
    }

    // The combined sync read behind the client's poll (worker.js checks
    // the D1 stamp first and only forwards here when the client's
    // version has actually moved — or no stamp exists yet). ONE call
    // returns everything a poll used to fetch in three: the state
    // summary for this reader, the ledger delta since the reader's
    // version, the visible pending list, and the new actions (the
    // end-turn toast feed). `since` is the EVENTCOUNT of the state the
    // reader holds: eventCount is exactly the number of actions in the
    // ledger (the engine's invariant — every applied action bumps it
    // once, and approval assigns tail seqs), so the reader's action
    // watermark is since − 1. A missing/negative since, or one AHEAD
    // of the table (an undo rewound the counter — history was
    // rewritten), means the FULL ledger: the reader replaces, never
    // merges. Redaction is the ordinary per-reader one, applied to
    // every part.
    if (route === '/sync' && request.method === 'GET') {
      const rawSince = url.searchParams.get('since');
      const since = rawSince === null ? NaN : Number(rawSince);
      return json(200, this.syncBody(asUser, since));
    }

    // TRUE long poll (16 Dec 2026): worker.js forwards here ONLY when
    // its D1 stamp check already matched the reader's version and the
    // reader asked to wait (`wait` seconds, clamped 1–25 there and
    // re-clamped here). The version is re-checked against the runtime
    // first — a change can land between the Worker's stamp read and
    // this call — and a stale version answers at once, exactly as
    // /sync would. Otherwise the request is HELD: the handler awaits a
    // promise that persist() settles the moment a mutation moves the
    // table past the held version (the response is then the ordinary
    // changed-sync payload for this reader), or that the wait's own
    // timeout settles with {changed:false} at the current version.
    // The hold touches no storage and runs no synchronous work, so the
    // object keeps processing other requests while it waits — the
    // submission that ends the hold is itself such a request.
    if (route === '/sync-wait' && request.method === 'GET') {
      const rawSince = url.searchParams.get('since');
      const since = rawSince === null ? NaN : Number(rawSince);
      const pvRaw = url.searchParams.get('pv');
      const pv = pvRaw === null ? null : Number(pvRaw);
      const waitRaw = Number(url.searchParams.get('wait'));
      const wait = Number.isFinite(waitRaw) ? Math.min(25, Math.max(1, Math.floor(waitRaw))) : 1;
      if (this.waiterStale({ since, pv })) {
        return json(200, this.syncBody(asUser, since));
      }
      return await new Promise((resolve) => {
        const w = { since, pv, asUser, resolve, timer: null };
        w.timer = setTimeout(() => {
          this.waiters.delete(w);
          resolve(
            json(200, {
              changed: false,
              eventCount: this.runtime.state.eventCount,
              pendingVersion: this.runtime.pendingVersion,
            })
          );
        }, wait * 1000);
        this.waiters.add(w);
      });
    }

    if (route === '/ledger' && request.method === 'GET') {
      // ?since=<actionSeq> asks for the incremental read (changed entries
      // plus the final one); no since returns the full ledger, as always.
      const rawSince = url.searchParams.get('since');
      return json(200, {
        entries: redactEntries(runtime, ledgerEntriesSince(runtime, rawSince === null ? null : Number(rawSince)), asUser),
        pending: redactPending(runtime, visiblePending(runtime, asUser), asUser),
      });
    }

    if (route === '/events' && request.method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? -1);
      const actions = allActions(runtime);
      return json(200, {
        events: actions.filter((a) => a.seq > since).map((a) => redactAction(runtime, a, asUser)),
        latest: actions.length - 1,
        pendingVersion: runtime.pendingVersion,
      });
    }

    if (route === '/events' && request.method === 'POST') {
      const body = await request.json();
      if (!body.type) return json(400, { error: 'event "type" is required' });
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      // Push (Phase 2): a game start — the GM's first current_turn
      // marker on a fresh GM table (the auto-start's plain
      // marker_set) — pings the player who moves first. Decided
      // BEFORE the append, from the turn marker and the ledger as
      // they stand; rulings pass play through their own routes and
      // are not seen here.
      const startTarget = gameStartPushTarget({
        gmMode: runtime.config.gm,
        gmUsername: runtime.config.gmUsername,
        type: body.type,
        payload: body.payload,
        turnBefore: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
        entries: runtime.entries,
      });
      // Push: a phase declaration (marker_set of `awaiting`) pings
      // every player it newly names — including a game that starts
      // in a phase, whose declaration IS its start. Decided from
      // the awaiting marker as it stands BEFORE the append.
      const phaseTargets = phasePushTargets({
        gmMode: runtime.config.gm,
        gmUsername: runtime.config.gmUsername,
        type: body.type,
        payload: body.payload,
        awaitingBefore: runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null,
      });
      const result = appendAction(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      if (!result.duplicate && startTarget) this.notifyTurnPassed(startTarget, 'start', body.actor);
      if (!result.duplicate) {
        for (const t of phaseTargets) this.notifyTurnPassed(t, 'phase', body.actor);
      }
      return json(200, {
        seq: result.seq,
        entrySeq: result.entrySeq,
        duplicate: !!result.duplicate,
        pending: !!result.pending,
        pendingId: result.pendingId || null,
      });
    }

    // Chat: a message is its own lightweight operation, deliberately
    // NOT the events route — appendAction refuses chat_posted there,
    // because a message must never fold into an open turn, and a post
    // must never be refused by turn/stale-state checks that apply to
    // game moves. postChat appends a standalone closed entry (no game
    // state, no pending change); persist() then moves the stamp's
    // eventCount, which is what wakes every long poll on the table.
    if (route === '/chat' && request.method === 'POST') {
      const body = await request.json();
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = postChat(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      return json(200, {
        seq: result.seq,
        entrySeq: result.entrySeq,
        duplicate: !!result.duplicate,
      });
    }

    // The Start press (18 Dec 2026): a seated player declares the
    // table ready-to-start — the declared lifecycle state the GM
    // manager's startable need keys off. pressStart appends a
    // standalone entry carrying the ready_to_start marker; persist()
    // then recomputes the stamp and the manager row, so the need
    // exists from the moment the press lands. A repeat press is a
    // no-op success (alreadyReady) and persists nothing.
    if (route === '/start' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = pressStart(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate && !result.alreadyReady) await this.persist();
      return json(200, {
        seq: result.seq,
        entrySeq: result.entrySeq,
        duplicate: !!result.duplicate,
        alreadyReady: !!result.alreadyReady,
      });
    }

    if (route === '/submit-turn' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = submitTurnBatch(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      return json(200, { pendingId: result.pendingId, duplicate: !!result.duplicate });
    }

    // Roll the dice in a zone: the engine generates the results
    // server-side — nothing in the body can influence a face. On an
    // open table (and for the GM) the outcome lands publicly in a
    // standalone ledger entry at once; a PLAYER's roll on a GM-run
    // table SEALS instead (rollIsSealed): the faces are recorded on
    // the runtime and returned to the roller only, and the request
    // names the dice in the cup per the player's local draft.
    if (route === '/roll' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = rollIsSealed(runtime, body.actor)
        ? sealRoll(runtime, {
            actor: body.actor,
            zone: body.zone,
            pieceIds: body.pieceIds,
            idempotencyKey: body.idempotencyKey || null,
          })
        : rollDiceInZone(runtime, {
            actor: body.actor,
            zone: body.zone,
            pieceIds: body.pieceIds,
            idempotencyKey: body.idempotencyKey || null,
          });
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      return json(200, {
        seq: result.seq != null ? result.seq : null,
        entrySeq: result.entrySeq != null ? result.entrySeq : null,
        sealed: !!result.sealed,
        rollId: result.rollId || null,
        rollsInto: result.rollsInto || null,
        rolls: result.rolls,
        duplicate: !!result.duplicate,
      });
    }

    if (route === '/end-turn' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = endTurn(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate && (result.closedEntrySeq != null || result.closedPendingId != null)) {
        await this.persist();
        // Push (Phase 2): on an OPEN table, play passing to another
        // player pings them. GM tables never notify here — on them
        // end-turn is a submission, and submissions never ping.
        const target = endTurnPushTarget({
          gmMode: runtime.config.gm,
          actor: body.actor,
          currentTurn: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
        });
        if (target) this.notifyTurnPassed(target, 'turn', body.actor);
      }
      return json(200, {
        closedEntrySeq: result.closedEntrySeq,
        closedPendingId: result.closedPendingId || null,
        duplicate: !!result.duplicate,
      });
    }

    if (route === '/approve-turn' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const turnBefore = runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null;
      const result = approveTurn(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      await this.persist();
      // Push (Phase 2): a ruling that passes play pings the player.
      const target = rulingPushTarget({
        before: turnBefore,
        after: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
        gmUsername: runtime.config.gmUsername,
      });
      if (target) this.notifyTurnPassed(target, 'ruling', body.actor);
      return json(200, {
        approvedEntrySeq: result.approvedEntrySeq,
        approvedPendingId: result.approvedPendingId,
        duplicate: !!result.duplicate,
      });
    }

    if (route === '/reject-turn' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = rejectTurn(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      await this.persist();
      // Push: the rejected turn's owner is pinged with the reason
      // (the rejected entry itself carries both, recorded by
      // rejectTurn). A duplicate retry pings nobody twice.
      if (!result.duplicate) {
        const rejected = (runtime.pending || []).find((p) => p.id === result.rejectedPendingId);
        if (rejected && rejected.actor) {
          this.notifyRejected(rejected.actor, rejected.rejection ? rejected.rejection.text : null);
        }
      }
      return json(200, { rejectedPendingId: result.rejectedPendingId, duplicate: !!result.duplicate });
    }

    // The single-trip GM ruling (engine gmContext/gmRule): ONE read
    // carrying the state summary plus the pending turn awaiting a
    // ruling (and the eventCount a plan must be based on), and ONE
    // write applying a whole ruling plan atomically — verdict,
    // bookkeeping movements, final say, end of the GM turn.
    if (route === '/gm-context' && request.method === 'GET') {
      return json(200, gmContext(runtime, asUser));
    }

    if (route === '/gm-rule' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const turnBefore = runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null;
      const awaitingBefore = runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null;
      const result = gmRule(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      // Push (Phase 2): a ruling that passes play pings the player.
      if (!result.duplicate) {
        const target = rulingPushTarget({
          before: turnBefore,
          after: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
          gmUsername: runtime.config.gmUsername,
        });
        if (target) this.notifyTurnPassed(target, 'ruling', body.actor);
        // Push: a phase the plan's bookkeeping declares pings
        // every player it newly awaits — the plan-level diff of
        // the awaiting marker, the same rule the /events route
        // applies to a standalone declaration.
        const phaseTargets = newlyAwaitingPlayers({
          gmUsername: runtime.config.gmUsername,
          before: awaitingBefore,
          after: runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null,
        });
        for (const t of phaseTargets) this.notifyTurnPassed(t, 'phase', body.actor);
        // Push: every REJECTED verdict pings its turn's owner
        // with the plan's reason for that turn (the single-verdict
        // shape carries it at the top level; the list shape per
        // verdict). Approvals never produce one.
        const reasonByPending = new Map();
        if (Array.isArray(body.verdicts)) {
          for (const v of body.verdicts) {
            if (v && v.pendingId) reasonByPending.set(v.pendingId, v.reason);
          }
        } else if (body.pendingId) {
          reasonByPending.set(body.pendingId, body.reason);
        }
        for (const v of result.verdicts || []) {
          if (v.verdict === 'reject' && v.actor) {
            this.notifyRejected(v.actor, reasonByPending.get(v.pendingId));
          }
        }
      }
      return json(200, {
        verdict: result.verdict,
        pendingId: result.pendingId,
        verdicts: result.verdicts,
        approvedEntrySeq: result.approvedEntrySeq,
        rejectedPendingId: result.rejectedPendingId,
        closedEntrySeq: result.closedEntrySeq,
        eventCount: result.eventCount,
        duplicate: !!result.duplicate,
        state: result.state,
      });
    }

    // The GM's initiative batch (engine gmBatch): ONE write applying a
    // whole list of GM-initiative movements atomically — the deal /
    // phase-open path, sibling to /gm-rule's ruling write. Push
    // handling mirrors /gm-rule: passing play pings the next player,
    // and an `awaiting` declaration pings every player it newly names
    // (a dealt round IS a phase open, so its pings must not depend on
    // which write carried the marker).
    if (route === '/gm-batch' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const turnBefore = runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null;
      const awaitingBefore = runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null;
      const result = gmBatch(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      if (!result.duplicate) {
        const target = rulingPushTarget({
          before: turnBefore,
          after: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
          gmUsername: runtime.config.gmUsername,
        });
        if (target) this.notifyTurnPassed(target, 'ruling', body.actor);
        const phaseTargets = newlyAwaitingPlayers({
          gmUsername: runtime.config.gmUsername,
          before: awaitingBefore,
          after: runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null,
        });
        for (const t of phaseTargets) this.notifyTurnPassed(t, 'phase', body.actor);
      }
      return json(200, {
        actionCount: result.actionCount,
        closedEntrySeq: result.closedEntrySeq,
        eventCount: result.eventCount,
        duplicate: !!result.duplicate,
        state: result.state,
      });
    }

    if (route === '/undo' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const pinned = pinActor(authUser, body.actor);
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (pinned.username) body.actor = pinned.username;
      const result = undoLastEntry(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      await this.persist();
      return json(200, { revertedEntrySeq: result.revertedEntrySeq });
    }

    return json(404, { error: 'no such route' });
  }
}
