// Board Game Sandbox — CSS cascade tests for card placement in zones.
//
// These exist because of Tyler's report of 15 Dec 2026: in Sam's
// Ninety-nine bid zone the 7♠ sat correctly but the 6♥ was displaced a
// full card-height downward (only its red top edge showed at the zone's
// bottom border) and the 9♦ was clipped out of the frame entirely.
//
// Root cause (CSS, not DOM): the tight-card fan in web/render.js places
// each card with inline left/top and relies on `.zone .piece
// { position: absolute }` (specificity 0,2,0) — but `.piece.playing-card
// { position: relative }` (the card-face corner anchor, also 0,2,0)
// comes later in web/style.css and won the tie, so face-up playing
// cards in zones stacked in normal flow on top of the fan offsets.
// The fix is one rule — `.zone .piece.playing-card
// { position: absolute }` (0,3,0) — while the stacked layouts' (0,4,0)
// rules (`.zone .zone-grid .piece.playing-card`, and the fan's
// `.zone .card-fan .piece.playing-card` for a stacked zone of nothing
// but playing cards) must keep winning inside hand zones, where
// `relative` is what anchors the corners.
//
// The other DOM suites cannot see any of this: their shim computes no
// cascade (see test/render.test.js, test/clientcards.test.js). This
// suite loads the REAL web/style.css into jsdom — which implements
// specificity and source order — builds zones with the REAL
// web/render.js, and asserts the COMPUTED position of the cards.
//
// Run:  node test/clientcascade.test.js

import fs from 'node:fs';
import { JSDOM } from 'jsdom';

let pass = 0;
let fail = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) {
    pass++;
    console.log(`  ok ${pass + fail} - ${msg}`);
  } else {
    fail++;
    failures.push(msg);
    console.log(`  NOT OK ${pass + fail} - ${msg}`);
  }
}

const css = fs.readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const dom = new JSDOM(
  '<!DOCTYPE html><html><head><style>' + css + '</style></head><body></body></html>',
  { pretendToBeVisual: true },
);
global.document = dom.window.document;
global.window = dom.window;

const render = await import('../web/render.js');
const { getComputedStyle } = dom.window;

// Sam's bid on table t-3e53505b, in state order (the p2-bid zone
// declares no sort): 7♠, 6♥, 9♦.
const pc = (id, rank, suit, glyph, color, rankOrder) => ({
  kind: 'playing-card', label: rank + glyph, rank, suit, suitGlyph: glyph,
  color, suitOrder: 2, rankOrder, id, location: { component: 'p2-bid' },
});
const samBid = [
  pc('p6', '7', 'spades', '♠', '#23232a', 7),
  pc('p9', '6', 'hearts', '♥', '#c0272d', 6),
  pc('p21', '9', 'diamonds', '♦', '#c0272d', 9),
];
const hiddenBid = samBid.map((p) => ({ id: p.id, hidden: true, location: { component: 'p2-bid' } }));

const viewFor = (pieces) => ({
  seats: [],
  piecesAt: (cid) => (cid === 'p2-bid' ? pieces : []),
  ghostsAt: () => [],
  removedAt: () => [],
});

// --- The tight fan on the board (the reported bug) --------------------------
{
  const board = { id: 'b', kind: 'board', label: 'B', width: 17.5, height: 15.5 };
  const zone = { id: 'p2-bid', kind: 'zone', label: 'Sam — bid cards', holds: 'card', at: { x: 0, y: 0, w: 6, h: 3.25 } };
  const el = render.boardComponentEl(board, [zone], viewFor(samBid), {});
  document.body.appendChild(el);
  const cards = [...el.querySelectorAll('.zone-tight .piece.playing-card')];
  assert(cards.length === 3, 'the tight bid zone renders all three of Sam\'s bid cards');
  assert(
    cards.map((c) => c.style.left).join('/') === '6px/98px/190px' &&
      cards.every((c) => c.style.top === '6px'),
    'the fan offsets are the expected 6/98/190px across, 6px down',
  );
  assert(
    cards.every((c) => getComputedStyle(c).position === 'absolute'),
    'REGRESSION: a face-up playing card in a tight zone computes to position: absolute (not relative — the fan must not stack in flow)',
  );
  el.remove();
}

// --- Hidden stubs in the same zone (spectator view — never broken) ----------
{
  const board = { id: 'b', kind: 'board', label: 'B', width: 17.5, height: 15.5 };
  const zone = { id: 'p2-bid', kind: 'zone', label: 'Sam — bid cards', holds: 'card', at: { x: 0, y: 0, w: 6, h: 3.25 } };
  const el = render.boardComponentEl(board, [zone], viewFor(hiddenBid), {});
  document.body.appendChild(el);
  const stubs = [...el.querySelectorAll('.zone-tight .piece')];
  assert(stubs.length === 3, 'the tight bid zone renders three hidden stubs for a spectator');
  assert(
    stubs.every((c) => getComputedStyle(c).position === 'absolute'),
    'hidden stubs in a tight zone still compute to position: absolute',
  );
  el.remove();
}

// --- Zone rendering mode: guidance never clips, contains clips --------------
// Tyler, 18 Dec 2026: a zone is a marked space on the table. By
// default it is GUIDANCE — an item placed in it paints over the zone
// and may spill past its edge whole; the zone must not cut it. (The
// tight paths used to carry overflow: hidden, which both sliced
// overhanging items at the padding box AND kept the zone's border
// line permanently on top of them — the "border: behind doesn't
// work" report.) A zone declaring `contains: true` opts into the
// other mode: its items are cut at its edge. These pins read the
// REAL stylesheet's computed overflow, the layer where the clip
// actually happens.
{
  const board = { id: 'b', kind: 'board', label: 'B', width: 17.5, height: 15.5 };
  const bidZone = (extra) => ({
    id: 'p2-bid', kind: 'zone', label: 'Sam — bid cards', holds: 'card',
    at: { x: 0, y: 0, w: 6, h: 3.25 }, ...extra,
  });
  const zoneOf = (el) => el.querySelector('.zone');

  const guidance = render.boardComponentEl(board, [bidZone({})], viewFor(samBid), {});
  document.body.appendChild(guidance);
  assert(
    getComputedStyle(zoneOf(guidance)).overflow === 'visible',
    'GUIDANCE: a tight zone computes overflow: visible — its items are never cut at its edge',
  );
  guidance.remove();

  const contained = render.boardComponentEl(board, [bidZone({ contains: true })], viewFor(samBid), {});
  document.body.appendChild(contained);
  assert(
    zoneOf(contained).classList.contains('zone-contains') &&
      getComputedStyle(zoneOf(contained)).overflow === 'hidden',
    'CONTAINS: a tight zone declaring contains computes overflow: hidden — its items are cut at its edge',
  );
  contained.remove();

  const genericContained = render.zoneComponentEl(
    { id: 'g-box', kind: 'zone', label: 'Box', contains: true },
    { seats: [], piecesAt: () => [], ghostsAt: () => [], removedAt: () => [] }, {});
  document.body.appendChild(genericContained);
  assert(
    getComputedStyle(genericContained.querySelector('.zone')).overflow === 'hidden',
    'CONTAINS: the generic path clips too — one switch, every path',
  );
  genericContained.remove();

  // An overhanging item under guidance: five full-size cards stacked
  // in a 6-unit slot — the lowest cards' geometry runs far past the
  // frame's bottom, and nothing clips them (the overflow pin above);
  // the frame itself keeps the slot's size exactly (sizes stay
  // independent — the zone is not resized by its contents either).
  const stackZone = {
    id: 'stk', kind: 'zone', label: 'Stack', holds: 'card', stack: 'vertical', title: false,
    at: { x: 0, y: 0, w: 2.4, h: 6 },
  };
  const five = [0, 1, 2, 3, 4].map((i) => ({
    kind: 'card', id: `ov${i}`, label: `Card ${i}`, points: i,
    location: { component: 'stk' },
  }));
  const stackView = {
    seats: [], piecesAt: (cid) => (cid === 'stk' ? five : []),
    ghostsAt: () => [], removedAt: () => [],
  };
  const stackEl = render.boardComponentEl(board, [stackZone], stackView, {});
  document.body.appendChild(stackEl);
  const sZone = stackEl.querySelector('.zone');
  const sCards = [...stackEl.querySelectorAll('.zone .piece.card')];
  const lastBottom = parseFloat(sCards[4].style.top) + 116; // CARD_H
  assert(
    sCards.length === 5 && lastBottom > parseFloat(sZone.style.height) &&
      getComputedStyle(sZone).overflow === 'visible',
    'GUIDANCE: an overhanging card\'s geometry runs past the frame\'s bottom and the frame does not clip it',
  );
  stackEl.remove();
}

// --- The stacked fan (hand zones — relative is intended there) --------------
// A stacked zone of nothing but playing cards now fans them (render.js
// .card-fan): the cards must STILL compute to position: relative (the
// fan's own 0,4,0 rule — corners stay anchored to the card), and the
// zone frame must compute to height: auto so its rows can never spill
// over the next zone's title (Tyler's screenshot, 15 Dec 2026).
{
  const hand = { id: 'p2-bid', kind: 'zone', label: 'Sam — hand', holds: 'card' };
  const el = render.zoneComponentEl(hand, viewFor(samBid), {});
  document.body.appendChild(el);
  const cards = [...el.querySelectorAll('.card-fan .piece.playing-card')];
  assert(cards.length === 3, 'the hand zone fans all three cards into its fan container');
  assert(
    cards.every((c) => getComputedStyle(c).position === 'relative'),
    'a playing card in the stacked fan computes to position: relative (the fan rule wins — corners stay anchored to the card)',
  );
  const zone = el.querySelector('.zone');
  assert(
    !!zone && zone.classList.contains('zone-cardfan') && getComputedStyle(zone).height === 'auto',
    'a fan zone\'s frame computes to height: auto — it grows with its rows instead of spilling over the next label',
  );
  el.remove();
}

// --- Split panes are NOT centred (Tyler, 18 Dec 2026) -------------------------
// The pane group is never centred in its window: the panes collect
// at the start of the stacking axis and whatever space the layout's
// enlarge pass (boardview.js's splitPaneLayout) could not fill
// stays at the end. The stylesheet's part of that rule is
// flex-start on both axes (the axes swap with the stacking
// direction, so the column and the .split-side row alike). jsdom
// computes no layout, so the computed flex properties are the pin
// — the same way this suite pins the card cascade. (An earlier
// draft of this change centred the panes; Tyler replaced it with
// the enlarge rule before it ever shipped.)
{
  const panes = document.createElement('div');
  panes.className = 'split-panes';
  document.body.appendChild(panes);
  const cs = getComputedStyle(panes);
  assert(cs.display === 'flex' && cs.justifyContent === 'flex-start' && cs.alignItems === 'flex-start',
    'the split panes container computes to flex-start on both axes — the arrangement is not centred, leftover stays at the end');
  panes.classList.add('split-side');
  const csSide = getComputedStyle(panes);
  assert(csSide.flexDirection === 'row' && csSide.justifyContent === 'flex-start' && csSide.alignItems === 'flex-start',
    'side-by-side panes (the .split-side row) start-align on both axes too');
  panes.remove();
}

// --- The flow grid fallback (a positioned card keeps the zone on the grid) --
{
  const placed = { ...samBid[0], id: 'px', location: { component: 'p2-bid', x: 0.3, y: 0.3 } };
  const hand = { id: 'p2-bid', kind: 'zone', label: 'Sam — hand', holds: 'card' };
  const el = render.zoneComponentEl(hand, viewFor([...samBid, placed]), {});
  document.body.appendChild(el);
  const cards = [...el.querySelectorAll('.zone-grid .piece.playing-card')];
  assert(cards.length === 3, 'a zone with a positioned card still flows its other cards into the grid');
  assert(
    cards.every((c) => getComputedStyle(c).position === 'relative'),
    'a playing card in the flow grid still computes to position: relative (the 0,4,0 grid rule wins — corners stay anchored to the card)',
  );
  el.remove();
}

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
