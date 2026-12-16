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
  submitTurnBatch,
  endTurn,
  approveTurn,
  rejectTurn,
  gmContext,
  gmRule,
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

function refreshStamp(tableId) {
  const t = tables.get(tableId);
  if (!t) {
    stamps.delete(tableId);
    return;
  }
  stamps.set(tableId, stampFromSummary(summarize(t.runtime), t.runtime.pendingVersion));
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
    // may not exist yet — serve the source it is copied from.
    if (rel === 'engine.js') {
      try {
        const data = await readFile(path.join(appRoot, 'shared', 'engine.js'));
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
          lastActivityAt: s.lastActivityAt,
        };
      });
      return sendJson(res, 200, { tables: list });
    }

    // --- GET /api/setups — the bundled setup registry (for the picker) -----
    if (req.method === 'GET' && url.pathname === '/api/setups') {
      return sendJson(res, 200, { setups: await listBundledSetups() });
    }

    // --- POST /api/tables — create a table from a setup ----------------------
    if (req.method === 'POST' && url.pathname === '/api/tables') {
      const body = await readJsonBody(req);
      const setup = body.setup || (body.setupId ? await loadBundledSetup(body.setupId) : null);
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

    const tableMatch = url.pathname.match(/^\/api\/tables\/([^/]+)(\/(events|ledger|sync|end-turn|submit-turn|approve-turn|reject-turn|gm-context|gm-rule|undo|roll))?$/);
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
      if (req.method === 'GET' && sub === 'sync') {
        const pinnedSync = pinActor(authUser, url.searchParams.get('user') ?? url.searchParams.get('as'));
        if (!pinnedSync.ok) return sendJson(res, 403, { error: pinnedSync.error });
        const sinceRaw = url.searchParams.get('since');
        const since = sinceRaw === null ? NaN : Number(sinceRaw);
        const pvRaw = url.searchParams.get('pv');
        const pv = pvRaw === null ? null : Number(pvRaw);
        const stamp = stampFor(tableId);
        if (
          stamp &&
          Number.isFinite(since) &&
          since >= 0 &&
          stamp.eventCount === since &&
          (pv === null || stamp.pendingVersion === pv)
        ) {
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
        const result = appendAction(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
        return sendJson(res, 200, {
          seq: result.seq,
          entrySeq: result.entrySeq,
          duplicate: !!result.duplicate,
          pending: !!result.pending,
          pendingId: result.pendingId || null,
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
        const result = approveTurn(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        refreshStamp(tableId);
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
        const result = gmRule(runtime, body);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        if (!result.duplicate) refreshStamp(tableId);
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
