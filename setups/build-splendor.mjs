// Board Game Sandbox — Splendor setup generator.
//
// Emits setups/splendor.json: the Splendor game expressed ONLY in the
// sandbox's generic vocabulary (supplies, stack supplies, zones, counters,
// seats) plus a default GM brief. No game logic lives here or in the
// engine — this script just turns a published card list into setup data.
//
// CARD DATA SOURCES (verified 14 Dec 2026):
//   - seal256/splendor, assets/cards.csv — the CSV embedded below.
//     https://github.com/seal256/splendor/blob/master/assets/cards.csv
//   - andrzejchmura/splendor, src/cards.json — cross-check: the two
//     datasets are IDENTICAL as multisets (90 cards: 40/30/20 across
//     tiers I/II/III; 8/6/4 per bonus colour per tier; prestige
//     distributions T1 {0:35, 1:5}, T2 {1:10, 2:15, 3:5},
//     T3 {3:5, 4:10, 5:5}).
//   - Nobles: the NOBLES constant in seal256/splendor's
//     pysplendor/splendor.py (10 nobles, 3 prestige each: five needing
//     4+4 bonuses of two colours, five needing 3+3+3). The datasets carry
//     no noble names, so tiles are labelled "Noble 1".."Noble 10" in
//     source order rather than inventing names.
//
// CSV columns: level, bonus gem letter, points, then costs in r,g,b,w,k
// order (red, green, blue, white, black). Letters: r=red, g=green,
// b=blue, w=white, k=black. Colour mapping to this app's gems:
// white→diamond, blue→sapphire, green→emerald, red→ruby, black→onyx.
//
// Regenerate with:  node setups/build-splendor.mjs
// Decks are shuffled deterministically (fixed seeds) so regeneration is
// reproducible; the top of a deck is the END of its `pieces` stack.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CARDS_CSV = `level,gem,points,r,g,b,w,k
1,k,0,1,1,1,1,
1,k,0,1,1,2,1,
1,k,0,1,,2,2,
1,k,0,3,1,,,1
1,k,0,1,2,,,
1,k,0,,2,,2,
1,k,0,,3,,,
1,k,1,,,4,,
1,b,0,1,1,,1,1
1,b,0,2,1,,1,1
1,b,0,2,2,,1,
1,b,0,1,3,1,,
1,b,0,,,,1,2
1,b,0,,2,,,2
1,b,0,,,,,3
1,b,1,4,,,,
1,w,0,1,1,1,,1
1,w,0,1,2,1,,1
1,w,0,,2,2,,1
1,w,0,,,1,3,1
1,w,0,2,,,,1
1,w,0,,,2,,2
1,w,0,,,3,,
1,w,1,,4,,,
1,g,0,1,,1,1,1
1,g,0,1,,1,1,2
1,g,0,2,,1,,2
1,g,0,,1,3,1,
1,g,0,,,1,2,
1,g,0,2,,2,,
1,g,0,3,,,,
1,g,1,,,,,4
1,r,0,,1,1,1,1
1,r,0,,1,1,2,1
1,r,0,,1,,2,2
1,r,0,1,,,1,3
1,r,0,,1,2,,
1,r,0,2,,,2,
1,r,0,,,,3,
1,r,1,,,,4,
2,k,1,,2,2,3,
2,k,1,,3,,3,2
2,k,2,2,4,1,,
2,k,2,3,5,,,
2,k,2,,,,5,
2,k,3,,,,,6
2,b,1,3,2,2,,
2,b,1,,3,2,,3
2,b,2,,,3,5,
2,b,2,1,,,2,4
2,b,2,,,5,,
2,b,3,,,6,,
2,w,1,2,3,,,2
2,w,1,3,,3,2,
2,w,2,4,1,,,2
2,w,2,5,,,,3
2,w,2,5,,,,
2,w,3,,,,6,
2,g,1,3,2,,3,
2,g,1,,,3,2,2
2,g,2,,,2,4,1
2,g,2,,3,5,,
2,g,2,,5,,,
2,g,3,,6,,,
2,r,1,2,,,2,3
2,r,1,2,,3,,3
2,r,2,,2,4,1,
2,r,2,,,,3,5
2,r,2,,,,,5
2,r,3,6,,,,
3,k,3,3,5,3,3,
3,k,4,7,,,,
3,k,4,6,3,,,3
3,k,5,7,,,,3
3,b,3,3,3,,3,5
3,b,4,,,,7,
3,b,4,,,3,6,3
3,b,5,,,3,7,
3,w,3,5,3,3,,3
3,w,4,,,,,7
3,w,4,3,,,3,6
3,w,5,,,,3,7
3,g,3,3,,3,5,3
3,g,4,,,7,,
3,g,4,,3,6,3,
3,g,5,,3,7,,
3,r,3,,3,5,3,3
3,r,4,,7,,,
3,r,4,3,6,3,,
3,r,5,3,7,,,`;

const NOBLES_SRC = [
  '[3|r4g4]', '[3|g4b4]', '[3|b4w4]', '[3|w4k4]', '[3|k4r4]',
  '[3|r3g3b3]', '[3|b3g3w3]', '[3|b3w3k3]', '[3|w3k3r3]', '[3|k3r3g3]',
];

const GEMS = {
  emerald: { label: 'Emerald', display: 'Emeralds', color: '#1a9e54', image: '/assets/splendor/gems/emerald.svg' },
  sapphire: { label: 'Sapphire', display: 'Sapphires', color: '#2569c4', image: '/assets/splendor/gems/sapphire.svg' },
  ruby: { label: 'Ruby', display: 'Rubies', color: '#cf2e35', image: '/assets/splendor/gems/ruby.svg' },
  diamond: { label: 'Diamond', display: 'Diamonds', color: '#7d94a8', image: '/assets/splendor/gems/diamond.svg' },
  onyx: { label: 'Onyx', display: 'Onyx', color: '#2b2b30', image: '/assets/splendor/gems/onyx.svg' },
  gold: { label: 'Gold', display: 'Gold', color: '#d9a41c', image: '/assets/splendor/gems/gold.svg' },
};
const LETTER_TO_GEM = { r: 'ruby', g: 'emerald', b: 'sapphire', w: 'diamond', k: 'onyx' };
const COST_ORDER = ['diamond', 'sapphire', 'emerald', 'ruby', 'onyx'];
const ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
const TIER_BACK_COLOR = { 1: '#2e7d46', 2: '#c99612', 3: '#2456a8' };

function pip(gemKey, count) {
  const g = GEMS[gemKey];
  return { gem: gemKey, count, color: g.color, image: g.image };
}

function costPips(costByGem) {
  return COST_ORDER.filter((k) => costByGem[k] > 0).map((k) => pip(k, costByGem[k]));
}

function parseCards() {
  const lines = CARDS_CSV.trim().split('\n');
  const cards = { 1: [], 2: [], 3: [] };
  for (const line of lines.slice(1)) {
    const [level, gemLetter, points, r, g, b, w, k] = line.split(',');
    const costRaw = { r, g, b, w, k };
    const costByGem = {};
    for (const [letter, v] of Object.entries(costRaw)) {
      if (v !== '' && v != null) costByGem[LETTER_TO_GEM[letter]] = parseInt(v, 10);
    }
    const bonusGem = LETTER_TO_GEM[gemLetter];
    const tier = parseInt(level, 10);
    cards[tier].push({
      kind: 'card',
      label: `Tier ${ROMAN[tier]} · ${GEMS[bonusGem].label}`,
      tier,
      bonus: { gem: bonusGem, color: GEMS[bonusGem].color, image: GEMS[bonusGem].image },
      points: parseInt(points, 10),
      cost: costPips(costByGem),
    });
  }
  return cards;
}

function parseNobles() {
  return NOBLES_SRC.map((s, i) => {
    const m = /^\[(\d+)\|([a-z]\d+)+]$/.exec(s);
    const points = parseInt(m[1], 10);
    const costByGem = {};
    for (const pair of s.slice(s.indexOf('|') + 1, -1).matchAll(/([a-z])(\d+)/g)) {
      costByGem[LETTER_TO_GEM[pair[1]]] = parseInt(pair[2], 10);
    }
    return {
      kind: 'noble',
      label: `Noble ${i + 1}`,
      points,
      cost: costPips(costByGem),
    };
  });
}

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(arr, seed) {
  const a = [...arr];
  const rnd = mulberry32(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const BRIEF = `Splendor — 2 players. A race to 15 prestige points. Rules as published by Space Cowboys; the card and noble data are the published sets (see the setup's source note).

THE TABLE — what everything is
- The bank: six gem supplies beside the shop rows — Diamond, Sapphire, Emerald, Ruby and Onyx with 4 tokens each, Gold with 5. Gold is wild: it pays as any colour. The stock of a bank supply is what is available to take; a colour can be taken only while its supply lasts, and tokens paid back return to their supply for the other player. Each bank supply is shaded and outlined in its gem's colour, so an emptied supply still says which colour it is.
- A player's pools: each player has SIX gem supplies of their own, in the framed band along their edge of the board — five colour pools (Diamond, Sapphire, Emerald, Ruby, Onyx), one heading each of the five colour columns, and a Gold pool heading its own column at the band's left edge, each starting empty. What a player holds IS the stock of their six pools — there are no held-gem counters, and no loose token pieces to count. Taking and paying gems moves a token directly between the bank and the pool of the matching colour: one spawn out of one supply into the other, the source stock counting down and the destination stock counting up. Each pool is shaded and outlined in its colour, so an empty pool still says which colour it is.
- A player's bought cards: five bought-cards zones, one per colour, each standing directly beneath the pool of the same colour as a column. A bought card lives in the zone of its BONUS colour. The cards in a column fan downward, each card's colour and points showing at its top.
- A player's nobles: one nobles zone in the Gold pool's column, directly beneath the Gold pool. A noble tile a player wins lives there — noble tiles have no bonus colour, so they never sit in a bought-cards zone. Won nobles cascade downward in the zone, each tile's points showing at its top.
- A player's reserved cards: one reserved-cards zone in its own column beside the Gold pool's column, set apart from the five bought columns by a wider gap with a divider standing in it, and spanning the full height of the band. It is the one zone on the table titled on the zone itself: "Reserved". At most 3 cards may sit there, stacked one below another at full size in points order — no overlap, each card wholly visible.
- The shop: three tier decks (I, II, III), each with four face-up slots beside it, and a nobles row with three noble tiles face up. A noble's pips are the card BONUSES it requires (not tokens); a noble is worth 3 prestige.
- Prestige: each player's prestige counter sits on the board as a tile in the strip beside the nobles row (P1's left, P2's right) — the one counter this game uses. The current_turn marker says whose turn it is.

FLOW OF PLAY — one action per turn, then play passes:
1. Take gems: EITHER take 3 tokens of different colours, each spawned from its bank supply into your pool of that colour, OR take 2 tokens of one colour into that colour's pool — the second only if at least 4 of that colour remain in the bank before taking.
2. Buy a card: take one face-up card or one of your reserved cards. Pay its cost by spawning tokens out of your pools back into the bank supplies: each bought card you own gives a permanent bonus of its colour, paying 1 of that colour toward every cost (bonuses are never spent), and gold covers any shortfall — so the tokens you actually move are, per colour, the cost minus your bonuses in that colour (never below zero), with gold tokens covering whatever is still short. The card moves into the bought-cards zone of its bonus colour, and your prestige rises by the card's points.
3. Reserve a card: move one face-up card — or draw the top card of a deck, unseen — into your reserved zone (maximum 3 reserved), and take 1 gold token by spawning it from the bank's Gold supply into your Gold pool, if any remains.
HAND LIMIT: after your action, add up the stock across all six of your pools: if the total is more than 10 tokens, spawn the excess back to the bank as part of the same turn.
NOBLES: at the end of your turn, if your bought cards' bonuses meet a face-up noble's requirements, that noble visits you: move its tile into your nobles zone and add 3 to your prestige counter. At most one noble per turn; if two qualify, the player chooses.

WHAT THE GM CHECKS ON EACH SUBMITTED TURN
- One action only: a take, a buy, or a reserve — never a blend, and it must be the marked player's turn.
- A take: the spawns are exactly the take (3 of different colours, or 2 of one colour with at least 4 of that colour in the bank before the take), the bank held them, and each spawn's destination is the pool of that colour.
- A buy: the spawns back into the bank cover the card's cost after the buyer's bonuses, colour by colour — count what left each of the buyer's pools against what that colour owed — gold only for what bonuses and colour tokens do not cover, and no more tokens moved than owed; the card landed in the bought-cards zone of its bonus colour (a reserved buy comes out of the buyer's own reserved zone); prestige rose by exactly the card's points.
- A reserve: the card sits in the player's reserved zone, the reserved count stays at 3 or fewer, and any gold taken (at most 1) was spawned from the bank's Gold supply into the player's Gold pool, with the bank holding one to give.
- The hand limit: after the action, the player's pool stocks across all six pools total 10 or fewer — sum the six stocks, never judge by one pool alone.

SCORING AND GAME END
Prestige is the points on a player's bought cards plus 3 per noble tile won, tracked on their prestige counter. The first player to reach 15 prestige triggers the final round: play continues until both players have had the same number of turns, then the most prestige wins. Tie-break: fewer bought cards wins; still tied is a draw.

GM TABLE PROCEDURES — after approving a turn, in order:
1. Refill: for every face-up slot the turn emptied, draw the top card of that tier's deck into the slot. If that deck is empty, the slot stays empty.
2. Noble: if the player's bonuses now meet a face-up noble's requirements, move that tile into the player's nobles zone and raise their prestige counter by 3. One noble per turn; if two qualify, the player's choice stands.
3. Recount: add up the player's pool stocks across all six pools once more — the total must be 10 or fewer before play passes.
4. Pass play: set the current_turn marker to the other player and end your turn.
5. Game end: when the final round completes, announce the winner and the final prestige scores in a table note.

Derived state: each player's pool stocks (all six pools), bonuses by colour and prestige, plus the bank's remaining stock per supply — kept as running tallies, updated with every ruling.`;

// Board layout — PRESENTATION DATA ONLY. The setup declares one `board`
// surface (19 × 30.25 board units) and an `at: { x, y, w, h }` for every
// component that sits on it; the renderer draws those components in those
// slots inside a zoomable viewport. The engine never reads the geometry
// and no movement changes. The prestige counters are placed on the board
// too, as tiles in the empty strip beside the nobles row (see AT).
//
// Player bands (Tyler's layout, approved in the gallery 16 Dec 2026 —
// the gallery fixtures mirror this file exactly, pinned by the drift
// check in test/gallery.test.js). Each player's band is SEVEN COLUMNS
// inside a FRAME (generic component) that outlines the whole band and
// declares the player's seat, so the frame carries their name as a
// title on its top border once the seat is claimed; every band
// component sits 0.2 units inside the frame on every side — nothing
// touches the border — and the top frame starts 0.3 below the board's
// top edge so its border-straddling title is not clipped by the
// surface edge.
//   - Five colour columns — Diamond, Sapphire, Emerald, Ruby, Onyx
//     (the COST_ORDER sequence) — each carry that colour's gem POOL on
//     top (2 units tall: the height the pool's content needs) and,
//     directly beneath it, the bought-cards zone for that colour,
//     which declares `fan: 'vertical'`: its cards cascade downward,
//     each card's top strip (colour + points) visible, the later card
//     stacked over the earlier. The pools are SUPPLIES (generic
//     components, like the bank's): a player's holdings are the stock
//     counts of their six pool supplies, and taking/paying drags a
//     token from one supply into the other — the tactical pool-to-pool
//     feel, with no loose token pieces and no counters.
//   - The GOLD COLUMN, at the band's left edge: the Gold pool at its
//     top — where it has always sat — with the player's NOBLES ZONE
//     directly beneath it (the bought-cards row's span). Won nobles
//     live there: the zone declares the same vertical fan, so the
//     tiles cascade downward, overlapping, each tile's score showing
//     on its top strip. Noble tiles have no bonus colour, so they
//     never sit in a bought-cards zone.
//   - The RESERVED COLUMN, beside the gold column: one reserved-cards
//     zone spanning the band's FULL height (8.25 units), declaring
//     `stack: 'vertical'` — its cards (at most three) sit one below
//     another at FULL size under the on-zone "Reserved" title, no
//     overlap, each wholly visible. The stack's content — title strip
//     20px + padding + three full cards + gaps = 392px — is exactly
//     the slot's inner height, so the column fits without the band
//     growing. The reserved column is set APART from the five bought
//     columns by a noticeably wider gap (0.75 units against the usual
//     0.15) with a thin divider frame standing in it, so the reserved
//     section reads as its own separated section (Tyler, 16 Dec 2026:
//     that separation matters). The reserved zone is also the one
//     titled zone on the table — `title: 'Reserved'`, the text shown
//     ON the zone itself; every other zone declares `title: false`
//     (generic display data): no header titles anywhere else — the
//     columns read by colour.
// Player 2's band runs along the top (frame y=0.3), Player 1's along
// the bottom (frame y=21.5); between them sit the nobles row and the
// three tier rows (deck left, four slots beside it), with the BANK as
// a compact 2×3 block immediately right of the tier rows — takes are
// made while looking at the tiers, so the bank lives beside them. The
// whole shop-and-bank area packs at one tight 0.15-unit gutter —
// between the shop items, between the rows, and between the shop and
// the bank alike — so it reads as one compact area (see BANK_AT).
// Every gem pool — the bank supplies, each player's five colour pools
// and their Gold pool — declares its gem's `color` (generic display
// data, the component's own declaration and nothing inferred): the
// rendered pool is shaded and outlined in that colour, so an EMPTY
// pool still says which colour it is. The bought-cards zones declare
// their colour the same way — the colour of card that belongs in the
// column — so an empty card zone is shaded in its colour too; the
// reserved and nobles zones declare no colour (reserved holds any
// colour; the nobles zone reads by its place and its tiles). Every
// gem supply also declares a friendly `displayName` (generic display
// data): the pool displays as "Diamonds", "Rubies", "Gold"… with its
// stock shown as a bold count beside the gem ("2x ◆"), or "Empty" —
// the underlying labels ("Player 1 — Diamond pool", "Diamond gems")
// stay as the components' names for everything internal. The card
// zones declare `holds: 'card'` and their `at` rects are MAXIMA — the
// renderer frames them tight around the cards actually in them (see
// "Tight card zones" in web/render.js), so an empty slot is one
// card-sized outline. A bought column (2.4 × 6 units) fans five cards
// at the full cascade step before the step starts to shrink.
const BOARD = { id: 'table-board', kind: 'board', label: 'Splendor table', width: 19, height: 30.25 };
const TIER_Y = { 3: 12.1, 2: 15.15, 1: 18.2 };
const COLUMN_ORDER = ['diamond', 'sapphire', 'emerald', 'ruby', 'onyx'];
const GOLD_X = 0.2;
const RESERVED_X = 2.75;
const COL_X = {};
COLUMN_ORDER.forEach((key, i) => { COL_X[key] = Math.round((5.9 + 2.55 * i) * 100) / 100; });
const BAND_Y = { 2: { pool: 0.5, cards: 2.75 }, 1: { pool: 21.7, cards: 23.95 } };
// The band frames: each spans its player's seven columns (x 0–18.5)
// plus the 0.2 margin every component keeps inside it, over the pools
// and cards rows (8.65 tall). P2's frame starts 0.3 below the board's
// top edge so its seat title, which straddles the border, is not
// clipped by the surface edge; P1's frame ends 0.1 above the board's
// bottom edge. The divider frames stand centred in the reserved gap
// (x 5.15–5.9), running the band's content height between the frames'
// inner edges.
const FRAME_AT = {
  2: { x: 0, y: 0.3, w: 18.7, h: 8.65 },
  1: { x: 0, y: 21.5, w: 18.7, h: 8.65 },
};
const DIVIDER_AT = {
  2: { x: 5.485, y: 0.5, w: 0.08, h: 8.25 },
  1: { x: 5.485, y: 21.7, w: 0.08, h: 8.25 },
};
const AT = {
  'noble-deck': { x: 0, y: 9.05, w: 2, h: 2.9 },
  nobles: { x: 2.15, y: 9.05, w: 6, h: 2.9 },
  // The prestige counters sit ON the board as tiles in the one empty
  // stretch of the approved layout — the strip right of the nobles
  // row, level with it — one tile per player, P1 left, P2 right, each
  // labelled with its player's name by the seat rule. (The player
  // bands are packed exactly edge to edge in the approved layout, so
  // a tile inside a band could only overlap a pool or a card zone;
  // the scoreboard strip changes no approved placement.)
  'p1-prestige': { x: 8.45, y: 9.2, w: 4.9, h: 2.6 },
  'p2-prestige': { x: 13.55, y: 9.2, w: 4.9, h: 2.6 },
  'p1-frame': FRAME_AT[1], 'p2-frame': FRAME_AT[2],
  'p1-divider': DIVIDER_AT[1], 'p2-divider': DIVIDER_AT[2],
};
for (const p of [1, 2]) {
  const band = BAND_Y[p];
  AT[`p${p}-gems-gold`] = { x: GOLD_X, y: band.pool, w: 2.4, h: 2 };
  AT[`p${p}-nobles`] = { x: GOLD_X, y: band.cards, w: 2.4, h: 6 };
  AT[`p${p}-reserved`] = { x: RESERVED_X, y: band.pool, w: 2.4, h: 8.25 };
  for (const key of COLUMN_ORDER) {
    AT[`p${p}-gems-${key}`] = { x: COL_X[key], y: band.pool, w: 2.4, h: 2 };
    AT[`p${p}-cards-${key}`] = { x: COL_X[key], y: band.cards, w: 2.4, h: 6 };
  }
}
// The bank: a 2 × 3 block immediately right of the tier rows. The
// whole shop-and-bank area packs at one tight gutter (0.15 units,
// tightened from 0.25 between the shop items and 0.75 between the
// shop and the bank, Tyler 16 Dec 2026): deck → first slot 0.15,
// slot → slot 0.15, the last slot ends at x=11.6 and the bank starts
// 0.15 later at x=11.75, its own columns 0.15 apart, ending at
// x=17.1. Vertically the same packing: the nobles row sits at y=9.05,
// the tier rows run at a 3.05 pitch from y=12.1, and the bank's rows
// at a 2.4 pitch from the same top.
const BANK_AT = {
  emerald: { x: 11.75, y: 12.1 }, sapphire: { x: 14.5, y: 12.1 },
  ruby: { x: 11.75, y: 14.5 }, diamond: { x: 14.5, y: 14.5 },
  onyx: { x: 11.75, y: 16.9 }, gold: { x: 14.5, y: 16.9 },
};
for (const [key, pos] of Object.entries(BANK_AT)) {
  AT[`gem-${key}`] = { ...pos, w: 2.6, h: 2.25 };
}
for (const tier of [1, 2, 3]) {
  AT[`deck-${tier}`] = { x: 0, y: TIER_Y[tier], w: 2, h: 2.9 };
  for (let slot = 1; slot <= 4; slot++) {
    AT[`tier-${tier}-slot-${slot}`] = { x: 2.15 + (slot - 1) * 2.4, y: TIER_Y[tier], w: 2.25, h: 2.9 };
  }
}

function build() {
  const cards = parseCards();
  const nobles = parseNobles();
  const events = [];
  const add = (component) => {
    const at = AT[component.id];
    events.push({
      type: 'component_added',
      payload: { component: at ? { ...component, at } : component },
    });
  };
  const spawn = (fromSupply, component, pos) =>
    events.push({
      type: 'piece_spawned',
      payload: { fromSupply, to: pos ? { component, ...pos } : { component } },
    });

  // The board surface itself — everything below is placed on it.
  events.push({ type: 'component_added', payload: { component: BOARD } });

  // Player-area frames (generic `frame` components): one outline
  // around each player's whole band, and a thin divider frame in the
  // reserved gap of each band. Outlines only — no pointer
  // interception; the renderer draws them behind the band's slots.
  // The band frame declares its player's seat (generic display data,
  // like every player component below): the renderer draws that
  // seat's name as a title on the frame's top border — the claiming
  // player's username once claimed — so each player can see whose
  // area is whose. The divider declares no seat and stays untitled.
  for (const p of [1, 2]) {
    add({ id: `p${p}-frame`, kind: 'frame', label: `Player ${p} area`, seat: `P${p}` });
    add({ id: `p${p}-divider`, kind: 'frame', label: `Player ${p} reserved divider` });
  }

  // Bank — six gem supplies (2-player counts: 4 per colour, 5 gold).
  // Each supply declares its gem's colour at the component level (the
  // generic pool-colour declaration): the rendered supply is shaded
  // and outlined in that colour, empty or not.
  for (const key of ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx']) {
    add({
      id: `gem-${key}`, kind: 'supply', label: `${GEMS[key].label} gems`, displayName: GEMS[key].display, count: 4, color: GEMS[key].color,
      piece: { kind: 'gem', label: GEMS[key].label, color: GEMS[key].color, image: GEMS[key].image },
    });
  }
  add({
    id: 'gem-gold', kind: 'supply', label: 'Gold gems (wild)', displayName: GEMS.gold.display, count: 5, color: GEMS.gold.color,
    piece: { kind: 'gem', label: 'Gold', color: GEMS.gold.color, image: GEMS.gold.image },
  });

  // Card decks — stack supplies; the display prototype is the deck's back.
  // `shuffle: true` is generic config data: the engine randomises the
  // stack when a table is CREATED (see shuffledSetupEvents in
  // shared/engine.js), so every new game deals different cards. The
  // seeded order baked here stays deterministic — fixtures, the gallery
  // and validation rely on the file, never on a live deal.
  for (const tier of [1, 2, 3]) {
    add({
      id: `deck-${tier}`, kind: 'supply', label: `Tier ${ROMAN[tier]} deck`,
      shuffle: true,
      piece: {
        kind: 'card-back', label: `Tier ${ROMAN[tier]}`,
        color: TIER_BACK_COLOR[tier], image: `/assets/splendor/backs/card-back-${tier}.svg`,
      },
      pieces: shuffled(cards[tier], 1400 + tier),
    });
  }
  // Nobles deck — all 10 tiles, 3 dealt face up for 2 players. It
  // declares `shuffle: true` like the tier decks: which three nobles
  // a game draws (and in what order) is part of the game setup, so
  // the engine re-randomises this stack at creation too.
  add({
    id: 'noble-deck', kind: 'supply', label: 'Nobles deck',
    shuffle: true,
    piece: { kind: 'noble-back', label: 'Noble', color: '#4a2d6e', image: '/assets/splendor/backs/noble-back.svg' },
    pieces: shuffled(nobles, 1410),
  });

  // Zones and player pools — nobles, face-up slots, and per player the
  // seven columns: five colour columns (that colour's gem POOL above
  // its bought-cards zone), the Gold column (the Gold pool above the
  // player's NOBLES zone) and the reserved column set apart behind the
  // divider. The card areas declare `holds: 'card'` (generic config
  // data): on the board their frames render tight around their cards
  // instead of filling their whole declared rect. The bought-cards
  // zones declare `fan: 'vertical'` (generic display data): their
  // cards cascade downward in the column. The gem pools are SUPPLIES
  // (generic components) starting at count 0: a player's holdings are
  // their pools' stock counts, and a take or a payment is one spawn
  // between the bank supply and the pool of the matching colour. Every
  // pool declares its gem's `color` at the component level, so the
  // rendered pool is shaded and outlined in that colour, empty or not;
  // the bought-cards zones declare their colour too (the reserved and
  // nobles zones declare none — reserved holds any colour, and the
  // nobles zone reads by its place and its tiles). Every gem supply
  // declares its friendly `displayName` — what the pool displays as —
  // while its label stays the underlying name.
  // Every zone declares `title: false` (generic display data) — no
  // header titles on this table — EXCEPT the reserved zones, which
  // declare `title: 'Reserved'`: that text renders ON the zone itself.
  //
  // The bought-cards zones declare the arrival order (generic config
  // data, display-only): `sort: 'arrival'` — cards line up in the
  // order they were bought, oldest at the top of the fan, the latest
  // purchase at its front (the bottom of the cascade, fully visible,
  // cost and all), so the newest card is the one that reads at a
  // glance. (Tyler, 17 Dec 2026 — this replaces the earlier key sort:
  // bonus colour, then points, then tier.)
  //
  // The nobles zones declare the SAME vertical fan as the bought
  // columns and their own sort — points ascending, then the tile's
  // label — so won nobles cascade downward in a deterministic order,
  // each tile's score showing on its top strip.
  //
  // The reserved zones declare `stack: 'vertical'` (generic display
  // data) — NOT a fan: their cards sit one below another at FULL size
  // under the on-zone title, no overlap, each wholly visible, in
  // their own sort (points ascending, then tier, then bonus colour).
  // A stack's step never shrinks, so three reserved cards exactly
  // fill the zone's full-band-height slot (see the layout note).
  // Audit of the table's other card-holding zones: the tier slots and
  // the shop nobles zone hold POSITIONED pieces only (one card per
  // slot, dealt to a spot), where the fan/stack by design keep their
  // spots — a display declaration stands on every zone where cards
  // accumulate unpositioned: the bought columns (fan), the nobles
  // zones (fan) and the reserved zones (stack).
  const NOBLES_SORT = ['points', 'label'];
  const RESERVED_SORT = [
    'points', 'tier',
    { key: 'bonus.gem', order: ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx'] },
  ];
  add({ id: 'nobles', kind: 'zone', label: 'Nobles', holds: 'card', title: false });
  for (const tier of [3, 2, 1]) {
    for (let slot = 1; slot <= 4; slot++) {
      add({ id: `tier-${tier}-slot-${slot}`, kind: 'zone', label: `Tier ${ROMAN[tier]} — slot ${slot}`, holds: 'card', title: false });
    }
  }
  // Each player's areas declare the seat they belong to (`seat` —
  // config data): once that seat is claimed, the labels show the
  // player's name in place of "Player N" / "PN", in the moves list
  // alike (the board shows no zone titles on this table).
  for (const p of [1, 2]) {
    for (const key of COLUMN_ORDER) {
      add({
        id: `p${p}-gems-${key}`, kind: 'supply', label: `Player ${p} — ${GEMS[key].label} pool`,
        displayName: GEMS[key].display,
        count: 0, color: GEMS[key].color, seat: `P${p}`,
        piece: { kind: 'gem', label: GEMS[key].label, color: GEMS[key].color, image: GEMS[key].image },
      });
      add({ id: `p${p}-cards-${key}`, kind: 'zone', label: `Player ${p} — ${GEMS[key].label} cards`, holds: 'card', fan: 'vertical', sort: 'arrival', seat: `P${p}`, title: false, color: GEMS[key].color });
    }
    add({
      id: `p${p}-gems-gold`, kind: 'supply', label: `Player ${p} — Gold pool`,
      displayName: GEMS.gold.display,
      count: 0, color: GEMS.gold.color, seat: `P${p}`,
      piece: { kind: 'gem', label: 'Gold', color: GEMS.gold.color, image: GEMS.gold.image },
    });
    add({ id: `p${p}-nobles`, kind: 'zone', label: `Player ${p} — Nobles`, holds: 'card', fan: 'vertical', sort: NOBLES_SORT, seat: `P${p}`, title: false });
    add({ id: `p${p}-reserved`, kind: 'zone', label: `Player ${p} — reserved cards`, holds: 'card', stack: 'vertical', sort: RESERVED_SORT, seat: `P${p}`, title: 'Reserved' });
  }

  // Counters — prestige only, placed on the board as tiles (see AT).
  // Held gems are NOT counters in Splendor: they are the stock of the
  // player's own pool supplies, spawned between the bank and the
  // pools (see the brief).
  for (const p of [1, 2]) {
    add({ id: `p${p}-prestige`, kind: 'counter', label: `P${p} Prestige`, value: 0, min: 0, seat: `P${p}` });
  }

  // Deal — four face-up cards per tier, three nobles. The spawn positions
  // are the in-zone fractions the renderer already honours: cards centred
  // in their slots, the three nobles spread across their zone.
  for (const tier of [1, 2, 3]) {
    for (let slot = 1; slot <= 4; slot++) {
      spawn(`deck-${tier}`, `tier-${tier}-slot-${slot}`, { x: 0.28, y: 0.1 });
    }
  }
  [0.02, 0.35, 0.68].forEach((x) => spawn('noble-deck', 'nobles', { x, y: 0.05 }));

  return {
    id: 'splendor',
    name: 'Splendor',
    meta: {
      source:
        'Card data: seal256/splendor assets/cards.csv (github.com/seal256/splendor), cross-validated as an identical multiset against andrzejchmura/splendor src/cards.json — 90 cards (40/30/20). Nobles: the NOBLES list in seal256/splendor pysplendor/splendor.py (10 nobles, 3 prestige each).',
      generatedBy: 'setups/build-splendor.mjs — regenerate with: node setups/build-splendor.mjs',
      notes:
        'Decks are deterministically shuffled (fixed seeds) at generation time; the top of each deck is the END of its pieces stack. All four decks — the three tier decks and the noble deck — declare `shuffle: true`: the engine re-randomises each stack every time a table is created, so each new game deals different cards and draws a different three nobles from the ten. Noble tiles are labelled Noble 1..10 in source order — the source datasets carry no tile names. The board component and the components\' `at` placements are presentation data for the zoomable board view; the prestige counters are placed on the board as tiles in the empty strip right of the nobles row (P1 left, P2 right) — the bands themselves are packed exactly as approved, so the tiles take the one stretch of canvas the approved layout leaves empty, and no approved placement moves. Held gems are the stock of the player\'s own on-board per-colour pool SUPPLIES (count 0 at setup), not counters and not loose pieces: a take or payment is one spawn between the bank supply and the pool of the matching colour. Layout (16 Dec 2026): each player\'s band is seven columns inside a frame that outlines the whole band — five colour columns (that colour\'s pool, 2 units tall, above its bought-cards zone), the Gold column (the Gold pool above the player\'s nobles zone, where won nobles live) and the reserved column spanning the band\'s full height, set apart from the bought columns by a wider gap with a thin divider frame in it; every band component sits 0.2 units inside its frame. Display declarations, all generic: every gem pool (bank supplies included) declares its gem\'s `color` on the component itself and renders shaded/outlined in it (declared only — nothing is inferred from prototypes or contents), and the bought-cards zones declare their colour the same way, so an empty card zone is shaded in the colour of card that belongs there (the reserved and nobles zones declare no colour — reserved holds any colour, and the nobles zone reads by its place and its tiles); every gem supply declares a friendly `displayName` (\'Diamonds\', \'Rubies\', \'Gold\'…) — the name the pool displays as, its stock shown as a bold count beside the gem or \'Empty\' — while the underlying labels stay the components\' names for ids, action text and the GM; the bought-cards zones declare `fan: \'vertical\'` (cards cascade downward) and a display-only arrival order (`sort: \'arrival\'` — the cards line up in the order they were bought, the latest purchase at the front of the fan, fully visible); the nobles zones declare the same fan with their own sort (points, then label), so won nobles cascade downward, each tile\'s score showing on its top strip; the reserved zones declare `stack: \'vertical\'` — their cards sit one below another at full size, no overlap, each wholly visible — with their own sort (points, then tier, then bonus colour); every zone declares `title: false` (no header titles) except the reserved zones, which declare `title: \'Reserved\'` — that text shown on the zone itself. Each player\'s pools, zones, prestige counter and band frame declare `seat` (the seat they belong to): once the seat is claimed, labels and action texts show the player\'s name in place of the seat\'s, and the frame carries that name as its title on its top border.',
    },
    brief: BRIEF,
    seats: [
      { id: 'P1', label: 'Player 1' },
      { id: 'P2', label: 'Player 2' },
    ],
    // Canvas views + split layout (approved by Tyler 18 Dec 2026, live
    // flip of the gallery draft): rendering declarations only — the
    // main view is the shared strip between the player frames; each
    // player view is exactly its seat's frame rect. Pane 2 binds both
    // player views (switcher + Mine); hard clip.
    views: [
      { id: 'main', name: 'Main board', rect: { x: 0, y: 8.95, w: 19, h: 12.55 } },
      { id: 'p1', name: 'Player 1', seat: 'P1', rect: { x: 0, y: 21.5, w: 18.7, h: 8.65 } },
      { id: 'p2', name: 'Player 2', seat: 'P2', rect: { x: 0, y: 0.3, w: 18.7, h: 8.65 } },
    ],
    split: { clip: 'hard', panes: [{ views: ['main'] }, { views: ['p1', 'p2'] }] },
    events,
  };
}

const setup = build();
const counts = { 1: 0, 2: 0, 3: 0 };
for (const ev of setup.events) {
  const c = ev.payload.component;
  if (ev.type === 'component_added' && c && Array.isArray(c.pieces) && c.id.startsWith('deck-')) {
    counts[c.id.slice(-1)] = c.pieces.length;
  }
}
if (counts[1] !== 40 || counts[2] !== 30 || counts[3] !== 20) {
  throw new Error(`deck sizes wrong: ${JSON.stringify(counts)} (want 40/30/20)`);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'splendor.json');
await writeFile(out, JSON.stringify(setup, null, 1) + '\n');
console.log(`wrote ${out} — decks 40/30/20, ${setup.events.length} setup events`);
