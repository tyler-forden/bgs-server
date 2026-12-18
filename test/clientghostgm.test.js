// Board Game Sandbox — the GM's view of a submitted pending turn.
//
// Companion to test/clientghost.test.js. Tyler (16 Dec 2026) asked
// that a player's OWN submitted turn stop ghosting for the submitter
// and show as final state instead — but the GM's view of that same
// turn is unchanged by design: the GM still sees the ghost overlay
// (translucent preview at the destination, the piece itself crossed
// at its origin — Tyler's 15 Dec 2026 design, "it adds new ghost
// instead of ghosting the moved piece and putting that cross on it"
// was the bug this rendering answers).
//
// Tyler's turns are driven over the API (submit-turn); the real table
// page is booted as the GM, Muse, and the assertions read the ghost
// DOM the GM is served. Approval at the end settles the board to the
// folded state for the GM too.
//
// Run:  node test/clientghostgm.test.js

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
    setup: plainSplendor(), gm: true, gmUsername: 'Muse', brief: 'gm ghost test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const stateAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}?as=${name}`);
  const pendingAs = async (name) =>
    (await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=${name}`)).pending || [];
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'P2', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  let keySeq = 0;
  const submitTurn = (actions) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/submit-turn`, {
      actor: 'Tyler',
      actions: actions.map((a) => ({ ...a, key: `gm-ghost-${++keySeq}`, at: Date.now() })),
      idempotencyKey: `gm-ghost-submit-${keySeq}`,
    });

  // --- Turn 1 (API): reserve two Tier I cards; the GM approves. -----
  await submitTurn([
    { type: 'piece_spawned', payload: { fromSupply: 'deck-1', to: { component: 'p1-reserved' } } },
    { type: 'piece_spawned', payload: { fromSupply: 'deck-1', to: { component: 'p1-reserved' } } },
  ]);
  const pending1 = (await pendingAs('Muse'))[0];
  assert(!!pending1, 'turn 1 is pending for the GM');
  const drawIds = pending1.actions
    .filter((a) => a.type === 'piece_spawned')
    .map((a) => a.payload.pieceId);
  assert(drawIds.length === 2 && drawIds[0] !== drawIds[1], 'the two draws hold two distinct card pieces');
  const [cardAId, cardBId] = drawIds;
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, { actor: 'Muse', pendingId: pending1.id });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
  const stAfter = await stateAs('Muse');
  const cardsZone = `p1-cards-${stAfter.pieces[cardAId].bonus.gem}`;

  // --- The GM's page: both cards public and solid. -------------------
  const h = await bootClient({ base, tableId, username: 'Muse' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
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
  await h.until(() => {
    const el = pieceIn('p1-reserved', cardAId);
    return el && !el.classList.contains('ghost') ? el : null;
  }, 'the GM sees the approved reserved cards solid and public');

  // --- Turn 2 (API): move one card out, return the other. ------------
  await submitTurn([
    { type: 'piece_moved', payload: { pieceId: cardAId, to: { component: cardsZone } } },
    { type: 'piece_removed', payload: { pieceId: cardBId } },
  ]);
  await h.until(
    () => pieceEls(cardAId).some((el) => el.classList.contains('ghost')),
    'the GM\'s ghost overlay renders for the submitted turn'
  );
  await h.settle(300);

  // The moved piece: crossed ghost of ITSELF at the origin, ghost
  // preview at the destination, no solid copy anywhere.
  const cardAEls = pieceEls(cardAId);
  const cardAOrigin = pieceIn('p1-reserved', cardAId);
  const cardADest = pieceIn(cardsZone, cardAId);
  assert(cardAEls.length === 2,
    `for the GM the moved card renders exactly twice (origin marker + destination ghost), found ${cardAEls.length}`);
  assert(!!cardAOrigin && cardAOrigin.classList.contains('ghost') && cardAOrigin.classList.contains('ghost-removed'),
    'for the GM, at its origin the moved card is the crossed ghost — the piece itself, ghosted');
  assert(!!cardADest && cardADest.classList.contains('ghost') && !cardADest.classList.contains('ghost-removed'),
    'for the GM, at its destination the moved card shows the translucent preview ghost');
  assert(cardAEls.every((el) => el.classList.contains('ghost')),
    'for the GM, no solid copy of the moved card remains anywhere');

  // The removed piece: exactly ONE element — itself, crossed, at its
  // origin.
  const cardBEls = pieceEls(cardBId);
  assert(cardBEls.length === 1,
    `for the GM the removed card renders exactly once, found ${cardBEls.length} elements`);
  assert(cardBEls.length === 1 && cardBEls[0].classList.contains('ghost') && cardBEls[0].classList.contains('ghost-removed'),
    'for the GM the removed card is its own crossed ghost at its origin');
  assert(cardBEls.length === 1 && pieceIn('p1-reserved', cardBId) === cardBEls[0],
    'for the GM the removed card\'s single rendering sits in the zone it was taken from');

  const legend = h.document.querySelector('#ghost-legend');
  assert(legend.hidden === false && legend.textContent.includes('waiting for your approval'),
    'the GM sees the ghost legend in its approval wording');

  // --- Approval settles the GM's board to the same final state. ------
  const pending2 = (await pendingAs('Muse'))[0];
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, { actor: 'Muse', pendingId: pending2.id });
  await h.until(() => {
    const el = pieceIn(cardsZone, cardAId);
    return el && !el.classList.contains('ghost') && pieceEls(cardBId).length === 0 ? el : null;
  }, 'after approval the GM\'s board settles: card bought, card returned', 25000);
  assert(h.findAll((n) => n.classList && n.classList.contains('ghost')).length === 0,
    'after approval no ghost elements remain for the GM');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
