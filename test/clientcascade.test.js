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
