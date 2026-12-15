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
import { createRuntime, appendAction, endTurn } from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// --- step timing ---------------------------------------------------------------
assert(stepDurationMs(1) === 420 && stepDurationMs(10) === 420,
  'short turns step at ~420ms per action');
assert(stepDurationMs(20) === 210 && stepDurationMs(35) === 120,
  'long turns compress (210ms at 20 actions) down to the 120ms floor');
assert(stepDurationMs(500) === 120 && stepDurationMs(0) === 0,
  'the floor holds however long the turn; no actions, no time');

// --- which actions are visual ----------------------------------------------------
assert(isVisualAction({ type: 'piece_moved' }) && isVisualAction({ type: 'piece_spawned' }) &&
  isVisualAction({ type: 'piece_removed' }) && isVisualAction({ type: 'counter_changed' }) &&
  !isVisualAction({ type: 'annotation' }) && !isVisualAction({ type: 'marker_set' }) &&
  !isVisualAction({ type: 'seat_claimed' }) && !isVisualAction(null),
  'spawns, moves, removals and counter changes are visual; annotations, markers and seat claims are not');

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
assert(planPlayback([entry(3, 'Janelle', [move])], { ...view, playedSeqs: new Set([3]) }).length === 0,
  'an entry already played this session does not replay');
{
  const plans = planPlayback(
    [entry(5, 'Janelle', [move]), entry(3, 'Muse', [move, move]), entry(4, 'Tyler', [move])],
    view
  );
  assert(plans.length === 2 && plans[0].entrySeq === 3 && plans[1].entrySeq === 5 &&
    plans[0].actor === 'Muse' && plans[0].visualCount === 2 && plans[0].stepMs === 420,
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
const clientEntries = rt.entries.map((e) => ({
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
  assert(s1 && s1.type === 'piece_spawned' && s1.pieceId && s1.durationMs === 420 && s1.entrySeq === 2,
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

console.log(failures === 0 ? '\nPASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
