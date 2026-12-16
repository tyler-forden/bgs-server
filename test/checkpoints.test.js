// Unit checks for LEDGER CHECKPOINTING (Tyler's decision, 15 Dec 2026):
// a ledger entry stores its full prevState snapshot ONLY at a checkpoint
// (every LEDGER_CHECKPOINT_EVERY entries, from entry 0); every other
// entry's before-state is reconstructed server-side by stateAtEntry —
// clone the nearest checkpoint, replay the intervening actions.
//
// What is pinned here:
//   - DETERMINISM: across a 200+ entry Splendor game and a 50+ entry
//     GM-run Yahtzee game (sealed rolls included), stateAtEntry(i)
//     deep-equals the snapshot the old format would have stored for
//     entry i — captured independently, by cloning the live state at
//     the moment each entry opened. (Submissions are tracked too: a
//     submission appends the public "submitted a move" ledger note, so
//     it opens an entry like any other call.)
//   - UNDO at every distance past a checkpoint restores the exact state,
//     and the dice roll-undo transparency trace still lands.
//   - PLAYBACK: frames planned from SERVED entries (redactEntries — the
//     read path that attaches reconstructions) fold cleanly for a turn
//     starting just after a checkpoint and one starting mid-interval.
//   - MIGRATION: a table stored in the old format (a snapshot on every
//     entry) converts on restore — snapshots dropped only after the
//     derive-then-drop verification — and every historical state still
//     reconstructs identically; a tampered snapshot blocks the drop.
//   - STORAGE: the stored bytes for the long game, before vs after.
// Run: node test/checkpoints.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRuntime,
  createEmptyState,
  restoreRuntime,
  appendAction,
  endTurn,
  undoLastEntry,
  rollDiceInZone,
  sealRoll,
  submitTurnBatch,
  approveTurn,
  rejectTurn,
  redactEntries,
  stateAtEntry,
  canonicalJson,
  summarize,
  isDiePiece,
  LEDGER_CHECKPOINT_EVERY,
} from '../shared/engine.js';
import { planPlayback, planSummary, createPlayback } from '../web/playback.js';
import { applyToSummary } from '../web/optimistic.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}
const canon = canonicalJson;
const here = path.dirname(fileURLToPath(import.meta.url));
const loadSetup = (name) =>
  JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', name), 'utf8'));
const splendor = loadSetup('splendor.json');
const yahtzee = loadSetup('yahtzee.json');

assert(LEDGER_CHECKPOINT_EVERY === 20, 'checkpoints land every 20 entries (Tyler\'s 20x)');

// Ground-truth tracker: wraps engine calls on a runtime and records, for
// every ledger entry, a clone of the state at the moment that entry
// opened — what the old format would have stored as its prevState. The
// recording is made from the LIVE state before the call that creates the
// entry, never from the engine's own snapshot machinery, so the
// determinism assertions below compare two independent sources.
function track(rt, setup, tableId) {
  const truth = new Map([[0, createEmptyState(setup, tableId)]]);
  const step = (fn) => {
    const beforeLen = rt.entries.length;
    const pre = structuredClone(rt.state);
    const res = fn();
    if (rt.entries.length > beforeLen && !truth.has(beforeLen)) {
      truth.set(beforeLen, pre);
    }
    return res;
  };
  return { truth, step };
}

function assertShapeAndChain(rt, truth, label) {
  let shapeOk = true;
  for (let i = 0; i < rt.entries.length; i++) {
    if (('prevState' in rt.entries[i]) !== (i % LEDGER_CHECKPOINT_EVERY === 0)) shapeOk = false;
  }
  assert(shapeOk, `${label}: stored entries carry a snapshot exactly at checkpoint indices`);
  let chainOk = true;
  let firstBad = -1;
  for (let i = 0; i <= rt.entries.length; i++) {
    const want = i < rt.entries.length ? truth.get(i) : rt.state;
    if (canon(stateAtEntry(rt, i)) !== canon(want)) { chainOk = false; firstBad = i; break; }
  }
  assert(chainOk, `${label}: stateAtEntry(i) deep-equals the independently captured before-state for every entry` +
    (chainOk ? ` (${rt.entries.length} entries)` : ` — first mismatch at entry ${firstBad}`));
}

// --- The long Splendor drive ------------------------------------------------
// Alternating visits: return the pool, take three gems, prestige every
// fifth visit, reserve a Tier I card (a draw from the SHUFFLED deck)
// every seventh — pool-to-pool spawns (takes and returns), counter
// changes and stack draws mixed across 200+ entries.
function driveSplendor(tableId, targetEntries) {
  const rt = createRuntime(splendor, tableId);
  const { truth, step } = track(rt, splendor, tableId);
  const must = (res, what) => { if (!res || !res.ok) throw new Error(`drive failed at ${what}: ${res && res.error}`); return res; };
  step(() => must(appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: `${tableId}-s1` }), 'seat 1'));
  step(() => must(appendAction(rt, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: `${tableId}-s2` }), 'seat 2'));
  const players = [
    { name: 'Tyler', pools: { emerald: 'p1-gems-emerald', sapphire: 'p1-gems-sapphire', ruby: 'p1-gems-ruby' }, reserved: 'p1-reserved', prestige: 'p1-prestige' },
    { name: 'Matt', pools: { emerald: 'p2-gems-emerald', sapphire: 'p2-gems-sapphire', ruby: 'p2-gems-ruby' }, reserved: 'p2-reserved', prestige: 'p2-prestige' },
  ];
  let visit = 0;
  while (rt.entries.length < targetEntries) {
    visit++;
    const p = players[(visit - 1) % 2];
    // Holdings are pool stock now: returning the pool spawns each held
    // token out of its pool back into the bank supply of its colour.
    for (const [gem, poolId] of Object.entries(p.pools)) {
      const held = rt.state.components[poolId].remaining;
      for (let i = 0; i < held; i++) {
        step(() => must(appendAction(rt, { type: 'piece_spawned', actor: p.name, payload: { fromSupply: poolId, to: { component: `gem-${gem}` } } }), 'return gem'));
      }
    }
    for (const gem of ['gem-emerald', 'gem-sapphire', 'gem-ruby']) {
      step(() => must(appendAction(rt, { type: 'piece_spawned', actor: p.name, payload: { fromSupply: gem, to: { component: p.pools[gem.slice(4)] } } }), 'take gem'));
    }
    if (visit % 5 === 0) {
      step(() => must(appendAction(rt, { type: 'counter_changed', actor: p.name, payload: { counterId: p.prestige, delta: 1 } }), 'prestige'));
    }
    if (visit % 7 === 0) {
      step(() => must(appendAction(rt, { type: 'piece_spawned', actor: p.name, payload: { fromSupply: 'deck-1', to: { component: p.reserved } } }), 'reserve'));
    }
    step(() => must(endTurn(rt, { actor: p.name }), 'end turn'));
  }
  return { rt, truth };
}

const long = driveSplendor('t-ckpt-long', 208);
assert(long.rt.entries.length >= 205, `the long game passes 205 entries (${long.rt.entries.length})`);
assertShapeAndChain(long.rt, long.truth, 'long Splendor game');

// --- Storage measurement ------------------------------------------------------
{
  const rt = long.rt;
  let before = 0;
  let after = 0;
  for (let i = 0; i < rt.entries.length; i++) {
    before += JSON.stringify({ ...rt.entries[i], prevState: long.truth.get(i) }).length;
    after += JSON.stringify(rt.entries[i]).length;
  }
  console.log(`  storage: ${rt.entries.length} entries — old format ${before} bytes, checkpointed ${after} bytes (${(before / after).toFixed(1)}x smaller)`);
  assert(after < before / 5, 'checkpointing cuts the stored ledger to under a fifth of the old format');
}

// --- The GM Yahtzee drive -------------------------------------------------------
// Sealed rolls, submitted batches, approvals, one rejection, GM dice
// resets and pass-play markers — past two checkpoint boundaries.
{
  const rt = createRuntime(yahtzee, 't-ckpt-gm', { gm: true, gmUsername: 'Muse', brief: yahtzee.brief });
  const { truth, step } = track(rt, yahtzee, 't-ckpt-gm');
  const must = (res, what) => { if (!res || !res.ok) throw new Error(`GM drive failed at ${what}: ${res && res.error}`); return res; };
  step(() => must(appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'g-s1' }), 'seat 1'));
  step(() => must(appendAction(rt, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: 'g-s2' }), 'seat 2'));
  step(() => must(appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' }, idempotencyKey: 'g-m0' }), 'opening marker'));
  step(() => must(endTurn(rt, { actor: 'Muse' }), 'GM opens'));
  const rows = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'three-of-a-kind',
    'four-of-a-kind', 'full-house', 'small-straight', 'large-straight', 'yahtzee', 'chance'];
  const diceIn = (zone) => Object.values(rt.state.pieces).filter(
    (p) => p.location && p.location.component === zone && isDiePiece(p)
  );
  const turnsTaken = { Tyler: 0, Matt: 0 };
  let round = 0;
  while (rt.entries.length < 52) {
    round++;
    const player = round % 2 === 1 ? 'Tyler' : 'Matt';
    const seat = player === 'Tyler' ? 'P1' : 'P2';
    const row = rows[turnsTaken[player] % rows.length];
    if (round % 4 === 0) {
      // A turn the GM rejects: a legal fold with an impossible score.
      const badSeal = must(sealRoll(rt, { actor: player, zone: 'cup', pieceIds: diceIn('cup').map((d) => d.id), idempotencyKey: `g-bad-seal-${round}` }), 'bad seal');
      const badSub = must(step(() => submitTurnBatch(rt, {
        actor: player, idempotencyKey: `g-bad-sub-${round}`,
        actions: [
          { type: 'dice_rolled', payload: { rollRef: badSeal.rollId } },
          { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row, seat, text: '99' } },
        ],
      })), 'bad submit');
      must(rejectTurn(rt, { actor: 'Muse', pendingId: badSub.pendingId, text: 'that score does not match the dice', idempotencyKey: `g-rej-${round}` }), 'reject');
      // The GM resets the (publicly unmoved) dice note: nothing to move —
      // a rejected turn never touched the public table.
    }
    const seal = must(sealRoll(rt, { actor: player, zone: 'cup', pieceIds: diceIn('cup').map((d) => d.id), idempotencyKey: `g-seal-${round}` }), 'seal');
    const total = seal.rolls.reduce((a, r) => a + r.face + 1, 0);
    const sub = must(step(() => submitTurnBatch(rt, {
      actor: player, idempotencyKey: `g-sub-${round}`,
      actions: [
        { type: 'dice_rolled', payload: { rollRef: seal.rollId } },
        { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row, seat, text: String(total) } },
      ],
    })), 'submit');
    step(() => must(approveTurn(rt, { actor: 'Muse', pendingId: sub.pendingId, idempotencyKey: `g-app-${round}` }), 'approve'));
    turnsTaken[player]++;
    // GM bookkeeping: ruling note, dice back in the cup, pass play.
    const next = player === 'Tyler' ? 'Matt' : 'Tyler';
    step(() => must(appendAction(rt, { type: 'annotation', actor: 'Muse', payload: { text: `GM: Approved — ${player}'s ${row}` }, idempotencyKey: `g-note-${round}` }), 'ruling note'));
    for (const die of [...diceIn('tray'), ...diceIn('held')]) {
      step(() => must(appendAction(rt, { type: 'piece_moved', actor: 'Muse', payload: { pieceId: die.id, to: { component: 'cup' } }, idempotencyKey: `g-reset-${round}-${die.id}` }), 'dice reset'));
    }
    step(() => must(appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: next }, idempotencyKey: `g-pass-${round}` }), 'pass play'));
    step(() => must(endTurn(rt, { actor: 'Muse' }), 'GM closes'));
  }
  assert(rt.entries.length >= 50, `the GM game passes 50 entries (${rt.entries.length})`);
  assertShapeAndChain(rt, truth, 'GM Yahtzee game');
}

// --- Undo at every distance past a checkpoint -----------------------------------
// Drive to 45 entries, then undo one entry at a time down to the
// checkpoint at 20: after each undo the state must equal the captured
// before-state of the entry that now heads the ledger — covering undo
// targets 1, 19, 20 and 21 entries past the checkpoint at 20 (and the
// checkpoint entry itself).
{
  const { rt, truth } = driveSplendor('t-ckpt-undo', 45);
  assert(rt.entries.length === 45, `undo fixture drives to exactly 45 entries (${rt.entries.length})`);
  const labelled = new Set();
  let allOk = true;
  while (rt.entries.length > 20) {
    const res = undoLastEntry(rt, {});
    if (!res.ok) { allOk = false; break; }
    if (canon(rt.state) !== canon(truth.get(rt.entries.length))) allOk = false;
    if ([41, 40, 39, 21].includes(rt.entries.length)) labelled.add(rt.entries.length);
  }
  assert(allOk, 'undoing entries 44 down to 20 restores the exact captured state at every step');
  assert(labelled.size === 4, 'the sweep covered undo targets 21, 39, 40 and 41 entries into the ledger (1, 19, 20, 21 past checkpoint 20)');
}

// --- The roll-undo trace under checkpointing --------------------------------------
{
  const rt = createRuntime(yahtzee, 't-ckpt-rollundo');
  const roll = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'ru-roll' });
  assert(roll.ok && roll.rolls.length === 5, 'roll-undo fixture: Tyler rolls the cup (dump to the tray)');
  const faces = roll.rolls.map((r) => r.label).join(', ');
  const preRoll = stateAtEntry(rt, rt.entries.length - 1); // the state the roll entry opened from
  const res = undoLastEntry(rt, { actor: 'Tyler' });
  assert(res.ok, 'the roll entry undoes');
  const dice = Object.values(rt.state.pieces).filter((p) => isDiePiece(p));
  assert(dice.every((p) => p.location.component === 'cup' && p.face === 0),
    'undoing the roll restores the dice to the cup on their pre-roll faces — via reconstruction, not a stored snapshot');
  const note = rt.entries[rt.entries.length - 1];
  assert(note.actions.length === 1 && note.actions[0].type === 'annotation' &&
    note.actions[0].payload.signal === 'roll_undone' && note.actions[0].payload.text.includes(faces),
    'the roll_undone trace note still lands, naming the reverted faces');
  assert(canon(stateAtEntry(rt, note.seq)) === canon(preRoll),
    'the trace note\'s own before-state reconstructs to the post-undo (pre-roll) state it opened from');
}

// --- Playback frames from served entries -------------------------------------------
// The client never reconstructs: it plans from the entries the server
// serves (redactEntries attaches each before-state). A turn starting
// just after a checkpoint (entry 21) and one starting mid-interval
// (entry 27) must both fold cleanly onto the recorded next state.
{
  const rt = long.rt;
  const served = redactEntries(rt, rt.entries, 'Matt');
  assert(served.every((e) => e.prevState),
    'every served entry carries a before-state, checkpoint or not — the wire shape is unchanged');
  const after = summarize(rt, 'Matt');
  for (const target of [21, 27]) {
    const later = new Set(rt.entries.map((e) => e.seq).filter((s) => s > target));
    const plans = planPlayback(served, {
      username: 'Matt', baseline: target - 1, playedSeqs: later,
    }).map((p) => ({ ...p, prevState: planSummary(p.prevState, after) }));
    assert(plans.length === 1 && plans[0].entrySeq === target,
      `playback plans entry ${target} alone for the other viewer`);
    const runner = createPlayback(plans, (s, a) => applyToSummary(s, a));
    assert(runner.begin() != null, `playback of entry ${target} begins on its reconstructed before-frame`);
    let guard = 0;
    while (runner.advance() && guard++ < 100) { /* step the turn */ }
    assert(runner.done && !runner.broken, `playback of entry ${target} steps the whole turn without a fold failing`);
    const want = planSummary(long.truth.get(target + 1), after);
    const played = runner.currentSummary();
    const wantPieces = Object.fromEntries(Object.values(want.pieces).map((p) => [p.id, p.location.component]));
    const playedPieces = Object.fromEntries(Object.values(played.pieces).map((p) => [p.id, p.location.component]));
    const wantCounters = Object.fromEntries(want.components.filter((c) => c.kind === 'counter').map((c) => [c.id, c.value]));
    const playedCounters = Object.fromEntries(played.components.filter((c) => c.kind === 'counter').map((c) => [c.id, c.value]));
    assert(canon(playedPieces) === canon(wantPieces) && canon(playedCounters) === canon(wantCounters),
      `playback of entry ${target} lands exactly on the recorded next state (pieces and counters)`);
  }
}

// --- Migration: derive-then-drop -----------------------------------------------------
{
  const rt = long.rt;
  const oldEntries = rt.entries.map((e, i) => ({ ...e, prevState: structuredClone(long.truth.get(i)) }));
  const savedParts = (entries) => ({
    config: rt.config,
    state: structuredClone(rt.state),
    entries,
    pending: [],
    nextPendingSeq: rt.nextPendingSeq,
    pendingVersion: rt.pendingVersion,
    sealedRolls: [],
    nextSealedRollSeq: 1,
    idem: {},
    nextActionSeq: rt.nextActionSeq,
  });
  const restored = restoreRuntime(splendor, savedParts(oldEntries));
  assert(canon(restored.state) === canon(rt.state), 'migration leaves the current state untouched');
  let shapeOk = true;
  for (let i = 0; i < restored.entries.length; i++) {
    if (('prevState' in restored.entries[i]) !== (i % LEDGER_CHECKPOINT_EVERY === 0)) shapeOk = false;
  }
  assert(shapeOk, 'the migrated table stores snapshots at checkpoints only');
  let chainOk = true;
  for (let i = 0; i <= restored.entries.length; i++) {
    const want = i < restored.entries.length ? long.truth.get(i) : rt.state;
    if (canon(stateAtEntry(restored, i)) !== canon(want)) { chainOk = false; break; }
  }
  assert(chainOk, 'every historical state of the migrated table still reconstructs identically');

  // A snapshot that does NOT match its checkpoint chain blocks the drop:
  // the stored data is kept whole, never partially discarded.
  const tampered = rt.entries.map((e, i) => ({ ...e, prevState: structuredClone(long.truth.get(i)) }));
  const victim = tampered[23].prevState.components['p1-prestige'];
  tampered[23].prevState.components['p1-prestige'] = { ...victim, value: (victim.value || 0) + 999 };
  const kept = restoreRuntime(splendor, savedParts(tampered));
  assert(kept.entries.every((e) => 'prevState' in e),
    'a table whose chain does not verify keeps every stored snapshot — nothing is dropped');
  assert(canon(kept.state) === canon(rt.state), 'the unverified table\'s current state is untouched too');
}

console.log(failures === 0 ? '\nPASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
