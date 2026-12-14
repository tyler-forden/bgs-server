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
  emerald: { label: 'Emerald', color: '#1a9e54', image: '/assets/splendor/gems/emerald.svg' },
  sapphire: { label: 'Sapphire', color: '#2569c4', image: '/assets/splendor/gems/sapphire.svg' },
  ruby: { label: 'Ruby', color: '#cf2e35', image: '/assets/splendor/gems/ruby.svg' },
  diamond: { label: 'Diamond', color: '#7d94a8', image: '/assets/splendor/gems/diamond.svg' },
  onyx: { label: 'Onyx', color: '#2b2b30', image: '/assets/splendor/gems/onyx.svg' },
  gold: { label: 'Gold', color: '#d9a41c', image: '/assets/splendor/gems/gold.svg' },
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

const BRIEF = `Splendor — 2 players. A race to 15 prestige points.

THE TABLE
- Bank: six gem supplies (4 tokens per colour, 5 gold). Gold is wild — it pays as any colour.
- Decks: Tier I / II / III decks are stacks — drawing deals the top card. Four face-up slots per tier.
- Nobles: three noble tiles face up. A noble's pips are the card BONUSES it requires (not tokens); a noble is worth 3 prestige.
- Side-panel counters are the record of held gems: each player has a gem counter per colour and a prestige counter. Taking or paying gems is recorded as counter_changed movements. A colour's available count is its bank pool minus both players' held counters of that colour (gold likewise).

A TURN — one action, then play passes:
1. Take gems: EITHER 3 tokens of different colours, OR 2 of one colour if that colour's available count is at least 4 before taking. Adjust your gem counters.
2. Buy a card: take one face-up card or one of your reserved cards. Its cost is paid from your held gems; each bought card you own gives a permanent bonus of its colour, paying 1 of that colour toward every cost (bonuses are never spent); gold covers any shortfall. Move the card to your bought-cards area, lower your gem counters by the tokens you actually paid, raise your prestige counter by the card's points, and refill the empty face-up slot from that tier's deck (spawn from the deck supply into the slot).
3. Reserve a card: move one face-up card — or draw the top card of a deck — into your reserved area (maximum 3 reserved), and take 1 gold if any is available (+1 gold counter). Refill any face-up slot you took from.

HAND LIMIT: after your action, if you hold more than 10 gems in total, return the excess (lower your counters) as part of the same turn.

NOBLES: at the end of your turn, if your bought cards' bonuses meet a face-up noble's requirements, that noble visits you: move its tile to your bought-cards area and add 3 to your prestige counter. At most one noble per turn; if two qualify, the player chooses (annotate the choice).

WINNING: the first player to reach 15 prestige triggers the final round — play continues until both players have had the same number of turns, then the most prestige wins. Tie-break: fewer bought cards wins; still tied is a draw.

GM DUTIES (GM-run tables): approve each submitted turn after checking it against the rules above (one action per turn; takes within the available pool; payments cover the cost after bonuses, gold wild; the hand limit observed). Track nothing the table doesn't show — the counters, zones and ledger are the whole record. Refill face-up slots and move noble tiles as part of the approved turn when the player's own movements didn't. Pass play with the current_turn marker. When the game ends, annotate the winner and the final prestige scores.`;

// Board layout — PRESENTATION DATA ONLY. The setup declares one `board`
// surface (16 × 23 board units) and an `at: { x, y, w, h }` for every
// component that sits on it; the renderer draws those components in those
// slots inside a zoomable viewport. The engine never reads the geometry,
// no movement changes, and the counters stay off the board (side panel).
// Geometry: bank down the right edge; the nobles and Player 2's reserved
// cards along the top, Player 2's bought cards in a band beneath them;
// the three tier rows (deck left, four face-up slots beside it) down the
// middle; Player 1's areas along the bottom. The card zones declare
// `holds: 'card'` and their `at` rects are sized as MAXIMA at card
// proportions — the renderer frames them tight around the cards actually
// in them (see "Tight card zones" in web/render.js), so an empty slot is
// one card-sized outline, not a sprawling empty rect.
const BOARD = { id: 'table-board', kind: 'board', label: 'Splendor table', width: 16, height: 23 };
const TIER_Y = { 3: 8, 2: 11.75, 1: 15.5 };
const AT = {
  nobles: { x: 2.25, y: 0, w: 6, h: 3.5 },
  'noble-deck': { x: 0, y: 0, w: 2, h: 3.5 },
  'p2-cards': { x: 0, y: 4, w: 13, h: 3.5 },
  'p2-reserved': { x: 8.5, y: 0, w: 4.75, h: 3.5 },
  'p1-reserved': { x: 0, y: 19.5, w: 5, h: 3.5 },
  'p1-cards': { x: 5.25, y: 19.5, w: 7.75, h: 3.5 },
};
['emerald', 'sapphire', 'ruby', 'diamond', 'onyx', 'gold'].forEach((key, i) => {
  AT[`gem-${key}`] = { x: 13.5, y: i * 2.75, w: 2.5, h: 2.5 };
});
for (const tier of [1, 2, 3]) {
  AT[`deck-${tier}`] = { x: 0, y: TIER_Y[tier], w: 2, h: 3.5 };
  for (let slot = 1; slot <= 4; slot++) {
    AT[`tier-${tier}-slot-${slot}`] = { x: 2.25 + (slot - 1) * 2.75, y: TIER_Y[tier], w: 2.5, h: 3.5 };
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

  // Bank — six gem supplies (2-player counts: 4 per colour, 5 gold).
  for (const key of ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx']) {
    add({
      id: `gem-${key}`, kind: 'supply', label: `${GEMS[key].label} gems`, count: 4,
      piece: { kind: 'gem', label: GEMS[key].label, color: GEMS[key].color, image: GEMS[key].image },
    });
  }
  add({
    id: 'gem-gold', kind: 'supply', label: 'Gold gems (wild)', count: 5,
    piece: { kind: 'gem', label: 'Gold', color: GEMS.gold.color, image: GEMS.gold.image },
  });

  // Card decks — stack supplies; the display prototype is the deck's back.
  for (const tier of [1, 2, 3]) {
    add({
      id: `deck-${tier}`, kind: 'supply', label: `Tier ${ROMAN[tier]} deck`,
      piece: {
        kind: 'card-back', label: `Tier ${ROMAN[tier]}`,
        color: TIER_BACK_COLOR[tier], image: `/assets/splendor/backs/card-back-${tier}.svg`,
      },
      pieces: shuffled(cards[tier], 1400 + tier),
    });
  }
  // Nobles deck — all 10 tiles, 3 dealt face up for 2 players.
  add({
    id: 'noble-deck', kind: 'supply', label: 'Nobles deck',
    piece: { kind: 'noble-back', label: 'Noble', color: '#4a2d6e', image: '/assets/splendor/backs/noble-back.svg' },
    pieces: shuffled(nobles, 1410),
  });

  // Zones — nobles, face-up slots, per-player reserved/bought areas.
  // Every one of them holds cards, so each declares `holds: 'card'`
  // (generic config data): on the board their frames render tight around
  // their cards instead of filling their whole declared rect.
  add({ id: 'nobles', kind: 'zone', label: 'Nobles', holds: 'card' });
  for (const tier of [3, 2, 1]) {
    for (let slot = 1; slot <= 4; slot++) {
      add({ id: `tier-${tier}-slot-${slot}`, kind: 'zone', label: `Tier ${ROMAN[tier]} — slot ${slot}`, holds: 'card' });
    }
  }
  for (const p of [1, 2]) {
    add({ id: `p${p}-cards`, kind: 'zone', label: `Player ${p} — bought cards`, holds: 'card' });
    add({ id: `p${p}-reserved`, kind: 'zone', label: `Player ${p} — reserved cards`, holds: 'card' });
  }

  // Counters — per-player held gems per colour + prestige.
  for (const p of [1, 2]) {
    for (const key of ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx', 'gold']) {
      add({ id: `p${p}-gem-${key}`, kind: 'counter', label: `P${p} ${GEMS[key].label}`, value: 0, min: 0 });
    }
    add({ id: `p${p}-prestige`, kind: 'counter', label: `P${p} Prestige`, value: 0, min: 0 });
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
        'Decks are deterministically shuffled (fixed seeds) at generation time; the top of each deck is the END of its pieces stack. Noble tiles are labelled Noble 1..10 in source order — the source datasets carry no tile names. The board component and the components\' `at` placements are presentation data for the zoomable board view; the counters deliberately carry no placement (side panel).',
    },
    brief: BRIEF,
    seats: [
      { id: 'P1', label: 'Player 1' },
      { id: 'P2', label: 'Player 2' },
    ],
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
