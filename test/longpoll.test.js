// Board Game Sandbox — TRUE long polling on the sync read
// (test/longpoll.test.js; Node stdlib only, same harness shape as
// test/e2e.js).
//
// GET /api/tables/:id/sync gains ?wait=<seconds> (16 Dec 2026, Tyler:
// "make the long poll change so its instant"): with a version that
// already differs, the answer is the ordinary immediate delta; with a
// MATCHING version, the no-change answer is held — by the table's
// Durable Object on the Worker (worker/table-object.js /sync-wait,
// settled from persist()), by the in-memory waiter set on the local
// server — until the table next changes (the reply is then the
// ordinary changed-sync payload for that reader) or the wait elapses
// (the reply is the same {changed:false}). The wait clamps to 1–25s;
// absent or 0 is the old behaviour byte for byte.
//
//   node test/longpoll.test.js
//
// By default it boots the local Node server on a scratch port. Set
// BGS_BASE_URL to run the identical assertions against an
// already-running server instead — e.g. the Cloudflare shape under
// `wrangler dev`:
//
//   wrangler dev --port 18799
//   BGS_BASE_URL=http://127.0.0.1:18799 node test/longpoll.test.js
//
// The clamp check is deliberately slow: proving a wait=60 hold ends at
// ~25s takes ~25s. The whole file runs in about half a minute.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18977 + Math.floor(Math.random() * 200);
const EXTERNAL_BASE = process.env.BGS_BASE_URL || null;
const BASE = EXTERNAL_BASE || `http://127.0.0.1:${PORT}`;

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log(`  ok — ${msg}`);
  } else {
    failures++;
    console.log(`  FAIL — ${msg}`);
  }
}

async function req(method, pathName, body, headers = {}) {
  const res = await fetch(BASE + pathName, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// A sync read with a wall-clock measurement — the timing IS the test.
async function timedSync(pathName) {
  const t0 = Date.now();
  const r = await req('GET', pathName);
  return { ...r, elapsed: Date.now() - t0 };
}

const send = (tableId, type, actor, payload = {}, key) =>
  req('POST', `/api/tables/${tableId}/events`, {
    type,
    actor,
    payload,
    idempotencyKey: key || `lp-${Math.random().toString(36).slice(2)}`,
  });

const submitTurn = (tableId, actor, actions, key) =>
  req('POST', `/api/tables/${tableId}/submit-turn`, {
    actor,
    actions,
    idempotencyKey: key || `lp-sub-${Math.random().toString(36).slice(2)}`,
  });

const getState = async (t, as) =>
  (await req('GET', `/api/tables/${t}${as ? `?as=${encodeURIComponent(as)}` : ''}`)).data;

const syncPath = (t, since, pv, user, wait) =>
  `/api/tables/${t}/sync?since=${since}` +
  (pv != null ? `&pv=${pv}` : '') +
  (user ? `&user=${encodeURIComponent(user)}` : '') +
  (wait != null ? `&wait=${wait}` : '');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(BASE + '/');
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(100);
  }
  throw new Error('server did not start');
}

const server = EXTERNAL_BASE
  ? null
  : spawn('node', [path.join(appRoot, 'local/server.js')], {
      env: { ...process.env, PORT: String(PORT) },
      stdio: 'pipe',
    });

try {
  await waitForServer();
  console.log(
    EXTERNAL_BASE
      ? `testing long polling against ${EXTERNAL_BASE}…`
      : 'server up — testing long polling…'
  );

  // --- fixture: an open tic-tac-toe table -----------------------------------
  const created = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  assert(created.status === 201 && created.data.tableId, 'long-poll fixture: table created');
  const t = created.data.tableId;
  const st0 = await getState(t);
  const ec0 = st0.eventCount;
  const pv0 = (await req('GET', syncPath(t, -1))).data.pendingVersion;

  // --- wait absent: today's behaviour, byte for byte -------------------------
  {
    const r = await timedSync(syncPath(t, ec0, pv0));
    assert(r.status === 200 && r.data.changed === false && !('state' in r.data),
      'no wait: a matching version answers changed:false at once, no state in the reply');
    assert(r.elapsed < 1500, `no wait: the answer is immediate (${r.elapsed}ms)`);
    assert(r.data.eventCount === ec0 && r.data.pendingVersion === pv0,
      'no wait: the reply carries the held version');
  }

  // --- wait with an already-changed stamp: immediate delta -------------------
  {
    const r = await timedSync(syncPath(t, -1, null, null, 5));
    assert(r.status === 200 && r.data.changed === true && r.data.state && r.data.fullLedger === true,
      'wait + no version: the ordinary full payload returns, not a hold');
    assert(r.elapsed < 2000, `wait + no version: immediate (${r.elapsed}ms, not ~5s)`);
    const d = await timedSync(syncPath(t, ec0 - 1, null, null, 5));
    assert(d.status === 200 && d.data.changed === true && d.data.state && d.data.fullLedger === false,
      'wait + stale version: the ordinary delta returns, not a hold');
    assert(d.elapsed < 2000, `wait + stale version: immediate (${d.elapsed}ms, not ~5s)`);
  }

  // --- wait that times out ----------------------------------------------------
  {
    const r = await timedSync(syncPath(t, ec0, pv0, null, 2));
    assert(r.status === 200 && r.data.changed === false && !('state' in r.data),
      'wait, no change: the hold ends as changed:false with no state');
    assert(r.elapsed >= 1800 && r.elapsed < 6000,
      `wait, no change: the reply waited ~2s (${r.elapsed}ms)`);
    assert(r.data.eventCount === ec0 && r.data.pendingVersion === pv0,
      'wait, no change: the reply carries the (unchanged) current version');
  }

  // --- wait woken by a movement ------------------------------------------------
  {
    const held = timedSync(syncPath(t, ec0, pv0, null, 25));
    await sleep(400);
    await send(t, 'annotation', 'lp-alex', { text: 'long-poll wake' });
    const r = await held;
    assert(r.status === 200 && r.data.changed === true && r.data.state,
      'wait + movement: the hold ends with the changed payload');
    assert(r.elapsed < 5000, `wait + movement: the wake is prompt (${r.elapsed}ms, not ~25s)`);
    assert(r.data.state.eventCount === ec0 + 1 && r.data.events.some((a) => a.type === 'annotation'),
      'wait + movement: the payload is the delta for the held version');
  }
  const ec1 = ec0 + 1;
  const pv1 = (await req('GET', syncPath(t, -1))).data.pendingVersion;

  // --- a second request is served while a hold is outstanding -----------------
  {
    const held = timedSync(syncPath(t, ec1, pv1, null, 25));
    await sleep(400);
    const t0 = Date.now();
    const st = await getState(t);
    const stateElapsed = Date.now() - t0;
    assert(st.eventCount === ec1 && stateElapsed < 2000,
      `during a hold, a state read is served promptly (${stateElapsed}ms) — the hold does not block the table`);
    await send(t, 'annotation', 'lp-alex', { text: 'release the hold' });
    const r = await held;
    assert(r.data.changed === true && r.elapsed < 5000,
      'the outstanding hold still ends on the next change');
  }
  const ec2 = ec1 + 1;
  const pv2 = (await req('GET', syncPath(t, -1))).data.pendingVersion;

  // --- wait woken by a submission on a GM table (the GM-agent case) -------------
  {
    const createdGm = await req('POST', '/api/tables', {
      setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'long-poll fixture',
    });
    assert(createdGm.status === 201 && createdGm.data.tableId, 'long-poll fixture: GM table created');
    const tg = createdGm.data.tableId;
    await send(tg, 'seat_claimed', 'lp-henry', { seat: 'X', username: 'lp-henry' });
    await send(tg, 'seat_claimed', 'lp-ivan', { seat: 'O', username: 'lp-ivan' });
    await send(tg, 'marker_set', 'Muse', { key: 'current_turn', value: 'lp-henry' });
    await req('POST', `/api/tables/${tg}/end-turn`, { actor: 'Muse' });
    const full = (await req('GET', syncPath(tg, -1, null, 'Muse'))).data;
    const gmEc = full.state.eventCount;
    const gmPv = full.pendingVersion;

    const held = timedSync(syncPath(tg, gmEc, gmPv, 'Muse', 25));
    await sleep(400);
    const sub = await submitTurn(tg, 'lp-henry', [
      { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } },
    ]);
    assert(sub.status === 200 && sub.data.pendingId, 'GM fixture: the turn is submitted during the hold');
    const r = await held;
    assert(r.status === 200 && r.data.changed === true,
      'wait + submission: the GM hold ends with changed:true');
    assert(r.elapsed < 5000, `wait + submission: the wake is prompt (${r.elapsed}ms)`);
    assert(r.data.pending.some((p) => p.id === sub.data.pendingId),
      'wait + submission: the woken payload carries the waiting turn for the GM');
    assert(r.data.pendingVersion !== gmPv, 'wait + submission: the pending version moved');
  }

  // --- wait clamped above 25 (slow on purpose: proves the ~25s ceiling) --------
  {
    const r = await timedSync(syncPath(t, ec2, pv2, null, 60));
    assert(r.status === 200 && r.data.changed === false,
      'wait=60, no change: the hold still ends as changed:false');
    assert(r.elapsed >= 23000 && r.elapsed < 29000,
      `wait=60: the hold was clamped to ~25s (${r.elapsed}ms), not 60s and not instant`);
  }

  console.log(failures === 0 ? 'PASS — long polling' : `FAIL — ${failures} long-poll assertion(s) failed`);
} finally {
  if (server) server.kill();
}

process.exit(failures === 0 ? 0 : 1);
