// Board Game Sandbox — the dice tray, the piece toolbar and custom
// dice faces, driven through the REAL table page (clientharness).
//
// Tyler's designs of 17 Dec 2026: a tray component holding the game's
// dice on the canvas, with a roll button ON the tray; tapping a piece
// floats an icon-only toolbar above it (rotate ⟲ ⟳, flip ⇋, a tray
// die's reroll ↻); custom dice show drawn faces, not numbers.
//
// The fixture is a purpose-built open table: a tray zone (rollBy
// "seated") holding two custom dice whose faces carry drawn art (one
// face duplicated — the weighting), and a route tile declaring
// rotate + flip with a second asset for its flipped side.
//
// Run:  node test/clienttray.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const ART_A = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8" fill="red"/></svg>';
const ART_B = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8" fill="blue"/></svg>';
const TILE = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8" fill="green"/></svg>';
const TILE_BACK = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8" fill="purple"/></svg>';

const setup = {
  id: 'tray-test',
  name: 'Tray test',
  seats: [{ id: 'P1', name: 'Player 1' }],
  events: [
    { type: 'component_added', payload: { component: { id: 'table-board', kind: 'board', label: 'Tray test table', width: 12, height: 9 } } },
    { type: 'component_added', payload: { component: { id: 'tray', kind: 'zone', label: 'Dice tray', tray: true, rollBy: 'seated', at: { x: 0, y: 0, w: 6, h: 3 } } } },
    { type: 'component_added', payload: { component: { id: 'field', kind: 'zone', label: 'Field', at: { x: 0, y: 3.5, w: 6, h: 3 } } } },
    {
      type: 'piece_spawned',
      payload: {
        pieceId: 'die-a',
        piece: {
          label: 'Route die', face: 1,
          faces: [
            { label: 'Alpha', image: ART_A },
            { label: 'Beta', image: ART_B },
            { label: 'Alpha', image: ART_A },
          ],
        },
        to: { component: 'tray' },
      },
    },
    {
      type: 'piece_spawned',
      payload: {
        pieceId: 'die-b',
        piece: { label: 'Route die', faces: ['One', 'Two'] },
        to: { component: 'tray' },
      },
    },
    {
      type: 'piece_spawned',
      payload: {
        pieceId: 'tile-1',
        piece: { label: 'Route tile', image: TILE, rotate: true, flip: true, flipImage: TILE_BACK },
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
  const stateAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}?as=${name}`);
  const ledgerAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=${name}`);
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const pieceElOf = (id) => h.findAll((n) => n.dataset && n.dataset.pieceId === id)[0] || null;
  const trayBtn = () => h.findAll((n) => n.classList && n.classList.contains('tray-roll-btn'))[0] || null;
  const toolbarOf = (id) => {
    const el = pieceElOf(id);
    return el ? el.querySelector('.piece-toolbar') : null;
  };
  const toolbarBtn = (id, action) => {
    const bar = toolbarOf(id);
    return bar ? bar.querySelectorAll('.piece-toolbar-btn').find((b) => b.dataset.action === action) || null : null;
  };

  await h.until(() => slotOf('tray'), 'the board renders');

  // --- The tray and its button ------------------------------------------
  const trayZone = slotOf('tray').querySelector('.zone');
  assert(trayZone && trayZone.classList.contains('tray'), 'the tray zone renders as a tray');
  assert(trayBtn() && trayBtn().textContent === '↻', 'the tray carries its own roll button (↻) on the tray');
  assert(!slotOf('tray').querySelector('.roll-dice-btn'),
    'a tray shows no header Roll button — its button lives on the tray');

  // --- Custom dice faces render as art ----------------------------------
  const dieA = pieceElOf('die-a');
  const faceImg = dieA ? dieA.querySelector('.piece-img') : null;
  assert(faceImg && faceImg.src === ART_B,
    'the custom die renders its current face ART (face 1 = Beta), not a number');
  const dieB = pieceElOf('die-b');
  assert(dieB && dieB.textContent.includes('One'), 'a text-faced die still renders its face label');

  // --- Tray button rolls every die --------------------------------------
  const rollsBefore = h.rollRequests();
  h.click(trayBtn());
  await h.until(async () => (await ledgerAs('Tyler')).entries
    .some((e) => (e.actions || []).some((a) => a.type === 'dice_rolled' && a.payload && a.payload.rolls && a.payload.rolls.length === 2)),
    'the tray roll is recorded with both dice');
  assert(h.rollRequests() > rollsBefore, 'the tray button went through the server roll operation');

  // --- The tile's toolbar: rotate and flip -------------------------------
  h.click(pieceElOf('tile-1'));
  await h.settle(60);
  const bar = toolbarOf('tile-1');
  assert(bar, 'tapping the tile opens its toolbar');
  const icons = bar ? bar.querySelectorAll('.piece-toolbar-btn').map((b) => b.textContent) : [];
  assert(JSON.stringify(icons) === JSON.stringify(['⟲', '⟳', '⇋']),
    `the toolbar is icon-only: rotate left, rotate right, flip (got ${icons.join(' ')})`);
  assert(pieceElOf('tile-1').classList.contains('selected'), 'the tapped tile reads as selected');

  h.click(toolbarBtn('tile-1', 'rotate-right'));
  await h.until(async () => (await stateAs('Tyler')).pieces['tile-1'].facing === 1,
    'rotate-right lands in state');
  await h.until(() => {
    const el = pieceElOf('tile-1');
    const wrap = el && el.querySelector('.piece-orient');
    return wrap && wrap.style.transform.includes('rotate(90deg)');
  }, 'the tile renders turned 90 degrees');

  h.click(toolbarBtn('tile-1', 'flip'));
  await h.until(async () => (await stateAs('Tyler')).pieces['tile-1'].flipped === true,
    'flip lands in state');
  await h.until(() => {
    const el = pieceElOf('tile-1');
    const img = el && el.querySelector('.piece-img');
    return img && img.src === TILE_BACK;
  }, 'the flipped tile renders its declared flipped-side asset');
  const ledger = await ledgerAs('Tyler');
  const oriented = ledger.entries.flatMap((e) => e.actions || []).filter((a) => a.type === 'piece_oriented');
  assert(oriented.length === 2, 'both toolbar presses are ledger movements (piece_oriented)');

  // --- A tray die's toolbar: reroll just that die ------------------------
  h.click(pieceElOf('die-a'));
  await h.settle(60);
  const dieBar = toolbarOf('die-a');
  assert(dieBar, 'tapping a tray die opens its toolbar');
  const dieBtns = dieBar ? dieBar.querySelectorAll('.piece-toolbar-btn') : [];
  assert(dieBtns.length === 1 && dieBtns[0].dataset.action === 'reroll' && dieBtns[0].textContent === '↻',
    'the die toolbar offers exactly its reroll (↻)');
  const entriesBefore = (await ledgerAs('Tyler')).entries.length;
  h.click(dieBtns[0]);
  await h.until(async () => {
    const l = await ledgerAs('Tyler');
    return l.entries.length > entriesBefore &&
      l.entries.some((e) => (e.actions || []).some((a) =>
        a.type === 'dice_rolled' && a.payload && a.payload.rolls && a.payload.rolls.length === 1 && a.payload.rolls[0].pieceId === 'die-a'));
  }, 'the reroll is recorded for that one die only');

  // --- Tap-tap moves a toolbar piece too (18 Dec 2026) --------------------
  // The tile's tap only ever SELECTED it (toolbar) — nothing in the
  // tap path moved a selected piece, so tap-tap silently did nothing
  // for any rotate/flip piece (Tyler's Railroad Ink report). A tap on
  // a drop target's own surface now moves the SELECTED piece there:
  // tap the tile, tap the tray zone's surface, it moves. (Selection,
  // not pick-up: the piece is never silently in hand, so the die
  // toolbar flow above — select tile, use toolbar, tap the die — is
  // untouched.)
  h.click(pieceElOf('tile-1'));
  await h.settle(60);
  assert(pieceElOf('tile-1').classList.contains('selected') &&
    !pieceElOf('tile-1').classList.contains('picked-up'),
    'tapping the tile selects it without picking it up');
  h.click(slotOf('tray').querySelector('.zone'));
  await h.until(async () => (await stateAs('Tyler')).pieces['tile-1'].location.component === 'tray',
    'tap-tap lands in state');
  assert((await stateAs('Tyler')).pieces['tile-1'].location.component === 'tray',
    'tap-tap moves the selected toolbar tile into the tapped zone');

  h.restore();
} finally {
  child.kill();
}

console.log(failures === 0 ? '\nclienttray: PASS' : `\nclienttray: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
