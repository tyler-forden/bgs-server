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
// side panel. Each player's row on the board runs their bid zone
// along their own edge (won tricks are not kept as cards: a tricks
// counter in the side panel counts them, and a collected trick's
// cards go back into the deck); the deck and the trick zone
// share the middle row, with two marker readout tiles (Trump, To
// lead) at its right end. There is no separate reveal area: a bid is
// revealed where it sits, by flipping its bid zone public
// (zone_privacy_set). The HANDS are
// not on the board at all: a hand is a PRIVATE player area (it declares
// `private: '<seatId>'` — generic config data the engine redacts per
// reader) and renders in the side region, separate from the shared
// board, where its owner sees the faces and everyone else sees
// face-down cards and the count. The dummy's hand declares
// `private: 'dummy'` too — the pagat rule is that every hand is dealt
// face down, and the dummy is turned face up only after the bids and
// any declarations: the GM flips the zone public at that point (the
// generic zone_privacy_set movement), so until the flip only the GM
// sees its cards. BID zones declare `private` too (a bid is secret
// until the deal ends) but keep their board placement: redaction is
// per reader, so an opponent sees three face-down stubs in the slot
// while the owner and the GM see the faces. The dummy's bid zone
// declares `private: 'dummy'` — a holder no player can claim (the
// dummy holds no seat), so only the GM sees its cards until the
// reveal.
const BOARD = { id: 'table-board', kind: 'board', label: 'Ninety-nine table', width: 17.5, height: 15.5 };
const ROW_Y = { top: 0, mid: 4, play: 8, bottom: 12 };
// Slot widths for card zones are sized from the fan math (render.js's
// tightCardLayout at BOARD_UNIT 48px/unit): a 6-unit slot frames
// 282px — exactly three cards side by side at full spread, no overlap.
// The bid zones were 2.25 units at first (a 102px frame, barely one
// card wide), so a 3-card bid fanned at the 14px minimum step and read
// as a single stacked pile with only the top card visible (Tyler,
// 15 Dec 2026). Bid zones — each holds one 3-card bid — are 6 units;
// the trick zone spans the middle row at 12 units (it holds one
// 3-card trick at a time; the tight frame still hugs the cards, so
// an empty or part-full zone stays compact). Won-tricks zones keep
// the narrow accumulating fan.
function rowAt(y) {
  return {
    bid: { x: 0, y, w: 6, h: 3.25 },
  };
}
const AT = {
  deck: { x: 0, y: ROW_Y.play, w: 2, h: 3.25 },
  trick: { x: 3, y: ROW_Y.play, w: 12, h: 3.25 },
  readoutTop: { x: 15, y: ROW_Y.play, w: 2.5, h: 1.55 },
  readoutBottom: { x: 15, y: ROW_Y.play + 1.7, w: 2.5, h: 1.55 },
};

const RULES_SOURCE = 'Rules: David Parlett\'s Ninety-nine, as described at pagat.com — https://www.pagat.com/exact/99.html (the inventor\'s description, revised rules). Card assets: the classic 52-card deck defined in setups/deck.mjs; Ninety-nine uses its 36-card pack (ranks A K Q J 10 9 8 7 6).';

const BRIEF_3P = `Ninety-nine for 3 players — a trick-taking game by David Parlett. Rules as described at pagat.com (https://www.pagat.com/exact/99.html), the inventor's revised version. You are the GM: you know these rules, watch the movement log, and rule on each submission. The pack is 36 cards — A K Q J 10 9 8 7 6 in each suit (the classic deck minus the 2s–5s). Cards rank A high down to 6 low.

THE TABLE. The deck is the pack's supply: deals are dealt from it, and a collected trick's cards return to it, so it refills as a deal is played out. Each player has a hand zone and a bid zone, and both are private areas — each zone's holder is its player's seat, so during a deal only that player and you can see the cards in them; everyone else sees face-down cards and the count. Hands are dealt face down and render in the side region; bid zones sit on the board, where opponents see three face-down stubs in the slot. The trick zone in the middle of the board holds the trick being played. Each player has two counters in the side panel: a tricks counter, counting the tricks they have won in the current deal, and a score counter, their running total for the game. Four markers matter. current_turn names the player to act, by username. awaiting holds the set of players still to bid while a bidding phase is open. trump and lead feed the two readout tiles at the right end of the middle row: Trump shows the trump marker (a suit name — "Clubs", "Hearts", "Spades", "Diamonds" — or "None"), and To lead shows the lead marker (the username of the player who leads the current trick). The tiles only ever show the markers, so a stale marker makes the board lie — keeping both markers current is part of every ruling you make (see TABLE PROCEDURES).

FLOW OF PLAY — THE DEAL. 12 cards to each player, dealt face down. The turn to deal and play passes always to the left. The table starts dealt; later deals are dealt by you as part of the previous deal's closing ruling (see TABLE PROCEDURES — RUNNING A NEW DEAL). At the start of each deal, set the trump marker (see SCORING AND GAME END for how a deal's trump suit is determined — the first deal of a game is played at no trump, so its marker is "None"), then open the bidding phase.

FLOW OF PLAY — BIDDING. Before play, each player lays aside exactly 3 cards from their hand into their own bid zone and plays the remaining 9 to tricks. The bid is encoded by the SUITS of the three bid-cards — their ranks are irrelevant: each club = 3 tricks, each heart = 2, each spade = 1, each diamond = 0. The three values add up to the number of tricks the player undertakes to win — EXACTLY that many, no more, no fewer. Examples: three clubs bid 9; three diamonds bid 0; club + heart + diamond bids 5. Bidding is simultaneous, so it runs as a phase: set the awaiting marker to every player's username and let each player submit their bid in any order. Do not rule bids one at a time while the phase is collecting — until you rule, a submitted bid's contents are visible only to its player and you. When every bid is in, the table locks, and you rule the whole phase in one plan (see TABLE PROCEDURES — CLOSING A BIDDING PHASE): approve each bid, resolve any premium calls, and set up the opening lead. The player at the dealer's left leads to the first trick.

FLOW OF PLAY — PREMIUM BIDS. Normally bid-cards stay face down and unseen until the end of play. For a premium, a player may instead DECLARE — turn their bid-cards face up at the start of play — or, for a higher premium, REVEAL — turn their bid-cards up AND play with their whole hand exposed on the table before the opening lead. A premium call rides inside the player's bidding submission: a declaration is the player flipping their own bid zone public (a zone_privacy_set setting its privacy to none) with an annotation announcing the declaration, in the same submitted turn; a revelation is that same flip on the bid zone AND the player flipping their own hand zone public, with its announcing annotation, in the same turn. Only ONE player may declare or reveal in a deal. Priority goes to the player nearest the dealer's left, the dealer having least priority; an offer to reveal overcalls an offer to declare regardless of position, and a player whose declaration is overcalled by a revelation may raise their own call to a revelation. Because the calls land simultaneously, resolve competing claims when you rule the phase: only one premium stands, and a claim that loses the priority contest does not count — reject that player's turn and have them resubmit their bid without the premium call, except a declarer overcalled by a revelation, who may resubmit as a revelation and hold the premium if priority (nearest dealer's left) is theirs.

FLOW OF PLAY — TRICKS. Standard trick-taking. Any suit may be led. Players must follow suit if they can; if they cannot, they may play any card. A trick is taken by the highest card of the suit led, or by the highest trump if any trump is played. When the third card of a trick lands, the trick is complete and your ruling collects it (see TABLE PROCEDURES — COLLECTING A TRICK): the winner's tricks counter goes up by 1, the three cards go back into the deck, out of play for the rest of the deal, and the winner leads to the next trick. There are 9 tricks in a deal.

FLOW OF PLAY — DEAL END. When the last trick is collected, reveal the bids (see TABLE PROCEDURES — REVEALING THE BIDS), score the deal (see SCORING AND GAME END), and — in the same ruling — deal the next deal and open its bidding phase (see TABLE PROCEDURES — RUNNING A NEW DEAL). A deal-closing ruling always ends with the new deal dealt and its bidding phase open: never leave the table sitting between deals.

WHAT YOU CHECK. On a bid submission: exactly 3 cards moved, all from the submitter's own hand into their own bid zone, and nothing else in the turn except, for a premium call, flips of the submitter's own zones (bid zone for a declaration; bid and hand zones for a revelation) and the announcing annotation. On a card play: the submitter is the player named by current_turn; exactly one card moves, from the submitter's hand to the trick zone; and the card follows suit if the submitter's hand holds any card of the suit led. On anything else — cards moved between other zones, another player's cards touched, a flip of a zone that is not the submitter's own — reject the turn and say what was wrong.

SCORING AND GAME END. Score from the revealed bids and the tricks counters: (1) 1 point per trick taken, regardless of bid — read the trick counts off the tricks counters. (2) A contract bonus for winning EXACTLY the number of tricks bid: 30 points if that player was the only one to make their contract, 20 each if exactly two made theirs, 10 each if all three did. (3) Premiums: a successful premium bidder scores an additional 30 for a declaration or 60 for a revelation; if the premium bidder FAILED to make their contract, each opponent scores that premium instead, independently of their own success or failure. A player who claims to have made their contract proves it from their revealed bid-cards: during play only that player and you could see their bid zone, and the true bid is always the number the bid-cards represent. Add each deal's totals to the score counters. The trump suit for the next deal is set by how many players fulfilled their contract in this one: all three → clubs; two → hearts; one → spades; none → diamonds. First to 100 points wins the game — 100 is one more than the highest possible single-deal score (9 trick points + 30 contract + 60 reveal premium = 99). A player who reaches 100 or more in play also scores a premium of 100. A rubber is three games, each game with a different player dealing first in turn.

TABLE PROCEDURES — OPENING A BIDDING PHASE. 1. Set the trump marker for the deal (the suit name, or "None" for a no-trump deal). 2. Set the awaiting marker to every player's username: marker_set { key: "awaiting", value: ["<player>", "<player>", "<player>"] }. 3. End your turn; the players submit in any order.

TABLE PROCEDURES — CLOSING A BIDDING PHASE. When the phase locks, rule it in one plan: 1. A verdict for every pending bid. 2. Resolve premium calls (see FLOW OF PLAY — PREMIUM BIDS): at most one stands; a losing claim is rejected for resubmission as a plain bid. 3. Clear the awaiting marker: marker_set { key: "awaiting", value: null }. 4. Set the current_turn marker and the lead marker to the player who leads the first trick — the player at the dealer's left. 5. One final say covering the phase. Only then does play open.

TABLE PROCEDURES — COLLECTING A TRICK. In the ruling that approves the third card of a trick: 1. Add 1 to the winner's tricks counter. 2. Move the trick's three cards back into the deck — they return to the deck supply, out of play for the rest of the deal. 3. Set the current_turn marker and the lead marker to the winner, who leads the next trick.

TABLE PROCEDURES — REVEALING THE BIDS. When the last trick is taken, before any scoring: flip every bid zone public in place, one bid at a time — a zone_privacy_set on the bid zone, setting its privacy to none — announcing whose bid you are revealing and what it comes to (the suit code gives the number). The cards do not move: a bid is revealed where it sits, in its own bid zone.

TABLE PROCEDURES — RUNNING A NEW DEAL. The ruling that ends a deal deals the next one in the SAME plan — one continuous flow: 1. Reveal the bids and score the deal; add the totals to the score counters. 2. Set the trump marker for the new deal, from how many contracts were just made (see SCORING AND GAME END). 3. Gather all 36 cards back into the deck: collected tricks are already there, so what remains is the bid zones' nine cards and anything still sitting in the trick zone — return those to the deck too. 4. Flip every bid zone back to private to its holder (each player's own seat), so the new deal's bids start hidden, and reset every tricks counter to 0. 5. Deal the new deal: spawn 12 cards to each hand, one at a time in rotation. The engine has no shuffle movement and no deal action, so the shuffle is yours: return the gathered cards to the deck in a random order of your choosing as part of your bookkeeping, so the stack you deal from is a genuine shuffle, not the old order dealt back out. 6. Set the awaiting marker to every player's username, opening the new deal's bidding phase. Play passes to the left.`;

const BRIEF_DUMMY = `Ninety-nine for 2 players with a dummy — David Parlett's game, played exactly like the 3-handed version but with a dummy third player. Rules as described at pagat.com (https://www.pagat.com/exact/99.html), the inventor's revised version. You are the GM: you know these rules, watch the movement log, and rule on each submission — including the dummy's cards. The pack is 36 cards — A K Q J 10 9 8 7 6 in each suit (the classic deck minus the 2s–5s). Cards rank A high down to 6 low.

THE TABLE. The deck is the pack's supply: deals are dealt from it, and a collected trick's cards return to it, so it refills as a deal is played out. There are three hands: two live players and the dummy. Each live player has a hand zone and a bid zone, both private areas — each zone's holder is its player's seat, so during a deal only that player and you can see the cards in them; the other player sees face-down cards and the count. The dummy's hand and bid zones are private the same way, but their holder is 'dummy', a name no player can claim, so only you can see the dummy's cards until you turn its hand face up after the bids and any declarations. Hands are dealt face down and render in the side region; bid zones sit on the board, where opponents see face-down stubs in the slot. The trick zone in the middle of the board holds the trick being played. Each of the three hands has two counters in the side panel: a tricks counter, counting the tricks that hand has won in the current deal, and a score counter, its running total for the game. Four markers matter. current_turn names the player to act, by username — it never names the dummy: the dummy's cards are played by a live player (see FLOW OF PLAY — WHO PLAYS THE DUMMY). awaiting holds the set of players still to bid while a bidding phase is open. trump and lead feed the two readout tiles at the right end of the middle row: Trump shows the trump marker (a suit name — "Clubs", "Hearts", "Spades", "Diamonds"), and To lead shows the lead marker (the username of the player who leads the current trick — when the dummy leads, the player who leads from the dummy, never the dummy itself). The tiles only ever show the markers, so a stale marker makes the board lie — keeping both markers current is part of every ruling you make (see TABLE PROCEDURES).

FLOW OF PLAY — THE DEAL. Three hands of 12 cards are dealt face down. Player 1 (P1) deals the first deal; the turn to deal passes to the left, and the non-dealer leads to the first trick. The table starts dealt; later deals are dealt by you as part of the previous deal's closing ruling (see TABLE PROCEDURES — RUNNING A NEW DEAL). The dummy's bid is part of the deal itself: the TOP THREE cards of the dummy's hand are its bid, and on this table they are dealt straight into the Dummy bid zone; the dummy plays its other 9 cards from the Dummy hand zone. At the start of each deal, set the trump marker (see SCORING AND GAME END — the first deal of a game is played with CLUBS trump, unlike the 3-handed game), then open the bidding phase on the two live players.

FLOW OF PLAY — BIDDING. Each live player lays aside exactly 3 cards from their hand into their own bid zone and plays the remaining 9 to tricks. The bid is encoded by the SUITS of the three bid-cards — their ranks are irrelevant: each club = 3 tricks, each heart = 2, each spade = 1, each diamond = 0. The three values add up to the number of tricks the player undertakes to win — EXACTLY that many, no more, no fewer. Examples: three clubs bid 9; three diamonds bid 0; club + heart + diamond bids 5. The dummy's bid is already set by the deal (above). Bidding is simultaneous, so it runs as a phase: set the awaiting marker to both live players' usernames and let each submit their bid in any order. Do not rule bids one at a time while the phase is collecting — until you rule, a submitted bid's contents are visible only to its player and you. When both bids are in, the table locks, and you rule the whole phase in one plan (see TABLE PROCEDURES — CLOSING A BIDDING PHASE): approve each bid, rule on any declarations, turn the dummy's hand face up, and set up the opening lead. The non-dealer leads to the first trick.

FLOW OF PLAY — PREMIUM BIDS. Normally bid-cards stay face down and unseen until the end of play. For a premium, either or both live players may DECLARE — turn their bid-cards face up at the start of play, for a premium of 30 if they make their contract — but NEITHER may reveal: there are no revelations in the two-player game. A declaration rides inside the player's bidding submission: the player flips their own bid zone public (a zone_privacy_set setting its privacy to none) with an annotation announcing the declaration, in the same submitted turn. Both declarations can stand — there is no priority contest in the two-player game — so rule them as part of the phase.

FLOW OF PLAY — THE DUMMY. After the bids and any declarations, the dummy's hand is turned face up and sorted into suits. You do that in the bookkeeping of the one plan that rules the bidding phase (see TABLE PROCEDURES — CLOSING A BIDDING PHASE): flip the Dummy hand zone to public, and the zone's declared sort lines its cards up by suit and rank for everyone. Until that flip, the dummy's cards are hidden from both live players; only you can see them. The dummy's bid-cards stay hidden until you reveal them at the end of the deal.

FLOW OF PLAY — WHO PLAYS THE DUMMY. The non-dealer leads to the first trick, waits for the dealer (the second player) to play, and then plays any legal card from the dummy. From then on: if a live player wins a trick, he leads first from his own hand and plays the dummy's card third; if the dummy wins a trick, the player who played from the dummy then leads first from the dummy and plays his own card third. In short, the dummy's cards are always played by the player who played its previous card, and that player also leads for the dummy when the dummy leads. The dummy follows suit if it can, like any hand — check its plays as you would a player's.

FLOW OF PLAY — TRICKS. Standard trick-taking. Any suit may be led. Players must follow suit if they can; if they cannot, they may play any card. A trick is taken by the highest card of the suit led, or by the highest trump if any trump is played. When the third card of a trick lands, the trick is complete and your ruling collects it (see TABLE PROCEDURES — COLLECTING A TRICK): the winning hand's tricks counter goes up by 1, the three cards go back into the deck, out of play for the rest of the deal, and the winner leads to the next trick — if the dummy won, the player who leads from the dummy is named by the markers, per WHO PLAYS THE DUMMY. There are 9 tricks in a deal.

FLOW OF PLAY — DEAL END. When the last trick is collected, reveal the bids (see TABLE PROCEDURES — REVEALING THE BIDS), score the deal (see SCORING AND GAME END), and — in the same ruling — deal the next deal and open its bidding phase (see TABLE PROCEDURES — RUNNING A NEW DEAL). A deal-closing ruling always ends with the new deal dealt and its bidding phase open: never leave the table sitting between deals.

WHAT YOU CHECK. On a bid submission: exactly 3 cards moved, all from the submitter's own hand into their own bid zone, and nothing else in the turn except, for a declaration, the flip of the submitter's own bid zone and the announcing annotation. On a card play from a live player's own hand: the submitter is the player named by current_turn; exactly one card moves, from the submitter's hand to the trick zone; and the card follows suit if the submitter's hand holds any card of the suit led. On a card play from the dummy's hand: the submitter is the player who plays the dummy at this point of the deal (see FLOW OF PLAY — WHO PLAYS THE DUMMY); exactly one card moves, from the Dummy hand zone to the trick zone; and the card follows suit if the dummy's hand holds any card of the suit led. On anything else — cards moved between other zones, a flip of a zone that is not the submitter's own, a dummy card played by the wrong player — reject the turn and say what was wrong.

SCORING AND GAME END. At the end of play, all three hands score as in the 3-handed game, from the revealed bids and the tricks counters: (1) 1 point per trick taken, regardless of bid — read the trick counts off the tricks counters. (2) A contract bonus for winning EXACTLY the number of tricks bid: 30 points if that hand was the only one to make its contract, 20 each if exactly two made theirs, 10 each if all three did. (3) Premiums: a declarer who makes their contract scores an additional 30; if one player declares and FAILS, the other two — the other live player AND the dummy — each score the premium of 30; if both declare and fail, neither live player gains a premium, but the dummy scores 60 extra. A player who claims to have made their contract proves it from their revealed bid-cards: during play only that player and you could see their bid zone (and only you could see the dummy's), and the true bid is always the number the bid-cards represent. Add each deal's totals to the score counters, the dummy's included. The trump suit for the next deal is set by how many of the three hands — dummy included — fulfilled their contract in this one: all three → clubs; two → hearts; one → spades; none → diamonds. First to 100 points wins the game — 100 is one more than the highest possible single-deal score (9 trick points + 30 contract + 60 premium = 99). If the dummy wins the game, the game is a tie between the live players. If the dummy beats or ties with one live player, the live winner carries an extra 100 points forward (or, playing for hard score, wins double). A rubber is three games, each game with a different player dealing first in turn.

TABLE PROCEDURES — OPENING A BIDDING PHASE. 1. Set the trump marker for the deal (the suit name; "Clubs" for the first deal of a game). 2. Set the awaiting marker to both live players' usernames: marker_set { key: "awaiting", value: ["<player>", "<player>"] }. 3. End your turn; the players submit in any order.

TABLE PROCEDURES — CLOSING A BIDDING PHASE. When the phase locks, rule it in one plan: 1. A verdict for every pending bid. 2. Rule on any declarations (see FLOW OF PLAY — PREMIUM BIDS): both may stand. 3. Flip the Dummy hand zone to public: zone_privacy_set { zone: "dummy-hand", private: null }. 4. Clear the awaiting marker: marker_set { key: "awaiting", value: null }. 5. Set the current_turn marker and the lead marker to the non-dealer, who leads to the first trick — the markers name the non-dealer, by username, never the dummy. 6. One final say covering the phase. Only then does play open.

TABLE PROCEDURES — COLLECTING A TRICK. In the ruling that approves the third card of a trick: 1. Add 1 to the winning hand's tricks counter (the dummy's own counter if the dummy won). 2. Move the trick's three cards back into the deck — they return to the deck supply, out of play for the rest of the deal. 3. Set the current_turn marker and the lead marker to the player who leads the next trick: the winner, or — if the dummy won — the player who leads from the dummy (see FLOW OF PLAY — WHO PLAYS THE DUMMY), never the dummy itself.

TABLE PROCEDURES — REVEALING THE BIDS. When the last trick is taken, before any scoring: flip every bid zone public in place, one bid at a time — a zone_privacy_set on the bid zone, setting its privacy to none — the dummy's bid zone along with each live player's, announcing whose bid you are revealing and what it comes to (the suit code gives the number). The cards do not move: a bid is revealed where it sits, in its own bid zone.

TABLE PROCEDURES — RUNNING A NEW DEAL. The ruling that ends a deal deals the next one in the SAME plan — one continuous flow: 1. Reveal the bids and score the deal; add the totals to the score counters. 2. Set the trump marker for the new deal, from how many contracts were just made (see SCORING AND GAME END). 3. Gather all 36 cards back into the deck: collected tricks are already there, so what remains is the bid zones' nine cards and anything still sitting in the trick zone — return those to the deck too. 4. Flip every bid zone back to private to its holder — each live player's to their own seat, the dummy's bid zone to 'dummy' — and flip the Dummy hand zone back to private to 'dummy', so the new deal starts face down and hidden; reset every tricks counter to 0. 5. Deal the new deal: spawn 12 cards to each hand, one at a time in rotation — for the dummy, the first three cards spawned go into the Dummy bid zone as its new bid and the other nine into its hand. The engine has no shuffle movement and no deal action, so the shuffle is yours: return the gathered cards to the deck in a random order of your choosing as part of your bookkeeping, so the stack you deal from is a genuine shuffle, not the old order dealt back out. 6. Set the awaiting marker to both live players' usernames, opening the new deal's bidding phase. Play passes to the left.`;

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
  // There is no reveal area: bids sit hidden in their private bid
  // zones during the deal and are revealed where they sit — the GM
  // flips each bid zone public in place at the end of the deal, and
  // a declaring player flips their own (zone_privacy_set; the
  // briefs carry the procedure).
  // Two readout tiles at the middle row's right end: generic board
  // displays bound to markers — Trump shows the `trump` marker, To
  // lead shows the `lead` marker. The tiles hold nothing; the GM
  // keeps both markers current (the briefs carry the duty).
  add({ id: 'trump-readout', kind: 'readout', label: 'Trump', marker: 'trump' }, AT.readoutTop);
  add({ id: 'lead-readout', kind: 'readout', label: 'To lead', marker: 'lead' }, AT.readoutBottom);

  for (const hand of hands) {
    const at = rowAt(hand.row);
    // The hand: a private player area (no board placement — it renders
    // in the side region). `private` names the holder: the owning seat
    // for a live player; for the dummy (seat: null) the holder is
    // 'dummy', a name no player can claim (the dummy holds no seat),
    // so only the GM sees its cards — every hand is dealt face down,
    // and the GM flips the dummy's hand public after the bids and any
    // declarations, as the rules prescribe (zone_privacy_set; the
    // dummy brief carries the procedure). Every hand declares
    // a sort order — by suit, then ascending rank, read from the order
    // indices the deck's prototypes carry — so a hand always lines up
    // grouped and ordered however the cards landed in it. The bid
    // zone declares none: it keeps the order cards were laid in.
    // Won tricks are not a zone at all: a tricks counter in the
    // side panel counts them, and a collected trick's cards go
    // back into the deck (the briefs carry the procedure).
    // The BID zone declares `private` as well — a bid is secret until
    // the deal ends — but keeps its board placement: redaction is per
    // reader, so opponents see face-down stubs in the slot. For the
    // dummy the holder is 'dummy' the same way, so only the GM sees
    // its bid-cards.
    // Every per-player component also declares `seat` (the seat it
    // belongs to): once that seat is claimed, the labels show the
    // player's name in place of "Player N" / "PN" — on screen and in
    // the moves list alike. The dummy's components declare none: it
    // holds no seat and keeps its name.
    add({
      id: `${hand.key}-hand`, kind: 'zone', label: `${hand.label} — hand`, holds: 'card',
      sort: ['suitOrder', 'rankOrder'],
      private: hand.seat || 'dummy',
      ...(hand.seat ? { seat: hand.seat } : {}),
    });
    add({
      id: `${hand.key}-bid`, kind: 'zone', label: `${hand.label} — bid cards`, holds: 'card',
      private: hand.seat || 'dummy',
      ...(hand.seat ? { seat: hand.seat } : {}),
    }, at.bid);
    add({ id: `${hand.key}-tricks`, kind: 'counter', label: `${hand.label} — tricks`, value: 0, ...(hand.seat ? { seat: hand.seat } : {}) });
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
      notes: 'The pack is deterministically shuffled (fixed seed) at generation time; the top of the deck is the END of its pieces stack. The deck also declares shuffle: true: the engine re-randomises the pack every time a table is created, so each new game deals different hands. Hands and bid zones declare holds: "card"; the score and tricks counters carry no board placement (side panel). The board placements are presentation data for the zoomable board view. Each live player\'s hand zone declares private: "<seatId>" — a private player area, redacted per reader by the engine (owner and GM see the faces; everyone else sees face-down cards and the count) — and carries no board placement, so it renders in the side region separate from the board. The dummy\'s hand (dummy game) declares private: "dummy" the same way — every hand is dealt face down, and the GM flips the dummy\'s hand public after the bids and any declarations (the zone_privacy_set movement; the dummy brief carries the procedure). Bid zones declare private the same way (each live player\'s to their seat; the dummy\'s to "dummy", a holder no player can claim, so only the GM sees its bid-cards) but keep their board placements — opponents see face-down stubs in the slot. There is no separate reveal area: at the end of a deal the GM flips every bid zone public in place before scoring, a declaring player flips their own bid zone public at declaration time, and the re-deal flips the bid zones back to their holders (the briefs carry the procedure). Two readout tiles (kind: readout) sit at the right end of the middle row, bound to the trump and lead markers — generic board displays that render the current value of each marker; the GM keeps both markers current (the briefs carry the duty). Every hand zone also declares sort: ["suitOrder", "rankOrder"] — a display-only arrangement (suit, then ascending rank) read from the order indices the classic deck\'s prototypes declare; bid zones declare no sort and keep play order. Each live player\'s hand, bid zone, tricks counter and score counter also declare seat: "<seatId>" — the seat they belong to — so once the seat is claimed their labels and action texts show the player\'s name in place of the seat\'s; the dummy\'s components declare no seat and keep the Dummy name. Won tricks are counted, not kept: each hand has a tricks counter ("Player N — tricks"; the dummy\'s likewise), and a collected trick\'s three cards return to the deck supply, out of play for the rest of the deal (the briefs carry the procedure). Bidding runs as a simultaneous phase: the GM declares the awaiting marker (markers.awaiting) with every live player\'s username, the players submit their bids in any order (premium calls riding in the same turns), and the GM rules the completed phase in one multi-verdict plan — the briefs carry the procedure.',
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
