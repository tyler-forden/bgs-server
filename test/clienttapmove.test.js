// Board Game Sandbox — tap-tap moves for pieces WITH toolbar actions (client tests).
//
// These drive the real table page (web/app.js + web/render.js, loaded by
// test/clientharness.js) against a real local server, on the real
// Railroad Ink setup. They exist because of Tyler's live report of
// 18 Dec 2026: tap-tap move did nothing in Railroad Ink — tapping a
// route tile then tapping its destination cell left the tile where it
// stood; only drag-and-drop worked.
//
// Root cause: every Railroad Ink route tile declares rotate/flip, so
// its tap SELECTS it (opening its toolbar) instead of picking it up —
// and nothing else in the tap path ever moved a selected piece. The
// destination side was never broken: bare cell zones carry the same
// tap-drop click handler as every drop target.
//
// The fix (web/app.js addDropTarget): a tap landing on a drop
// target's own surface, with nothing in hand, moves the SELECTED
// piece there — position-less, exactly like a tap-drop. Selection
// stays a deliberate in-place state (a toolbar press re-orients the
// piece where it stands, and the piece is never silently "in hand"),
// and a tap landing on a PIECE never takes this path: tapping
// another piece selects THAT piece, so working one tile's toolbar
// and then tapping a second tile can never move the first by
// accident. A selected piece already standing in the tapped target
// is left alone — no re-drop into its own zone.
//
// Run:  node test/clienttapmove.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', { setupId: 'railroad-ink' });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });

  const state = () => apiRaw(base, 'GET', `/api/tables/${tableId}?as=Tyler`);
  const ledger = () => apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Tyler`);
  const s0 = await state();
  const specials = Object.values(s0.pieces)
    .filter((p) => p.location && p.location.component === 'p1-specials');
  assert(specials.length === 6, 'setup: six Special Route tiles stand in the P1 specials row');
  const [tileA, tileB] = specials;
  assert(tileA.rotate === true && tileA.flip === true,
    'setup: the special tiles declare rotate/flip (they are toolbar pieces)');

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.dataset && n.dataset.componentId === componentId)[0];
  const pieceIn = (componentId, pieceId) => {
    const slot = slotOf(componentId);
    if (!slot) return null;
    return slot.querySelectorAll('.piece').find((el) => el.dataset.pieceId === pieceId) || null;
  };
  const zoneOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelectorAll('.zone')[0] : null;
  };
  const bareZoneOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelectorAll('.zone').find((el) => el.classList.contains('zone-bare')) : null;
  };
  const locationOf = async (pieceId, component) => {
    for (let i = 0; i < 40; i++) {
      const s = await state();
      const p = s.pieces[pieceId];
      if (p && p.location && p.location.component === component) return p.location;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };
  await h.until(() => pieceIn('p1-specials', tileA.id), "Tyler's special tiles to render");

  // --- Tap 1 selects the tile and opens its toolbar (no pick-up) ---------
  h.click(pieceIn('p1-specials', tileA.id));
  await h.settle(80);
  const tapped = pieceIn('p1-specials', tileA.id);
  assert(tapped.classList.contains('selected') && !!tapped.querySelector('.piece-toolbar'),
    'tapping a toolbar tile selects it and opens its toolbar');
  assert(!tapped.classList.contains('picked-up'),
    'the tap does NOT pick the tile up — selection is an in-place state, not a held piece');

  // --- A tap on the tile's own zone surface is not a re-drop -------------
  const entriesBefore = (await ledger()).entries.length;
  h.click(zoneOf('p1-specials'));
  await h.settle(150);
  assert((await ledger()).entries.length === entriesBefore &&
    (await state()).pieces[tileA.id].location.component === 'p1-specials',
    'tapping the surface of the zone the selected tile already stands in records no movement');

  // --- Tapping the tile again deselects it -------------------------------
  h.click(pieceIn('p1-specials', tileA.id));
  await h.settle(80);
  assert(!pieceIn('p1-specials', tileA.id).classList.contains('selected'),
    'tapping the selected tile again deselects it (toolbar closes)');

  // --- Tap-tap into a bare cell ------------------------------------------
  h.click(pieceIn('p1-specials', tileA.id));
  await h.settle(80);
  h.click(bareZoneOf('p1-c3'));
  const cellLoc = await locationOf(tileA.id, 'p1-c3');
  assert(!!cellLoc, 'tap-tap moves the selected tile into the C3 cell');
  assert(cellLoc && !('x' in cellLoc) && !('y' in cellLoc),
    'the tap-drop lands position-less, like every tap-drop (no in-cell fractions)');

  // --- A destination tap landing on a PIECE selects it, never drops ------
  h.click(pieceIn('p1-specials', tileB.id));
  await h.settle(80);
  assert(pieceIn('p1-specials', tileB.id).classList.contains('selected'),
    'the second tile selects the same way');
  h.click(pieceIn('p1-c3', tileA.id)); // the tap lands on the placed tile, not the cell surface
  await h.settle(150);
  assert((await state()).pieces[tileB.id].location.component === 'p1-specials',
    'tapping a tile inside the destination cell does NOT drop the selected tile there');
  assert(pieceIn('p1-c3', tileA.id).classList.contains('selected'),
    'the tapped tile becomes the selected one instead');

  h.restore();
} finally {
  child.kill();
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS');
process.exit(failures ? 1 : 0);
