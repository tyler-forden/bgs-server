// Board Game Sandbox — classic deck tests.
//
// The classic deck (setups/deck.mjs) is a reusable asset set: the
// standard 52 cards, each prototype declaring rank, suit, suit glyph and
// colour (red for hearts/diamonds, black for spades/clubs). These tests
// pin the definition itself — exactly 52 unique cards, correct suits,
// ranks and colours — and the 36-card pack Ninety-nine deals from.
//
// Run:  node test/deck.test.js

import { classicDeck, pack36, CARD_BACK, SUITS, RANKS, NINETYNINE_RANKS, RANK_ORDER } from '../setups/deck.mjs';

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

const deck = classicDeck();
assert(deck.length === 52, 'the classic deck contains exactly 52 cards');
const keys = deck.map((c) => `${c.rank}-${c.suit}`);
assert(new Set(keys).size === 52, 'every card is unique (no duplicate rank/suit pair)');

const bySuit = Object.fromEntries(SUITS.map((s) => [s.id, deck.filter((c) => c.suit === s.id)]));
assert(SUITS.length === 4 && Object.values(bySuit).every((cards) => cards.length === 13),
  'each of the four suits has 13 cards');
assert(Object.values(bySuit).every((cards) =>
  RANKS.every((rank) => cards.some((c) => c.rank === rank))),
  'each suit runs through all 13 ranks, ace high down to two');
assert(deck.every((c) => c.kind === 'playing-card' && typeof c.rank === 'string' &&
  typeof c.suitGlyph === 'string' && typeof c.color === 'string'),
  'every prototype declares the playing-card asset shape (rank, suitGlyph, color)');
assert(deck.filter((c) => c.suit === 'hearts' || c.suit === 'diamonds').every((c) => c.color === '#c0272d') &&
  deck.filter((c) => c.suit === 'spades' || c.suit === 'clubs').every((c) => c.color === '#23232a'),
  'hearts and diamonds declare red; spades and clubs declare black');
assert(deck.every((c) => c.suitGlyph === SUITS.find((s) => s.id === c.suit).glyph),
  'each card carries its suit\'s glyph (♠♥♦♣)');
assert(deck.every((c) => c.label === `${c.rank}${c.suitGlyph}`),
  'each card\'s label is its rank and glyph (e.g. A♠)');

const pack = pack36();
assert(pack.length === 36 && new Set(pack.map((c) => `${c.rank}-${c.suit}`)).size === 36,
  'the Ninety-nine pack is 36 unique cards');
assert(pack.every((c) => NINETYNINE_RANKS.includes(c.rank)) &&
  SUITS.every((s) => pack.filter((c) => c.suit === s.id).length === 9),
  'the pack is ranks A K Q J 10 9 8 7 6 in each suit (9 per suit)');

assert(CARD_BACK.kind === 'card-back' && CARD_BACK.image === '/assets/cards/card-back.svg',
  'the deck\'s display prototype is the generic card back asset');

// Canonical order indices: every prototype declares where its suit and
// rank sit when a zone sorts by them (the data a hand zone's
// `sort: ['suitOrder', 'rankOrder']` reads).
assert(SUITS.every((s) => typeof s.order === 'number') &&
  Object.fromEntries(SUITS.map((s) => [s.id, s.order])).clubs === 0 &&
  Object.fromEntries(SUITS.map((s) => [s.id, s.order])).hearts === 1 &&
  Object.fromEntries(SUITS.map((s) => [s.id, s.order])).spades === 2 &&
  Object.fromEntries(SUITS.map((s) => [s.id, s.order])).diamonds === 3,
  'the suits declare a canonical order (clubs, hearts, spades, diamonds — the Ninety-nine suit code, high first)');
assert(deck.every((c) => c.suitOrder === SUITS.find((s) => s.id === c.suit).order &&
  c.rankOrder === RANK_ORDER[c.rank]),
  'every prototype carries its suitOrder and rankOrder from the declared tables');
assert(RANK_ORDER['6'] === 6 && RANK_ORDER['10'] === 10 && RANK_ORDER.J === 11 &&
  RANK_ORDER.Q === 12 && RANK_ORDER.K === 13 && RANK_ORDER.A === 14 && RANK_ORDER['2'] === 2,
  'rank order runs at face value with jack 11, queen 12, king 13, ace 14');
assert(pack.every((c) => typeof c.suitOrder === 'number' && typeof c.rankOrder === 'number'),
  'the 36-card pack carries the order indices too (they ride on the prototypes)');

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
