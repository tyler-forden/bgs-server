// Board Game Sandbox — a foreign supply is NOT A DROP TARGET in the
// draft (client tests).
//
// Tyler's live Splendor report, 17 Dec 2026: "I picked up a onyx from
// supply and put it in my emerald supply. An emerald supply should not
// accept onyx token" — and his priority call on the fix: "Don't even
// let it happen. Like the draft shouldn't even allow it."
//
// So the supply drop handler carries a canDrop predicate judged by the
// engine's supply-membership rule (shared/engine.js supplyAccepts —
// test/supplymembership.test.js pins the fold backstop). While a
// foreign token is in hand, a supply of another kind:
//   - shows NO drop highlight and does not accept the dragover (the
//     browser's no-drop cursor — the drop event never even fires),
//   - refuses a drop that somehow still lands,
//   - refuses the tap-to-drop, both on the supply element itself and
//     routed through its template piece.
// These tests drive the REAL table page (test/clientharness.js) on a
// GM Splendor table with Tyler drafting — the exact seat he hit it
// from — and pin the DRAFT (localStorage) staying empty of the foreign
// movements, with the matching-kind controls still drafting normally.
//
// Run:  node test/clientsupplydrop.test.js

import { bootServer, bootClient, apiRaw, dispatch } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'splendor', gm: true, gmUsername: 'Muse', brief: 'supply drop test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'P2', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
  // A loose Onyx token standing in Tyler's reserved zone (placed by the
  // GM, so no pending turn is involved): the piece-drag half of the bug.
  await ev('Muse', 'piece_spawned', { fromSupply: 'gem-onyx', to: { component: 'p1-reserved' } });
  const pub = await apiRaw(base, 'GET', `/api/tables/${tableId}?as=Tyler`);
  const onyxPiece = (Array.isArray(pub.pieces) ? pub.pieces : Object.values(pub.pieces))
    .find((p) => p.label === 'Onyx');
  assert(!!onyxPiece, 'setup: a loose Onyx token stands in the reserved zone');

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const supplyOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.supply') : null;
  };
  const templateOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.piece') : null;
  };
  const pieceElOf = (pieceId) =>
    h.findAll((n) => n.dataset && n.dataset.pieceId === pieceId)[0] || null;
  const draftActions = () => {
    const raw = h.localStorage.getItem(`bgs-draft:${tableId}:Tyler`);
    return raw ? (JSON.parse(raw).actions || []) : [];
  };
  const dragStart = (el) =>
    dispatch(el, { type: 'dragstart', dataTransfer: { setData() {}, getData: () => '' } });
  const dragOver = (el) => {
    let prevented = false;
    dispatch(el, {
      type: 'dragover',
      preventDefault: () => { prevented = true; },
      dataTransfer: { setData() {}, getData: () => '' },
    });
    return prevented;
  };
  const drop = (el, drag) =>
    dispatch(el, {
      type: 'drop',
      preventDefault() {},
      dataTransfer: { setData() {}, getData: () => JSON.stringify(drag) },
    });

  await h.until(() => supplyOf('p1-gems-emerald'), 'the Splendor board renders');
  await h.until(() => pieceElOf(onyxPiece.id), 'the loose Onyx renders');

  // --- Tap path: foreign spawn drag ------------------------------------------
  h.click(templateOf('gem-onyx')); // pick up an Onyx from the bank
  await h.settle(120);
  h.click(supplyOf('p1-gems-emerald')); // tap Tyler's Emerald pool
  await h.settle(250);
  assert(draftActions().length === 0,
    'tap: an Onyx spawn tapped onto the Emerald pool drafts NOTHING — the drop is refused');

  // --- Tap path: foreign piece drag ------------------------------------------
  h.click(pieceElOf(onyxPiece.id)); // pick up the loose Onyx token
  await h.settle(120);
  h.click(supplyOf('p1-gems-emerald'));
  await h.settle(250);
  assert(draftActions().length === 0,
    'tap: the loose Onyx token tapped onto the Emerald pool drafts NOTHING');

  // --- Tap path routed through a target's own template -------------------------
  // A tap that lands on the template piece INSIDE a supply routes up
  // to that supply's drop handler (the filled-area tap problem the
  // routing exists for). Hold an Emerald and tap the Onyx BANK's
  // template: the routed drop onto the Onyx supply must refuse too.
  h.click(templateOf('gem-emerald')); // pick up an Emerald
  await h.settle(120);
  h.click(templateOf('gem-onyx')); // tap a piece inside the Onyx supply
  await h.settle(250);
  assert(draftActions().length === 0,
    'tap: a routed tap-drop of an Emerald onto the Onyx supply drafts NOTHING');

  // --- Drag path: foreign spawn drag ------------------------------------------
  dragStart(templateOf('gem-onyx'));
  const preventedForeign = dragOver(supplyOf('p1-gems-emerald'));
  assert(preventedForeign === false && !supplyOf('p1-gems-emerald').classList.contains('drop-target'),
    'drag: over the Emerald pool with an Onyx in hand — no highlight, dragover NOT accepted (no-drop cursor)');
  drop(supplyOf('p1-gems-emerald'), { kind: 'spawn', supplyId: 'gem-onyx' });
  await h.settle(250);
  assert(draftActions().length === 0,
    'drag: a foreign spawn drop that still lands is refused — the draft stays empty');
  dispatch(templateOf('gem-onyx'), { type: 'dragend' });

  // --- Drag path: foreign piece drag -------------------------------------------
  dragStart(pieceElOf(onyxPiece.id));
  const preventedForeignPiece = dragOver(supplyOf('p1-gems-emerald'));
  assert(preventedForeignPiece === false && !supplyOf('p1-gems-emerald').classList.contains('drop-target'),
    'drag: over the Emerald pool with the loose Onyx in hand — no highlight, dragover NOT accepted');
  drop(supplyOf('p1-gems-emerald'), { kind: 'piece', pieceId: onyxPiece.id });
  await h.settle(250);
  assert(draftActions().length === 0,
    'drag: the foreign piece drop is refused — the draft stays empty');
  dispatch(pieceElOf(onyxPiece.id), { type: 'dragend' });

  // --- Controls: matching kinds still work --------------------------------------
  dragStart(templateOf('gem-emerald'));
  const preventedOwn = dragOver(supplyOf('p1-gems-emerald'));
  assert(preventedOwn === true && supplyOf('p1-gems-emerald').classList.contains('drop-target'),
    'control: over the Emerald pool with an Emerald in hand — highlighted and accepted as always');
  dispatch(templateOf('gem-emerald'), { type: 'dragend' });

  h.click(templateOf('gem-emerald')); // pick up an Emerald
  await h.settle(120);
  h.click(supplyOf('p1-gems-emerald')); // drop it into Tyler's Emerald pool
  await h.settle(250);
  let acts = draftActions();
  assert(acts.length === 1 && acts[0].type === 'piece_spawned' &&
    acts[0].payload.fromSupply === 'gem-emerald' && acts[0].payload.to.component === 'p1-gems-emerald',
    'control: the matching take drafts exactly as before (bank Emerald into the Emerald pool)');

  h.click(pieceElOf(onyxPiece.id)); // pick up the loose Onyx again
  await h.settle(120);
  h.click(supplyOf('p1-gems-onyx')); // drop it into Tyler's Onyx pool — its own kind
  await h.settle(250);
  acts = draftActions();
  assert(acts.length === 2 && acts[1].type === 'piece_removed' &&
    acts[1].payload.pieceId === onyxPiece.id && acts[1].payload.toSupply === 'p1-gems-onyx',
    'control: the loose Onyx dropped into its OWN colour pool drafts the removal (the bookkeeping-correction shape)');

  h.restore();
} finally {
  child.kill();
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS');
process.exit(failures ? 1 : 0);
