// Board Game Sandbox — drops onto BARE zones snap into the cell (client tests).
//
// These drive the real table page (web/app.js + web/render.js, loaded by
// test/clientharness.js) against a real local server. They exist because
// of Tyler's live Railroad Ink playtest report of 17 Dec 2026: dragging a
// tile onto a grid cell left it rendered straddling the cell boundaries —
// it stayed where the pointer let go instead of locking into the cell.
//
// Root cause: the live client's zoneDrop converted EVERY real drag-drop
// into an in-zone fractional position (the pointer's spot inside the
// zone element), and the renderer honours a stored position exactly —
// dealt cards and nobles are spread that way on purpose. But a bare
// zone is a single cell of a printed grid: a within-cell fraction is
// meaningless there, and the cell-sized tile rendered offset by it.
// Tap-drops were already position-less, and the gallery's own env never
// attached fractions — only the live client's drag path did.
//
// The fix (web/app.js zoneDrop): a drop onto a zone declaring
// `bare: true` lands position-less, like a tap-drop, so the piece flows
// into the zone's grid and a square tile fills the cell exactly. Every
// other zone keeps fractional free positioning — pinned by the control
// drop onto the (non-bare) hand zone below.
//
// The zoom angle: the harness shim gives every element the same fixed
// rect, so the test overrides the cell element's getBoundingClientRect
// with a zoomed-in rect (a ~2.6x cell at a pan offset) and drops at a
// pointer spot well inside it — the fractions a pre-fix client would
// record are exactly the pointer's within-rect fractions at ANY zoom,
// because the math is rect-relative. The pin is that none are recorded.
//
// Run:  node test/clientbarezone.test.js

import { bootServer, bootClient, apiRaw, dispatch } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  // --- An open Railroad Ink table; Tyler holds P1 ----------------------------
  const created = await apiRaw(base, 'POST', '/api/tables', { setupId: 'railroad-ink' });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });

  const state = () => apiRaw(base, 'GET', `/api/tables/${tableId}?as=Tyler`);
  const s0 = await state();
  const specials = Object.values(s0.pieces)
    .filter((p) => p.location && p.location.component === 'p1-specials');
  assert(specials.length === 6, 'setup: six Special Route tiles stand in the P1 specials row');
  const [tileA, tileB] = specials;

  // --- Boot Tyler's real page --------------------------------------------------
  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const hasClass = (cls) => (n) => n && n.classList && n.classList.contains(cls);
  const slotOf = (componentId) =>
    h.findAll((n) => n.dataset && n.dataset.componentId === componentId)[0];
  const pieceIn = (componentId, pieceId) => {
    const slot = slotOf(componentId);
    if (!slot) return null;
    return slot.querySelectorAll('.piece').find((el) => el.dataset.pieceId === pieceId) || null;
  };
  await h.until(
    () => pieceIn('p1-specials', tileA.id),
    "Tyler's special tiles to render",
  );

  const dropOn = (zoneEl, pieceId, clientX, clientY) => {
    dispatch(zoneEl, {
      type: 'drop',
      clientX,
      clientY,
      dataTransfer: {
        getData: () => JSON.stringify({ kind: 'piece', pieceId }),
        setData() {},
        effectAllowed: 'move',
      },
    });
  };
  const locationOf = async (pieceId, component) => {
    for (let i = 0; i < 40; i++) {
      const s = await state();
      const p = s.pieces[pieceId];
      if (p && p.location && p.location.component === component) return p.location;
      await new Promise((r) => setTimeout(r, 250));
    }
    return null;
  };

  // --- The bare cell: a drag-drop at an off-centre spot, at zoom ---------------
  const cellSlot = slotOf('p1-c3');
  assert(!!cellSlot, 'the C3 cell slot renders on the board');
  const cellZone = cellSlot.querySelectorAll('.zone').find((el) => el.classList.contains('zone-bare'));
  assert(!!cellZone, 'the C3 cell renders as a bare zone');
  // A zoomed (~2.6x), panned cell rect: the pointer lands 80% across and
  // 15% down it — the fractions the old client would have stored.
  cellZone.getBoundingClientRect = () => ({
    left: 200, top: 100, right: 460, bottom: 360, width: 260, height: 260, x: 200, y: 100,
  });
  dropOn(cellZone, tileA.id, 200 + 0.8 * 260, 100 + 0.15 * 260);
  const cellLoc = await locationOf(tileA.id, 'p1-c3');
  assert(!!cellLoc, 'the dropped tile lands in the C3 cell zone');
  assert(cellLoc && !('x' in cellLoc) && !('y' in cellLoc),
    'the bare-zone drop records NO in-zone fractions — the tile is assigned to the cell, not to the pointer spot');

  const cellPiece = await h.until(
    () => pieceIn('p1-c3', tileA.id),
    'the dropped tile to render inside C3',
  );
  let inGrid = false;
  for (let n = cellPiece.parentElement; n && n !== cellSlot; n = n.parentElement) {
    if (n.classList && n.classList.contains('zone-grid')) inGrid = true;
  }
  assert(inGrid, 'the tile renders inside the cell’s flow grid (the layout that fills the cell exactly)');
  assert(!cellPiece.style.left && !cellPiece.style.top,
    'the tile carries no absolute spot inside the cell — it cannot straddle the printed grid lines');

  // --- Control: a non-bare zone keeps free positioning --------------------------
  const handSlot = slotOf('p1-hand');
  const handZone = handSlot.querySelectorAll('.zone')[0];
  assert(!!handZone && !handZone.classList.contains('zone-bare'), 'the hand renders as an ordinary (non-bare) zone');
  // The shim's stock rect is 100x100 at the origin: 80% across, 15% down.
  dropOn(handZone, tileB.id, 80, 15);
  const handLoc = await locationOf(tileB.id, 'p1-hand');
  assert(!!handLoc, 'the control drop lands in the hand zone');
  assert(handLoc && handLoc.x === 0.8 && handLoc.y === 0.15,
    'the non-bare drop still records the pointer fractions — free positioning elsewhere is untouched');

  h.restore();
} finally {
  child.kill();
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS');
process.exit(failures ? 1 : 0);
