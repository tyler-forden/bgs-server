// Unit checks for the zone_privacy_set movement (shared/engine.js) —
// Tyler, 15 Dec 2026: "Do it properly. Allow a zone to flip from
// private to public and vice versa." A zone's `private` designation
// (setup data until now) becomes runtime state a movement can set:
// payload { zone, private } — a holder string (a seat id, or a name
// like 'dummy' no seat can claim) or null for public. Redaction
// follows the CURRENT designation on every read path, history
// included — the rule these checks pin: a flip to public makes the
// zone's recorded past readable too; a flip back re-hides it.
// Run: node test/privacyflip.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRuntime,
  appendAction,
  submitTurnBatch,
  approveTurn,
  rejectTurn,
  endTurn,
  undoLastEntry,
  gmContext,
  gmRule,
  summarize,
  redactEntries,
  stateAtEntry,
  replayEntry,
  canonicalJson,
  stampFromSummary,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const dummySetup = JSON.parse(
  fs.readFileSync(path.join(here, '..', 'setups', 'ninety-nine-dummy.json'), 'utf8')
);

const compOf = (summary, id) => summary.components.find((c) => c.id === id);
const inZone = (summary, zone) =>
  Object.values(summary.pieces).filter((p) => p.location.component === zone);
const faces = (pieces) => pieces.every((p) => typeof p.rank === 'string' && !p.hidden);
const stubs = (pieces) => pieces.every((p) => p.hidden === true && !('rank' in p));

// A GM-run dummy table with both seats claimed.
function gmDummy(id) {
  const rt = createRuntime(dummySetup, id, { gm: true, gmUsername: 'Muse', brief: 'test' });
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' } });
  appendAction(rt, { type: 'seat_claimed', actor: 'Janelle', payload: { seat: 'P2', username: 'Janelle' } });
  return rt;
}
const flip = (rt, actor, zone, priv, key) =>
  appendAction(rt, {
    type: 'zone_privacy_set',
    actor,
    payload: { zone, private: priv },
    idempotencyKey: key || `flip-${Math.random().toString(36).slice(2)}`,
  });

// === The deal: the dummy's hand is private to 'dummy' =====================
{
  const rt = gmDummy('flip-deal');
  assert(compOf(summarize(rt), 'dummy-hand').private === 'dummy',
    'the dummy hand deals private to the holder "dummy"');
  assert(stubs(inZone(summarize(rt, 'Tyler'), 'dummy-hand')) &&
    stubs(inZone(summarize(rt, 'Janelle'), 'dummy-hand')) &&
    stubs(inZone(summarize(rt), 'dummy-hand')),
    'both players (and an anonymous reader) read face-down stubs for the dummy hand');
  assert(faces(inZone(summarize(rt, 'Muse'), 'dummy-hand')),
    'the GM reads the dummy hand in full');
}

// === Flip private → public, then public → private =========================
{
  const rt = gmDummy('flip-basic');
  const before = rt.state.eventCount;
  const stampBefore = stampFromSummary(summarize(rt, 'Muse'), 0).eventCount;
  const r = flip(rt, 'Muse', 'dummy-hand', null);
  assert(r.ok, 'the GM flips the dummy hand public');
  assert(rt.state.eventCount === before + 1 &&
    stampFromSummary(summarize(rt, 'Muse'), 0).eventCount === stampBefore + 1,
    'a flip is an ordinary movement for the version counters (eventCount, hence the sync stamp)');
  assert(!('private' in rt.state.components['dummy-hand']),
    'the designation is gone from state once public');
  assert(faces(inZone(summarize(rt, 'Tyler'), 'dummy-hand')),
    'after the flip a player reads the dummy hand in full');
  const action = rt.entries.flatMap((e) => e.actions).find((a) => a.type === 'zone_privacy_set');
  assert(action && action.payload.was === 'dummy' && action.payload.private === null &&
    action.text.includes('made "Dummy — hand" public'),
    'the ledger action records the flip, its text, and the designation it replaced');

  // A public zone flipped private to a seat: only that seat's holder
  // (and the GM) can see what is in it afterwards.
  const card = Object.values(rt.state.pieces).find((p) => p.location.component === 'dummy-hand');
  appendAction(rt, { type: 'piece_moved', actor: 'Muse', payload: { pieceId: card.id, to: { component: 'trick' } } });
  const r2 = flip(rt, 'Muse', 'trick', 'P1');
  assert(r2.ok && rt.state.components['trick'].private === 'P1',
    'a public zone flips private to a seat');
  assert(faces(inZone(summarize(rt, 'Tyler'), 'trick')) &&
    stubs(inZone(summarize(rt, 'Janelle'), 'trick')) &&
    faces(inZone(summarize(rt, 'Muse'), 'trick')),
    'the seat holder and the GM see in; the other player reads a stub');
  const action2 = rt.entries.flatMap((e) => e.actions).filter((a) => a.type === 'zone_privacy_set')[1];
  assert(action2.text.includes('private to Tyler') && action2.text.includes('(was public)'),
    'the flip-to-private text names the holder by their seat display name');
}

// === History follows the CURRENT designation ==============================
{
  // An open table, so a player's movements land one at a time (on a GM
  // table they would travel in submitted batches instead).
  const rt = createRuntime(dummySetup, 'flip-history', { gm: false, gmUsername: null, brief: null });
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' } });
  appendAction(rt, { type: 'seat_claimed', actor: 'Janelle', payload: { seat: 'P2', username: 'Janelle' } });
  const card = Object.values(summarize(rt, 'Tyler').pieces)
    .find((p) => p.location.component === 'p1-hand');
  appendAction(rt, { type: 'piece_moved', actor: 'Tyler', payload: { pieceId: card.id, to: { component: 'p1-hand' } } });
  const moveTextFor = (reader) =>
    redactEntries(rt, rt.entries, reader).flatMap((e) => e.actions)
      .find((a) => a.type === 'piece_moved' && a.actor === 'Tyler').text;
  assert(moveTextFor('Janelle') === 'Tyler moved a face-down card',
    'while the hand is private, its recorded movements read scrubbed for the opponent');
  flip(rt, 'Tyler', 'p1-hand', null);
  assert(moveTextFor('Janelle').includes(card.label),
    'after the flip to public, the SAME recorded movement reads openly — history follows the current designation');
  flip(rt, 'Tyler', 'p1-hand', 'P1');
  assert(moveTextFor('Janelle') === 'Tyler moved a face-down card',
    'flipping back to private re-hides the recorded movement');
}

// === A flip inside a submitted turn (the Ninety-nine reveal) ==============
{
  const rt = gmDummy('flip-batch');
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' } });
  endTurn(rt, { actor: 'Muse' });
  const sub = submitTurnBatch(rt, {
    actor: 'Tyler',
    actions: [
      { type: 'zone_privacy_set', payload: { zone: 'p1-hand', private: null } },
      { type: 'annotation', payload: { text: 'Reveal!' } },
    ],
    idempotencyKey: 'flip-batch-submit',
  });
  assert(sub.ok, 'a player may submit a turn carrying a flip of their own hand (a reveal)');
  assert(rt.state.components['p1-hand'].private === 'P1' &&
    stubs(inZone(summarize(rt, 'Janelle'), 'p1-hand')),
    'while the turn waits, the public table is unchanged — the flip has not landed');
  const ctx = gmContext(rt, 'Muse');
  assert(ctx.pendingTurn && ctx.pendingTurn.actions.some((a) => a.type === 'zone_privacy_set'),
    'the GM context shows the flip inside the waiting turn');
  const ap = approveTurn(rt, { actor: 'Muse', pendingId: sub.pendingId });
  assert(ap.ok && !('private' in rt.state.components['p1-hand']) &&
    faces(inZone(summarize(rt, 'Janelle'), 'p1-hand')),
    'on approval the flip lands: the revealed hand is face up for the opponent');

  // The rejected path: privacy is untouched.
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Janelle' } });
  endTurn(rt, { actor: 'Muse' });
  const sub2 = submitTurnBatch(rt, {
    actor: 'Janelle',
    actions: [{ type: 'zone_privacy_set', payload: { zone: 'p2-hand', private: null } }],
    idempotencyKey: 'flip-batch-submit-2',
  });
  assert(sub2.ok, 'the second player submits a flip turn of her own');
  const rj = rejectTurn(rt, { actor: 'Muse', pendingId: sub2.pendingId, text: 'not a legal reveal here' });
  assert(rj.ok && rt.state.components['p2-hand'].private === 'P2' &&
    stubs(inZone(summarize(rt, 'Tyler'), 'p2-hand')),
    'a rejected turn leaves the zone\'s privacy exactly as it was');

  // A flip is seat-gated in a batch, like the physical movements.
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'mallory' } });
  endTurn(rt, { actor: 'Muse' });
  const sub3 = submitTurnBatch(rt, {
    actor: 'mallory',
    actions: [{ type: 'zone_privacy_set', payload: { zone: 'trick', private: null } }],
    idempotencyKey: 'flip-batch-submit-3',
  });
  assert(!sub3.ok && sub3.error.includes('holds no seat'),
    'an unseated player cannot submit a turn carrying a flip');
}

// === A flip as GM bookkeeping in a single-trip ruling =====================
{
  const rt = gmDummy('flip-rule');
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' } });
  endTurn(rt, { actor: 'Muse' });
  const card = Object.values(summarize(rt, 'Tyler').pieces)
    .find((p) => p.location.component === 'p1-hand');
  const sub = submitTurnBatch(rt, {
    actor: 'Tyler',
    actions: [{ type: 'piece_moved', payload: { pieceId: card.id, to: { component: 'p1-bid' } } }],
    idempotencyKey: 'flip-rule-submit',
  });
  const ctx = gmContext(rt, 'Muse');
  const plan = gmRule(rt, {
    actor: 'Muse',
    pendingId: sub.pendingId,
    baseEventCount: ctx.baseEventCount,
    verdict: 'approve',
    say: 'GM: Approved — bid noted; dummy is face up now.',
    actions: [{ type: 'zone_privacy_set', payload: { zone: 'dummy-hand', private: null } }],
    idempotencyKey: 'flip-rule-plan',
  });
  assert(plan.ok && !('private' in rt.state.components['dummy-hand']) &&
    faces(inZone(summarize(rt, 'Janelle'), 'dummy-hand')),
    'a ruling plan can carry the dummy flip as bookkeeping — it lands with the approval');
}

// === Undo reverts a flip ====================================================
{
  const rt = createRuntime(dummySetup, 'flip-undo', { gm: false, gmUsername: null, brief: null });
  flip(rt, 'Tyler', 'dummy-hand', null);
  endTurn(rt, { actor: 'Tyler' });
  flip(rt, 'Tyler', 'dummy-hand', 'dummy');
  assert(rt.state.components['dummy-hand'].private === 'dummy', 'setup: flipped back to private');
  const u1 = undoLastEntry(rt, { actor: 'Tyler' });
  assert(u1.ok && !('private' in rt.state.components['dummy-hand']),
    'undoing the flip back restores public (the designation the entry opened from)');
  const u2 = undoLastEntry(rt, { actor: 'Tyler' });
  assert(u2.ok && rt.state.components['dummy-hand'].private === 'dummy',
    'undoing the first flip restores the dealt designation (private to dummy)');
}

// === Replay: a flip folds like any other movement ==========================
{
  const rt = gmDummy('flip-replay');
  flip(rt, 'Muse', 'dummy-hand', null);
  const flipEntry = rt.entries[rt.entries.length - 1];
  assert(stateAtEntry(rt, flipEntry.seq).components['dummy-hand'].private === 'dummy',
    'the state the flip entry opened from still shows the dealt designation');
  assert(!('private' in stateAtEntry(rt, flipEntry.seq + 1).components['dummy-hand']),
    'the state after the flip entry shows the zone public');
  assert(canonicalJson(replayEntry(flipEntry, stateAtEntry(rt, flipEntry.seq))) ===
    canonicalJson(stateAtEntry(rt, flipEntry.seq + 1)),
    'replaying the flip entry reproduces the post-flip state exactly');
}

// === Validation ==============================================================
{
  const rt = gmDummy('flip-validation');
  const bad1 = flip(rt, 'Muse', 'no-such-zone', null);
  assert(!bad1.ok && bad1.error.includes('unknown component'), 'an unknown zone is refused');
  const bad2 = flip(rt, 'Muse', 'deck', null);
  assert(!bad2.ok && bad2.error.includes('only a zone'), 'a non-zone component is refused');
  const bad3 = flip(rt, 'Muse', 'dummy-hand', 42);
  assert(!bad3.ok && bad3.error.includes('holder string'), 'a non-string holder is refused');
  const bad4 = flip(rt, 'Muse', 'dummy-hand', '');
  assert(!bad4.ok && bad4.error.includes('holder string'), 'an empty holder is refused');
  assert(rt.state.components['dummy-hand'].private === 'dummy',
    'refused flips leave the designation untouched');
}

// === Readout tiles: bound to a marker, holding nothing ======================
{
  const rt = gmDummy('readout-tiles');
  const trump = rt.state.components['trump-readout'];
  const lead = rt.state.components['lead-readout'];
  assert(trump && trump.kind === 'readout' && trump.marker === 'trump' &&
    lead && lead.kind === 'readout' && lead.marker === 'lead',
    'the dummy setup deals two readout tiles, bound to the trump and lead markers');
  const card = Object.values(rt.state.pieces)[0];
  const mv = appendAction(rt, { type: 'piece_moved', actor: 'Muse', payload: { pieceId: card.id, to: { component: 'trump-readout' } } });
  assert(!mv.ok, 'a piece cannot be moved into a readout — the tile holds nothing');
  const bad = appendAction(rt, { type: 'component_added', actor: 'Muse', payload: { component: { id: 'bad-readout', kind: 'readout', label: 'Bad' } } });
  assert(!bad.ok, 'a readout declared without a "marker" is refused');
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'trump', value: 'Clubs' } });
  assert(summarize(rt, 'Tyler').markers.trump === 'Clubs',
    'the marker the tile is bound to is ordinary state, served in every summary');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASS');
process.exit(failures ? 1 : 0);
