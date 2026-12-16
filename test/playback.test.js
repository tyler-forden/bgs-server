// Unit checks for turn playback (web/playback.js) — the pure planning
// and stepping half. The DOM animation in app.js is deliberately NOT
// exercised here: what is pinned is the state machine — which entries
// play, in what order, with what step timing, what a counter step
// carries, and how cancel / a fold that no longer applies behave. The
// runner tests fold REAL ledger entries with the real engine fold
// (web/optimistic.js's applyToSummary over the client engine), exactly
// as app.js drives it.
// Run: node test/playback.test.js
import {
  isVisualAction,
  stepDurationMs,
  planPlayback,
  counterValue,
  overlaySummaryPieces,
  createPlayback,
} from '../web/playback.js';
import { applyToSummary, stateToSummaryFields } from '../web/optimistic.js';
import { createRuntime, appendAction, endTurn, rollDiceInZone, redactEntries } from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// --- step timing ---------------------------------------------------------------
assert(stepDurationMs(1) === 600 && stepDurationMs(10) === 600,
  'short turns step at ~600ms per action');
assert(stepDurationMs(20) === 300 && stepDurationMs(40) === 170,
  'long turns compress (300ms at 20 actions) down to the 170ms floor');
assert(stepDurationMs(500) === 170 && stepDurationMs(0) === 0,
  'the floor holds however long the turn; no actions, no time');

// --- which actions are visual ----------------------------------------------------
assert(isVisualAction({ type: 'piece_moved' }) && isVisualAction({ type: 'piece_spawned' }) &&
  isVisualAction({ type: 'piece_removed' }) && isVisualAction({ type: 'counter_changed' }) &&
  isVisualAction({ type: 'scorecard_cell_set' }) &&
  !isVisualAction({ type: 'annotation' }) && !isVisualAction({ type: 'marker_set' }) &&
  !isVisualAction({ type: 'seat_claimed' }) && !isVisualAction(null),
  'spawns, moves, removals, counter changes and scorecard edits are visual; annotations, markers and seat claims are not');
assert(isVisualAction({ type: 'dice_rolled', payload: { rolls: [{ pieceId: 'd', face: 1 }] } }) &&
  !isVisualAction({ type: 'dice_rolled', payload: { zone: 'cup' } }),
  'a roll is visual; a redacted roll (its results stripped for a private area) folds silently instead');

// --- planning: exclusions ---------------------------------------------------------
const entry = (seq, actor, actions, extra = {}) => ({
  seq, actor, actions, open: false, prevState: {}, ...extra,
});
const move = { type: 'piece_moved', payload: { pieceId: 'x1', to: { component: 'board', cell: 1 } } };
const view = { username: 'Tyler', baseline: 2, playedSeqs: new Set() };

assert(planPlayback([entry(3, 'Janelle', [move])], { ...view, baseline: null }).length === 0,
  'no baseline yet (page still loading): nothing plays');
assert(planPlayback([entry(2, 'Janelle', [move]), entry(1, 'Janelle', [move])], view).length === 0,
  'entries at or below the load baseline are history — never played');
assert(planPlayback([entry(3, 'Tyler', [move])], view).length === 0,
  'the viewer\'s own entry never plays');
assert(planPlayback([entry(3, 'Janelle', [move], { admin: true })], view).length === 0,
  'admin entries (seat claims and the like) never play');
assert(planPlayback([entry(3, 'Janelle', [move], { open: true })], view).length === 0,
  'a still-open entry (a turn in progress) does not play yet');
assert(planPlayback([entry(3, 'Janelle', [{ type: 'annotation', payload: { text: 'hi' } }])], view).length === 0,
  'an entry with nothing visual in it (a lone annotation) does not play');
assert(planPlayback([entry(3, 'Janelle', [{
  type: 'annotation',
  payload: { text: 'Janelle submitted a move', signal: 'turn_submitted' },
}])], view).length === 0,
  'the server\'s turn_submitted note (a closed, non-admin, opponent entry) does not play — it has no visual actions');
assert(planPlayback([entry(3, 'Janelle', [move])], { ...view, playedSeqs: new Set([3]) }).length === 0,
  'an entry already played this session does not replay');
{
  const plans = planPlayback(
    [entry(5, 'Janelle', [move]), entry(3, 'Muse', [move, move]), entry(4, 'Tyler', [move])],
    view
  );
  assert(plans.length === 2 && plans[0].entrySeq === 3 && plans[1].entrySeq === 5 &&
    plans[0].actor === 'Muse' && plans[0].visualCount === 2 && plans[0].stepMs === 600,
    'eligible entries plan in seq order (opponent and GM alike), each with its step timing');
}

// --- counter values ----------------------------------------------------------------
const sumWith = (value) => ({
  components: [{ id: 'score', kind: 'counter', label: 'Score', value }],
  pieces: {},
});
assert(counterValue(sumWith(7), 'score') === 7 && counterValue(sumWith(7), 'nope') === null,
  'counterValue reads a counter\'s value from a summary; a missing counter reads null');

// --- the piece-data overlay -----------------------------------------------------------
{
  const mid = {
    pieces: {
      c1: { id: 'c1', kind: 'playing-card', label: 'Face-down card', hidden: true, location: { component: 'trick' } },
      c2: { id: 'c2', kind: 'playing-card', label: 'Face-down card', hidden: true, location: { component: 'p2-hand' } },
    },
  };
  const fin = {
    c1: { id: 'c1', kind: 'playing-card', label: 'A♠', rank: 'A', location: { component: 'p1-won' } },
    c2: { id: 'c2', kind: 'playing-card', label: 'Face-down card', hidden: true, location: { component: 'p2-hand' } },
  };
  overlaySummaryPieces(mid, fin);
  assert(mid.pieces.c1.label === 'A♠' && mid.pieces.c1.location.component === 'trick',
    'overlay: a stub the final state knows in full lends its data, keeping the playback location');
  assert(mid.pieces.c2.hidden === true,
    'overlay: a piece the final state itself holds face-down stays a stub');
}

// --- the runner, over real engine entries ----------------------------------------------
// A tiny table: a 3×3 grid, an X supply, and a score counter. Tyler
// moves, then Janelle takes a two-action turn (spawn + counter), then
// Tyler moves again, then Janelle moves once more — so the viewer
// (Tyler) has plans on both sides of his own entry.
const setup = {
  id: 'pb-check', name: 'Playback Check',
  seats: [{ id: 'X', label: 'Player 1' }, { id: 'O', label: 'Player 2' }],
  events: [
    { type: 'component_added', payload: { component: { id: 'board', kind: 'grid', label: 'Board', rows: 3, cols: 3 } } },
    { type: 'component_added', payload: { component: { id: 'x-supply', kind: 'supply', label: 'X pieces', piece: { label: 'X', kind: 'mark' }, count: 9 } } },
    { type: 'component_added', payload: { component: { id: 'score', kind: 'counter', label: 'Score', value: 0 } } },
  ],
};
const rt = createRuntime(setup, 't-pb');
const send = (type, actor, payload) => {
  const r = appendAction(rt, { type, actor, payload });
  if (!r.ok) throw new Error(`append failed: ${r.error}`);
};
send('piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
send('piece_spawned', 'Janelle', { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } });
send('counter_changed', 'Janelle', { counterId: 'score', delta: 3 });
send('piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 1 } });
send('piece_moved', 'Janelle', { pieceId: Object.values(rt.state.pieces).find((p) => p.location.cell === 4).id, to: { component: 'board', cell: 5 } });
endTurn(rt, { actor: 'Janelle' }); // her second turn is COMPLETE — a still-open entry would not play

// Client-shaped entries: prevState as the summary the server would send.
const clientEntries = redactEntries(rt, rt.entries, 'Tyler').map((e) => ({
  ...e,
  prevState: stateToSummaryFields(e.prevState),
}));
const fold = (summary, action) => {
  const res = applyToSummary(summary, action);
  return res.ok ? { ok: true, summary: res.summary, action: res.action } : res;
};

{
  // Baseline = the setup entry (seq 0) + Tyler's first entry (seq 1):
  // Janelle's two entries (2 and 4) are the arrivals; Tyler's second
  // entry (3) sits between them.
  const plans = planPlayback(clientEntries, { username: 'Tyler', baseline: 1, playedSeqs: new Set() });
  assert(plans.length === 2 && plans[0].entrySeq === 2 && plans[1].entrySeq === 4,
    'runner fixture: Janelle\'s two turns plan; Tyler\'s own entry between them does not');

  const runner = createPlayback(plans, fold);
  const first = runner.begin();
  assert(first && Object.values(first.pieces).filter((p) => p.location.component === 'board').length === 1,
    'begin() yields the first entry\'s prevState (one piece on the board — the state before her turn)');

  const s1 = runner.advance();
  assert(s1 && s1.type === 'piece_spawned' && s1.pieceId && s1.durationMs === 600 && s1.entrySeq === 2,
    'step 1: her spawn, with the resolved piece id and the step duration');
  const s2 = runner.advance();
  assert(s2 && s2.type === 'counter_changed' && s2.counter.id === 'score' &&
    s2.counter.from === 0 && s2.counter.to === 3,
    'step 2: the counter step carries the engine\'s from → to (0 → 3)');
  const afterFirst = runner.currentSummary();
  assert(counterValue(afterFirst, 'score') === 3 &&
    Object.values(afterFirst.pieces).filter((p) => p.location.component === 'board').length === 2,
    'after her first turn the folded summary shows her piece and the ticked counter');

  const s3 = runner.advance();
  assert(s3 && s3.type === 'piece_moved' && s3.entrySeq === 4,
    'step 3: the second entry\'s move — the runner stepped over Tyler\'s own entry via its prevState');
  const afterAll = runner.currentSummary();
  const moved = Object.values(afterAll.pieces).find((p) => p.id === s3.pieceId);
  assert(moved && moved.location.cell === 5 &&
    Object.values(afterAll.pieces).filter((p) => p.location.component === 'board').length === 3,
    'the final folded summary matches the recorded end state (her piece on cell 5, three pieces down)');
  assert(runner.advance() === null && runner.done && !runner.active,
    'an exhausted runner reports done and steps no further');
}

{
  // Cancel: after one step, a cancel stops the machine for good.
  const plans = planPlayback(clientEntries, { username: 'Tyler', baseline: 1, playedSeqs: new Set() });
  const runner = createPlayback(plans, fold);
  runner.begin();
  runner.advance();
  runner.cancel();
  assert(runner.cancelled && runner.advance() === null && !runner.active,
    'cancel-on-newer-state: a cancelled runner never steps again');
}

{
  // Broken: an action that no longer applies (a move of a piece that
  // does not exist in the snapshot) breaks the runner — the caller
  // snaps to the true state rather than playing nonsense.
  const tampered = [{
    entrySeq: 9, actor: 'Janelle', prevState: clientEntries[2].prevState, stepMs: 420,
    actions: [{ type: 'piece_moved', actor: 'Janelle', payload: { pieceId: 'no-such-piece', to: { component: 'board', cell: 2 } } }],
  }];
  const runner = createPlayback(tampered, fold);
  runner.begin();
  assert(runner.advance() === null && runner.broken,
    'a fold that no longer applies marks the runner broken (the caller snaps)');
}

{
  // A roll arriving by poll plays back like any other arrival: the
  // entry plans (standalone, not admin), the runner starts from the
  // pre-roll faces, the step names every die turned, and the fold
  // lands exactly on the faces the server recorded.
  const diceSetup = {
    id: 'pb-dice', name: 'Playback Dice',
    seats: [{ id: 'P1', label: 'Player 1' }, { id: 'P2', label: 'Player 2' }],
    events: [
      { type: 'component_added', payload: { component: { id: 'dice-supply', kind: 'supply', label: 'Dice', count: 5, piece: { kind: 'die', label: 'D6', faces: [1, 2, 3, 4, 5, 6] } } } },
      { type: 'component_added', payload: { component: { id: 'cup', kind: 'zone', label: 'Dice cup' } } },
      ...Array.from({ length: 5 }, () => ({ type: 'piece_spawned', payload: { fromSupply: 'dice-supply', to: { component: 'cup' } } })),
    ],
  };
  const drt = createRuntime(diceSetup, 't-pb-dice');
  const roll = rollDiceInZone(drt, { actor: 'Janelle', zone: 'cup', idempotencyKey: 'pb-roll' });
  assert(roll.ok, 'dice fixture: Janelle rolls the cup');
  const dEntries = redactEntries(drt, drt.entries, 'Tyler').map((e) => ({ ...e, prevState: stateToSummaryFields(e.prevState) }));
  const plans = planPlayback(dEntries, { username: 'Tyler', baseline: 0, playedSeqs: new Set() });
  assert(plans.length === 1 && plans[0].visualCount === 1,
    'a roll entry from another player plans as one visual step (standalone — not admin, not a turn)');
  const runner = createPlayback(plans, fold);
  const beforeFaces = runner.begin();
  assert(beforeFaces && Object.values(beforeFaces.pieces).every((p) => p.face === 0),
    'playback of a roll starts from the pre-roll faces');
  const step = runner.advance();
  assert(step && step.type === 'dice_rolled' && Array.isArray(step.pieceIds) && step.pieceIds.length === 5,
    'the roll step names every die it turned, for the tumble');
  const afterFaces = runner.currentSummary();
  const want = Object.fromEntries(roll.rolls.map((r) => [r.pieceId, r.face]));
  assert(Object.values(afterFaces.pieces).every((p) => p.face === want[p.id]),
    'the folded summary lands exactly on the server-recorded faces');
  assert(runner.advance() === null && runner.done && !runner.broken,
    'the roll playback exhausts cleanly — no snap errors');
}

{
  // A DUMP roll plays back the same way, one step further: the fold
  // moves the dice as it re-faces them, so the summary the presenter
  // renders mid-playback has the dice IN THE TRAY with their new
  // faces — the other viewers see the dice travel there (the
  // presenter FLIPs them from their cup positions) and tumble.
  const dumpSetup = {
    id: 'pb-dump', name: 'Playback Dump',
    seats: [{ id: 'P1', label: 'Player 1' }, { id: 'P2', label: 'Player 2' }],
    events: [
      { type: 'component_added', payload: { component: { id: 'dice-supply', kind: 'supply', label: 'Dice', count: 5, piece: { kind: 'die', label: 'D6', faces: [1, 2, 3, 4, 5, 6] } } } },
      { type: 'component_added', payload: { component: { id: 'cup', kind: 'zone', label: 'Dice cup', rollsInto: 'tray' } } },
      { type: 'component_added', payload: { component: { id: 'tray', kind: 'zone', label: 'Dice tray' } } },
      ...Array.from({ length: 5 }, () => ({ type: 'piece_spawned', payload: { fromSupply: 'dice-supply', to: { component: 'cup' } } })),
    ],
  };
  const drt = createRuntime(dumpSetup, 't-pb-dump');
  const roll = rollDiceInZone(drt, { actor: 'Janelle', zone: 'cup', idempotencyKey: 'pb-dump-roll' });
  assert(roll.ok, 'dump fixture: Janelle rolls the cup');
  const dEntries = redactEntries(drt, drt.entries, 'Tyler').map((e) => ({ ...e, prevState: stateToSummaryFields(e.prevState) }));
  const plans = planPlayback(dEntries, { username: 'Tyler', baseline: 0, playedSeqs: new Set() });
  assert(plans.length === 1 && plans[0].visualCount === 1,
    'a dump roll entry plans as one visual step, like any roll');
  const runner = createPlayback(plans, fold);
  const before = runner.begin();
  assert(before && Object.values(before.pieces).every((p) => p.face === 0 && p.location.component === 'cup'),
    'playback of a dump starts from the dice in the cup, first faces up');
  const step = runner.advance();
  assert(step && step.type === 'dice_rolled' && Array.isArray(step.pieceIds) && step.pieceIds.length === 5,
    'the dump step names every die, for the travel-and-tumble');
  const after = runner.currentSummary();
  const want = Object.fromEntries(roll.rolls.map((r) => [r.pieceId, r.face]));
  assert(Object.values(after.pieces).every((p) => p.face === want[p.id] && p.location.component === 'tray'),
    'the folded summary lands with every die in the tray on its recorded face — the dump plays, not just the faces');
  assert(runner.advance() === null && runner.done && !runner.broken,
    'the dump playback exhausts cleanly — no snap errors');
}

{
  // A scorecard edit arriving by poll plays back like any other
  // arrival: the entry plans, the step names the cell it filled, and
  // the fold lands on the new cell text (the presenter flashes that
  // cell; the totals are display-time and follow by construction).
  const cardSetup = {
    id: 'pb-card', name: 'Playback Scorecard',
    seats: [{ id: 'P1', label: 'Player 1' }, { id: 'P2', label: 'Player 2' }],
    events: [
      {
        type: 'component_added',
        payload: {
          component: {
            id: 'card', kind: 'scorecard', label: 'Scorecard',
            rows: [{ id: 'ones', label: 'Ones' }, { id: 'total', label: 'Total', sum: true }],
          },
        },
      },
    ],
  };
  const crt = createRuntime(cardSetup, 't-pb-card');
  const setRes = appendAction(crt, {
    type: 'scorecard_cell_set', actor: 'Janelle',
    payload: { scorecardId: 'card', row: 'ones', seat: 'P2', text: '4' },
  });
  endTurn(crt, { actor: 'Janelle' }); // a still-open entry would not play
  assert(setRes.ok, 'scorecard fixture: Janelle fills a cell');
  const cEntries = redactEntries(crt, crt.entries, 'Tyler').map((e) => ({ ...e, prevState: stateToSummaryFields(e.prevState) }));
  const plans = planPlayback(cEntries, { username: 'Tyler', baseline: 0, playedSeqs: new Set() });
  assert(plans.length === 1 && plans[0].visualCount === 1,
    'a scorecard edit from another player plans as one visual step');
  const runner = createPlayback(plans, fold);
  const beforeCard = runner.begin();
  const beforeComp = beforeCard.components.find((c) => c.id === 'card');
  assert(beforeComp && Object.keys(beforeComp.cells).length === 0,
    'playback of a cell edit starts from the blank card');
  const step = runner.advance();
  assert(step && step.type === 'scorecard_cell_set' && step.scorecard &&
    step.scorecard.id === 'card' && step.scorecard.row === 'ones' && step.scorecard.seat === 'P2',
    'the step names the cell it filled (card, row, seat) for the presenter to flash');
  const afterComp = runner.currentSummary().components.find((c) => c.id === 'card');
  assert(afterComp && afterComp.cells.ones.P2 === '4',
    'the folded summary lands on the recorded cell text');
  assert(runner.advance() === null && runner.done && !runner.broken,
    'the scorecard playback exhausts cleanly');
}

{
  // Pool tracking: a spawn step names the pool it was drawn from
  // (fromSupply, off the recorded payload); a removal step names the
  // pool the piece returns to — its origin supply, read from the
  // before summary, because the fold returns a piece to exactly that
  // supply. A piece with no pool (spawned from an explicit prototype)
  // names null on both steps, and the presenter keeps the
  // appear/vanish behaviour for it. The presenter half (locating the
  // pool's element and travelling the piece) is DOM work and lives in
  // app.js; what is pinned here is the step contract it consumes.
  const poolSetup = {
    id: 'pb-pool', name: 'Playback Pool',
    seats: [{ id: 'P1', label: 'Player 1' }, { id: 'P2', label: 'Player 2' }],
    events: [
      { type: 'component_added', payload: { component: { id: 'board', kind: 'grid', label: 'Board', rows: 3, cols: 3 } } },
      { type: 'component_added', payload: { component: { id: 'tok-supply', kind: 'supply', label: 'Tokens', piece: { label: 'Tok', kind: 'token' }, count: 3 } } },
    ],
  };
  const prt = createRuntime(poolSetup, 't-pb-pool');
  const psend = (type, payload) => {
    const r = appendAction(prt, { type, actor: 'Janelle', payload });
    if (!r.ok) throw new Error(`pool fixture append failed: ${r.error}`);
  };
  psend('piece_spawned', { fromSupply: 'tok-supply', to: { component: 'board', cell: 0 } });
  const pooledId = Object.values(prt.state.pieces)[0].id;
  psend('piece_removed', { pieceId: pooledId });
  psend('piece_spawned', { piece: { label: 'Free', kind: 'token' }, to: { component: 'board', cell: 1 } });
  const freeId = Object.values(prt.state.pieces)[0].id;
  psend('piece_removed', { pieceId: freeId });
  endTurn(prt, { actor: 'Janelle' }); // a still-open entry would not play
  const pEntries = redactEntries(prt, prt.entries, 'Tyler').map((e) => ({ ...e, prevState: stateToSummaryFields(e.prevState) }));
  const plans = planPlayback(pEntries, { username: 'Tyler', baseline: 0, playedSeqs: new Set() });
  assert(plans.length === 1 && plans[0].visualCount === 4,
    'pool fixture: Janelle\'s spawn/remove turn plans as four visual steps');
  const runner = createPlayback(plans, fold);
  runner.begin();
  const st1 = runner.advance();
  assert(st1 && st1.type === 'piece_spawned' && st1.fromSupply === 'tok-supply' && st1.toSupply === null,
    'a spawn step names the pool it was drawn from (fromSupply)');
  const st2 = runner.advance();
  assert(st2 && st2.type === 'piece_removed' && st2.toSupply === 'tok-supply' && st2.fromSupply === null,
    'a removal step names the pool the piece returns to — its origin supply (toSupply)');
  const st3 = runner.advance();
  assert(st3 && st3.type === 'piece_spawned' && st3.fromSupply === null && st3.toSupply === null,
    'a spawn with no pool (explicit prototype) names none — the presenter falls back to appear');
  const st4 = runner.advance();
  assert(st4 && st4.type === 'piece_removed' && st4.toSupply === null && st4.fromSupply === null,
    'removing a pool-less piece names no pool — the presenter falls back to vanish');
  assert(runner.advance() === null && runner.done && !runner.broken,
    'the pool playback exhausts cleanly');
}

{
  // Pool-to-pool tracking (16 Dec 2026): a spawn whose destination is
  // a SUPPLY creates no piece — its step names BOTH pools (fromSupply
  // off the payload, toSupply off the destination) and carries the
  // drawn prototype as spawnProto, with pieceId null, so the presenter
  // can fly a token clone between the pools. A removal carrying
  // `toSupply` names that destination, not the piece's origin.
  const p2pSetup = {
    id: 'pb-p2p', name: 'Playback Pool To Pool',
    seats: [{ id: 'P1', label: 'Player 1' }, { id: 'P2', label: 'Player 2' }],
    events: [
      { type: 'component_added', payload: { component: { id: 'board', kind: 'grid', label: 'Board', rows: 3, cols: 3 } } },
      { type: 'component_added', payload: { component: { id: 'bank', kind: 'supply', label: 'Bank', piece: { label: 'Gem', kind: 'gem' }, count: 3 } } },
      { type: 'component_added', payload: { component: { id: 'pool', kind: 'supply', label: 'Pool', piece: { label: 'Gem', kind: 'gem' }, count: 0 } } },
    ],
  };
  const rt2 = createRuntime(p2pSetup, 't-pb-p2p');
  const send2 = (type, payload) => {
    const r = appendAction(rt2, { type, actor: 'Janelle', payload });
    if (!r.ok) throw new Error(`pool-to-pool fixture append failed: ${r.error}`);
  };
  send2('piece_spawned', { fromSupply: 'bank', to: { component: 'pool' } }); // a take
  send2('piece_spawned', { fromSupply: 'bank', to: { component: 'board', cell: 0 } }); // a piece on the board
  const boardPiece = Object.values(rt2.state.pieces)[0];
  send2('piece_removed', { pieceId: boardPiece.id, toSupply: 'pool' }); // dropped into the pool
  endTurn(rt2, { actor: 'Janelle' });
  assert(rt2.state.components.bank.remaining === 1 && rt2.state.components.pool.remaining === 2,
    'pool-to-pool fixture: the take and the absorbed removal both landed as stock');
  const entries2 = redactEntries(rt2, rt2.entries, 'Tyler').map((e) => ({ ...e, prevState: stateToSummaryFields(e.prevState) }));
  const plans2 = planPlayback(entries2, { username: 'Tyler', baseline: 0, playedSeqs: new Set() });
  const runner2 = createPlayback(plans2, fold);
  runner2.begin();
  const t1 = runner2.advance();
  assert(t1 && t1.type === 'piece_spawned' && t1.pieceId === null &&
    t1.fromSupply === 'bank' && t1.toSupply === 'pool' &&
    t1.spawnProto && t1.spawnProto.label === 'Gem',
    'a pool-to-pool spawn step names both pools and carries the drawn prototype — no piece');
  const t2 = runner2.advance();
  assert(t2 && t2.type === 'piece_spawned' && !!t2.pieceId && t2.toSupply === null,
    'an ordinary spawn step still names its piece and no destination pool');
  const t3 = runner2.advance();
  assert(t3 && t3.type === 'piece_removed' && t3.toSupply === 'pool',
    'a removal step names its recorded destination pool when the action carries one (toSupply)');
  assert(runner2.advance() === null && runner2.done && !runner2.broken,
    'the pool-to-pool playback exhausts cleanly');
}

console.log(failures === 0 ? '\nPASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
