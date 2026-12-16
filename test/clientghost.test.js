// Board Game Sandbox — draft/pending GHOST client tests.
//
// Drives the real table page (test/clientharness.js) on a GM Splendor
// table across two of Tyler's turns:
//   turn 1 — take an Emerald pool to pool (bank supply into his own
//            Emerald pool supply) and reserve two Tier I cards,
//            submit, GM approves (the cards are now PUBLIC in the
//            reserved zone; the take is pool stock, not a piece);
//   turn 2 — move one reserved card out to its bought-cards zone and
//            return the other to its deck, submit, and inspect the
//            pending-turn ghost overlay in the real DOM.
//
// Tyler's report (15 Dec 2026): "the ghost for pieces moving out of
// the drop zone — it adds new ghost instead of ghosting the moved
// piece and putting that cross on it." The established design: a
// piece a pending turn takes out of a zone renders AT ITS ORIGIN as
// that same piece, ghosted, with the cross (the ghost-removed
// marker) — exactly one element for the piece at the origin. The bug
// drew the solid public piece AND an extra ghost element (for a
// removal: the crossed ghost beside the still-solid gem in the same
// zone; for a move: the gem stayed solid at its origin while a new
// ghost appeared at the destination).
//
// Also pinned here: the Replay last turn button is disabled while a
// local draft is active (replay never runs over a draft), and on a
// fresh table with no completed turn.
//
// Run:  node test/clientghost.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'splendor', gm: true, gmUsername: 'Muse', brief: 'ghost test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const stateAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}?as=${name}`);
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'P2', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const zoneOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.zone') : null;
  };
  const supplyOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.supply') : null;
  };
  const pieceEls = (id) => h.findAll((n) => n.dataset && n.dataset.pieceId === id);
  const pieceIn = (componentId, id) => {
    const slot = slotOf(componentId);
    if (!slot) return null;
    let found = null;
    const walkEl = (n) => {
      for (const c of n.children) {
        if (c.dataset && c.dataset.pieceId === id) found = c;
        walkEl(c);
      }
    };
    walkEl(slot);
    return found;
  };
  const draft = () => {
    const raw = h.localStorage.getItem(`bgs-draft:${tableId}:Tyler`);
    return raw ? JSON.parse(raw) : null;
  };
  const takeGem = async (supplyId, poolId) => {
    h.click(slotOf(supplyId).querySelector('.piece')); // pick up the spawn
    await h.settle(120);
    h.click(supplyOf(poolId)); // drop it into the pool (a supply row)
    await h.settle(250);
  };
  const reserveCard = async () => {
    h.click(slotOf('deck-1').querySelector('.piece')); // pick up the deck's spawn
    await h.settle(120);
    h.click(zoneOf('p1-reserved')); // drop the drawn card in the reserved zone
    await h.settle(250);
  };
  const submitAndWaitPending = async () => {
    h.click(h.document.querySelector('#end-turn'));
    return h.until(async () => {
      const l = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Tyler`);
      return (l.pending || []).length === 1 ? l.pending[0] : null;
    }, 'the turn is pending');
  };

  await h.until(() => slotOf('p1-gems-emerald'), 'the Splendor board renders');
  assert(h.document.querySelector('#replay-turn').disabled === true,
    'with no completed turn yet, Replay last turn is disabled');

  // --- Turn 1: a pool-to-pool take and two reserves; all public on approval.
  await takeGem('gem-emerald', 'p1-gems-emerald');
  await reserveCard();
  await reserveCard();
  const spawns = (draft().actions || []).filter((a) => a.type === 'piece_spawned');
  assert(spawns.length === 3, 'turn 1 draft holds the take and the two reserve draws');
  const take = spawns.find((a) => a.payload.fromSupply === 'gem-emerald');
  assert(!!take && take.payload.to.component === 'p1-gems-emerald' && !take.payload.pieceId,
    'the take is one spawn from the bank supply into the pool supply — no piece is created');
  const drawIds = spawns.filter((a) => a.payload.fromSupply === 'deck-1').map((a) => a.payload.pieceId);
  assert(drawIds.length === 2 && drawIds[0] !== drawIds[1],
    'the two reserve draws hold two distinct card pieces');
  const cardAId = drawIds[0];
  const cardBId = drawIds[1];
  const pending1 = await submitAndWaitPending();
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, { actor: 'Muse', pendingId: pending1.id });
  // Fixture shortcut: the GM passes play straight back to Tyler.
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
  await h.until(() => {
    const el = pieceIn('p1-reserved', cardAId);
    return el && !el.classList.contains('ghost') ? el : null;
  }, 'the approved reserved cards sit solid and public in the reserved zone');
  await h.settle(200);
  const stAfter = await stateAs('Tyler');
  const compsAfter = Object.fromEntries(stAfter.components.map((c) => [c.id, c]));
  assert(compsAfter['p1-gems-emerald'].remaining === 1 && compsAfter['gem-emerald'].remaining === 3,
    'the approved take moved one emerald of stock from the bank into Tyler\'s pool');
  const cardsZone = `p1-cards-${stAfter.pieces[cardAId].bonus.gem}`;

  // --- Turn 2: move one reserved card out, return the other to its deck. ----
  assert(h.document.querySelector('#replay-turn').disabled === false,
    'with a completed turn on the table, Replay last turn is enabled');
  h.click(pieceIn('p1-reserved', cardAId));
  await h.settle(120);
  h.click(zoneOf(cardsZone));
  await h.settle(250);
  assert(h.document.querySelector('#replay-turn').disabled === true,
    'Replay last turn is disabled while a draft is active');
  h.click(pieceIn('p1-reserved', cardBId));
  await h.settle(120);
  h.click(supplyOf('deck-1'));
  await h.settle(250);
  const actions2 = draft().actions;
  assert(actions2.some((a) => a.type === 'piece_moved' && a.payload.pieceId === cardAId),
    'turn 2 draft holds the reserved → bought-zone move');
  assert(actions2.some((a) => a.type === 'piece_removed' && a.payload.pieceId === cardBId),
    'turn 2 draft holds the reserved → deck return');

  await submitAndWaitPending();
  await h.until(
    () => pieceEls(cardAId).some((el) => el.classList.contains('ghost')),
    'the pending ghost overlay renders'
  );
  await h.settle(300);

  // The moved piece: crossed ghost of ITSELF at the origin, ghost
  // preview at the destination, no solid copy anywhere.
  const cardAEls = pieceEls(cardAId);
  const cardAOrigin = pieceIn('p1-reserved', cardAId);
  const cardADest = pieceIn(cardsZone, cardAId);
  assert(cardAEls.length === 2,
    `the moved card renders exactly twice (origin marker + destination ghost), found ${cardAEls.length}`);
  assert(!!cardAOrigin && cardAOrigin.classList.contains('ghost') && cardAOrigin.classList.contains('ghost-removed'),
    'at its origin the moved card is the crossed ghost — the piece itself, ghosted');
  assert(!!cardADest && cardADest.classList.contains('ghost') && !cardADest.classList.contains('ghost-removed'),
    'at its destination the moved card shows the translucent preview ghost');
  assert(cardAEls.every((el) => el.classList.contains('ghost')),
    'no solid copy of the moved card remains anywhere');

  // The removed piece: exactly ONE element — itself, crossed, at its
  // origin. (The bug added a second, extra ghost beside the solid.)
  const cardBEls = pieceEls(cardBId);
  assert(cardBEls.length === 1,
    `the removed card renders exactly once, found ${cardBEls.length} elements`);
  assert(cardBEls.length === 1 && cardBEls[0].classList.contains('ghost') && cardBEls[0].classList.contains('ghost-removed'),
    'the removed card is its own crossed ghost at its origin');
  assert(cardBEls.length === 1 && pieceIn('p1-reserved', cardBId) === cardBEls[0],
    'the removed card\'s single rendering sits in the zone it was taken from');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
