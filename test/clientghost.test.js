// Board Game Sandbox — the SUBMITTER's view of their own pending turn.
//
// Drives the real table page (test/clientharness.js) on a GM Splendor
// table across two of Tyler's turns:
//   turn 1 — take an Emerald pool to pool (bank supply into his own
//            Emerald pool supply) and reserve two Tier I cards,
//            submit, GM approves (the cards are now PUBLIC in the
//            reserved zone; the take is pool stock, not a piece);
//   turn 2 — move one reserved card out to its bought-cards zone and
//            return the other to its deck, then inspect the board at
//            three moments: mid-DRAFT, after SUBMIT (the turn pending),
//            and after the GM REJECTS the pending turn.
//
// Tyler (16 Dec 2026): "Don't do piece ghosting for moves submitted by
// self, just show final state as though the turn is approved." So the
// submitter's own pending turn now FOLDS into the rendered state
// (web/optimistic.js foldOwnPendingTurns): the moved card sits solid
// in its new zone, exactly once; the returned card is simply gone; no
// ghost or cross elements anywhere, and no ghost legend. The DRAFT
// keeps its own rendering (solid at the destination — the draft fold
// is a different code path and is pinned unchanged here). A REJECTION
// drops the pending entry, the fold goes with it, and the board is
// the public state again — both cards back, solid, in the reserved
// zone. The GHOST overlay itself survives for the GM's view of a
// submitted turn — that half is pinned by test/clientghostgm.test.js.
//
// Also pinned here: the Replay last turn button is disabled while a
// local draft is active (replay never runs over a draft), and on a
// fresh table with no completed turn.
//
// Run:  node test/clientghost.test.js

import { readFileSync } from 'node:fs';
import { bootServer, bootClient, apiRaw } from './clientharness.js';

// This suite pins single-canvas rendering; the live Splendor setup
// declares split views (18 Dec 2026), so its fixture tables are
// created from the same setup with the declaration stripped.
const plainSplendor = () => {
  const s = JSON.parse(readFileSync(new URL('../setups/splendor.json', import.meta.url), 'utf8'));
  delete s.views;
  delete s.split;
  return s;
};

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setup: plainSplendor(), gm: true, gmUsername: 'Muse', brief: 'ghost test',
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

  // The replay control is the floating cluster's rewind arrow (it
  // left the sheet in the sheet restructure) — found in the tree,
  // since the page creates it.
  const replayBtn = () => h.findAll((n) => n.id === 'float-replay-turn')[0] || null;

  await h.until(() => slotOf('p1-gems-emerald'), 'the Splendor board renders');
  assert(replayBtn() && replayBtn().disabled === true,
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
  // The wait is the approval landing CLIENT-side: with the fold, the
  // reserved cards already render solid while the turn is still
  // pending, so solidity alone no longer proves the client has the
  // approval — the re-enabled Replay button does (it needs the
  // completed entry, and the same sync clears the pending list).
  await h.until(
    () => replayBtn() && replayBtn().disabled === false,
    'the client takes the approval (Replay last turn enabled)'
  );
  assert(replayBtn().disabled === false,
    'with a completed turn on the table, Replay last turn is enabled');
  h.click(pieceIn('p1-reserved', cardAId));
  await h.settle(120);
  h.click(zoneOf(cardsZone));
  await h.settle(250);
  assert(replayBtn().disabled === true,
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

  // --- Mid-draft: the draft's own rendering, unchanged by this work.
  // The moved card is solid at its destination (the draft fold), the
  // returned card is already off the board, and no ghost machinery is
  // involved in a draft at all.
  await h.settle(200);
  const draftA = pieceEls(cardAId);
  assert(draftA.length === 1 && !draftA[0].classList.contains('ghost') && pieceIn(cardsZone, cardAId) === draftA[0],
    'mid-draft the moved card renders once, solid, at its destination');
  assert(pieceEls(cardBId).length === 0,
    'mid-draft the returned card renders nowhere (it is back in its deck in the draft)');
  assert(h.document.querySelector('#ghost-legend').hidden === true,
    'mid-draft the ghost legend stays hidden');

  // --- Submitted: MY OWN pending turn folds in as though approved. --
  const pending2 = await submitAndWaitPending();
  await h.until(
    () => {
      const el = pieceIn(cardsZone, cardAId);
      return el && !el.classList.contains('ghost') ? el : null;
    },
    'the submitted turn renders folded — the moved card solid at its destination'
  );
  await h.settle(300);
  const subA = pieceEls(cardAId);
  assert(subA.length === 1,
    `the moved card renders exactly once while my turn is pending, found ${subA.length}`);
  assert(subA.length === 1 && !subA[0].classList.contains('ghost') && !subA[0].classList.contains('ghost-removed'),
    'the pending moved card is a plain solid piece — no ghost, no cross');
  assert(subA.length === 1 && pieceIn(cardsZone, cardAId) === subA[0],
    'the pending moved card sits in its post-turn home');
  assert(pieceEls(cardBId).length === 0,
    'the pending returned card renders nowhere — as though the return already happened');
  assert(h.findAll((n) => n.classList && n.classList.contains('ghost')).length === 0,
    'no ghost elements anywhere on the board while my own turn is pending');
  assert(h.document.querySelector('#ghost-legend').hidden === true,
    'the ghost legend stays hidden for my own folded turn');

  // --- Rejected: the fold goes with the entry; public state returns.
  await apiRaw(base, 'POST', `/api/tables/${tableId}/reject-turn`, {
    actor: 'Muse', pendingId: pending2.id, text: 'not this time — pin the fallback',
  });
  await h.until(
    () => {
      const a = pieceIn('p1-reserved', cardAId);
      const b = pieceIn('p1-reserved', cardBId);
      return a && b && !a.classList.contains('ghost') && !b.classList.contains('ghost') ? true : null;
    },
    'after rejection both cards are back, solid, in the reserved zone'
  );
  await h.settle(200);
  assert(pieceEls(cardAId).length === 1 && pieceEls(cardBId).length === 1,
    'after rejection each card renders exactly once — nothing of the fold lingers');
  assert(h.findAll((n) => n.classList && n.classList.contains('ghost')).length === 0,
    'after rejection there are no ghost elements on the board');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
