// Board Game Sandbox — playing-card corners in hand zones (client tests).
//
// These drive the real table page (web/app.js + web/render.js, loaded by
// test/clientharness.js) against a real local server. They exist because
// of Tyler's report of 15 Dec 2026: face-up cards in the Ninety-nine
// hand zones showed ONLY the large centre suit glyph — the rank/suit
// corners were missing from the cards and instead piled up garbled and
// overlapping at the zone's own top-left corner (and bottom-right).
//
// Root cause (CSS, not DOM): fillPiece appends the corners INTO the card
// element, where .pc-corner is position:absolute against the card — but
// the zone auto-arrangement grid's `.zone .zone-grid .piece
// { position: static }` reset (specificity 0,3,0) stripped the anchor
// that `.piece.playing-card { position: relative }` (0,2,0) provides,
// so the corners positioned against the zone wrap. The fix restores
// `position: relative` for playing cards in the grid at higher
// specificity (web/style.css). The DOM half is pinned here through the
// real page: every rendered card element contains its own two corners
// carrying that card's rank; the CSS half is pinned against the real
// stylesheet in test/render.test.js (the harness DOM computes no
// cascade).
//
// Update (later the same day): stacked zones of nothing but playing
// cards now FAN their cards (overlapping rows in a .card-fan
// container, smaller on mobile) instead of the full-size grid —
// Tyler's phone screenshot showed a 12-card hand sprawling out of
// its fixed frame over the next zone's title. The hand below renders
// through the fan; the corner assertions are unchanged in substance.
//
// Run:  node test/clientcards.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  // --- An open Ninety-nine table; Tyler holds P1 -----------------------------
  const created = await apiRaw(base, 'POST', '/api/tables', { setupId: 'ninety-nine' });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Janelle', 'seat_claimed', { seat: 'P2', username: 'Janelle' });

  const asTyler = await apiRaw(base, 'GET', `/api/tables/${tableId}?as=Tyler`);
  const hand = Object.values(asTyler.pieces)
    .filter((p) => p.location && p.location.component === 'p1-hand');
  assert(hand.length === 12, 'setup: Tyler is dealt 12 cards');
  const rankById = Object.fromEntries(hand.map((p) => [p.id, p.rank]));

  // --- Boot Tyler's real page --------------------------------------------------
  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const hasClass = (cls) => (n) => n && n.classList && n.classList.contains(cls);
  const cards = await h.until(
    () => {
      const els = h.findAll(hasClass('playing-card'));
      return els.length === 12 ? els : null;
    },
    "Tyler's 12 hand cards to render",
  );
  assert(cards.length === 12,
    "the page renders exactly Tyler's 12 face-up cards (the other hands are face-down stubs)");

  const inFan = (el) => {
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (n.classList && n.classList.contains('card-fan')) return true;
    }
    return false;
  };
  assert(cards.every(inFan),
    'the hand cards render through the stacked playing-card fan (the layout that carries the corners)');

  const cornersOk = cards.every((el) => {
    const want = rankById[el.dataset.pieceId];
    if (!want) return false;
    const tls = el.querySelectorAll('.tl').filter((n) => n.classList.contains('pc-corner'));
    const brs = el.querySelectorAll('.br').filter((n) => n.classList.contains('pc-corner'));
    const ranks = el.querySelectorAll('.pc-rank');
    return tls.length === 1 && brs.length === 1 && ranks.length === 2 &&
      ranks.every((r) => r.textContent === want);
  });
  assert(cornersOk,
    "each rendered card element contains its own top-left and bottom-right corners, both carrying that card's rank");
  assert(new Set(cards.map((el) => rankById[el.dataset.pieceId])).size ===
    new Set(hand.map((p) => p.rank)).size,
    'the rendered ranks are the hand’s distinct ranks, not one rank repeated');

  // --- Bid and reveal zones: three cards side by side, never a pile ---------
  // Tyler, 15 Dec 2026: the bid cards rendered STACKED — a single
  // overlapping pile, only the top card visible. The bid slot was 2.25
  // board units wide (a 102px frame, barely one card), so the tight fan
  // stepped 3 cards by its 14px minimum. The setup now declares the
  // bid slot 6 units wide (three cards at full spread) and the trick
  // zone spans the middle row at 12. Through the real page: Tyler
  // places a 3-card bid, and the three card elements in his bid slot
  // must sit fully side by side; after the move to the trick zone,
  // the same must hold there.
  const move = (pieceId, component) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, {
      actor: 'Tyler', type: 'piece_moved', payload: { pieceId, to: { component } },
    });
  const slotCards = (componentId) => {
    const slot = h.findAll((n) => n.dataset && n.dataset.componentId === componentId)[0];
    return slot ? slot.querySelectorAll('.playing-card') : [];
  };
  const sideBySide = (els) => {
    if (els.length !== 3) return false;
    const lefts = els.map((el) => parseFloat(el.style.left)).sort((a, b) => a - b);
    return lefts[1] - lefts[0] >= 86 && lefts[2] - lefts[1] >= 86;
  };
  const bidCards = hand.slice(0, 3);
  for (const c of bidCards) await move(c.id, 'p1-bid');
  const bidEls = await h.until(
    () => { const els = slotCards('p1-bid'); return els.length === 3 ? els : null; },
    "the three bid cards to render in Tyler's bid slot",
  );
  assert(sideBySide(bidEls),
    "the owner's three bid cards sit fully side by side in the private bid zone — all visible at once, no pile");
  for (const c of bidCards) await move(c.id, 'trick');
  const revEls = await h.until(
    () => { const els = slotCards('trick'); return els.length === 3 ? els : null; },
    'the three cards to render in the Trick slot',
  );
  assert(sideBySide(revEls),
    'the bid sits fully side by side in the public trick zone too');

  h.restore();
} finally {
  child.kill();
}
console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS');
process.exit(failures ? 1 : 0);
