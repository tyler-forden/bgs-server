// Unit checks for the GM INITIATIVE BATCH (shared/engine.js gmBatch) —
// Tyler's build, 18 Dec 2026: gmRule batches the bookkeeping of a
// RULING, but a GM acting on its own initiative (opening a phase,
// dealing a round) had only one `act` per action, so deals landed one
// piece every few seconds. gmBatch is the initiative sibling: ONE
// write applying a whole list of movements atomically, stale-guarded
// by baseEventCount, idempotent per key, GM-only. The ledger entry it
// produces must read exactly as the step-by-step acts did.
// Run: node test/gmbatch.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRuntime,
  appendAction,
  endTurn,
  gmBatch,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const ttt = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'tic-tac-toe.json'), 'utf8'));

// A GM-run tic-tac-toe table with both seats claimed and the GM's
// setup turn closed — the state a GM is in when it opens a round.
function gmTable(id) {
  const rt = createRuntime(ttt, id, { gm: true, gmUsername: 'gina', brief: 'ttt' });
  appendAction(rt, { type: 'seat_claimed', actor: 'henry', payload: { seat: 'X', username: 'henry' } });
  appendAction(rt, { type: 'seat_claimed', actor: 'ivan', payload: { seat: 'O', username: 'ivan' } });
  endTurn(rt, { actor: 'henry' });
  return rt;
}

const spawnX = (cell) => ({
  type: 'piece_spawned',
  payload: { fromSupply: 'x-supply', to: { component: 'board', cell } },
});

// --- The happy path: a whole deal in one write -------------------------
{
  const rt = gmTable('batch-happy');
  const base = rt.state.eventCount;
  const entriesBefore = rt.entries.length;
  const res = gmBatch(rt, {
    actor: 'gina',
    baseEventCount: base,
    actions: [
      spawnX(0),
      spawnX(1),
      { type: 'marker_set', payload: { key: 'awaiting', value: ['henry', 'ivan'] } },
    ],
    say: 'Round 1 — deal done',
    idempotencyKey: 'batch-happy-1',
    at: 1700000000000,
  });
  assert(res.ok, 'the batch applies');
  assert(res.actionCount === 4, 'the count covers the 3 movements + the closing say');
  assert(rt.state.eventCount === base + 4, 'eventCount advanced by exactly the batch size');
  assert(rt.entries.length === entriesBefore + 1, 'the whole batch is ONE new ledger entry');
  const entry = rt.entries[rt.entries.length - 1];
  assert(entry.open === false, 'the batch entry is closed (the GM turn ended)');
  assert(entry.actions.length === 4, 'the entry carries all 4 actions');
  assert(
    entry.actions.every((a) => a.at === 1700000000000),
    'every action in the entry carries the one fold instant — no seconds-apart trickle'
  );
  assert(
    entry.actions[3].type === 'annotation' && entry.actions[3].payload.text === 'Round 1 — deal done',
    'the say lands last, as the closing annotation'
  );
  assert(
    JSON.stringify(rt.state.markers.awaiting) === JSON.stringify(['henry', 'ivan']),
    'the awaiting marker the batch set is live in state'
  );
  const pieces = Object.values(rt.state.pieces);
  assert(pieces.length === 2, 'both spawned pieces are on the table');

  // Idempotent retry: the same key returns the recorded result and
  // applies nothing twice.
  const again = gmBatch(rt, {
    actor: 'gina',
    baseEventCount: base,
    actions: [spawnX(0), spawnX(1), { type: 'marker_set', payload: { key: 'awaiting', value: ['henry', 'ivan'] } }],
    say: 'Round 1 — deal done',
    idempotencyKey: 'batch-happy-1',
    at: 1700000000000,
  });
  assert(again.ok && again.duplicate === true, 'a retried batch reports duplicate');
  assert(rt.state.eventCount === base + 4, 'the retry applied nothing twice');
  assert(Object.values(rt.state.pieces).length === 2, 'still exactly two pieces after the retry');
}

// --- Atomicity: one bad movement rolls the whole batch back ------------
{
  const rt = gmTable('batch-atomic');
  const base = rt.state.eventCount;
  const entriesBefore = rt.entries.length;
  const res = gmBatch(rt, {
    actor: 'gina',
    baseEventCount: base,
    actions: [
      spawnX(4),
      { type: 'piece_moved', payload: { pieceId: 'no-such-piece', to: { component: 'board', cell: 5 } } },
    ],
    idempotencyKey: 'batch-atomic-1',
  });
  assert(!res.ok, 'a batch with a failing movement is refused');
  assert(/movement 2/.test(res.error), 'the error names the failing movement');
  assert(rt.state.eventCount === base, 'eventCount is untouched after the rollback');
  assert(rt.entries.length === entriesBefore, 'no entry was left behind by the failed batch');
  assert(Object.values(rt.state.pieces).length === 0, 'the good first movement did NOT land — all or nothing');
}

// --- Guards --------------------------------------------------------------
{
  const rt = gmTable('batch-guards');
  const base = rt.state.eventCount;

  const stale = gmBatch(rt, { actor: 'gina', baseEventCount: base + 1, actions: [spawnX(0)] });
  assert(!stale.ok && /moved on/.test(stale.error), 'a stale baseEventCount is refused');

  const noBase = gmBatch(rt, { actor: 'gina', actions: [spawnX(0)] });
  assert(!noBase.ok, 'a batch without baseEventCount is refused');

  const wrongGm = gmBatch(rt, { actor: 'henry', baseEventCount: base, actions: [spawnX(0)] });
  assert(!wrongGm.ok && /only the GM/.test(wrongGm.error), 'a non-GM actor is refused');

  const empty = gmBatch(rt, { actor: 'gina', baseEventCount: base, actions: [] });
  assert(!empty.ok, 'an empty actions list is refused');

  const roll = gmBatch(rt, {
    actor: 'gina', baseEventCount: base,
    actions: [{ type: 'dice_rolled', payload: { zone: 'board', rolls: [] } }],
  });
  assert(!roll.ok && /roll operation/.test(roll.error), 'a batch cannot carry a roll');

  const chat = gmBatch(rt, {
    actor: 'gina', baseEventCount: base,
    actions: [{ type: 'chat_posted', payload: { text: 'hi' } }],
  });
  assert(!chat.ok && /chat operation/.test(chat.error), 'a batch cannot carry a chat message');

  const bogus = gmBatch(rt, {
    actor: 'gina', baseEventCount: base,
    actions: [{ type: 'nonsense_type', payload: {} }],
  });
  assert(!bogus.ok && /unknown event type/.test(bogus.error), 'an unknown movement type is refused');

  assert(rt.state.eventCount === base, 'no guard refusal changed the table');

  const plain = createRuntime(ttt, 'batch-nogm', {});
  const notGm = gmBatch(plain, { actor: 'gina', baseEventCount: plain.state.eventCount, actions: [spawnX(0)] });
  assert(!notGm.ok && /not GM-run/.test(notGm.error), 'a non-GM table refuses batches');
}

// --- Shape parity: batch vs the same acts one by one ---------------------
{
  const shape = (rt) =>
    rt.entries.map((e) => e.actions.map((a) => a.type).join(',')).join(' | ');

  const a = gmTable('batch-shape-a');
  gmBatch(a, {
    actor: 'gina',
    baseEventCount: a.state.eventCount,
    actions: [spawnX(0), spawnX(1), { type: 'marker_set', payload: { key: 'awaiting', value: ['henry'] } }],
    say: 'go',
    at: 1700000000000,
  });

  const b = gmTable('batch-shape-b');
  appendAction(b, { ...spawnX(0), actor: 'gina', at: 1700000000000 });
  appendAction(b, { ...spawnX(1), actor: 'gina', at: 1700000000000 });
  appendAction(b, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: ['henry'] }, at: 1700000000000 });
  appendAction(b, { type: 'annotation', actor: 'gina', payload: { text: 'go' }, at: 1700000000000 });
  endTurn(b, { actor: 'gina', at: 1700000000000 });

  assert(shape(a) === shape(b), 'the batch ledger reads exactly as the step-by-step acts did');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASS');
process.exit(failures ? 1 : 0);
