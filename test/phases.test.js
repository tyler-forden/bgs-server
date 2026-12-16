// Unit checks for SIMULTANEOUS PHASES on GM tables (shared/engine.js) —
// Tyler's settled design, 15 Dec 2026: the GM declares an AWAITING SET
// (markers.awaiting, a list of usernames) and every player in the set
// submits in any order, each submission crossing them off; when the
// set empties the phase LOCKS (no player submissions or rolls) until
// the GM rules the whole phase in ONE multi-verdict gm-rule plan.
// While no set is declared, GM tables behave exactly as before (the
// no-phase regression lives in the whole existing suite staying
// green; a spot check is included at the end).
// Run: node test/phases.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRuntime,
  appendAction,
  submitTurnBatch,
  endTurn,
  sealRoll,
  gmContext,
  gmRule,
  summarize,
  stampFromSummary,
  awaitingStatus,
  undoLastEntry,
  isDiePiece,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}
const must = (res, what) => {
  if (!res || !res.ok) throw new Error(`${what} failed: ${res && res.error}`);
  return res;
};

const here = path.dirname(fileURLToPath(import.meta.url));
const ttt = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'tic-tac-toe.json'), 'utf8'));
const yahtzee = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'yahtzee.json'), 'utf8'));

// A GM-run tic-tac-toe table with both seats claimed and NO turn
// marker set — the phase, not current_turn, governs who may submit.
function phaseTable(id, awaiting = ['henry', 'ivan']) {
  const rt = createRuntime(ttt, id, { gm: true, gmUsername: 'gina', brief: 'ttt phases' });
  must(appendAction(rt, { type: 'seat_claimed', actor: 'henry', payload: { seat: 'X', username: 'henry' } }), 'seat henry');
  must(appendAction(rt, { type: 'seat_claimed', actor: 'ivan', payload: { seat: 'O', username: 'ivan' } }), 'seat ivan');
  must(appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: awaiting } }), 'declare phase');
  must(endTurn(rt, { actor: 'gina' }), 'GM opens');
  return rt;
}
const submitX = (rt, actor, cell, key) =>
  submitTurnBatch(rt, {
    actor,
    actions: [{ type: 'piece_spawned', payload: { fromSupply: actor === 'henry' ? 'x-supply' : 'o-supply', to: { component: 'board', cell } } }],
    idempotencyKey: key,
  });
const boardPieces = (rt) =>
  Object.values(rt.state.pieces).filter((p) => p.location && p.location.component === 'board');

// --- Declaring the set: validation and visibility ------------------------------
{
  const rt = phaseTable('t-phase-declare');
  const st = awaitingStatus(rt);
  assert(st && st.declared.join() === 'henry,ivan' && st.remaining.join() === 'henry,ivan' && st.locked === false,
    'the declared set reads back: both players still to act, not locked');
  const sum = summarize(rt, 'henry');
  assert(sum.awaiting && sum.awaiting.remaining.join() === 'henry,ivan',
    'the summary carries the awaiting shape');
  const stamp = stampFromSummary(sum, rt.pendingVersion);
  assert(Array.isArray(stamp.awaiting) && stamp.awaiting.join() === 'henry,ivan',
    'the stamp carries the still-to-act list (public metadata)');
  assert(sum.markers.awaiting.join() === 'henry,ivan', 'the raw marker is the list, in state');

  const bad1 = appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: 'henry' } });
  assert(!bad1.ok && /list of usernames/.test(bad1.error), 'a non-list awaiting value is refused');
  const bad2 = appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: ['henry', 'henry'] } });
  assert(!bad2.ok && /twice/.test(bad2.error), 'a duplicated name in the set is refused');
  const bad3 = appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: [] } });
  assert(!bad3.ok && /empty list/.test(bad3.error), 'an empty list is refused — clearing takes null');
  const cleared = appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: null } });
  assert(cleared.ok && awaitingStatus(rt) === null && summarize(rt, 'gina').awaiting === null,
    'null clears the phase entirely');
  const stamp2 = stampFromSummary(summarize(rt, 'gina'), rt.pendingVersion);
  assert(stamp2.awaiting === null, 'a cleared phase stamps as null');
}

// --- Any-order submissions cross players off ------------------------------------
{
  const rt = phaseTable('t-phase-order');
  const ivanFirst = submitX(rt, 'ivan', 0, 'ord-ivan');
  assert(ivanFirst.ok, 'ivan submits FIRST, out of marker order — accepted (no current_turn is set at all)');
  let st = awaitingStatus(rt);
  assert(st.remaining.join() === 'henry' && st.submitted.join() === 'ivan' && !st.locked,
    'ivan is crossed off; henry still awaited');
  assert(summarize(rt, 'henry').pendingCount === 1, 'one pending turn while the phase collects');

  const henrySecond = submitX(rt, 'henry', 4, 'ord-henry');
  assert(henrySecond.ok, 'henry submits second — accepted although ivan\'s turn still awaits a ruling');
  st = awaitingStatus(rt);
  assert(st.locked === true && st.remaining.length === 0 && st.submitted.length === 2,
    'the set emptied: the phase is complete and locked');
  const stamp = stampFromSummary(summarize(rt, 'gina'), rt.pendingVersion);
  assert(Array.isArray(stamp.awaiting) && stamp.awaiting.length === 0,
    'a locked phase stamps as an empty list (declared, nothing remaining)');

  // The GM can still end their own (empty) turn mid-collection/lock —
  // a fellow member's waiting turn never blocks the GM.
  const gmEnd = endTurn(rt, { actor: 'gina' });
  assert(gmEnd.ok, 'the GM ending a turn is never blocked by phase submissions');
}

// --- Refusals: non-member, double submission, the lock ---------------------------
{
  const rt = phaseTable('t-phase-refuse', ['henry']);
  const outsider = submitX(rt, 'ivan', 0, 'ref-ivan');
  assert(!outsider.ok && /not in it — the GM is waiting on henry/.test(outsider.error),
    'a seated player outside the set is refused, naming who is awaited');
  const henry = submitX(rt, 'henry', 4, 'ref-henry');
  assert(henry.ok, 'the one awaited player submits');
  const again = submitX(rt, 'henry', 1, 'ref-henry-2');
  assert(!again.ok && /already submitted this phase/.test(again.error),
    'a second submission from the same player is refused');
  const lateOutsider = submitX(rt, 'ivan', 0, 'ref-ivan-2');
  assert(!lateOutsider.ok && /not in it/.test(lateOutsider.error) && awaitingStatus(rt).locked === true,
    'once the set empties the phase is locked — and a non-member is still refused');
}

// --- The lock refuses rolls too (Yahtzee fixture) --------------------------------
{
  const rt = createRuntime(yahtzee, 't-phase-lock', { gm: true, gmUsername: 'Muse', brief: yahtzee.brief });
  must(appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' } }), 'seat Tyler');
  must(appendAction(rt, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' } }), 'seat Matt');
  must(appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'awaiting', value: ['Tyler', 'Matt'] } }), 'declare phase');
  must(endTurn(rt, { actor: 'Muse' }), 'GM opens');
  const cupIds = () => Object.values(rt.state.pieces)
    .filter((p) => p.location && p.location.component === 'cup' && isDiePiece(p)).map((d) => d.id);

  const early = sealRoll(rt, { actor: 'Tyler', zone: 'cup', pieceIds: cupIds(), idempotencyKey: 'lock-seal-early' });
  assert(early.ok && early.sealed === true, 'a roll still seals while the phase is collecting');

  const score = (actor, seat, row, key) => submitTurnBatch(rt, {
    actor,
    actions: [{ type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row, seat, text: '5' } }],
    idempotencyKey: key,
  });
  assert(score('Matt', 'P2', 'twos', 'lock-matt').ok, 'Matt submits his phase turn (out of turn order)');
  assert(score('Tyler', 'P1', 'ones', 'lock-tyler').ok, 'Tyler submits — the phase completes');
  assert(awaitingStatus(rt).locked === true, 'the phase is locked');

  const roll = sealRoll(rt, { actor: 'Tyler', zone: 'cup', pieceIds: cupIds(), idempotencyKey: 'lock-seal-late' });
  assert(!roll.ok && /phase is complete/.test(roll.error), 'a roll is refused while the phase is locked');
  const retry = sealRoll(rt, { actor: 'Tyler', zone: 'cup', pieceIds: cupIds(), idempotencyKey: 'lock-seal-early' });
  assert(retry.ok && retry.duplicate === true, '…but a retry of the pre-lock roll still resolves to its record');
}

// --- gm-context: all pending turns + the phase shape ------------------------------
{
  const rt = phaseTable('t-phase-ctx');
  const ivan = must(submitX(rt, 'ivan', 0, 'ctx-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'ctx-henry'), 'henry submits');
  const ctx = gmContext(rt, 'gina');
  assert(ctx.pendingTurns.length === 2, 'the GM context carries BOTH pending turns');
  assert(ctx.pendingTurn && ctx.pendingTurn.id === ctx.pendingTurns[0].id,
    'pendingTurn stays the earliest submitted turn (the single-turn field is unchanged)');
  assert(ctx.pendingTurns.map((p) => p.id).join() === [ivan.pendingId, henry.pendingId].join(),
    'pendingTurns are in submission order');
  assert(ctx.awaiting && ctx.awaiting.locked === true && ctx.awaiting.declared.length === 2,
    'the context carries the phase shape');
  const henryCtx = gmContext(rt, 'henry');
  assert(henryCtx.pendingTurns.length === 1 && henryCtx.pendingTurns[0].actor === 'henry',
    'a player\'s context shows only their own phase turn — the other bid stays sealed');
}

// --- The multi-verdict plan: approve both -----------------------------------------
{
  const rt = phaseTable('t-phase-rule-both');
  const ivan = must(submitX(rt, 'ivan', 0, 'both-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'both-henry'), 'henry submits');
  const ctx = gmContext(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina',
    baseEventCount: ctx.baseEventCount,
    verdicts: [
      { pendingId: ivan.pendingId, verdict: 'approve' },
      { pendingId: henry.pendingId, verdict: 'approve' },
    ],
    actions: [
      { type: 'marker_set', payload: { key: 'awaiting', value: null } },
      { type: 'marker_set', payload: { key: 'current_turn', value: 'henry' } },
    ],
    say: 'GM: Both bids are in and stand — play opens, henry to lead.',
    idempotencyKey: 'both-plan',
  });
  assert(plan.ok, 'one plan rules the whole phase');
  assert(plan.verdict === 'multi' && Array.isArray(plan.verdicts) && plan.verdicts.length === 2 &&
    plan.verdicts.every((v) => v.verdict === 'approve' && v.approvedEntrySeq != null),
    'the result carries a per-turn verdicts list');
  assert(boardPieces(rt).length === 2, 'both turns landed on the board');
  assert(summarize(rt, 'gina').pendingCount === 0 && awaitingStatus(rt) === null,
    'no pendings remain and the bookkeeping cleared the phase');
  assert(summarize(rt, 'gina').markers.current_turn === 'henry', 'the bookkeeping set the next turn marker');
  const retry = gmRule(rt, {
    actor: 'gina', baseEventCount: 0, verdicts: [{ pendingId: ivan.pendingId, verdict: 'approve' }],
    idempotencyKey: 'both-plan',
  });
  assert(retry.ok && retry.duplicate === true && boardPieces(rt).length === 2,
    'a retried plan returns the original result and never double-applies');
}

// --- The multi-verdict plan: approve one, reject one -------------------------------
{
  const rt = phaseTable('t-phase-rule-split');
  const ivan = must(submitX(rt, 'ivan', 0, 'split-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'split-henry'), 'henry submits');
  const ctx = gmContext(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina',
    baseEventCount: ctx.baseEventCount,
    verdicts: [
      { pendingId: henry.pendingId, verdict: 'approve' },
      { pendingId: ivan.pendingId, verdict: 'reject', reason: 'that bid does not stand — resubmit it plain' },
    ],
    actions: [{ type: 'marker_set', payload: { key: 'awaiting', value: ['ivan'] } }],
    say: 'GM: henry\'s bid stands. ivan — yours is rejected, resubmit it plain.',
  });
  assert(plan.ok, 'a split plan lands');
  assert(boardPieces(rt).length === 1 && boardPieces(rt)[0].location.cell === 4,
    'only the approved turn is on the board (henry\'s X in the centre)');
  const ivanRec = rt.pending.find((p) => p.id === ivan.pendingId);
  assert(ivanRec && ivanRec.status === 'rejected', 'the rejected turn is recorded as rejected');
  assert(plan.verdicts[1].rejectedPendingId === ivan.pendingId, 'the verdicts list names the rejected turn');
  const st = awaitingStatus(rt);
  assert(st && st.remaining.join() === 'ivan' && !st.locked,
    'the bookkeeping reopened the phase for ivan alone — the flow continues');
}

// --- The multi-verdict plan: all-reject default say ---------------------------------
{
  const rt = phaseTable('t-phase-rule-rejectall');
  const ivan = must(submitX(rt, 'ivan', 0, 'ra-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'ra-henry'), 'henry submits');
  const ctx = gmContext(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina',
    baseEventCount: ctx.baseEventCount,
    verdicts: [
      { pendingId: henry.pendingId, verdict: 'reject', reason: 'the centre was already claimed in spirit' },
      { pendingId: ivan.pendingId, verdict: 'reject', reason: 'bids are off the table this deal' },
    ],
  });
  assert(plan.ok, 'an all-reject phase plan needs no explicit say');
  const notes = rt.entries.flatMap((e) => e.actions).filter((a) => a.type === 'annotation').map((a) => a.payload.text);
  const last = notes[notes.length - 1] || '';
  assert(last.startsWith('GM: Rejected — ') && last.includes('henry:') && last.includes('ivan:'),
    'the default say names each player and their reason');
}

// --- Atomicity: a failing bookkeeping movement undoes the whole plan ---------------
{
  const rt = phaseTable('t-phase-atomic');
  const ivan = must(submitX(rt, 'ivan', 0, 'at-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'at-henry'), 'henry submits');
  const before = summarize(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina',
    baseEventCount: before.eventCount ?? rt.state.eventCount,
    verdicts: [
      { pendingId: ivan.pendingId, verdict: 'approve' },
      { pendingId: henry.pendingId, verdict: 'approve' },
    ],
    actions: [{ type: 'piece_moved', payload: { piece: 'no-such-piece', to: { component: 'board', cell: 2 } } }],
    say: 'GM: this plan must never land.',
  });
  assert(!plan.ok && /NOT applied/.test(plan.error), 'the plan fails on its bookkeeping');
  assert(rt.state.eventCount === before.eventCount || rt.state.eventCount === gmContext(rt, 'gina').baseEventCount,
    'the event count is untouched');
  assert(summarize(rt, 'gina').pendingCount === 2 && boardPieces(rt).length === 0,
    'both turns are still pending and nothing reached the board');
  assert(awaitingStatus(rt).locked === true, 'the phase is still locked, exactly as before the plan');
}

// --- Plan shape validation ------------------------------------------------------------
{
  const rt = phaseTable('t-phase-shape');
  const ivan = must(submitX(rt, 'ivan', 0, 'sh-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'sh-henry'), 'henry submits');
  const base = gmContext(rt, 'gina').baseEventCount;
  const both = gmRule(rt, {
    actor: 'gina', baseEventCount: base, pendingId: ivan.pendingId, verdict: 'approve',
    verdicts: [{ pendingId: ivan.pendingId, verdict: 'approve' }], say: 'GM: x',
  });
  assert(!both.ok && /not both/.test(both.error), 'a plan carries one shape or the other, never both');
  const dup = gmRule(rt, {
    actor: 'gina', baseEventCount: base,
    verdicts: [
      { pendingId: ivan.pendingId, verdict: 'approve' },
      { pendingId: ivan.pendingId, verdict: 'approve' },
    ],
    say: 'GM: x',
  });
  assert(!dup.ok && /twice/.test(dup.error), 'the same turn cannot be ruled twice in one plan');
  const noReason = gmRule(rt, {
    actor: 'gina', baseEventCount: base,
    verdicts: [{ pendingId: ivan.pendingId, verdict: 'reject' }],
  });
  assert(!noReason.ok && /needs a "reason"/.test(noReason.error), 'a rejection inside a list still needs its reason');
  const actsNoApprove = gmRule(rt, {
    actor: 'gina', baseEventCount: base,
    verdicts: [{ pendingId: ivan.pendingId, verdict: 'reject', reason: 'no' }],
    actions: [{ type: 'marker_set', payload: { key: 'awaiting', value: null } }],
    say: 'GM: x',
  });
  assert(!actsNoApprove.ok && /only carries bookkeeping movements with an approval/.test(actsNoApprove.error),
    'bookkeeping still requires at least one approval');
  const stale = gmRule(rt, {
    actor: 'gina', baseEventCount: base + 99,
    verdicts: [{ pendingId: ivan.pendingId, verdict: 'approve' }], say: 'GM: x',
  });
  assert(!stale.ok && /moved on/.test(stale.error), 'the stale guard covers phase plans too');
  assert(summarize(rt, 'gina').pendingCount === 2, 'every refused plan left the phase untouched');
}

// --- A single-shape plan still rules one turn of a completed phase ---------------------
{
  const rt = phaseTable('t-phase-single');
  const ivan = must(submitX(rt, 'ivan', 0, 'sg-ivan'), 'ivan submits');
  const henry = must(submitX(rt, 'henry', 4, 'sg-henry'), 'henry submits');
  const ctx = gmContext(rt, 'gina');
  const plan = gmRule(rt, {
    actor: 'gina', pendingId: henry.pendingId, verdict: 'approve',
    baseEventCount: ctx.baseEventCount, say: 'GM: Approved — henry\'s stands.',
  });
  assert(plan.ok && plan.verdict === 'approve' && plan.pendingId === henry.pendingId &&
    Array.isArray(plan.verdicts) && plan.verdicts.length === 1,
    'the original single-turn plan shape works mid-phase, result fields unchanged (plus the verdicts list)');
  assert(summarize(rt, 'gina').pendingCount === 1, 'the other phase turn still waits for its own ruling');
}

// --- Undo takes the declaration back ------------------------------------------------------
{
  const rt = createRuntime(ttt, 't-phase-undo', { gm: true, gmUsername: 'gina', brief: 'ttt' });
  must(appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'awaiting', value: ['henry', 'ivan'] } }), 'declare');
  must(endTurn(rt, { actor: 'gina' }), 'close the declaration entry');
  assert(awaitingStatus(rt) !== null, 'the phase is live');
  const un = undoLastEntry(rt, { actor: 'gina' });
  assert(un.ok && awaitingStatus(rt) === null, 'undoing the declaration entry removes the phase');
}

// --- No-phase regression spot check ---------------------------------------------------------
{
  const rt = createRuntime(ttt, 't-phase-none', { gm: true, gmUsername: 'gina', brief: 'ttt' });
  must(appendAction(rt, { type: 'seat_claimed', actor: 'henry', payload: { seat: 'X', username: 'henry' } }), 'seat henry');
  must(appendAction(rt, { type: 'seat_claimed', actor: 'ivan', payload: { seat: 'O', username: 'ivan' } }), 'seat ivan');
  must(appendAction(rt, { type: 'marker_set', actor: 'gina', payload: { key: 'current_turn', value: 'henry' } }), 'marker');
  must(endTurn(rt, { actor: 'gina' }), 'GM opens');
  assert(summarize(rt, 'gina').awaiting === null, 'no phase is declared');
  assert(submitX(rt, 'henry', 4, 'np-henry').ok, 'henry submits as today');
  const blocked = submitX(rt, 'ivan', 0, 'np-ivan');
  assert(!blocked.ok && /waiting for GM approval/.test(blocked.error),
    'with no phase, a second submission is refused exactly as before');
}

// --- The client status line shows the phase -----------------------------------------
{
  const { statusText } = await import('../web/render.js');
  const base = {
    setupName: 'Ninety-nine',
    ledger: { actionCount: 40, entryCount: 5, openEntry: null },
    markers: {},
    gmMode: true,
    gmUsername: 'Muse',
    pending: [],
  };
  const open = statusText(
    { ...base, awaiting: { declared: ['Tyler', 'Matt'], submitted: ['Tyler'], remaining: ['Matt'], locked: false } },
    'Tyler'
  );
  assert(open.includes('waiting on: Matt'), 'the status line names who is still awaited');
  const locked = statusText(
    { ...base, awaiting: { declared: ['Tyler', 'Matt'], submitted: ['Tyler', 'Matt'], remaining: [], locked: true } },
    'Tyler'
  );
  assert(locked.includes('phase complete — waiting for the GM'), 'the status line shows the locked phase');
  const none = statusText({ ...base, awaiting: null }, 'Tyler');
  assert(!none.includes('waiting on') && !none.includes('phase complete'),
    'with no phase the status line is exactly as before');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nall phases checks passed');
process.exit(failures ? 1 : 0);