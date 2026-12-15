// The classic deck — a reusable asset set for the Board Game Sandbox.
//
// The standard 52-card French-suited deck, defined ONCE here as data so
// any game config can deal from it. Each card is a prototype in the
// sandbox's asset model: it declares its `rank`, its `suit`, the
// `suitGlyph` the renderer draws, and its `color` — red for hearts and
// diamonds, black for spades and clubs. The renderer draws the face
// from those declarations (rank + glyph in the corners, glyph large in
// the centre, over the light tint of the declared colour — the generic
// card-face rule in web/render.js); a prototype that later declares an
// `image` gets that image as its face instead, like every other asset.
//
// The deck is a stack supply like the Splendor decks: a config puts the
// cards it uses into a supply's `pieces` stack (the top of the deck is
// the END of the stack) with CARD_BACK as the display prototype, and
// dealing is spawning from it into hand zones.
//
// Games rarely use all 52: Ninety-nine, for instance, plays with the
// 36-card pack — ranks A K Q J 10 9 8 7 6 in each suit (see
// build-ninetynine.mjs, which cites its rules source).

// Each suit also declares its canonical `order` — where the suit sits
// when a hand is sorted by suit. The order follows the suit values of
// Ninety-nine's bidding code (clubs 3, hearts 2, spades 1, diamonds 0 —
// see build-ninetynine.mjs), highest code first; it is declared data, so
// a zone's sort declaration can lean on it without the renderer knowing
// anything about suits.
export const SUITS = [
  { id: 'spades', glyph: '♠', color: '#23232a', order: 2 },
  { id: 'hearts', glyph: '♥', color: '#c0272d', order: 1 },
  { id: 'diamonds', glyph: '♦', color: '#c0272d', order: 3 },
  { id: 'clubs', glyph: '♣', color: '#23232a', order: 0 },
];

export const RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];

// The canonical rank order as numbers: pip ranks at face value, jack 11,
// queen 12, king 13, ace 14 (ace high). Declared here so a sorted hand
// can run 6, 7, 8 … K, A without anything interpreting rank strings.
export const RANK_ORDER = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10,
  J: 11, Q: 12, K: 13, A: 14,
};

// All 52 card prototypes, suit by suit, ace high down to two. Each
// prototype carries its suit's and rank's canonical order indices
// (`suitOrder`, `rankOrder`) alongside the display fields, so a zone
// declaring `sort: ['suitOrder', 'rankOrder']` lines a hand up by suit,
// ascending rank, from data alone.
export function classicDeck() {
  const cards = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      cards.push({
        kind: 'playing-card',
        label: `${rank}${suit.glyph}`,
        rank,
        suit: suit.id,
        suitGlyph: suit.glyph,
        color: suit.color,
        suitOrder: suit.order,
        rankOrder: RANK_ORDER[rank],
      });
    }
  }
  return cards;
}

// The display prototype for a face-down deck: a simple generic card
// back (an SVG asset, replaceable like any other declared image).
export const CARD_BACK = {
  kind: 'card-back', label: 'Deck', color: '#7a1f2b',
  image: '/assets/cards/card-back.svg',
};

// The 36-card pack Ninety-nine is played with: ranks A K Q J 10 9 8 7 6.
export const NINETYNINE_RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6'];
export function pack36() {
  return classicDeck().filter((c) => NINETYNINE_RANKS.includes(c.rank));
}
