// Board Game Sandbox — local dev server.
//
// A small Node (stdlib-only) HTTP server that implements exactly the same API
// as the Cloudflare Worker in ../worker/, with tables held in memory. It also
// serves the front end from ../web/ so the sandbox is playable with no
// Cloudflare account:
//
//   node local/server.js          # http://localhost:8787
//   PORT=3000 node local/server.js
//
// Persistence model (same as the Durable Object): each table's CURRENT STATE
// is a first-class object held next to its per-turn ledger and updated as
// movements are appended — reads serve it directly, nothing replays the log.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateSetup,
  createRuntime,
  appendAction,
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
  stampFromSummary,
  visiblePending,
  allActions,
  ledgerEntriesSince,
  redactEntries,
  redactPending,
  redactAction,
} from '../shared/engine.js';
import { hashToken, generateToken, bearerToken, pinActor } from '../shared/auth.js';
import { checkDraftDiff, validateViewsSplit } from '../shared/setup-diff.js';
import {
  VAPID_PUBLIC_KEY,
  rulingPushTarget,
  endTurnPushTarget,
  gameStartPushTarget,
  phasePushTargets,
  newlyAwaitingPlayers,
  turnPassPayload,
  rejectionPayload,
  deliverPush,
} from '../shared/push.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..');
const webDir = path.join(appRoot, 'web');
const setupsDir = path.join(appRoot, 'setups');

const PORT = process.env.PORT || 8787;

// tableId -> { setup, runtime }
const tables = new Map();

// Table stamps (the local mirror of the Worker's D1 table_stamps): one
// public-metadata row per table — version counters, activity, seating
// and turn facts, NO state — refreshed after every mutation, so the
// directory and the sync no-change answer read the stamp, not the
// runtime. A missing stamp is computed from the runtime on first read
// (the backfill), never treated as a missing table.
const stamps = new Map();

// Long-poll waiters (the local mirror of the Durable Object's
// /sync-wait holds): tableId -> a set of { since, pv, resolve, timer }
// registered by sync reads whose version matched and which asked to
// wait. refreshStamp settles a waiter the moment a mutation moves the
// table past the version it holds; the waiter's own timer settles it
// as a no-change answer when the wait elapses.
const syncWaiters = new Map();

function settleSyncWaiters(tableId) {
  const set = syncWaiters.get(tableId);
  if (!set || set.size === 0) return;
  const stamp = stamps.get(tableId);
  if (!stamp) return;
  for (const w of [...set]) {
    if (stamp.eventCount !== w.since || (w.pv !== null && stamp.pendingVersion !== w.pv)) {
      set.delete(w);
      clearTimeout(w.timer);
      w.resolve(true);
    }
  }
}

function refreshStamp(tableId) {
  const t = tables.get(tableId);
  if (!t) {
    stamps.delete(tableId);
    return;
  }
  stamps.set(tableId, stampFromSummary(summarize(t.runtime), t.runtime.pendingVersion));
  settleSyncWaiters(tableId);
}

function stampFor(tableId) {
  if (!stamps.has(tableId) && tables.has(tableId)) refreshStamp(tableId);
  return stamps.get(tableId) || null;
}

// The combined sync payload — the same shape and watermark rules as the
// Durable Object's /sync route (see worker/table-object.js): `since` is
// the eventCount of the state the reader holds, the action watermark is
// since − 1, and a missing/negative/ahead-of-table since means the
// FULL ledger (the reader replaces, never merges).
function syncPayload(runtime, since, asUser) {
  const current = runtime.state.eventCount;
  const full = !Number.isFinite(since) || since < 0 || since > current;
  const watermark = Number.isFinite(since) && since > 0 ? since - 1 : -1;
  const actions = allActions(runtime);
  return {
    changed: true,
    state: summarize(runtime, asUser),
    entries: redactEntries(runtime, full ? runtime.entries : ledgerEntriesSince(runtime, watermark), asUser),
    pending: redactPending(runtime, visiblePending(runtime, asUser), asUser),
    events: actions.filter((a) => a.seq > watermark).map((a) => redactAction(runtime, a, asUser)),
    latest: actions.length - 1,
    pendingVersion: runtime.pendingVersion,
    fullLedger: full,
  };
}

// API tokens: tokenHash -> username, and username -> tokenHash (issuing a
// new token for a username revokes the old one). Hashes only — the
// plaintext token exists only in the issuance response.
const tokenHashes = new Map();
const tokenByUser = new Map();

// Push subscriptions (Phase 2): the in-memory mirror of the Worker's
// D1 push_subscriptions — endpoint -> {endpoint, username, p256dh,
// auth, createdAt}. USER-level: no table binding. Sends use the
// VAPID keys from the environment (BGS_VAPID_PRIVATE_KEY /
// BGS_VAPID_PUBLIC_KEY) so tests can point them at a capture server;
// unset, delivery is a no-op.
// Setup editor drafts (item 3c, chunk 1): the in-memory mirror of the
// Worker's D1 setup_drafts — `${setupId}\n${username}` ->
// { draft, updatedAt }. Ordinary table creation never reads this
// map; play mode (chunk 3) is the one other reader, and it turns a
// draft into a clearly-marked disposable preview table.
const setupDrafts = new Map();

// Setup editor publishes (item 3c, chunk 3): the in-memory mirror of
// the Worker's D1 setup_overrides — setupId -> { setup, updatedAt,
// byUser }. Table creation by setupId resolves a row here when one
// exists, else the bundled setup file.
const setupOverrides = new Map();

const pushSubs = new Map();
const pushStore = {
  async listFor(username) {
    return [...pushSubs.values()].filter((s) => s.username === username);
  },
  async remove(endpoint) {
    pushSubs.delete(endpoint);
  },
};
const pushEnv = {
  VAPID_PRIVATE_KEY: process.env.BGS_VAPID_PRIVATE_KEY || null,
  VAPID_PUBLIC_KEY: process.env.BGS_VAPID_PUBLIC_KEY || null,
};
function notifyLocal(runtime, target, kind, actor) {
  if (!target) return;
  const payload = turnPassPayload({
    kind,
    setupName: runtime.state ? runtime.state.setupName : null,
    tableId: runtime.state ? runtime.state.tableId : null,
    username: target,
    actor,
  });
  deliverPush({ store: pushStore, env: pushEnv, username: target, payload }).catch(() => {});
}
function notifyLocalRejection(runtime, target, reason) {
  if (!target) return;
  const payload = rejectionPayload({
    setupName: runtime.state ? runtime.state.setupName : null,
    tableId: runtime.state ? runtime.state.tableId : null,
    username: target,
    reason,
  });
  deliverPush({ store: pushStore, env: pushEnv, username: target, payload }).catch(() => {});
}

async function authUserFor(req) {
  const token = bearerToken(req.headers);
  if (!token) return null;
  return tokenHashes.get(await hashToken(token)) || null;
}

function newTableId() {
  return 't-' + Math.random().toString(36).slice(2, 8);
}

async function loadBundledSetup(setupId) {
  if (!/^[a-z0-9-]+$/.test(setupId || '')) return null;
  try {
    const raw = await readFile(path.join(setupsDir, `${setupId}.json`), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// The RESOLVED BASE for a setup (mirrors the Worker's
// resolveBaseSetup): the published override when one exists, else
// the bundled setup. Returns { setup, published } or null when the
// setupId names no bundled setup.
async function resolveBaseSetup(setupId) {
  const bundled = await loadBundledSetup(setupId);
  if (!bundled) return null;
  const row = setupOverrides.get(setupId);
  if (row) {
    return { setup: row.setup, published: { byUser: row.byUser, updatedAt: row.updatedAt } };
  }
  return { setup: bundled, published: null };
}

// The full draft gate (mirrors the Worker's draftGateResponse): the
// same three checks the draft save runs — validateViewsSplit,
// validateSetup, then the presentation-only diff against the CURRENT
// resolved base. Returns { status, body } for a refusal, or null when
// the draft passes. Play mode and publish both run it, so a draft
// that couldn't save can't be played or published either.
function draftGate(base, draft, setupId) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return { status: 400, body: { error: 'provide a "draft" setup object' } };
  }
  if (draft.id !== setupId) {
    return { status: 400, body: { error: `the draft's "id" must be "${setupId}"` } };
  }
  const viewProblems = validateViewsSplit(draft);
  if (viewProblems.length) {
    return {
      status: 400,
      body: {
        error: `the draft's views/panes do not hold together: ${viewProblems.join('; ')}`,
        problems: viewProblems,
      },
    };
  }
  const errors = validateSetup(draft);
  if (errors.length) return { status: 400, body: { error: 'the draft is not a valid setup', errors } };
  const check = checkDraftDiff(base, draft);
  if (!check.ok) {
    const named = check.violations.map((v) => `${v.path} (${v.reason})`).join('; ');
    return {
      status: 400,
      body: { error: `the draft changes locked fields: ${named}`, violations: check.violations },
    };
  }
  return null;
}

// The bundled setup registry: every setups/<id>.json on disk, listed for
// the front end's picker. Configs are data files — a new one appears here
// with no code change.
async function listBundledSetups() {
  const { readdir } = await import('node:fs/promises');
  const files = (await readdir(setupsDir)).filter((f) => f.endsWith('.json')).sort();
  const setups = [];
  for (const f of files) {
    const s = await loadBundledSetup(f.slice(0, -'.json'.length));
    if (s) setups.push({ id: s.id, name: s.name, brief: s.brief || null });
  }
  return setups;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

async function serveStatic(req, res, url) {
  let rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const filePath = path.normalize(path.join(webDir, rel));
  if (!filePath.startsWith(webDir)) {
    res.writeHead(403);
    return res.end('forbidden');
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    // /engine.js is the shared engine, copied into web/ by the asset
    // build (worker/build-web-assets.mjs); on a fresh checkout that copy
    // may not exist yet — serve the source it is copied from. The same
    // holds for /setup-diff.js (shared/setup-diff.js, the editor's
    // locked-field guard).
    if (rel === 'engine.js' || rel === 'setup-diff.js') {
      try {
        const data = await readFile(path.join(appRoot, 'shared', rel));
        res.writeHead(200, { 'content-type': MIME['.js'] });
        return res.end(data);
      } catch {
        /* fall through to the 404 */
      }
    }
    res.writeHead(404);
    res.end('not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    const authUser = await authUserFor(req);
    if (bearerToken(req.headers) && !authUser) {
      return sendJson(res, 401, { error: 'unknown or revoked API token' });
    }

    // --- POST /api/tokens — issue a token for a username ---------------------
    // Returns the plaintext token ONCE; only its hash is stored.
    if (req.method === 'POST' && url.pathname === '/api/tokens') {
      const body = await readJsonBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return sendJson(res, 400, { error: 'provide a "username"' });
      const token = generateToken();
      const hash = await hashToken(token);
      const old = tokenByUser.get(username);
      if (old) tokenHashes.delete(old);
      tokenHashes.set(hash, username);
      tokenByUser.set(username, hash);
      return sendJson(res, 201, { username, token });
    }

    // --- Push subscriptions (Phase 2) — mirrors the Worker routes -----------
    if (req.method === 'GET' && url.pathname === '/api/push/vapid-public-key') {
      return sendJson(res, 200, { publicKey: pushEnv.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY });
    }
    if (req.method === 'POST' && url.pathname === '/api/push/subscribe') {
      const body = await readJsonBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const sub = body.subscription || {};
      const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint : '';
      const p256dh = sub.keys && typeof sub.keys.p256dh === 'string' ? sub.keys.p256dh : '';
      const auth = sub.keys && typeof sub.keys.auth === 'string' ? sub.keys.auth : '';
      if (!username || !endpoint || !p256dh || !auth) {
        return sendJson(res, 400, { error: 'provide a "username" and a push "subscription" (endpoint + keys)' });
      }
      pushSubs.set(endpoint, { endpoint, username, p256dh, auth, createdAt: Date.now() });
      return sendJson(res, 201, { username, endpoint });
    }
    if (req.method === 'DELETE' && url.pathname === '/api/push/subscribe') {
      const body = await readJsonBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
      if (!username || !endpoint) {
        return sendJson(res, 400, { error: 'provide a "username" and an "endpoint"' });
      }
      const row = pushSubs.get(endpoint);
      if (row && row.username === username) pushSubs.delete(endpoint);
      return sendJson(res, 200, { deleted: true });
    }

    // --- GET /api/tables — table directory (summaries, for the GM CLI) -------
    // Served from the stamps (refreshed after every mutation), exactly
    // like the Worker's D1-backed directory; the shape is unchanged.
    if (req.method === 'GET' && url.pathname === '/api/tables') {
      const pinned = pinActor(authUser, url.searchParams.get('as'));
      if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
      const list = [...tables.keys()].map((tableId) => {
        const s = stampFor(tableId);
        return {
          tableId,
          setupId: s.setupId,
          setupName: s.setupName,
          gmMode: s.gmMode,
          gmUsername: s.gmUsername,
          players: s.players,
          currentTurn: s.currentTurn,
          awaiting: s.awaiting,
          openEntry: s.openEntry,
          pendingCount: s.pendingCount,
          started: !!s.started,
          finished: !!s.finished,
          readyToStart: !!s.readyToStart,
          lastActivityAt: s.lastActivityAt,
        };
      });
      return sendJson(res, 200, { tables: list });
    }

    // --- GET /api/setups — the bundled setup registry (for the picker) -----
    if (req.method === 'GET' && url.pathname === '/api/setups') {
      return sendJson(res, 200, { setups: await listBundledSetups() });
    }

    // --- GET /api/setups/:id — the resolved base setup, in full -------------
    // The setup editor's base declaration: the published override when
    // one exists, else the bundled setup; `published` names the
    // override's publisher and time, or is null.
    const setupMatch = url.pathname.match(/^\/api\/setups\/([a-z0-9-]+)$/);
    if (req.method === 'GET' && setupMatch) {
      const resolved = await resolveBaseSetup(setupMatch[1]);
      if (!resolved) return sendJson(res, 404, { error: `no bundled setup "${setupMatch[1]}"` });
      return sendJson(res, 200, { setup: resolved.setup, published: resolved.published });
    }

    // --- Setup editor drafts (item 3c, chunk 1) — mirrors the Worker --------
    // One draft per (setup, username); ordinary table creation never
    // reads them. The save re-validates against the RESOLVED base
    // (published override when one exists, else bundled):
    // validateSetup + the presentation-only locked-field diff
    // (shared/setup-diff.js).
    const draftMatch = url.pathname.match(/^\/api\/setup-drafts\/([a-z0-9-]+)$/);
    if (draftMatch && (req.method === 'GET' || req.method === 'PUT' || req.method === 'DELETE')) {
      const setupId = draftMatch[1];
      const resolved = await resolveBaseSetup(setupId);
      if (!resolved) return sendJson(res, 404, { error: `no bundled setup "${setupId}"` });
      const base = resolved.setup;
      const keyOf = (username) => `${setupId}\n${username}`;

      if (req.method === 'GET') {
        const username = (url.searchParams.get('username') || '').trim();
        if (!username) return sendJson(res, 400, { error: 'provide a "username"' });
        const row = setupDrafts.get(keyOf(username));
        if (!row) return sendJson(res, 404, { error: `no saved draft of "${setupId}" for "${username}"` });
        return sendJson(res, 200, { setupId, username, draft: row.draft, updatedAt: row.updatedAt });
      }

      const body = await readJsonBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return sendJson(res, 400, { error: 'provide a "username"' });

      if (req.method === 'DELETE') {
        setupDrafts.delete(keyOf(username));
        return sendJson(res, 200, { deleted: true });
      }

      const draft = body.draft;
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
        return sendJson(res, 400, { error: 'provide a "draft" setup object' });
      }
      if (draft.id !== setupId) {
        return sendJson(res, 400, { error: `the draft's "id" must be "${setupId}"` });
      }
      const viewProblems = validateViewsSplit(draft);
      if (viewProblems.length) {
        return sendJson(res, 400, {
          error: `the draft's views/panes do not hold together: ${viewProblems.join('; ')}`,
          problems: viewProblems,
        });
      }
      const errors = validateSetup(draft);
      if (errors.length) return sendJson(res, 400, { error: 'the draft is not a valid setup', errors });
      const check = checkDraftDiff(base, draft);
      if (!check.ok) {
        const named = check.violations.map((v) => `${v.path} (${v.reason})`).join('; ');
        return sendJson(res, 400, {
          error: `the draft changes locked fields: ${named}`,
          violations: check.violations,
        });
      }
      const now = Date.now();
      setupDrafts.set(keyOf(username), { draft, updatedAt: now });
      return sendJson(res, 200, { ok: true, setupId, username, updatedAt: now });
    }

    // --- POST /api/setup-drafts/:id/play — play mode (item 3c, chunk 3) -----
    // Mirrors the Worker: a DISPOSABLE preview table from the caller's
    // SAVED draft, gated against the current resolved base first. The
    // table is config-marked preview and titled "Preview — <Setup
    // name>", GM off, the editor auto-seated at the first seat.
    // Otherwise an ordinary table (snapshot at creation, deletable).
    const playMatch = url.pathname.match(/^\/api\/setup-drafts\/([a-z0-9-]+)\/play$/);
    if (req.method === 'POST' && playMatch) {
      const setupId = playMatch[1];
      const resolved = await resolveBaseSetup(setupId);
      if (!resolved) return sendJson(res, 404, { error: `no bundled setup "${setupId}"` });
      const body = await readJsonBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return sendJson(res, 400, { error: 'provide a "username"' });
      const row = setupDrafts.get(`${setupId}\n${username}`);
      if (!row) {
        return sendJson(res, 404, {
          error: `no saved draft of "${setupId}" for "${username}" — save the draft before playing it`,
        });
      }
      const refusal = draftGate(resolved.setup, row.draft, setupId);
      if (refusal) return sendJson(res, refusal.status, refusal.body);
      const previewSetup = { ...row.draft, name: `Preview — ${row.draft.name}` };
      const tableId = newTableId();
      const runtime = createRuntime(previewSetup, tableId, { preview: true });
      tables.set(tableId, { setup: previewSetup, runtime });
      // Auto-seat the editor at the first seat.
      let seat = null;
      const first = Object.values(runtime.state.seats)[0];
      if (first) {
        const claim = appendAction(runtime, {
          type: 'seat_claimed',
          actor: username,
          payload: { seat: first.id, username },
        });
        if (claim.ok) seat = first.id;
      }
      refreshStamp(tableId);
      return sendJson(res, 201, { tableId, preview: true, seat });
    }

    // --- Setup overrides — publish / revert (item 3c, chunk 3) --------------
    // Mirrors the Worker: POST promotes the caller's SAVED draft to
    // the live setup (full gate against the CURRENT resolved base
    // first); DELETE removes the override — the bundled setup is live
    // again. Drafts and existing tables are untouched by both.
    const overrideMatch = url.pathname.match(/^\/api\/setup-overrides\/([a-z0-9-]+)$/);
    if (overrideMatch && (req.method === 'POST' || req.method === 'DELETE')) {
      const setupId = overrideMatch[1];
      if (!(await loadBundledSetup(setupId))) {
        return sendJson(res, 404, { error: `no bundled setup "${setupId}"` });
      }
      const body = await readJsonBody(req);
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      if (!username) return sendJson(res, 400, { error: 'provide a "username"' });

      if (req.method === 'DELETE') {
        const reverted = setupOverrides.delete(setupId);
        return sendJson(res, 200, { ok: true, setupId, reverted });
      }

      const row = setupDrafts.get(`${setupId}\n${username}`);
      if (!row) {
        return sendJson(res, 404, {
          error: `no saved draft of "${setupId}" for "${username}" — save a draft before publishing it`,
        });
      }
      const resolved = await resolveBaseSetup(setupId);
      const refusal = draftGate(resolved.setup, row.draft, setupId);
      if (refusal) return sendJson(res, refusal.status, refusal.body);
      const now = Date.now();
      setupOverrides.set(setupId, { setup: row.draft, updatedAt: now, byUser: username });
      return sendJson(res, 200, { ok: true, setupId, byUser: username, updatedAt: now });
    }

    // --- POST /api/tables — create a table from a setup ----------------------
    if (req.method === 'POST' && url.pathname === '/api/tables') {
      const body = await readJsonBody(req);
      // A setupId resolves the published override when one exists,
      // else the bundled setup; an explicit setup object is used as
      // given (validated just below).
      let setup = body.setup || null;
      if (!setup && body.setupId) {
        const resolved = await resolveBaseSetup(body.setupId);
        setup = resolved ? resolved.setup : null;
      }
      if (!setup) {
        return sendJson(res, 400, { error: 'provide "setupId" (bundled setup) or "setup"' });
      }
      const errors = validateSetup(setup);
      if (errors.length) return sendJson(res, 400, { error: 'invalid setup', errors });
      // Optional GM-run table: { gm: true, gmUsername, brief }.
      if (body.gm && !body.gmUsername) {
        return sendJson(res, 400, { error: 'a GM-run table needs a "gmUsername"' });
      }
      const config = body.gm
        ? // An explicit brief wins; otherwise a GM table starts from the
          // setup config's bundled default brief.
          { gm: true, gmUsername: body.gmUsername, brief: body.brief || setup.brief || null }
        : null;
      const tableId = newTableId();
      tables.set(tableId, { setup, runtime: createRuntime(setup, tableId, config) });
      refreshStamp(tableId);
      return sendJson(res, 201, { tableId });
    }

    const tableMatch = url.pathname.match(/^\/api\/tables\/([^/]+)(\/(events|ledger|sync|chat|start|end-turn|submit-turn|approve-turn|reject-turn|gm-context|gm-rule|gm-batch|undo|roll))?$/);
    if (tableMatch) {
      const [, tableId, , sub] = tableMatch;
      const table = tables.get(tableId);
      if (!table) return sendJson(res, 404, { error: `no such table "${tableId}"` });
      // --- DELETE /api/tables/:id — remove the table entirely ----------------
      // The Games page's tidy-up. Explicit DELETE only (never a GET).
      // The local server's whole record is this in-memory entry, so
      // dropping it removes the directory row and every read at once;
      // a table that does not exist already 404'd above.
      if (req.method === 'DELETE' && !sub) {
        // Release any held long-poll waiters first: they answer as a
        // timed-out hold would, and their next poll meets the 404.
        const heldSet = syncWaiters.get(tableId);
        if (heldSet) {
          for (const w of [...heldSet]) {
            clearTimeout(w.timer);
            w.resolve(false);
          }
          syncWaiters.delete(tableId);
        }
        tables.delete(tableId);
        stamps.delete(tableId);
        return sendJson(res, 200, { deleted: tableId });
      }
      const { runtime } = table;
      // Reads may name a reader (?as=<username>): on GM tables it decides
      // which pending entries that reader can see. Public state is the same
      // for everyone. A presented token pins the reader to its username.
      const pinnedRead = pinActor(authUser, url.searchParams.get('as'));
      if (!pinnedRead.ok) return sendJson(res, 403, { error: pinnedRead.error });
      const asUser = pinnedRead.username;

      // --- GET /api/tables/:id — current state (stored, never folded) -------
      if (req.method === 'GET' && !sub) {
        return sendJson(res, 200, summarize(runtime, asUser));
      }
      // --- GET /api/tables/:id/sync — the client's combined poll read -------
      // ?since=<eventCount>&pv=<pendingVersion>&user=<name>. The stamp
      // answers the no-change case (a submission moves only the pending
      // version, so both counters must match); anything else returns
      // the combined payload (see syncPayload above).
      // ?wait=<seconds> asks for TRUE long polling (the mirror of the
      // Worker's /sync-wait hold): with a matching version the
      // no-change answer is held until a mutation moves the table past
      // the held version (the reply is then the combined payload) or
      // the wait elapses (the reply is the same {changed:false}). The
      // wait is clamped to 1–25 seconds; absent or 0 is today's
      // behaviour exactly. A differing version answers at once, held
      // or not.
      if (req.method === 'GET' && sub === 'sync') {
        const pinnedSync = pinActor(authUser, url.searchParams.get('user') ?? url.searchParams.get('as'));
        if (!pinnedSync.ok) return sendJson(res, 403, { error: pinnedSync.error });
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
        const stamp = stampFor(tableId);
        if (
          stamp &&
          Number.isFinite(since) &&
          since >= 0 &&
          stamp.eventCount === since &&
          (pv === null || stamp.pendingVersion === pv)
        ) {
          if (wait > 0) {
            const changed = await new Promise((resolve) => {
              const w = { since, pv, resolve, timer: null };
              w.timer = setTimeout(() => {
                const set = syncWaiters.get(tableId);
                if (set) set.delete(w);
                resolve(false);
              }, wait * 1000);
              if (!syncWaiters.has(tableId)) syncWaiters.set(tableId, new Set());
              syncWaiters.get(tableId).add(w);
            });
            if (!changed) {
              return sendJson(res, 200, {
                changed: false,
                eventCount: stamp.eventCount,
                pendingVersion: stamp.pendingVersion,
              });
            }
            return sendJson(res, 200, syncPayload(runtime, since, pinnedSync.username));
          }
          return sendJson(res, 200, {
            changed: false,
            eventCount: stamp.eventCount,
            pendingVersion: stamp.pendingVersion,
          });
        }
        return sendJson(res, 200, syncPayload(runtime, since, pinnedSync.username));
      }
      // --- GET /api/tables/:id/ledger — per-turn entries (+ visible pending) -
      // ?since=<actionSeq> asks for the incremental read (changed entries
      // plus the final one); no since returns the full ledger, as always.
      if (req.method === 'GET' && sub === 'ledger') {
        const rawSince = url.searchParams.get('since');
        return sendJson(res, 200, {
          entries: redactEntries(runtime, ledgerEntriesSince(runtime, rawSince === null ? null : Number(rawSince)), asUser),
          pending: redactPending(runtime, visiblePending(runtime, asUser), asUser),
        });
      }
      // --- GET /api/tables/:id/events?since=N — flattened actions feed -------
      if (req.method === 'GET' && sub === 'events') {
        const since = Number(url.searchParams.get('since') ?? -1);
        const actions = allActions(runtime);
        return sendJson(res, 200, {
          events: actions.filter((a) => a.seq > since).map((a) => redactAction(runtime, a, asUser)),
          latest: actions.length - 1,
          pendingVersion: runtime.pendingVersion,
        });
      }
      // --- POST /api/tables/:id/events — append one generic movement ---------
      if (req.method === 'POST' && sub === 'events') {
        const body = await readJsonBody(req);
        if (!body.type) return sendJson(res, 400, { error: 'event "type" is required' });
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        body.actor = pinned.username;
        // Push (Phase 2): a game start — the GM's first
        // current_turn marker on a fresh GM table — pings the
        // player who moves first. Decided BEFORE the append, from
        // the turn marker and the ledger as they stand.
        const startTarget = gameStartPushTarget({
          gmMode: runtime.config.gm,
          gmUsername: runtime.config.gmUsername,
          type: body.type,
          payload: body.payload,
          turnBefore: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
          entries: runtime.entries,
        });
        // Push: a phase declaration (marker_set of `awaiting`)
        // pings every player it newly names — decided from the
        // marker as it stands BEFORE the append.
        const phaseTargets = phasePushTargets({
          gmMode: runtime.config.gm,
          gmUsername: runtime.config.gmUsername,
          type: body.type,
          payload: body.payload,
          awaitingBefore: runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null,
        });
        const result = appendAction(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        if (!result.duplicate) notifyLocal(runtime, startTarget, 'start', body.actor);
        if (!result.duplicate) {
          for (const t of phaseTargets) notifyLocal(runtime, t, 'phase', body.actor);
        }
        return sendJson(res, 200, {
          seq: result.seq,
          entrySeq: result.entrySeq,
          duplicate: !!result.duplicate,
          pending: !!result.pending,
          pendingId: result.pendingId || null,
        });
      }
      // --- POST /api/tables/:id/chat — post a chat message --------------------
      // Chat is its own operation, not an event: appendAction refuses
      // chat_posted on the events route (a message never folds into an
      // open turn, and a post is never refused by turn checks).
      // postChat appends a standalone closed entry; refreshStamp moves
      // the stamp's eventCount, which wakes every long poll.
      if (req.method === 'POST' && sub === 'chat') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const result = postChat(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        return sendJson(res, 200, {
          seq: result.seq,
          entrySeq: result.entrySeq,
          duplicate: !!result.duplicate,
        });
      }
      // --- POST /api/tables/:id/start — a seated player presses Start --------
      // The declared ready-to-start state (18 Dec 2026): pressStart
      // appends a standalone entry carrying the ready_to_start
      // marker; refreshStamp moves the stamp, which is what the GM
      // manager's startable need is computed from. A repeat press is
      // a no-op success (alreadyReady).
      if (req.method === 'POST' && sub === 'start') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const result = pressStart(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate && !result.alreadyReady) refreshStamp(tableId);
        return sendJson(res, 200, {
          seq: result.seq,
          entrySeq: result.entrySeq,
          duplicate: !!result.duplicate,
          alreadyReady: !!result.alreadyReady,
        });
      }
      // --- POST /api/tables/:id/submit-turn — a player's whole turn, at once -
      // The turn was drafted locally in the player's client; the batch is
      // folded onto the current public state and becomes a pending entry
      // only if every action applies (see engine submitTurnBatch).
      if (req.method === 'POST' && sub === 'submit-turn') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const result = submitTurnBatch(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        return sendJson(res, 200, { pendingId: result.pendingId, duplicate: !!result.duplicate });
      }
      // --- POST /api/tables/:id/end-turn — close the open ledger entry -------
      // (on a GM table, a non-GM player's end-turn submits their pending turn)
      if (req.method === 'POST' && sub === 'end-turn') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const result = endTurn(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        if (!result.duplicate && (result.closedEntrySeq != null || result.closedPendingId != null)) {
          notifyLocal(runtime, endTurnPushTarget({
            gmMode: runtime.config.gm,
            actor: body.actor,
            currentTurn: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
          }), 'turn', body.actor);
        }
        return sendJson(res, 200, {
          closedEntrySeq: result.closedEntrySeq,
          closedPendingId: result.closedPendingId || null,
          duplicate: !!result.duplicate,
        });
      }
      // --- POST /api/tables/:id/approve-turn — GM publishes a pending turn ---
      if (req.method === 'POST' && sub === 'approve-turn') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const turnBefore = runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null;
        const result = approveTurn(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        refreshStamp(tableId);
        notifyLocal(runtime, rulingPushTarget({
          before: turnBefore,
          after: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
          gmUsername: runtime.config.gmUsername,
        }), 'ruling', body.actor);
        return sendJson(res, 200, {
          approvedEntrySeq: result.approvedEntrySeq,
          approvedPendingId: result.approvedPendingId,
          duplicate: !!result.duplicate,
        });
      }
      // --- POST /api/tables/:id/reject-turn — GM sends a pending turn back ---
      if (req.method === 'POST' && sub === 'reject-turn') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const result = rejectTurn(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        refreshStamp(tableId);
        // Push: the rejected turn's owner is pinged with the
        // reason (the rejected entry carries both). A duplicate
        // retry pings nobody twice.
        if (!result.duplicate) {
          const rejected = (runtime.pending || []).find((p) => p.id === result.rejectedPendingId);
          if (rejected && rejected.actor) {
            notifyLocalRejection(runtime, rejected.actor, rejected.rejection ? rejected.rejection.text : null);
          }
        }
        return sendJson(res, 200, { rejectedPendingId: result.rejectedPendingId, duplicate: !!result.duplicate });
      }
      // --- GET /api/tables/:id/gm-context — the single-trip ruling read -----
      // State summary + the pending turn awaiting a ruling + the
      // eventCount a ruling plan must be based on (engine gmContext).
      if (req.method === 'GET' && sub === 'gm-context') {
        return sendJson(res, 200, gmContext(runtime, asUser));
      }
      // --- POST /api/tables/:id/gm-rule — the single-trip ruling write ------
      // One plan (verdict + bookkeeping movements + final say + end of
      // the GM turn), stale-guarded by baseEventCount and applied
      // atomically (engine gmRule).
      if (req.method === 'POST' && sub === 'gm-rule') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const turnBefore = runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null;
        const awaitingBefore = runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null;
        const result = gmRule(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        if (!result.duplicate) {
          notifyLocal(runtime, rulingPushTarget({
            before: turnBefore,
            after: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
            gmUsername: runtime.config.gmUsername,
          }), 'ruling', body.actor);
          // Push: a phase the plan's bookkeeping declares pings
          // every player it newly awaits (plan-level marker diff).
          const phaseTargets = newlyAwaitingPlayers({
            gmUsername: runtime.config.gmUsername,
            before: awaitingBefore,
            after: runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null,
          });
          for (const t of phaseTargets) notifyLocal(runtime, t, 'phase', body.actor);
          // Push: every REJECTED verdict pings its turn's owner
          // with the plan's reason for that turn.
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
              notifyLocalRejection(runtime, v.actor, reasonByPending.get(v.pendingId));
            }
          }
        }
        return sendJson(res, 200, {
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
      // --- POST /api/tables/:id/gm-batch — the GM initiative write ---------
      // One list of GM-initiative movements (a deal, a phase open, a
      // reset outside a ruling), stale-guarded by baseEventCount and
      // applied atomically (engine gmBatch).
      if (req.method === 'POST' && sub === 'gm-batch') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const turnBefore = runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null;
        const awaitingBefore = runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null;
        const result = gmBatch(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        if (!result.duplicate) {
          notifyLocal(runtime, rulingPushTarget({
            before: turnBefore,
            after: runtime.state.markers ? (runtime.state.markers.current_turn ?? null) : null,
            gmUsername: runtime.config.gmUsername,
          }), 'ruling', body.actor);
          const phaseTargets = newlyAwaitingPlayers({
            gmUsername: runtime.config.gmUsername,
            before: awaitingBefore,
            after: runtime.state.markers ? (runtime.state.markers.awaiting ?? null) : null,
          });
          for (const t of phaseTargets) notifyLocal(runtime, t, 'phase', body.actor);
        }
        return sendJson(res, 200, {
          actionCount: result.actionCount,
          closedEntrySeq: result.closedEntrySeq,
          eventCount: result.eventCount,
          duplicate: !!result.duplicate,
          state: result.state,
        });
      }
      // --- POST /api/tables/:id/undo — revert the most recent entry ----------
      if (req.method === 'POST' && sub === 'undo') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
        if (pinned.username) body.actor = pinned.username;
        const result = undoLastEntry(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        refreshStamp(tableId);
        return sendJson(res, 200, { revertedEntrySeq: result.revertedEntrySeq });
      }
      // --- POST /api/tables/:id/roll — roll the dice in a zone --------------
      // The RESULTS are generated by the engine with server-side
      // randomness; nothing in the body can influence a face. On an
      // open table (and for the GM) the outcome is recorded publicly
      // in a standalone ledger entry at once. A PLAYER's roll on a
      // GM-run table SEALS instead (rollIsSealed): the faces are
      // recorded on the runtime and returned to the roller only, and
      // the request names the dice in the cup per the player's local
      // draft (pieceIds).
      if (req.method === 'POST' && sub === 'roll') {
        const body = await readJsonBody(req);
        const pinned = pinActor(authUser, body.actor);
        if (!pinned.ok) return sendJson(res, 403, { error: pinned.error });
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
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        return sendJson(res, 200, {
          seq: result.seq != null ? result.seq : null,
          entrySeq: result.entrySeq != null ? result.entrySeq : null,
          sealed: !!result.sealed,
          rollId: result.rollId || null,
          rollsInto: result.rollsInto || null,
          rolls: result.rolls,
          duplicate: !!result.duplicate,
        });
      }
    }

    if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'no such route' });
    if (req.method === 'GET') return serveStatic(req, res, url);
    res.writeHead(405);
    res.end('method not allowed');
  } catch (err) {
    sendJson(res, 500, { error: String(err && err.message ? err.message : err) });
  }
});

server.listen(PORT, () => {
  console.log(`Board Game Sandbox (local) listening on http://localhost:${PORT}`);
});
