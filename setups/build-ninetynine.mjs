// Ninety-nine setup generator — builds setups/ninetynine.json (3 players)
// and setups/ninetynine-dummy.json (2 players + dummy) from the classic
// deck defined in setups/deck.mjs.
//
// Rules source: David Parlett's Ninety-nine, as described at pagat.com —
// https://www.pagat.com/exact/99.html (the inventor's own description,
// revised rules). Nothing here is invented: the 36-card pack, the
// suit-code bidding, the premium bids, the trump progression and the
// scoring in the briefs below all follow that page, including the
// two-player dummy rules (dummy's top three cards are its bid; the
// first deal is clubs trump; either or both may declare, neither may
// reveal).
//
// Regenerate with: node setups/build-ninetynine.mjs
// The pack is shuffled deterministically (fixed seeds) so regeneration
// is reproducible; the top of the deck is the END of its pieces stack.

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pack36, CARD_BACK } from './deck.mjs';

const here = dirname(fileURLToPath(import.meta.url));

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

// Board layout — PRESENTATION DATA ONLY (same convention as Splendor):
// one board surface, an `at` rect per placed component, counters in the
// side panel. Each player's row on the board runs bid zone (left) and
// won tricks (right) along their own edge; the deck, the trick zone and
// the public Revealed bids zone share the middle row. The HANDS are
// not on the board at all: a hand is a PRIVATE player area (it declares
// `private: '<seatId>'` — generic config data the engine redacts per
// reader) and renders in the side region, separate from the shared
// board, where its owner sees the faces and everyone else sees
// face-down cards and the count. The dummy's hand declares no
// `private` — it is face-up by design. BID zones declare `private` too
// (a bid is secret until the deal ends) but keep their board placement:
// redaction is per reader, so an opponent sees three face-down stubs
// in the slot while the owner and the GM see the faces. The dummy's
// bid zone declares `private: 'dummy'` — a holder no player can claim
// (the dummy holds no seat), so only the GM sees its cards until the
// reveal.
const BOARD = { id: 'table-board', kind: 'board', label: 'Ninety-nine table', width: 17.5, height: 15.5 };
const ROW_Y = { top: 0, mid: 4, play: 8, bottom: 12 };
// Slot widths for card zones are sized from the fan math (render.js's
// tightCardLayout at BOARD_UNIT 48px/unit): a 6-unit slot frames
// 282px — exactly three cards side by side at full spread, no overlap.
// The bid zones were 2.25 units at first (a 102px frame, barely one
// card wide), so a 3-card bid fanned at the 14px minimum step and read
// as a single stacked pile with only the top card visible (Tyler,
// 15 Dec 2026). Bid, trick and reveal zones — each holds one 3-card
// bid or one 3-card trick at a time — are all 6 units now; the tight
// frame still hugs the cards, so an empty or part-full zone stays
// compact. Won-tricks zones keep the narrow accumulating fan.
function rowAt(y) {
  return {
    bid: { x: 0, y, w: 6, h: 3.25 },
    won: { x: 15, y, w: 2.5, h: 3.25 },
  };
}
const AT = {
  deck: { x: 0, y: ROW_Y.play, w: 2, h: 3.25 },
  trick: { x: 3, y: ROW_Y.play, w: 6, h: 3.25 },
  reveal: { x: 10, y: ROW_Y.play, w: 6, h: 3.25 },
};

const RULES_SOURCE = 'Rules: David Parlett\'s Ninety-nine, as described at pagat.com — https://www.pagat.com/exact/99.html (the inventor\'s description, revised rules). Card assets: the classic 52-card deck defined in setups/deck.mjs; Ninety-nine uses its 36-card pack (ranks A K Q J 10 9 8 7 6).';

const SHARED_RULES = `THE PACK: 36 cards — A K Q J 10 9 8 7 6 in each suit (the classic deck minus the 2s–5s). Cards rank A high down to 6 low.

BIDDING: Before play, each player lays aside exactly 3 cards from their hand into their own bid zone and plays the remaining 9 to tricks. The bid zone is a private area, like the hand: during the deal only that player and you, the GM, can see the cards in it — everyone else sees three face-down cards and the count. The bid is encoded by the SUITS of the three bid-cards — their ranks are irrelevant: each club = 3 tricks, each heart = 2, each spade = 1, each diamond = 0. The three values add up to the number of tricks the player undertakes to win — EXACTLY that many, no more, no fewer. Examples: three clubs bid 9; three diamonds bid 0; club + heart + diamond bids 5.

PLAY: Standard trick-taking. Any suit may be led. Players must follow suit if they can; if they cannot, they may play any card. A trick is taken by the highest card of the suit led, or by the highest trump if any trump is played. The winner moves the trick's cards to their won-tricks zone and leads to the next trick. There are 9 tricks in a deal. Set the current_turn marker to whoever leads each trick, and announce each deal's trump suit by annotation (set the trump marker too).

SCORING a deal: FIRST reveal the bids — when the last trick is taken, before any scoring, move every bid zone's three cards into the public Revealed bids zone in the middle of the table, one bid at a time, announcing whose bid you are revealing and what it comes to (the suit code gives the number). Only then score, from the revealed bids: (1) 1 point per trick taken, regardless of bid. (2) A contract bonus for winning EXACTLY the number of tricks bid: 30 points if that player was the only one to make their contract, 20 if exactly two players made theirs, 10 if all three did. (3) Premiums, below. A player who claims to have made their contract proves it from their revealed bid-cards; during play only that player and you could see their bid zone, and the true bid is always the number the bid-cards represent. Add each deal's totals to the score counters.

GAME: First to 100 points wins the game — 100 is one more than the highest possible single-deal score (9 trick points + 30 contract + 60 reveal premium = 99). A player who reaches 100 or more in play also scores a premium of 100. A rubber is three games, each game with a different player dealing first in turn.

RUNNING A NEW DEAL on this table: sweep every card back onto the deck (returning a card to the deck supply restores it to the stack), then spawn 12 cards to each hand in rotation, and play passes to the left.`;

const BRIEF_3P = `Ninety-nine for 3 players — a trick-taking game by David Parlett. Rules as described at pagat.com (https://www.pagat.com/exact/99.html), the inventor's revised version. You are the GM: you know these rules, watch the movement log, and rule on each turn.

DEAL: 12 cards to each player. The turn to deal and play passes always to the left. (The table starts dealt; for later deals see "Running a new deal" below.)

${SHARED_RULES}

PREMIUM BIDS: Normally bid-cards stay face down and unseen until the end of play. For a premium, a player may instead DECLARE — turn their bid-cards face up at the start of play — or, for a higher premium, REVEAL — turn their bid-cards up AND play with their whole hand exposed on the table before the opening lead. Only ONE player may declare or reveal in a deal. Priority goes to the player nearest the dealer's left, the dealer having least priority; an offer to reveal overcalls an offer to declare regardless of position, and a player whose declaration is overcalled by a revelation may raise their own call to a revelation. A successful premium bidder scores an additional 30 for a declaration or 60 for a revelation; if the premium bidder FAILS, each opponent scores that premium instead, independently of their own success or failure. On this table a declaration is made by moving the bid-cards into the public Revealed bids zone and announcing it by annotation; a revelation is announced by annotation (see the house note).

TRUMPS: The first deal is played at NO TRUMP. Each subsequent deal, the trump suit is determined by how many players fulfilled their contract in the previous deal: all three → clubs; two → hearts; one → spades; none → diamonds. The player at the dealer's left leads to the first trick.

HOUSE NOTE — hidden hands, hidden bids: each player's hand AND bid zone are private areas on this table — a player sees their own cards; everyone else (except you, the GM) sees only face-down cards and the count, in the bid zone exactly as in the hand. A declaration on this table: the declaring player moves their three bid-cards into the public Revealed bids zone and announces the declaration by annotation — from then on their bid is public. A REVEAL is made by you announcing the revealer's hand by annotation (you can see every hand; the cards stay in the hand area) — from then on that hand is public knowledge. Bids still hidden at the end of the deal are revealed by you into the Revealed bids zone before scoring (see Scoring).`;

const BRIEF_DUMMY = `Ninety-nine for 2 players with a dummy — David Parlett's game, played exactly like the 3-handed version but with a dummy third player. Rules as described at pagat.com (https://www.pagat.com/exact/99.html), the inventor's revised version. You are the GM: you know these rules, watch the movement log, and rule on each turn — including the dummy's cards.

DEAL: Three hands of 12 cards are dealt face down. The TOP THREE cards of the dummy's hand are separated as the dummy's bid — they stay face down and unseen until the end of play (on this table they are dealt straight into the Dummy bid zone, which is hidden from both live players — only you, the GM, can see the cards in it — until you reveal them at the end of the deal; the dummy plays the other 9 cards). Each live player bids in the usual way from their own 12, into their own private bid zone.

${SHARED_RULES}

PREMIUM BIDS: Either or both live players may DECLARE (turn their bid-cards face up at the start of play, for a premium of 30 if they make their contract) — but NEITHER may reveal. If one player declares and fails, the other two — the other live player AND the dummy — each score the premium of 30. If both declare and fail, neither live player gains a premium, but the dummy scores 60 extra.

THE DUMMY: After the bids and any declarations, the dummy's hand is turned face up and sorted into suits (on this table the Dummy hand zone is face-up by design — see the house note). TRUMPS: the first deal is played with CLUBS trump (unlike the 3-player game); thereafter the trump suit is determined as in the 3-handed game, by how many of the three hands — dummy included — fulfilled their contract in the previous deal: three → clubs, two → hearts, one → spades, none → diamonds.

WHO PLAYS THE DUMMY: The non-dealer leads to the first trick, waits for the dealer (the second player) to play, and then plays any legal card from the dummy. From then on: if a live player wins a trick, he leads first from his own hand and plays the dummy's card third; if the dummy wins a trick, the player who played from the dummy then leads first from the dummy and plays his own card third. In short, the dummy's cards are always played by the player who played its previous card, and that player also leads for the dummy when the dummy leads. The dummy follows suit if it can, like any hand — check its plays as you would a player's.

SCORING AND GAME: At the end of play, reveal every bid into the public Revealed bids zone — the dummy's bid-cards along with each live player's — and all three hands score as in the 3-handed game, from the revealed bids — keep the Dummy's score counter alongside the players'. If the dummy wins the game, the game is a tie between the live players. If the dummy beats or ties with one live player, the live winner carries an extra 100 points forward (or, playing for hard score, wins double).

HOUSE NOTE — hidden hands and bids, open dummy: each live player's hand AND bid zone are private areas on this table — a player sees their own cards; the other player (but not you, the GM) sees only face-down cards and the count. The dummy's bid zone is hidden from BOTH live players the same way: only you can see the dummy's bid-cards until you reveal them at the end of the deal. The dummy's HAND is the exception by design: a public area, face-up in the rules themselves once the bids are made. A declaration on this table: the declaring player moves their three bid-cards into the public Revealed bids zone and announces it by annotation.`;

function buildGame({ id, name, brief, seats, hands, seed }) {
  const events = [];
  const add = (component, at) => {
    events.push({
      type: 'component_added',
      payload: { component: at ? { ...component, at } : component },
    });
  };

  add(BOARD);
  // The deck declares `shuffle: true` (generic config data): the
  // engine re-randomises the pack when a table is CREATED (see
  // shuffledSetupEvents in shared/engine.js), so every new game
  // deals different hands. The seeded order baked here stays
  // deterministic — fixtures, the gallery and validation rely on
  // the file, never on a live deal.
  add({
    id: 'deck', kind: 'supply', label: 'Deck',
    shuffle: true,
    piece: CARD_BACK, pieces: shuffled(pack36(), seed),
  }, AT.deck);
  add({ id: 'trick', kind: 'zone', label: 'Trick', holds: 'card' }, AT.trick);
  // The reveal area: a PUBLIC zone in the middle row. Bids sit hidden
  // in their private bid zones during the deal; at the end of the deal
  // the GM moves every bid here, face up for everyone, before scoring
  // (the briefs carry the procedure). A declaring player moves their
  // own bid here at declaration time.
  add({ id: 'revealed-bids', kind: 'zone', label: 'Revealed bids', holds: 'card' }, AT.reveal);

  for (const hand of hands) {
    const at = rowAt(hand.row);
    // The hand: a private player area (no board placement — it renders
    // in the side region). `private` names the owning seat; the dummy
    // (seat: null) stays public, face-up by design. Every hand declares
    // a sort order — by suit, then ascending rank, read from the order
    // indices the deck's prototypes carry — so a hand always lines up
    // grouped and ordered however the cards landed in it. Bid and won
    // zones declare none: they keep the order cards were laid in.
    // The BID zone declares `private` as well — a bid is secret until
    // the deal ends — but keeps its board placement: redaction is per
    // reader, so opponents see face-down stubs in the slot. For the
    // dummy the holder is 'dummy', a name no player can claim (the
    // dummy holds no seat), so only the GM sees its bid-cards.
    // Every per-player component also declares `seat` (the seat it
    // belongs to): once that seat is claimed, the labels show the
    // player's name in place of "Player N" / "PN" — on screen and in
    // the moves list alike. The dummy's components declare none: it
    // holds no seat and keeps its name.
    add({
      id: `${hand.key}-hand`, kind: 'zone', label: `${hand.label} — hand`, holds: 'card',
      sort: ['suitOrder', 'rankOrder'],
      ...(hand.seat ? { private: hand.seat, seat: hand.seat } : {}),
    });
    add({
      id: `${hand.key}-bid`, kind: 'zone', label: `${hand.label} — bid cards`, holds: 'card',
      private: hand.seat || 'dummy',
      ...(hand.seat ? { seat: hand.seat } : {}),
    }, at.bid);
    add({ id: `${hand.key}-won`, kind: 'zone', label: `${hand.label} — won tricks`, holds: 'card', ...(hand.seat ? { seat: hand.seat } : {}) }, at.won);
    add({ id: `${hand.key}-score`, kind: 'counter', label: `${hand.short} Score`, value: 0, ...(hand.seat ? { seat: hand.seat } : {}) });
  }

  // The deal: 12 cards to each hand, one at a time in rotation, as a
  // dealer would. In the dummy game the dummy's first three cards go
  // straight to its bid zone — they are the top three cards of its hand,
  // separated as its bid before play, exactly as the rules describe.
  const dealt = Object.fromEntries(hands.map((h) => [h.key, 0]));
  for (let round = 0; round < 12; round++) {
    for (const hand of hands) {
      dealt[hand.key]++;
      const toBid = hand.key === 'dummy' && dealt[hand.key] <= 3;
      events.push({
        type: 'piece_spawned',
        payload: { fromSupply: 'deck', to: { component: toBid ? 'dummy-bid' : `${hand.key}-hand` } },
      });
    }
  }

  return {
    id, name,
    meta: {
      source: RULES_SOURCE,
      generatedBy: 'setups/build-ninetynine.mjs — regenerate with: node setups/build-ninetynine.mjs',
      notes: 'The pack is deterministically shuffled (fixed seed) at generation time; the top of the deck is the END of its pieces stack. The deck also declares shuffle: true: the engine re-randomises the pack every time a table is created, so each new game deals different hands. Hands, bid zones and won-trick zones declare holds: "card"; the score counters carry no board placement (side panel). The board placements are presentation data for the zoomable board view. Each live player\'s hand zone declares private: "<seatId>" — a private player area, redacted per reader by the engine (owner and GM see the faces; everyone else sees face-down cards and the count) — and carries no board placement, so it renders in the side region separate from the board. The dummy\'s hand (dummy game) declares no private: it is face-up by design. Bid zones declare private the same way (each live player\'s to their seat; the dummy\'s to "dummy", a holder no player can claim, so only the GM sees its bid-cards) but keep their board placements — opponents see face-down stubs in the slot. A public Revealed bids zone sits in the middle row: at the end of a deal the GM moves every bid there before scoring, and a declaring player moves their own bid there at declaration time (the briefs carry the procedure). Every hand zone also declares sort: ["suitOrder", "rankOrder"] — a display-only arrangement (suit, then ascending rank) read from the order indices the classic deck\'s prototypes declare; bid and won-trick zones declare no sort and keep play order. Each live player\'s hand, bid and won-tricks zones and score counter also declare seat: "<seatId>" — the seat they belong to — so once the seat is claimed their labels and action texts show the player\'s name in place of the seat\'s; the dummy\'s components declare no seat and keep the Dummy name.',
    },
    brief, seats, events,
  };
}

const threePlayer = buildGame({
  id: 'ninety-nine',
  name: 'Ninety-nine (3 players)',
  brief: BRIEF_3P,
  seats: [
    { id: 'P1', label: 'Player 1' },
    { id: 'P2', label: 'Player 2' },
    { id: 'P3', label: 'Player 3' },
  ],
  hands: [
    { key: 'p1', label: 'Player 1', short: 'P1', seat: 'P1', row: ROW_Y.bottom },
    { key: 'p3', label: 'Player 3', short: 'P3', seat: 'P3', row: ROW_Y.mid },
    { key: 'p2', label: 'Player 2', short: 'P2', seat: 'P2', row: ROW_Y.top },
  ],
  seed: 9901,
});

const dummyGame = buildGame({
  id: 'ninety-nine-dummy',
  name: 'Ninety-nine (2 players + dummy)',
  brief: BRIEF_DUMMY,
  seats: [
    { id: 'P1', label: 'Player 1' },
    { id: 'P2', label: 'Player 2' },
  ],
  hands: [
    { key: 'p1', label: 'Player 1', short: 'P1', seat: 'P1', row: ROW_Y.bottom },
    { key: 'dummy', label: 'Dummy', short: 'Dummy', seat: null, row: ROW_Y.mid },
    { key: 'p2', label: 'Player 2', short: 'P2', seat: 'P2', row: ROW_Y.top },
  ],
  seed: 9902,
});

// Self-checks: the pack is the 36 unique Ninety-nine cards; every hand
// is dealt the right number of cards into the right zones.
for (const [setup, expected] of [
  [threePlayer, { 'p1-hand': 12, 'p2-hand': 12, 'p3-hand': 12 }],
  [dummyGame, { 'p1-hand': 12, 'p2-hand': 12, 'dummy-hand': 9, 'dummy-bid': 3 }],
]) {
  const deck = setup.events.find(
    (ev) => ev.type === 'component_added' && ev.payload.component.id === 'deck'
  ).payload.component;
  const keys = deck.pieces.map((c) => `${c.rank}-${c.suit}`);
  if (deck.pieces.length !== 36 || new Set(keys).size !== 36) {
    throw new Error(`${setup.id}: the pack must be 36 unique cards`);
  }
  const counts = {};
  for (const ev of setup.events) {
    if (ev.type === 'piece_spawned') {
      const zone = ev.payload.to.component;
      counts[zone] = (counts[zone] || 0) + 1;
    }
  }
  for (const [zone, n] of Object.entries(expected)) {
    if (counts[zone] !== n) throw new Error(`${setup.id}: expected ${n} cards in ${zone}, dealt ${counts[zone] || 0}`);
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total !== 36) throw new Error(`${setup.id}: expected 36 cards dealt, got ${total}`);
}

writeFileSync(join(here, 'ninety-nine.json'), JSON.stringify(threePlayer, null, 2) + '\n');
writeFileSync(join(here, 'ninety-nine-dummy.json'), JSON.stringify(dummyGame, null, 2) + '\n');
console.log('wrote setups/ninety-nine.json and setups/ninety-nine-dummy.json — 36-card pack, deals verified');
