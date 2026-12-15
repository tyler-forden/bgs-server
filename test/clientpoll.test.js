// Board Game Sandbox — poll catch-up CLIENT regression test.
//
// Live incident, 15 Dec 2026 (table t-0287ee4d): while the table's
// writes were returning 500-but-applied (see the SQLITE_TOOBIG fix in
// worker/table-object.js), one player's page NEVER showed the final
// turn of the game — no playback, no visible update, stale board
// until a manual refresh — even though the server state was complete.
//
// The mechanism was in web/app.js's poll(): it committed the action
// watermark (lastSeq) BEFORE downloading the state and ledger. Any
// failed fetch in between — a 500, a connection dropped while the
// tab was backgrounded — left the watermark already past the very
// actions that never arrived: every later poll asked for events
// since the new watermark, found none, and early-returned forever,
// and the incremental ledger (keyed to the same watermark) could
// never re-deliver the skipped entries. The fix commits the
// watermarks only after the fetch lands; a failed poll then retries
// the same changes on the next cycle.
//
// This test drives the REAL page (test/clientharness.js) as a viewer
// on an open tic-tac-toe table, injects ONE 500 on a sync read at
// exactly the poll that carries the other player's move, and asserts
// the move still reaches the viewer's board on a later poll — no
// reload, no refresh. Since the sync build the poll is a SINGLE
// request, so the failure is all-or-nothing: no watermark moves, and
// the next cycle retries the same change whole.
//
// Run:  node test/clientpoll.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Alex', 'seat_claimed', { seat: 'X', username: 'Alex' });
  await ev('Sam', 'seat_claimed', { seat: 'O', username: 'Sam' });

  // Fault injection: the FIRST sync GET after arming fails with a
  // 500, exactly like the incident window's disrupted reads; every
  // other request passes through to the real server.
  let armed = false;
  let injected = 0;
  const fetchHook = (url) => {
    if (armed && url.includes('/sync')) {
      armed = false;
      injected++;
      return new Response(JSON.stringify({ error: 'injected failure' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    return null;
  };

  const h = await bootClient({ base, tableId, username: 'Sam', fetchHook });
  const pieceEls = () =>
    h.findAll((n) => n.classList && n.classList.contains('piece') && n.dataset && n.dataset.pieceId);
  await h.until(() => h.findAll((n) => n.classList && n.classList.contains('board')).length > 0,
    'the board renders for the viewer');
  await h.settle(500); // the first poll establishes the playback baseline
  assert(pieceEls().length === 0, 'no pieces on the board yet');

  // Alex plays a cross; the viewer's next poll detects the new
  // actions, and its SYNC read is the one that fails.
  armed = true;
  const spawn = await ev('Alex', 'piece_spawned', {
    fromSupply: 'x-supply', to: { component: 'board', cell: 0 },
  });
  assert(spawn.seq != null, 'Alex’s move landed on the server');

  // The move must still reach Sam's board on a subsequent poll cycle
  // (the poll cadence is 3s; two cycles is generous) — without any
  // reload of the page.
  let appeared = false;
  try {
    await h.until(() => pieceEls().length === 1, 'Alex’s piece reaches Sam’s board', 20000);
    appeared = true;
  } catch { appeared = false; }
  assert(injected === 1, 'the sync failure really was injected mid-poll');
  assert(appeared, 'the viewer recovered from the failed poll — the move arrived on a later poll, no refresh needed');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? 'PASS clientpoll' : `FAIL clientpoll (${failures})`);
process.exit(failures === 0 ? 0 : 1);
