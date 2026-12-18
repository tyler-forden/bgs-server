// Board Game Sandbox — the tray's capability gate, from the outside.
//
// Same fixture shape as clienttray.test.js (a tray with rollBy
// "seated", a rotatable tile), but the page is booted as a SPECTATOR
// who holds no seat: the tray must offer them no roll button and a
// tray die must offer them no toolbar — the controls are per-actor
// capabilities, and the engine refuses the roll itself regardless
// (pinned at engine level in test/tray.test.js). The tile's own
// rotate/flip toolbar is NOT actor-gated — orientation is an ordinary
// movement, governed by the table's movement rules, not by rollBy.
//
// Run:  node test/clienttraygate.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const setup = {
  id: 'tray-gate-test',
  name: 'Tray gate test',
  seats: [{ id: 'P1', name: 'Player 1' }],
  events: [
    { type: 'component_added', payload: { component: { id: 'table-board', kind: 'board', label: 'Tray gate test table', width: 12, height: 9 } } },
    { type: 'component_added', payload: { component: { id: 'tray', kind: 'zone', label: 'Dice tray', tray: true, rollBy: 'seated', at: { x: 0, y: 0, w: 6, h: 3 } } } },
    { type: 'component_added', payload: { component: { id: 'field', kind: 'zone', label: 'Field', at: { x: 0, y: 3.5, w: 6, h: 3 } } } },
    {
      type: 'piece_spawned',
      payload: {
        pieceId: 'die-a',
        piece: { label: 'Route die', faces: ['One', 'Two'] },
        to: { component: 'tray' },
      },
    },
    {
      type: 'piece_spawned',
      payload: {
        pieceId: 'tile-1',
        piece: { label: 'Route tile', rotate: true, flip: true },
        to: { component: 'field' },
      },
    },
  ],
};

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', { setup });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Spectator' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const pieceElOf = (id) => h.findAll((n) => n.dataset && n.dataset.pieceId === id)[0] || null;

  await h.until(() => slotOf('tray'), 'the board renders for the spectator');

  assert(!h.findAll((n) => n.classList && n.classList.contains('tray-roll-btn')).length,
    'no tray roll button is drawn for a viewer the rollBy gate excludes');
  assert(!slotOf('tray').querySelector('.roll-dice-btn'),
    'and no header Roll button either — the tray is not theirs to roll');

  h.click(pieceElOf('die-a'));
  await h.settle(80);
  assert(!pieceElOf('die-a').querySelector('.piece-toolbar'),
    'tapping the tray die opens no toolbar for the gated viewer (no reroll offered)');
  // The die tap picked the die up (it has no toolbar, so it keeps the
  // ordinary pick-up tap) — tap it again to put it back before tapping
  // the tile, or the tile tap would read as a drop of the die.
  h.click(pieceElOf('die-a'));
  await h.settle(80);

  h.click(pieceElOf('tile-1'));
  await h.settle(80);
  const bar = pieceElOf('tile-1').querySelector('.piece-toolbar');
  assert(bar && bar.querySelectorAll('.piece-toolbar-btn').length === 3,
    'the tile toolbar (rotate/flip) is not rollBy-gated — it follows movement rules');

  h.restore();
} finally {
  child.kill();
}

console.log(failures === 0 ? '\nclienttraygate: PASS' : `\nclienttraygate: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
