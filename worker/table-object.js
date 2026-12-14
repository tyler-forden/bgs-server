// Board Game Sandbox — TableObject Durable Object.
//
// One Durable Object instance per table (addressed by table id via
// getByName). Persistence is "ledger + current state", NOT event sourcing:
//
//   - `state`   — the table's CURRENT STATE, a first-class stored object,
//                 updated incrementally as each movement is appended and
//                 loaded directly on wake. Reads never fold/replay the log.
//   - `entries` — the per-turn LEDGER: entries of { actor, prevState,
//                 actions[] }. It exists for history, catch-up, replay for
//                 humans/GM, per-turn verification and undo.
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
      'entries',
      'pending',
      'nextPendingSeq',
      'pendingVersion',
      'idem',
      'nextActionSeq',
    ]);
    if (!stored.get('setup') || !stored.get('state')) return false;
    this.setup = stored.get('setup');
    // The stored current state is used as-is — no replay on wake. Tables
    // persisted before GM tables existed have no config/pending keys and
    // restore as open tables (restoreRuntime defaults them).
    this.runtime = restoreRuntime(this.setup, {
      config: stored.get('config'),
      state: stored.get('state'),
      entries: stored.get('entries') || [],
      pending: stored.get('pending') || [],
      nextPendingSeq: stored.get('nextPendingSeq') || 1,
      pendingVersion: stored.get('pendingVersion') || 0,
      idem: stored.get('idem') || {},
      nextActionSeq: stored.get('nextActionSeq') || 0,
    });
    return true;
  }

  async persist() {
    await this.ctx.storage.put({
      config: this.runtime.config,
      state: this.runtime.state,
      entries: this.runtime.entries,
      pending: this.runtime.pending,
      nextPendingSeq: this.runtime.nextPendingSeq,
      pendingVersion: this.runtime.pendingVersion,
      idem: this.runtime.idem,
      nextActionSeq: this.runtime.nextActionSeq,
    });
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
