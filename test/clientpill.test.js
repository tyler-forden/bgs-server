// Board Game Sandbox — the turn pill's waiting state, for BOTH
// viewers of a GM table.
//
// Tyler (16 Dec 2026): after he submitted a turn, HIS pill read
// "Waiting for the GM" but Janelle's still said "Tyler to move" —
// the pill derived the wait from the viewing client's own pending
// list, and the opponent's list is empty by design (turn privacy).
// The wait is now derived from the SHARED bookkeeping every client
// receives: the public pending count plus the turn marker (which
// still names the submitter until the GM rules). This suite drives
// the real page as the OPPONENT (Janelle) while Tyler submits over
// the API: her pill must show the wait, and clear when the ruling
// lands. (The submitter's own derivation is pinned in
// test/render.test.js and test/clientshell.test.js.)
//
// Run:  node test/clientpill.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'pill test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const stateAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}?as=${encodeURIComponent(name)}`);
  await ev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
  await ev('Janelle', 'seat_claimed', { seat: 'O', username: 'Janelle' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  // The opponent's page.
  const h = await bootClient({ base, tableId, username: 'Janelle' });
  const $ = (sel) => h.document.querySelector(sel);
  await h.until(() => $('#turn-pill').textContent === '✕ Tyler to move',
    'the opponent\'s pill names the player to move');

  // Tyler submits a turn over the API.
  const sub = await apiRaw(base, 'POST', `/api/tables/${tableId}/submit-turn`, {
    actor: 'Tyler',
    actions: [{
      type: 'piece_spawned',
      payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } },
      key: 'pill-submit-1', at: Date.now(),
    }],
    idempotencyKey: 'pill-submit-1',
  });
  assert(!!sub.pendingId, 'Tyler\'s turn is submitted and pending');

  // The wire distinction the fix rests on: Janelle's pending LIST is
  // empty (turn privacy), but the shared count says a turn waits.
  const janelleState = await stateAs('Janelle');
  assert((janelleState.pending || []).length === 0,
    'the opponent\'s pending list stays empty — the wait cannot come from it');
  assert(janelleState.pendingCount === 1,
    'the shared summary carries pendingCount = 1 for every viewer');

  await h.until(() => $('#turn-pill').textContent === '✕ Tyler — waiting for the GM',
    'the opponent\'s pill shows Tyler waiting for the GM', 25000);
  assert($('#turn-pill').textContent === '✕ Tyler — waiting for the GM',
    'the opponent sees the waiting state while the ruling is awaited');

  // The GM approves and passes play to Janelle.
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, {
    actor: 'Muse', pendingId: sub.pendingId,
  });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Janelle' });
  const cleared = await stateAs('Janelle');
  assert(cleared.pendingCount === 0, 'after the ruling the shared count clears');

  await h.until(() => $('#turn-pill').textContent === '○ Janelle to move',
    'both pills clear back to the marker once the ruling lands', 25000);
  assert($('#turn-pill').textContent === '○ Janelle to move',
    'the opponent\'s pill falls back to "Janelle to move" after the ruling');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
