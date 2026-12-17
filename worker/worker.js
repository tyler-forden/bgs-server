// Board Game Sandbox — Worker entry point.
//
// Exposes exactly the same HTTP API as the local dev server
// (local/server.js):
//
//   GET  /api/setups                 bundled setup registry (id, name, brief)
//   POST /api/tables                 create a table from a setup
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
import { stampFromSummary } from '../shared/engine.js';
import ticTacToe from '../setups/tic-tac-toe.json';
import splendor from '../setups/splendor.json';
import ninetyNine from '../setups/ninety-nine.json';
import ninetyNineDummy from '../setups/ninety-nine-dummy.json';
import yahtzee from '../setups/yahtzee.json';

export { TableObject };

// Bundled setup registry: game configs are DATA files (setups/*.json) —
// setup script + seats + a default brief. Adding a bundled game is adding
// a file and a line here; no engine code changes. The registry is listed
// via GET /api/setups so the front end's picker is data-driven too. (The
// D1 `setups` table remains the per-table directory copy it always was.)
const SETUPS = { 'tic-tac-toe': ticTacToe, splendor, 'ninety-nine': ninetyNine, 'ninety-nine-dummy': ninetyNineDummy, yahtzee };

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
    'INSERT INTO table_stamps (table_id, setup_id, setup_name, gm_mode, gm_username, players, player_count, current_turn, awaiting, open_entry, pending_count, pending_version, event_count, last_activity_at, updated_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(table_id) DO UPDATE SET setup_id = excluded.setup_id, setup_name = excluded.setup_name, ' +
      'gm_mode = excluded.gm_mode, gm_username = excluded.gm_username, players = excluded.players, ' +
      'player_count = excluded.player_count, current_turn = excluded.current_turn, awaiting = excluded.awaiting, open_entry = excluded.open_entry, ' +
      'pending_count = excluded.pending_count, pending_version = excluded.pending_version, event_count = excluded.event_count, ' +
      'last_activity_at = excluded.last_activity_at, updated_at = excluded.updated_at'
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
      Date.now()
    )
    .run();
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
      const setup = body.setup || SETUPS[body.setupId];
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

    const m = url.pathname.match(/^\/api\/tables\/([^/]+)(\/(events|ledger|chat|end-turn|submit-turn|approve-turn|reject-turn|gm-context|gm-rule|undo|roll))?$/);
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
