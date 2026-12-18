// Board Game Sandbox — the canvas-evolution shell on a table with NO
// board canvas (tic-tac-toe: a grid and two supplies, nothing placed).
//
// The other half of the shell's contract (test/clientshell.test.js
// pins the canvas half): with no viewport to float on, the turn
// actions stay in the sheet's Table view — the floating cluster
// never appears — and the legend strip renders in the board column's
// flow, naming each seat's player and their declared symbol (the
// supplies declare their seats, and their pieces are the ✕ and ○
// glyphs — the strip exists to say who plays which mark).
//
// Run:  node test/clientshell-ttt.test.js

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
  await ev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
  await ev('Janelle', 'seat_claimed', { seat: 'O', username: 'Janelle' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const $ = (sel) => h.document.querySelector(sel);

  await h.until(
    () => h.findAll((n) => n.classList && n.classList.contains('cell')).length === 9,
    'the tic-tac-toe grid renders'
  );

  // --- Legend in the flow ---------------------------------------------------
  const legend = $('#canvas-legend');
  assert(legend.hidden === false, 'the legend strip shows — the seats declare symbols');
  assert(legend.textContent.includes('✕ Tyler') && legend.textContent.includes('○ Janelle'),
    'the legend names each player with the mark they play');
  assert(!legend.classList.contains('on-canvas'),
    'with no board viewport the legend stays in the column flow, not overlaid');

  // --- No canvas: the actions keep their sheet home --------------------------
  const cluster = h.findAll((n) => n.classList && n.classList.contains('board-actions'))[0] || null;
  assert(!!cluster && cluster.hidden === true,
    'the action bar sits in its shell home but stays hidden on a board-less table');
  assert($('#end-turn').hidden === false,
    'the sheet\'s End turn stays visible — it is the actions\' home here');
  assert($('#turn-pill').hidden === true,
    'no turn marker set yet, so no turn pill');

  // The GM-less table takes a marker: the pill follows it.
  await ev('Tyler', 'marker_set', { key: 'current_turn', value: 'Tyler' });
  await h.until(() => $('#turn-pill').textContent === '✕ Tyler to move',
    'the pill follows the turn marker, symbol first');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
