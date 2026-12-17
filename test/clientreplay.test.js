// Board Game Sandbox — "Replay last turn" client tests.
//
// Tyler's feature (15 Dec 2026): a button, visible to any viewer,
// that replays the last completed turn through the existing playback
// animation — and the replay unit is the player's turn PLUS the GM's
// adjustments that followed it in the same turn cycle (slot refills,
// counter changes, the marker pass), stopping where the next player's
// turn begins.
//
// Scenario (built over the API, watched through the real page): on a
// GM Splendor table Tyler buys a Tier I card; the GM approves, refills
// the slot from the deck and passes play to Matt. Matt's page then
// replays the cycle: the bought card must travel to Tyler's cards
// BEFORE the refill card appears in the slot — the player's actions
// and the GM's refill, in order. Replay is view-only: the server's
// ledger does not change and the watching client posts nothing.
// Pressing the button again replays again.
//
// Run:  node test/clientreplay.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'splendor', gm: true, gmUsername: 'Muse', brief: 'replay test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const stateAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}?as=${name}`);
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'P2', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  // Pick a Tier I card on the table and grant Tyler its exact cost —
  // pool to pool: spawns out of the bank supplies into Tyler's pools.
  const st0 = await stateAs('Tyler');
  const card = Object.values(st0.pieces).find(
    (p) => p.location && /^tier-1-slot-/.test(p.location.component) && Array.isArray(p.cost)
  );
  assert(!!card, 'a Tier I card is on the table');
  const slotId = card.location.component;
  const cardsZone = `p1-cards-${card.bonus.gem}`;
  for (const part of card.cost) {
    for (let i = 0; i < part.count; i++) {
      await ev('Muse', 'piece_spawned', { fromSupply: `gem-${part.gem}`, to: { component: `p1-gems-${part.gem}` } });
    }
  }
  const st1 = await stateAs('Tyler');
  const comps1 = Object.fromEntries(st1.components.map((c) => [c.id, c]));
  const granted = card.cost.reduce((n, part) => n + (comps1[`p1-gems-${part.gem}`].remaining || 0), 0);
  assert(granted === card.cost.reduce((n, c) => n + c.count, 0),
    'the GM granted Tyler the card\'s exact cost in his pools');

  // Tyler buys the card (one submitted turn): the payment spawns the
  // tokens back out of his pools into the bank, then the card moves.
  // The GM approves it, refills the slot and passes play — one full
  // turn cycle.
  const buy = await apiRaw(base, 'POST', `/api/tables/${tableId}/submit-turn`, {
    actor: 'Tyler',
    actions: [
      ...card.cost.flatMap((part) => Array.from({ length: part.count }, () => ({
        type: 'piece_spawned',
        payload: { fromSupply: `p1-gems-${part.gem}`, to: { component: `gem-${part.gem}` } },
      }))),
      { type: 'piece_moved', payload: { pieceId: card.id, to: { component: cardsZone } } },
    ],
  });
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, { actor: 'Muse', pendingId: buy.pendingId });
  await ev('Muse', 'piece_spawned', { fromSupply: 'deck-1', to: { component: slotId } });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Matt' });
  const st2 = await stateAs('Matt');
  const refill = Object.values(st2.pieces).find(
    (p) => p.location && p.location.component === slotId
  );
  assert(!!refill && refill.id !== card.id, 'the GM refilled the slot with a new card');
  const ledgerBefore = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Matt`);
  const entriesBefore = (ledgerBefore.entries || []).length;

  // --- Matt's page: replay the cycle -----------------------------------------
  const h = await bootClient({ base, tableId, username: 'Matt' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const pieceIn = (componentId, id) => {
    const slot = slotOf(componentId);
    if (!slot) return null;
    let found = null;
    const walkEl = (n) => {
      for (const c of n.children) {
        if (c.dataset && c.dataset.pieceId === id && !(c.classList && c.classList.contains('ghost'))) found = c;
        walkEl(c);
      }
    };
    walkEl(slot);
    return found;
  };
  await h.until(() => pieceIn(slotId, refill.id), 'the table renders for Matt');
  // The replay control is the floating cluster's rewind arrow now
  // (it left the sheet's Table view in the sheet restructure).
  const replayBtn = h.findAll((n) => n.id === 'float-replay-turn')[0];
  assert(!!replayBtn && replayBtn.textContent === '↺',
    'the rewind arrow rides in the floating cluster');
  assert(h.findAll((n) => n.id === 'replay-turn').length === 0,
    'no Replay button remains in the sheet');
  assert(replayBtn.disabled === false, 'Replay last turn is enabled for any viewer');

  const sig = () => `${!!pieceIn(cardsZone, card.id)}:${!!pieceIn(slotId, refill.id)}`;
  const watch = async () => {
    const seq = [];
    const sample = () => {
      const s = sig();
      if (seq[seq.length - 1] !== s) seq.push(s);
    };
    sample();
    h.click(replayBtn);
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      sample();
      if (seq.join('|').includes('true:true|false:false|true:false|true:true')) break;
      await sleep(40);
    }
    await sleep(600); // let the runner finish and settle
    sample();
    return seq.join('|');
  };
  const first = await watch();
  assert(first.includes('true:true|false:false|true:false|true:true'),
    `replay animated the player's buy, then the GM's refill, in order (saw ${first})`);
  assert(sig() === 'true:true', 'after the replay the board settles on the true state');

  const ledgerAfter = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Matt`);
  assert((ledgerAfter.entries || []).length === entriesBefore,
    'replay changed nothing on the server');
  assert(h.requests.every((r) => r.method === 'GET'),
    'the watching client posted nothing while replaying');

  const second = await watch();
  assert(second.includes('true:true|false:false|true:false|true:true'),
    `pressing Replay again replays the cycle again (saw ${second})`);

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
