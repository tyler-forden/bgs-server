// Unit checks for the local folds (web/optimistic.js): optimistic moves
// and GM-table draft turns. The client folds with the server's OWN
// applyEvent (served at /engine.js, a copy of shared/engine.js), so the
// properties pinned here are the ones the latency fix rests on:
//
//   - the local fold matches the server fold EXACTLY (piece ids, stack
//     pops/restores, counter clamping) for move/spawn/remove;
//   - an optimistic move changes the local state BEFORE its POST
//     resolves, and a failed POST leaves the caller a snapshot that
//     restores the pre-move state (the full resync's local half);
//   - the light reconcile confirms exactly when the events feed
//     advanced only by my own actions, and refuses otherwise;
//   - draft undo/redo: undo returns the fold to the pre-action state,
//     redo reapplies, a fresh action clears the redo stack;
//   - a draft serializes to localStorage and restores with its fold
//     intact, and its submission carries the WIRE payloads (no locally
//     resolved piece ids — the server resolves its own at submission).
//
// Run: node test/optimistic.test.js

import {
  createRuntime,
  appendAction,
  summarize,
} from '../shared/engine.js';
import {
  summaryToState,
  summaryWithState,
  applyToSummary,
  appendToLedger,
  reconcileDecision,
  createDraft,
  draftState,
  draftApply,
  draftUndo,
  draftRedo,
  draftSubmission,
  serializeDraft,
  restoreDraft,
  foldOwnPendingTurns,
} from '../web/optimistic.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// Canonical JSON (sorted keys) for deep comparisons.
function canon(x) {
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  if (x && typeof x === 'object') {
    return (
      '{' +
      Object.keys(x)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canon(x[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(x);
}

// The state-shaped fields of a summary, canonically comparable.
function shapeOf(summary) {
  return canon({
    seats: [...summary.seats].sort((a, b) => (a.id < b.id ? -1 : 1)),
    components: [...summary.components].sort((a, b) => (a.id < b.id ? -1 : 1)),
    pieces: summary.pieces,
    markers: summary.markers,
    pieceSeq: summary.pieceSeq,
    eventCount: summary.eventCount,
  });
}

// A setup exercising every fold subtlety: a grid, a plain supply, a
// STACK supply (distinct prototypes, dealt in order, restored on
// return), and a clamped counter.
const setup = {
  id: 'fold-test',
  name: 'Fold Test',
  seats: [{ id: 'A', label: 'Seat A' }],
  events: [
    { type: 'component_added', payload: { component: { id: 'board', kind: 'grid', label: 'Board', rows: 3, cols: 3 } } },
    { type: 'component_added', payload: { component: { id: 'tokens', kind: 'supply', label: 'Tokens', count: 3, piece: { label: '●', kind: 'token' } } } },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'deck', kind: 'supply', label: 'Deck',
          piece: { label: 'back', kind: 'card' },
          pieces: [
            { label: 'Alpha', kind: 'card', points: 1 },
            { label: 'Beta', kind: 'card', points: 2 },
            { label: 'Gamma', kind: 'card', points: 3 },
          ],
        },
      },
    },
    { type: 'component_added', payload: { component: { id: 'score', kind: 'counter', label: 'Score', value: 0, min: 0, max: 5 } } },
  ],
};

// --- the local fold matches the server fold --------------------------------
const runtime = createRuntime(setup, 'fold-test-table', null);
let summary = summarize(runtime, null);

const moves = [
  { type: 'piece_spawned', payload: { fromSupply: 'deck', to: { component: 'board', cell: 0 } } }, // deals Gamma (top)
  { type: 'piece_spawned', payload: { fromSupply: 'deck', to: { component: 'board', cell: 1 } } }, // deals Beta
  { type: 'piece_spawned', payload: { fromSupply: 'tokens', to: { component: 'board', cell: 2 } } },
];
let clientSummary = summary;
const clientActions = [];
for (const [i, m] of moves.entries()) {
  const res = applyToSummary(clientSummary, { ...m, actor: 'alice', key: `client-${i}`, at: 1000 + i });
  assert(res.ok, `local fold accepts ${m.type} #${i + 1}`);
  clientSummary = res.summary;
  clientActions.push(res.action);
}
for (const [i, m] of moves.entries()) {
  const res = appendAction(runtime, { ...m, actor: 'alice', idempotencyKey: `server-${i}` });
  assert(res.ok, `server fold accepts ${m.type} #${i + 1}`);
}
summary = summarize(runtime, null);
assert(shapeOf(clientSummary) === shapeOf(summary),
  'after three spawns (two off the stack), local state == server state');
const dealtIds = clientActions.map((a) => a.payload.pieceId);
assert(dealtIds.join(',') === 'p1,p2,p3', 'the local fold resolved the same piece ids as the server');
const gamma = clientSummary.pieces.p1;
assert(gamma && gamma.label === 'Gamma', 'the stack dealt its top prototype first (Gamma)');
assert(clientSummary.components.find((c) => c.id === 'deck').remaining === 1,
  'the stack supply counted down identically on both folds');

// Move + remove (restore to the stack) + clamped counter, both sides.
const gammaId = gamma.id;
let r = applyToSummary(clientSummary, { type: 'piece_moved', actor: 'alice', payload: { pieceId: gammaId, to: { component: 'board', cell: 8 } }, key: 'client-move', at: 2000 });
assert(r.ok, 'local fold accepts the move');
clientSummary = r.summary;
assert(r.action.payload.from.cell === 0, 'the local fold recorded the move\'s "from" like the server');
r = applyToSummary(clientSummary, { type: 'piece_removed', actor: 'alice', payload: { pieceId: gammaId }, key: 'client-remove', at: 2001 });
assert(r.ok, 'local fold accepts the removal');
clientSummary = r.summary;
r = applyToSummary(clientSummary, { type: 'counter_changed', actor: 'alice', payload: { counterId: 'score', delta: 99 }, key: 'client-counter', at: 2002 });
assert(r.ok, 'local fold accepts the counter change');
clientSummary = r.summary;

appendAction(runtime, { type: 'piece_moved', actor: 'alice', payload: { pieceId: gammaId, to: { component: 'board', cell: 8 } }, idempotencyKey: 'server-move' });
appendAction(runtime, { type: 'piece_removed', actor: 'alice', payload: { pieceId: gammaId }, idempotencyKey: 'server-remove' });
appendAction(runtime, { type: 'counter_changed', actor: 'alice', payload: { counterId: 'score', delta: 99 }, idempotencyKey: 'server-counter' });
summary = summarize(runtime, null);
assert(shapeOf(clientSummary) === shapeOf(summary),
  'after move + remove + counter, local state == server state');
assert(clientSummary.components.find((c) => c.id === 'score').value === 5,
  'the counter clamped at its declared max on the local fold too');
assert(clientSummary.components.find((c) => c.id === 'deck').remaining === 2,
  'removing the dealt card restored it onto the stack (both folds)');

// A locally-invalid move is refused by the fold and changes nothing.
const beforeBad = shapeOf(clientSummary);
r = applyToSummary(clientSummary, { type: 'piece_moved', actor: 'alice', payload: { pieceId: 'nope', to: { component: 'board', cell: 0 } }, key: 'client-bad', at: 2003 });
assert(!r.ok && shapeOf(clientSummary) === beforeBad,
  'a locally-invalid move is refused before anything is sent');

// --- optimistic flow: state changes BEFORE the POST resolves ---------------
{
  const rt = createRuntime(setup, 'flow-table', null);
  let local = summarize(rt, null);
  let resolvePost;
  const postPromise = new Promise((res) => { resolvePost = res; });
  let posted = null;
  const post = (wire) => { posted = wire; return postPromise; };

  // The order app.js runs: fold locally, render (here: observe), THEN send.
  const applied = applyToSummary(local, {
    type: 'piece_spawned', actor: 'alice',
    payload: { fromSupply: 'tokens', to: { component: 'board', cell: 4 } },
    key: 'flow-1', at: 3000,
  });
  assert(applied.ok, 'flow: the move folds locally');
  local = applied.summary;
  const sendPromise = post({ type: 'piece_spawned', payload: { fromSupply: 'tokens', to: { component: 'board', cell: 4 } }, idempotencyKey: 'flow-1' });
  assert(Object.keys(local.pieces).length === 1 && local.pieces[applied.action.payload.pieceId].location.cell === 4,
    'flow: the piece is on the local board while the POST is still in flight');
  assert(posted && posted.idempotencyKey === 'flow-1', 'flow: the POST carries the move\'s idempotency key');

  // The server lands it; the light check confirms with no resync.
  const landed = appendAction(rt, { type: 'piece_spawned', actor: 'alice', payload: { fromSupply: 'tokens', to: { component: 'board', cell: 4 } }, idempotencyKey: 'flow-1' });
  resolvePost({ seq: landed.seq });
  await sendPromise;
  const feed = [{ seq: landed.seq, key: 'flow-1', type: 'piece_spawned', payload: { pieceId: applied.action.payload.pieceId } }];
  const decision = reconcileDecision({
    events: feed, latest: landed.seq, prevSeq: landed.seq - 1,
    unacked: [{ key: 'flow-1', type: 'piece_spawned', pieceId: applied.action.payload.pieceId }],
  });
  assert(decision.confirmed && decision.confirmedKeys.join(',') === 'flow-1',
    'flow: the light check confirms the move from the feed alone (no state download needed)');

  // A failed POST: the caller restores the pre-move snapshot — the
  // optimistic piece is gone locally, exactly what the forced resync
  // then confirms from the server.
  const failed = applyToSummary(local, {
    type: 'piece_spawned', actor: 'alice',
    payload: { fromSupply: 'tokens', to: { component: 'board', cell: 5 } },
    key: 'flow-2', at: 3001,
  });
  assert(failed.ok && Object.keys(failed.summary.pieces).length === 2,
    'flow: a second optimistic move shows locally');
  const restored = summaryWithState(failed.summary, failed.before);
  assert(Object.keys(restored.pieces).length === 1,
    'flow: restoring the pre-move snapshot visibly undoes the failed move');
}

// --- reconcileDecision: the refusals -----------------------------------------
{
  const mine = [{ key: 'k1', type: 'piece_spawned', pieceId: 'p7' }];
  let d = reconcileDecision({
    events: [{ seq: 5, key: 'k2', type: 'piece_moved', payload: {} }],
    latest: 5, prevSeq: 4, unacked: mine,
  });
  assert(!d.confirmed && d.reason === 'foreign-action',
    'reconcile refuses when someone else\'s action is in the feed');
  d = reconcileDecision({ events: [], latest: 2, prevSeq: 4, unacked: mine });
  assert(!d.confirmed && d.reason === 'seq-regressed',
    'reconcile refuses when the seq regressed (an undo rewrote history)');
  d = reconcileDecision({
    events: [{ seq: 5, key: 'k1', type: 'piece_spawned', payload: { pieceId: 'p9' } }],
    latest: 5, prevSeq: 4, unacked: mine,
  });
  assert(!d.confirmed && d.reason === 'spawn-id-mismatch',
    'reconcile refuses when the server resolved a different piece id');
  d = reconcileDecision({ events: [], latest: 4, prevSeq: 4, unacked: mine });
  assert(d.confirmed && d.confirmedKeys.length === 0,
    'reconcile confirms a no-change feed (nothing to explain)');
}

// --- the local ledger append --------------------------------------------------
{
  const rt = createRuntime(setup, 'ledger-table', null);
  const s0 = summarize(rt, null);
  const a1 = applyToSummary(s0, { type: 'piece_spawned', actor: 'alice', payload: { fromSupply: 'tokens', to: { component: 'board', cell: 0 } }, key: 'led-1', at: 4000 });
  let entries = appendToLedger([], a1.before, a1.action);
  assert(entries.length === 1 && entries[0].open && entries[0].actor === 'alice' && entries[0].actions.length === 1,
    'ledger: the first optimistic action opens a local entry');
  const a2 = applyToSummary(a1.summary, { type: 'piece_moved', actor: 'alice', payload: { pieceId: a1.action.payload.pieceId, to: { component: 'board', cell: 3 } }, key: 'led-2', at: 4001 });
  entries = appendToLedger(entries, a2.before, a2.action);
  assert(entries.length === 1 && entries[0].actions.length === 2,
    'ledger: the same actor\'s next action joins the open entry');
  const b1 = applyToSummary(a2.summary, { type: 'annotation', actor: 'bob', payload: { text: 'hi' }, key: 'led-3', at: 4002 });
  entries = appendToLedger(entries, b1.before, b1.action);
  assert(entries.length === 2 && entries[0].open === false && entries[1].actor === 'bob',
    'ledger: another actor\'s action closes my entry and opens theirs');
  assert(entries[1].prevState.eventCount === a2.before.eventCount + 1,
    'ledger: the new entry\'s prevState is the state before its first action');
}

// --- draft undo/redo ------------------------------------------------------------
{
  const rt = createRuntime(setup, 'draft-table', null);
  const base = summaryToState(summarize(rt, null));
  const draft = createDraft(base);
  const baseShape = canon(draftState(draft));

  let res = draftApply(draft, { type: 'piece_spawned', actor: 'ivan', payload: { fromSupply: 'deck', to: { component: 'board', cell: 0 } }, key: 'd-1', at: 5000 });
  assert(res.ok, 'draft: a spawn folds into the draft');
  const afterOne = canon(draftState(draft));
  assert(afterOne !== baseShape && draftState(draft).pieces[res.action.payload.pieceId].label === 'Gamma',
    'draft: the spawned card is in the draft state (dealt off the stack)');
  const spawnedId = res.action.payload.pieceId;
  res = draftApply(draft, { type: 'piece_moved', actor: 'ivan', payload: { pieceId: spawnedId, to: { component: 'board', cell: 8 } }, key: 'd-2', at: 5001 });
  assert(res.ok && draftState(draft).pieces[spawnedId].location.cell === 8, 'draft: the move folds in');

  assert(draftUndo(draft) === true && canon(draftState(draft)) === afterOne,
    'draft: undo returns the state to exactly the pre-move fold');
  assert(draftUndo(draft) === true && canon(draftState(draft)) === baseShape,
    'draft: a second undo returns to the base state');
  assert(draftUndo(draft) === false, 'draft: undo on an empty draft is a no-op');
  assert(draftRedo(draft) === true && canon(draftState(draft)) === afterOne,
    'draft: redo reapplies the undone spawn');
  res = draftApply(draft, { type: 'counter_changed', actor: 'ivan', payload: { counterId: 'score', delta: 2 }, key: 'd-3', at: 5002 });
  assert(res.ok && draftRedo(draft) === false && draft.redoStack.length === 0,
    'draft: a fresh action clears the redo stack');

  // Submission carries the WIRE payloads: the spawn arrives without the
  // locally resolved piece id (the server resolves its own when the
  // batch folds onto the then-current public state).
  const submission = draftSubmission(draft, 'ivan');
  assert(submission.actions.length === 2 && submission.actions[0].type === 'piece_spawned' &&
    !('pieceId' in submission.actions[0].payload) && submission.actions[0].key === 'd-1',
    'draft: the submission sends wire payloads with their draft keys, in order');

  // Persistence: serialize → restore → the fold is identical.
  const restored = restoreDraft(serializeDraft(draft));
  assert(restored && canon(draftState(restored)) === canon(draftState(draft)),
    'draft: a localStorage round-trip restores the draft and its fold');
  assert(restored.redoStack.length === 0, 'draft: the redo stack is session-only (not persisted)');
  assert(restoreDraft('{not json') === null && restoreDraft(null) === null,
    'draft: corrupt saved data restores as no draft');
}

// --- foldOwnPendingTurns: my submitted turn as though approved -------------
// Tyler (16 Dec 2026): no ghosting for moves submitted by self — the
// board folds the viewer's own SUBMITTED pending turns over the public
// state and shows the final state. The pins: only the viewer's own
// submitted (closed) entries fold; the fold is approveTurn's fold
// (recorded spawn ids honoured, a taken id remapped); a broken entry
// is skipped without blocking the others; the input is never mutated.
{
  const rt = createRuntime(setup, 'pending-fold-table', null);
  const base = summarize(rt, null);
  const baseShape = shapeOf(base);
  const rec = (type, payload) => ({ type, actor: 'alice', payload, key: null, at: 6000 });
  const entries = [
    {
      id: 'pending-1', actor: 'alice', status: 'pending', open: false,
      actions: [
        rec('piece_spawned', { fromSupply: 'tokens', to: { component: 'board', cell: 4 }, pieceId: 'p1' }),
        rec('piece_moved', { pieceId: 'p1', to: { component: 'board', cell: 5 } }),
        rec('counter_changed', { counterId: 'score', delta: 2 }),
      ],
    },
    // Someone else's submitted turn: never folds for alice.
    {
      id: 'pending-2', actor: 'bob', status: 'pending', open: false,
      actions: [rec('piece_spawned', { fromSupply: 'tokens', to: { component: 'board', cell: 0 }, pieceId: 'p9' })],
    },
    // Alice's still-open (collecting) entry: keeps the ghost overlay.
    {
      id: 'pending-3', actor: 'alice', status: 'pending', open: true,
      actions: [rec('piece_spawned', { fromSupply: 'tokens', to: { component: 'board', cell: 1 }, pieceId: 'p8' })],
    },
    // Alice's rejected entry: never lands, never folds.
    {
      id: 'pending-4', actor: 'alice', status: 'rejected', open: false,
      actions: [rec('piece_spawned', { fromSupply: 'tokens', to: { component: 'board', cell: 2 }, pieceId: 'p7' })],
    },
    // Alice's broken entry (the table moved under it): skipped whole.
    {
      id: 'pending-5', actor: 'alice', status: 'pending', open: false,
      actions: [rec('piece_moved', { pieceId: 'nope', to: { component: 'board', cell: 3 } })],
    },
    // A later good entry still folds — the broken one blocks nothing.
    {
      id: 'pending-6', actor: 'alice', status: 'pending', open: false,
      actions: [rec('piece_spawned', { fromSupply: 'deck', to: { component: 'board', cell: 6 }, pieceId: 'p2' })],
    },
    // A spawn whose recorded id is already taken in the fold (p1, by
    // pending-1): remapped to a fresh id, like approveTurn does.
    {
      id: 'pending-7', actor: 'alice', status: 'pending', open: false,
      actions: [rec('piece_spawned', { fromSupply: 'tokens', to: { component: 'board', cell: 7 }, pieceId: 'p1' })],
    },
  ];
  const { summary: folded, foldedIds } = foldOwnPendingTurns(base, entries, 'alice');
  assert([...foldedIds].sort().join(',') === 'pending-1,pending-6,pending-7',
    'pending fold: exactly alice\'s clean submitted entries fold (bob\'s, the open one, the rejected one and the broken one do not)');
  assert(folded.pieces.p1 && folded.pieces.p1.location.cell === 5,
    'pending fold: the spawned-then-moved piece sits at its post-turn cell');
  assert(folded.pieces.p2 && folded.pieces.p2.label === 'Gamma' && folded.pieces.p2.location.cell === 6,
    'pending fold: the stack draw deals the top prototype (Gamma) under its recorded id');
  const remapped = Object.values(folded.pieces).find((p) => p.location.cell === 7);
  assert(remapped && remapped.id !== 'p1' && folded.pieces.p1.location.cell === 5,
    'pending fold: a taken spawn id is remapped — the original piece keeps its home');
  assert(Object.keys(folded.pieces).length === 3,
    'pending fold: exactly the folded entries\' pieces are on the board');
  assert(folded.components.find((c) => c.id === 'score').value === 2,
    'pending fold: the counter change applies too (the whole turn, not just pieces)');
  assert(folded.components.find((c) => c.id === 'tokens').remaining === 1 &&
    folded.components.find((c) => c.id === 'deck').remaining === 2,
    'pending fold: supply stock counts down on both supplies');
  assert(shapeOf(base) === baseShape && Object.keys(base.pieces).length === 0,
    'pending fold: the public summary it folded over is not mutated');

  const none = foldOwnPendingTurns(base, entries, 'carol');
  assert(none.summary === base && none.foldedIds.size === 0,
    'pending fold: a viewer with no submitted turn of their own gets the public summary untouched');
  const anon = foldOwnPendingTurns(base, entries, null);
  assert(anon.summary === base && anon.foldedIds.size === 0,
    'pending fold: no viewer, no fold');
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures} assertion(s) failed)`);
process.exitCode = failures === 0 ? 0 : 1;
