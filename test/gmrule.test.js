// Unit checks for the SINGLE-TRIP GM RULING (shared/engine.js
// gmContext + gmRule) — Tyler's design, 15 Dec 2026: a ruling is a
// "GM thinking" annotation, ONE context read, the GM's plan, and ONE
// plan write that applies the verdict + bookkeeping + final say + end
// of the GM turn atomically, stale-guarded by the context's
// eventCount, idempotent per key. The ledger it produces must read
// exactly as the old step-by-step flow's did (same operations, same
// order — proven below by ruling the same turn both ways and
// comparing the ledgers entry for entry).
// Run: node test/gmrule.test.js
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
  sealRoll,
  gmContext,
  gmRule,
  summarize,
  canonicalJson,
  isDiePiece,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const ttt = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'tic-tac-toe.json'), 'utf8'));
const yahtzee = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'yahtzee.json'), 'utf8'));

// A GM-run tic-tac-toe table: both seats claimed, play passed to
// henry, and henry's turn (an X in the centre) submitted and waiting.
function tttTableWithPending(id) {
  const rt = createRuntime(ttt, id, { gm: true, gmUsername: 'gina', brief: ttt.brief || 'ttt' });
  appendAction(rt, { type: 'seat_claimed', actor: 'henry', payload: { seat: 'X', username: 'henry' } });
  appendAction(rt, { type: 'seat_claimed', actor: 'ivan', payload: { seat: 'O', username: 'ivan' } });
  appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'current_turn', value: 'henry' } });
  endTurn(rt, { actor: 'gina' });
  const sub = submitTurnBatch(rt, {
    actor: 'henry',
    actions: [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } }],
    idempotencyKey: `${id}-submit`,
  });
  if (!sub.ok) throw new Error(`fixture submission failed: ${sub.error}`);
  return { rt, pendingId: sub.pendingId };
}

// The comparable shape of a ledger: everything a reader sees, minus
// timestamps and per-action ids/keys (which legitimately differ
// between two runs of the same game).
function ledgerShape(rt) {
  return rt.entries.map((e) => ({
    seq: e.seq,
    actor: e.actor,
    open: e.open,
    admin: !!e.admin,
    approvedFrom: e.approvedFrom || null,
    prevState: e.prevState ? JSON.parse(canonicalJson(e.prevState)) : null,
    actions: e.actions.map((a) => ({
      type: a.type,
      actor: a.actor,
      payload: JSON.parse(canonicalJson(a.payload)),
      text: a.text,
    })),
  }));
}

// --- The context read ---------------------------------------------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-ctx');
  const ctx = gmContext(rt, 'gina');
  assert(ctx.pendingTurn && ctx.pendingTurn.id === pendingId && ctx.pendingTurn.actor === 'henry',
    'the context singles out the submitted turn awaiting a ruling');
  assert(ctx.pendingTurn.actions.length === 1 && ctx.pendingTurn.actions[0].type === 'piece_spawned',
    'the pending turn carries its actions');
  assert(ctx.baseEventCount === rt.state.eventCount, 'the context carries the current eventCount as the plan base');
  assert(ctx.state.brief === rt.config.brief && ctx.state.pendingCount === 1,
    'the context state is the GM summary (brief, pending count)');

  const other = gmContext(rt, 'ivan');
  assert(other.pendingTurn === null, 'the OTHER player\'s context never names the waiting turn');
  const own = gmContext(rt, 'henry');
  assert(own.pendingTurn && own.pendingTurn.id === pendingId, 'the submitter\'s own context shows their waiting turn');
  const anon = gmContext(rt, null);
  assert(anon.pendingTurn === null, 'an anonymous context shows no pending turn');
}

// --- Approve via plan == approve via the old step-by-step flow -----------------
{
  const a = tttTableWithPending('t-gmrule-same');
  appendAction(a.rt, { type: 'annotation', actor: 'gina', payload: { text: 'GM thinking — looking at henry\'s move…' } });
  const ap = approveTurn(a.rt, { actor: 'gina', pendingId: a.pendingId });
  assert(ap.ok, 'manual flow: approval lands');
  appendAction(a.rt, { type: 'marker_set', actor: 'gina', payload: { key: 'current_turn', value: 'ivan' } });
  appendAction(a.rt, { type: 'annotation', actor: 'gina', payload: { text: 'GM: Approved — centre X, legal.' } });
  endTurn(a.rt, { actor: 'gina' });

  const b = tttTableWithPending('t-gmrule-same');
  appendAction(b.rt, { type: 'annotation', actor: 'gina', payload: { text: 'GM thinking — looking at henry\'s move…' } });
  const ctx = gmContext(b.rt, 'gina');
  const plan = gmRule(b.rt, {
    actor: 'gina',
    pendingId: b.pendingId,
    baseEventCount: ctx.baseEventCount,
    verdict: 'approve',
    actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'ivan' } }],
    say: 'GM: Approved — centre X, legal.',
    idempotencyKey: 'plan-1',
  });
  assert(plan.ok && plan.approvedEntrySeq != null, 'plan flow: the ruling applies in one write');
  assert(plan.state.markers.current_turn === 'ivan', 'the plan response state shows play passed');
  assert(
    canonicalJson(ledgerShape(a.rt)) === canonicalJson(ledgerShape(b.rt)),
    'the plan\'s ledger is entry-for-entry the manual ruling\'s ledger'
  );
  assert(canonicalJson(a.rt.state) === canonicalJson(b.rt.state), 'the plan\'s final state equals the manual ruling\'s');
  assert(b.rt.pending.length === 0 && !b.rt.openEntry, 'no pending turn remains and no entry is left open');
}

// --- Reject via plan ------------------------------------------------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-reject');
  appendAction(rt, { type: 'annotation', actor: 'gina', payload: { text: 'GM thinking — looking at henry\'s move…' } });
  const ctx = gmContext(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina',
    pendingId,
    baseEventCount: ctx.baseEventCount,
    verdict: 'reject',
    reason: 'the centre was already taken in spirit — pick another cell',
    idempotencyKey: 'plan-reject',
  });
  assert(plan.ok && plan.rejectedPendingId === pendingId, 'the rejection applies');
  const rejected = rt.pending.find((p) => p.id === pendingId);
  assert(rejected && rejected.status === 'rejected' && /already taken/.test(rejected.rejection.text),
    'the pending entry is marked rejected with the reason recorded in it');
  const last = rt.entries[rt.entries.length - 1];
  assert(!last.open && last.actor === 'gina' &&
    last.actions.some((x) => x.type === 'annotation' && x.text === 'GM: Rejected — the centre was already taken in spirit — pick another cell'),
    'the final say stands as the default "GM: Rejected — <reason>" in the GM\'s closed entry');
  assert(Object.keys(rt.state.pieces).length === 0, 'a rejected turn lands nothing on the board');
}

// --- Hold via plan ---------------------------------------------------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-hold');
  const before = rt.state.eventCount;
  const ctx = gmContext(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina',
    pendingId,
    baseEventCount: ctx.baseEventCount,
    verdict: 'hold',
    say: 'GM: Quick check — did you mean the centre, or the corner?',
    idempotencyKey: 'plan-hold',
  });
  assert(plan.ok, 'the hold applies');
  const pending = rt.pending.find((p) => p.id === pendingId);
  assert(pending && pending.status === 'pending' && !pending.open, 'the held turn is still pending, untouched');
  assert(rt.state.eventCount === before + 1, 'a hold changes nothing but the one annotation');
  const last = rt.entries[rt.entries.length - 1];
  assert(!last.open && last.actions.some((x) => x.text === 'GM: Quick check — did you mean the centre, or the corner?'),
    'the hold note stands in the GM\'s closed entry');
  // …and the held turn can still be ruled afterwards, from a fresh context.
  const ctx2 = gmContext(rt, 'gina');
  const plan2 = gmRule(rt, {
    actor: 'gina', pendingId, baseEventCount: ctx2.baseEventCount,
    verdict: 'approve', say: 'GM: Approved — centre X confirmed.',
    idempotencyKey: 'plan-hold-approve',
  });
  assert(plan2.ok && Object.keys(rt.state.pieces).length === 1, 'the held turn approves normally afterwards');
}

// --- A stale plan is refused untouched -------------------------------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-stale');
  const ctx = gmContext(rt, 'gina');
  // The table moves after the context was read (here: the GM annotates).
  appendAction(rt, { type: 'annotation', actor: 'gina', payload: { text: 'GM thinking — looking at henry\'s move…' } });
  const stateBefore = canonicalJson(rt.state);
  const plan = gmRule(rt, {
    actor: 'gina', pendingId, baseEventCount: ctx.baseEventCount,
    verdict: 'approve', say: 'GM: Approved.',
    idempotencyKey: 'plan-stale',
  });
  assert(!plan.ok && /moved on since the context/.test(plan.error), 'a plan based on a stale context is refused');
  assert(canonicalJson(rt.state) === stateBefore, 'the stale refusal changed nothing');
  assert(rt.pending.find((p) => p.id === pendingId).status === 'pending', 'the turn still waits after the stale refusal');
}

// --- A plan with one bad bookkeeping action applies NOTHING ----------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-atomic');
  appendAction(rt, { type: 'annotation', actor: 'gina', payload: { text: 'GM thinking — looking at henry\'s move…' } });
  const ctx = gmContext(rt, 'gina');
  const stateBefore = canonicalJson(rt.state);
  const entriesBefore = canonicalJson(ledgerShape(rt));
  const plan = gmRule(rt, {
    actor: 'gina',
    pendingId,
    baseEventCount: ctx.baseEventCount,
    verdict: 'approve',
    actions: [
      { type: 'marker_set', payload: { key: 'current_turn', value: 'ivan' } },
      { type: 'piece_moved', payload: { pieceId: 'no-such-piece', to: { component: 'board', cell: 0 } } },
    ],
    say: 'GM: Approved.',
    idempotencyKey: 'plan-atomic',
  });
  assert(!plan.ok && /NOT applied/.test(plan.error), 'a plan whose second bookkeeping movement fails is refused');
  assert(canonicalJson(rt.state) === stateBefore, 'atomicity: the state is exactly as before the plan');
  assert(canonicalJson(ledgerShape(rt)) === entriesBefore, 'atomicity: the ledger is exactly as before the plan');
  const pending = rt.pending.find((p) => p.id === pendingId);
  assert(pending && pending.status === 'pending', 'atomicity: the turn is still pending, not half-approved');
  assert(rt.openEntry && rt.openEntry.actor === 'gina', 'atomicity: the GM\'s thinking entry is still the open one');
}

// --- Idempotent retry --------------------------------------------------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-idem');
  const ctx = gmContext(rt, 'gina');
  const body = {
    actor: 'gina', pendingId, baseEventCount: ctx.baseEventCount,
    verdict: 'approve', say: 'GM: Approved — centre X.', idempotencyKey: 'plan-idem',
  };
  const first = gmRule(rt, body);
  const entriesAfter = rt.entries.length;
  const eventsAfter = rt.state.eventCount;
  const second = gmRule(rt, body);
  assert(first.ok && second.ok && second.duplicate === true, 'a retried plan returns the original result');
  assert(rt.entries.length === entriesAfter && rt.state.eventCount === eventsAfter,
    'the retry applied nothing twice');
  assert(second.approvedEntrySeq === first.approvedEntrySeq, 'the retry names the same approved entry');
}

// --- Shape validation ----------------------------------------------------------------
{
  const { rt, pendingId } = tttTableWithPending('t-gmrule-shape');
  const ctx = gmContext(rt, 'gina');
  const base = { actor: 'gina', pendingId, baseEventCount: ctx.baseEventCount };
  assert(!gmRule(rt, { ...base, verdict: 'reject' }).ok, 'a rejection without a reason is refused');
  assert(!gmRule(rt, { ...base, verdict: 'hold' }).ok, 'a hold without a say is refused');
  assert(!gmRule(rt, { ...base, verdict: 'approve' }).ok, 'an approval without a say is refused');
  assert(!gmRule(rt, { ...base, verdict: 'reject', reason: 'x', actions: [{ type: 'marker_set', payload: { key: 'k', value: 'v' } }] }).ok,
    'bookkeeping movements on a rejection are refused');
  assert(!gmRule(rt, { actor: 'henry', pendingId, baseEventCount: ctx.baseEventCount, verdict: 'approve', say: 's' }).ok,
    'a non-GM cannot rule');
  assert(!gmRule(rt, { ...base, verdict: 'approve', say: 's', pendingId: 'pending-999' }).ok,
    'an unknown pending id is refused');
  const openRt = createRuntime(ttt, 't-gmrule-open', null);
  assert(!gmRule(openRt, { actor: 'gina', pendingId: 'pending-1', baseEventCount: 0, verdict: 'approve', say: 's' }).ok,
    'an open table refuses ruling plans');
}

// --- Yahtzee: the dice reset is verified from the plan RESPONSE ----------------------
{
  const rt = createRuntime(yahtzee, 't-gmrule-yahtzee', { gm: true, gmUsername: 'Muse', brief: yahtzee.brief });
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' } });
  appendAction(rt, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' } });
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' } });
  endTurn(rt, { actor: 'Muse' });
  const cupIds = Object.values(rt.state.pieces)
    .filter((p) => p.location && p.location.component === 'cup' && isDiePiece(p))
    .map((p) => p.id);
  assert(cupIds.length === 5, 'fixture: five dice start in the cup');
  const seal = sealRoll(rt, { actor: 'Tyler', zone: 'cup', pieceIds: cupIds, idempotencyKey: 'yz-seal' });
  assert(seal.ok, 'fixture: the cup roll seals');
  const rowId = rt.state.components.scorecard.rows[0].id;
  const sub = submitTurnBatch(rt, {
    actor: 'Tyler',
    actions: [
      { type: 'dice_rolled', payload: { rollRef: seal.rollId } },
      { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row: rowId, seat: 'P1', text: '3' } },
    ],
    idempotencyKey: 'yz-submit',
  });
  assert(sub.ok, 'fixture: the turn (sealed roll + score) submits');

  appendAction(rt, { type: 'annotation', actor: 'Muse', payload: { text: 'GM thinking — looking at Tyler\'s move…' } });
  const ctx = gmContext(rt, 'Muse');
  assert(ctx.pendingTurn && ctx.pendingTurn.id === sub.pendingId, 'the Yahtzee context carries the submitted turn');
  // The plan's bookkeeping: every die back into the cup (they land in
  // the tray when the approved roll dumps), then pass play.
  const reset = cupIds.map((pieceId) => ({
    type: 'piece_moved', payload: { pieceId, to: { component: 'cup' } },
  }));
  const plan = gmRule(rt, {
    actor: 'Muse',
    pendingId: sub.pendingId,
    baseEventCount: ctx.baseEventCount,
    verdict: 'approve',
    actions: [...reset, { type: 'marker_set', payload: { key: 'current_turn', value: 'Matt' } }],
    say: 'GM: Approved — first roll scored; dice reset to the cup.',
    idempotencyKey: 'yz-plan',
  });
  assert(plan.ok, 'the Yahtzee ruling plan applies');
  const inCup = Object.values(plan.state.pieces)
    .filter((p) => p.location && p.location.component === 'cup' && isDiePiece(p));
  assert(inCup.length === 5, 'the plan RESPONSE state verifies all five dice back in the cup — no re-read needed');
  const stray = Object.values(plan.state.pieces)
    .filter((p) => isDiePiece(p) && p.location && p.location.component !== 'cup');
  assert(stray.length === 0, 'no die is stranded in the tray or held zone');
  assert(plan.state.markers.current_turn === 'Matt', 'play passed in the same plan');
  const score = summarize(rt, 'Muse').components.find((c) => c.id === 'scorecard');
  assert(score && score.cells && score.cells[rowId] && score.cells[rowId].P1 === '3',
    'the scored cell landed with the approval');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL PASS');
process.exit(failures ? 1 : 0);
