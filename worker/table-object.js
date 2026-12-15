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
  submitTurnBatch,
  endTurn,
  approveTurn,
  rejectTurn,
  undoLastEntry,
  rollDiceInZone,
  sealRoll,
  rollIsSealed,
  summarize,
  visiblePending,
  allActions,
  ledgerEntriesSince,
  redactEntries,
  redactPending,
  redactAction,
} from '../shared/engine.js';
import { pinActor } from '../shared/auth.js';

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
      await this.ctx.storage.deleteAll();
      this.setup = null;
      this.runtime = null;
      return json(200, { deleted: true });
    }

    if (!(await this.load())) return json(404, { error: 'table not initialised' });
    const runtime = this.runtime;
    // Set by worker.js only, after it verified a bearer token against D1.
    const authUser = request.headers.get('x-bgs-auth-user');
    // Reads may name a reader (?as=<username>): on GM tables it decides
    // which pending entries that reader can see. A token pins the reader.
    const pinnedRead = pinActor(authUser, url.searchParams.get('as'));
    if (!pinnedRead.ok) return json(403, { error: pinnedRead.error });
    const asUser = pinnedRead.username;

    if (route === '/state' && request.method === 'GET') {
      return json(200, summarize(runtime, asUser));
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
      const result = appendAction(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      if (!result.duplicate) await this.persist();
      return json(200, {
        seq: result.seq,
        entrySeq: result.entrySeq,
        duplicate: !!result.duplicate,
        pending: !!result.pending,
        pendingId: result.pendingId || null,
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
      const result = approveTurn(runtime, body);
      if (!result.ok) return json(400, { error: result.error });
      await this.persist();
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
      return json(200, { rejectedPendingId: result.rejectedPendingId, duplicate: !!result.duplicate });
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
