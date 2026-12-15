// Board Game Sandbox — Worker entry point.
//
// Exposes exactly the same HTTP API as the local dev server
// (local/server.js):
//
//   GET  /api/setups                 bundled setup registry (id, name, brief)
//   POST /api/tables                 create a table from a setup
//   GET  /api/tables/:id             current state summary (stored state)
//   GET  /api/tables/:id/ledger      per-turn ledger entries
//   GET  /api/tables/:id/events      actions since ?since=N (polling)
//   POST /api/tables/:id/events      append a generic movement
//   POST /api/tables/:id/submit-turn a player's locally-drafted turn,
//                                    submitted as one batch → pending entry
//   POST /api/tables/:id/end-turn    close the open ledger entry (on a GM
//                                    table, submits a player's pending turn)
//   POST /api/tables/:id/approve-turn  GM publishes a pending turn
//   POST /api/tables/:id/reject-turn   GM sends a pending turn back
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
    if (request.method === 'GET' && url.pathname === '/api/tables') {
      const pinned = pinActor(authUser, url.searchParams.get('as'));
      if (!pinned.ok) return json(403, { error: pinned.error });
      if (!env.DB) return json(200, { tables: [] });
      const rows = await env.DB.prepare('SELECT id FROM tables ORDER BY created_at').all();
      const tables = [];
      for (const row of rows.results || []) {
        const stub = env.TABLE.getByName(row.id);
        const target = new URL('https://table/state');
        target.searchParams.set('table', row.id);
        if (pinned.username) target.searchParams.set('as', pinned.username);
        const res = await stub.fetch(target.toString(), { method: 'GET' });
        if (!res.ok) continue;
        const s = await res.json();
        tables.push({
          tableId: row.id,
          setupId: s.setupId,
          setupName: s.setupName,
          gmMode: s.gmMode,
          gmUsername: s.gmUsername,
          players: s.seats.filter((x) => x.username).map((x) => x.username),
          currentTurn: s.markers.current_turn ?? null,
          openEntry: s.ledger.openEntry,
          // The summary's viewer-independent count of turns awaiting
          // the GM — NOT s.pending.length: that list is filtered to
          // what THIS reader may see, so it read 0 for everyone but
          // the GM while a turn genuinely waited.
          pendingCount: s.pendingCount,
          lastActivityAt: s.lastActivityAt,
        });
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
        }
        return json(200, { deleted: tableId });
      }
    }

    const m = url.pathname.match(/^\/api\/tables\/([^/]+)(\/(events|ledger|end-turn|submit-turn|approve-turn|reject-turn|undo|roll))?$/);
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
