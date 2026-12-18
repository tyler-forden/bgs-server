// Unit checks for the GM manager (shared/gm-manager.js) — pure logic,
// no server or D1 needed: needs-GM recompute/clearing, claim priority
// and arbitration, lease expiry, heartbeat and release.
// Run: node test/gmmanager.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEASE_TTL_MS,
  CLAIM_LONGPOLL_MS,
  CLAIM_POLL_MS,
  HEARTBEAT_EVERY_MS,
  GM_ASSIGNED_ACTOR,
  GM_ASSIGNED_SIGNAL,
  GM_ASSIGNED_TEXT,
  computeNeedsGm,
  computeNeedsGmFromSummary,
  chatFactsFromEntries,
  gameStartedFromEntries,
  leaseIsLive,
  isClaimable,
  priorityTier,
  compareClaimPriority,
  selectClaimCandidate,
  selectClaimCandidates,
  peekResponse,
  applyClaim,
  applyHeartbeat,
  applyRelease,
  managerRowFromDb,
  gmManagerUpsertValues,
  claimResponse,
} from '../shared/gm-manager.js';
import { createRuntime, appendAction, postChat, appendLedgerNote, pressStart, gameEverStarted, summarize, stampFromSummary } from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const NOW = 1_700_000_000_000;
const pending = (id, actor, closedAt) => ({ id, actor, closedAt, openedAt: closedAt - 1000 });

// --- constants -------------------------------------------------------------------
assert(LEASE_TTL_MS === 300000, 'lease TTL is 300s');
assert(CLAIM_LONGPOLL_MS === 25000, 'claim long-poll cap is 25s');
assert(CLAIM_POLL_MS > 0 && CLAIM_POLL_MS <= 5000, 'claim re-check interval is a few seconds at most');
assert(HEARTBEAT_EVERY_MS < LEASE_TTL_MS, 'advisory heartbeat cadence sits inside the TTL');

// --- needs GM: pending turn ---------------------------------------------------------
let n = computeNeedsGm({
  gmMode: true, gmUsername: 'Muse',
  submittedPendings: [pending('pending-2', 'bob', NOW - 5000), pending('pending-1', 'alice', NOW - 9000)],
  awaiting: null, playerCount: 2, started: true, pendingVersion: 7, lastActivityAt: NOW - 5000,
});
assert(n.needsGm === true && n.reason === 'pending_turn', 'a submitted pending turn needs a GM (pending_turn)');
assert(n.pendingId === 'pending-2' && n.pendingIds.join() === 'pending-2,pending-1',
  'the need is tied to the pending identifiers, earliest first as listed');
assert(n.pendingVersion === 7, 'the need is tied to the pendingVersion it was computed at');
assert(n.pendingSince === NOW - 9000, 'pendingSince is the earliest submission time among the waiting turns');

// An OPEN (still-drafting) entry is not submitted work: callers pass only
// closed pendings, and an empty list means no need from this source.
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 2, started: true });
assert(n.needsGm === false && n.reason === null, 'no submitted pendings on a started table: no need');

// --- needs GM: simultaneous phase -----------------------------------------------------
const awaiting = { declared: ['alice', 'bob'], submitted: ['alice'], remaining: ['bob'], locked: false };
n = computeNeedsGm({
  gmMode: true, gmUsername: 'Muse',
  submittedPendings: [pending('pending-9', 'alice', NOW - 2000)],
  awaiting, playerCount: 2, started: true, pendingVersion: 3, lastActivityAt: NOW - 2000,
});
assert(n.needsGm === true && n.reason === 'phase', 'a phase with a submission awaiting ruling needs a GM (phase)');

// A phase declared but with NO submissions yet is not (b): nobody is
// waiting on a ruling.
n = computeNeedsGm({
  gmMode: true, submittedPendings: [],
  awaiting: { declared: ['alice', 'bob'], submitted: [], remaining: ['alice', 'bob'], locked: false },
  playerCount: 2, started: true,
});
assert(n.needsGm === false, 'a declared phase with no submissions yet does not need a GM');

// --- needs GM: startable (the declared lifecycle, 18 Dec 2026) ---------------------------
// Startable keys off the Start press (readyToStart) — never off the
// seat count, and never off current_turn being null.
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 2, started: false, readyToStart: true, lastActivityAt: NOW - 3000 });
assert(n.needsGm === true && n.reason === 'startable' && n.pendingSince === NOW - 3000,
  'unstarted with Start pressed needs a GM (startable)');
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 1, started: false, readyToStart: true });
assert(n.needsGm === true && n.reason === 'startable', 'a SOLO table with Start pressed is startable (no seat-count gate)');
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 4, started: false, readyToStart: false });
assert(n.needsGm === false, 'a full table that nobody has pressed Start on does not need a GM (still gathering)');
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 2, started: false });
assert(n.needsGm === false, 'no press recorded (readyToStart absent): no startable need, however many seats');
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 4, started: true, readyToStart: true });
assert(n.needsGm === false, 'a started game with no pending work does not need a GM, press or not');

// --- needs GM: finished is terminal in every branch ---------------------------------------
// The winner marker ends the lifecycle: no branch may produce a need
// for a finished table — not a leftover pending, not a Start press.
n = computeNeedsGm({ gmMode: true, submittedPendings: [pending('pending-1', 'alice', NOW)], awaiting: null, playerCount: 2, started: true, finished: true });
assert(n.needsGm === false && n.reason === null, 'finished with a pending turn still waiting: NO need (finished excludes pending_turn)');
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 2, started: false, readyToStart: true, finished: true });
assert(n.needsGm === false && n.reason === null, 'finished with Start pressed: NO need (finished excludes startable)');
n = computeNeedsGm({ gmMode: true, submittedPendings: [], awaiting: null, playerCount: 2, started: true, finished: true, latestPlayerChatSeq: 9, latestPlayerChatAt: NOW - 1000, gmSeenChatSeq: null });
assert(n.needsGm === false && n.chatUnaddressedSeq === 9,
  'finished with unaddressed chat: NO need, though the unaddressed seq still rides in the state');

// --- needs GM: clearing -------------------------------------------------------------------
// Clearing happens ONLY by the work resolving: the same inputs minus
// the pending turn clear; nothing time-based is even an input.
const base = { gmMode: true, gmUsername: 'Muse', awaiting: null, playerCount: 2, started: true, pendingVersion: 8 };
assert(computeNeedsGm({ ...base, submittedPendings: [pending('pending-1', 'alice', NOW)] }).needsGm === true,
  'work present: need stands');
assert(computeNeedsGm({ ...base, submittedPendings: [] }).needsGm === false,
  'ruling posted / no longer pending: need clears');
assert(computeNeedsGm({ gmMode: false, submittedPendings: [pending('pending-1', 'alice', NOW)], playerCount: 2, started: false }).needsGm === false,
  'a non-GM table never needs a GM');

// --- gameStartedFromEntries ------------------------------------------------------------------
const marker = (key, value) => ({ actions: [{ type: 'marker_set', payload: { key, value } }] });
assert(gameStartedFromEntries([marker('current_turn', 'alice')]) === true, 'a current_turn marker_set starts the game');
assert(gameStartedFromEntries([marker('awaiting', ['alice', 'bob'])]) === true, 'an awaiting declaration starts the game');
assert(gameStartedFromEntries([marker('current_turn', null)]) === false, 'a marker only ever cleared leaves the game unstarted');
assert(gameStartedFromEntries([{ actions: [{ type: 'seat_claimed', payload: {} }] }]) === false, 'seat claims alone do not start a game');
assert(gameStartedFromEntries([]) === false, 'no entries: unstarted');

// --- summary-based computation (the Worker backfill shape) ------------------------------------
const summary = {
  gmMode: true, gmUsername: 'Muse', markers: { current_turn: 'alice' }, awaiting: null,
  seats: [{ username: 'alice' }, { username: 'bob' }, { username: null }],
  pending: [{ id: 'pending-3', status: 'pending', open: false, closedAt: NOW - 4000 }],
  pendingCount: 1, lastActivityAt: NOW - 4000,
};
n = computeNeedsGmFromSummary(summary, 5);
assert(n.needsGm === true && n.pendingId === 'pending-3' && n.playerCount === 2 && n.pendingVersion === 5,
  'summary path: pending turn, filled-seat count and version all carry through');
n = computeNeedsGmFromSummary({ ...summary, pending: [], pendingCount: 1 }, 5);
assert(n.needsGm === true && n.pendingId === null && n.pendingIds.length === 0,
  'summary path: a viewer-filtered pending list still records the need, naming no invented ids');
n = computeNeedsGmFromSummary({ ...summary, pending: [], pendingCount: 0, markers: { current_turn: null, ready_to_start: true }, seats: [{ username: 'alice' }, { username: 'bob' }] }, 0);
assert(n.needsGm === true && n.reason === 'startable', 'summary path: unstarted with the press on record (marker fallback) is startable');
n = computeNeedsGmFromSummary({ ...summary, pending: [], pendingCount: 0, markers: {}, readyToStart: true, seats: [{ username: 'alice' }] }, 0);
assert(n.needsGm === true && n.reason === 'startable', 'summary path: a SOLO table with readyToStart is startable');
n = computeNeedsGmFromSummary({ ...summary, pending: [], pendingCount: 0, markers: {}, seats: [{ username: 'alice' }, { username: 'bob' }] }, 0);
assert(n.needsGm === false, 'summary path: unstarted with full seats but NO press is not startable');
// Ever-started survives current_turn clearing (the finished-Splendor
// regression): the summary's declared `started` outranks the marker
// approximation — a game whose ending ruling cleared the turn marker
// is started forever, so the backfill can never call it startable.
n = computeNeedsGmFromSummary({
  gmMode: true, gmUsername: 'Muse', markers: { current_turn: null, ready_to_start: true },
  started: true, finished: true, awaiting: null,
  seats: [{ username: 'alice' }, { username: 'bob' }],
  pending: [], pendingCount: 0, lastActivityAt: NOW - 4000,
}, 0);
assert(n.needsGm === false && n.reason === null,
  'summary path: ever-started + finished with current_turn cleared: NO need, even with a press on record (the backfill cannot resurrect it)');
n = computeNeedsGmFromSummary({
  gmMode: true, gmUsername: 'Muse', markers: { current_turn: null },
  started: true, awaiting: null,
  seats: [{ username: 'alice' }, { username: 'bob' }],
  pending: [{ id: 'pending-8', status: 'pending', open: false, closedAt: NOW - 2000 }], pendingCount: 1, lastActivityAt: NOW - 2000,
}, 6);
assert(n.needsGm === true && n.reason === 'pending_turn' && n.pendingId === 'pending-8',
  'summary path: ever-started with the turn marker cleared still reports waiting work as pending_turn, not startable');
n = computeNeedsGmFromSummary({
  gmMode: true, gmUsername: 'Muse', markers: { winner: 'alice' }, awaiting: null,
  seats: [{ username: 'alice' }, { username: 'bob' }],
  pending: [], pendingCount: 0, lastActivityAt: NOW - 4000,
}, 0);
assert(n.needsGm === false, 'summary path: the winner marker alone (pre-lifecycle summary) reads as finished: no need');

// --- rows, leases, claim arbitration -----------------------------------------------------------
const row = (over) => ({
  tableId: 't-x', needsGm: true, reason: 'pending_turn', pendingId: 'pending-1', pendingIds: ['pending-1'],
  pendingVersion: 1, pendingSince: NOW - 10000, playerCount: 2, lastActivityAt: NOW - 10000,
  gmUsername: 'Muse', leaseOwner: null, leaseId: null, leaseExpiresAt: null, heartbeatAt: null,
  claimedAt: null, updatedAt: NOW - 10000, ...over,
});

assert(leaseIsLive(row({ leaseId: 'lease-a', leaseExpiresAt: NOW + 1 }), NOW) === true, 'a lease expiring after now is live');
assert(leaseIsLive(row({ leaseId: 'lease-a', leaseExpiresAt: NOW }), NOW) === false, 'a lease expiring AT now is lapsed');
assert(leaseIsLive(row({}), NOW) === false, 'no lease recorded: nothing live');
assert(isClaimable(row({}), NOW) === true, 'needing + unleased is claimable');
assert(isClaimable(row({ leaseId: 'lease-a', leaseExpiresAt: NOW + 60000 }), NOW) === false,
  'a live lease blocks claiming');
assert(isClaimable(row({ leaseId: 'lease-a', leaseExpiresAt: NOW - 1 }), NOW) === true,
  'an expired lease never blocks claiming (and never cleared the need)');
assert(isClaimable(row({ needsGm: false }), NOW) === false, 'a table that does not need a GM is not claimable');

// Priority: lapsed-GM work first, then pending turns, then startable;
// inside a tier the longest-waiting work first.
const lapsedStartable = row({ tableId: 't-lapsed-start', reason: 'startable', pendingSince: NOW - 1000, lastActivityAt: NOW - 1000, leaseId: 'lease-old', leaseExpiresAt: NOW - 5000 });
const freshPending = row({ tableId: 't-pending', pendingSince: NOW - 60000, lastActivityAt: NOW - 60000 });
const freshStartable = row({ tableId: 't-start', reason: 'startable', pendingId: null, pendingIds: [], pendingSince: NOW - 999999, lastActivityAt: NOW - 999999 });
assert(priorityTier(lapsedStartable, NOW) === 0, 'work whose GM lapsed is tier 0, whatever its reason');
assert(priorityTier(freshPending, NOW) === 1 && priorityTier(freshStartable, NOW) === 2,
  'pending turns outrank startable games');
assert(selectClaimCandidate([freshStartable, freshPending, lapsedStartable], NOW).tableId === 't-lapsed-start',
  'claim picks the lapsed-GM table over fresher pending and startable work');
assert(selectClaimCandidate([freshStartable, freshPending], NOW).tableId === 't-pending',
  'with nothing lapsed, a pending turn beats a startable game (even a much older one)');
const olderPending = row({ tableId: 't-pending-old', pendingSince: NOW - 120000, lastActivityAt: NOW - 30000 });
assert(selectClaimCandidate([freshPending, olderPending], NOW).tableId === 't-pending-old',
  'inside the pending tier the longest-waiting work goes first');
const a = row({ tableId: 't-a', pendingSince: NOW - 5000, lastActivityAt: NOW - 5000 });
const b = row({ tableId: 't-b', pendingSince: NOW - 5000, lastActivityAt: NOW - 1000 });
assert(compareClaimPriority(a, b, NOW) > 0 && selectClaimCandidate([a, b], NOW).tableId === 't-b',
  'equal waits tie-break on most recent activity');
assert(selectClaimCandidate([row({ needsGm: false }), row({ leaseId: 'lease-live', leaseExpiresAt: NOW + 1000 })], NOW) === null,
  'nothing claimable: no candidate');
assert(selectClaimCandidate([], NOW) === null, 'no rows: no candidate');

// --- claim / heartbeat / release (pure application) ----------------------------------------------
let r = row({});
const lease = applyClaim(r, { owner: 'Muse', leaseId: 'lease-1', now: NOW });
assert(lease && lease.leaseExpiresAt === NOW + LEASE_TTL_MS && lease.heartbeatAt === NOW && lease.claimedAt === NOW,
  'a claim grants a lease expiring one TTL out, heartbeat and claim stamped at now');
r = { ...r, ...lease };
assert(applyClaim(r, { owner: 'other', leaseId: 'lease-2', now: NOW + 1000 }) === null,
  'a second claim while the lease is live is refused (arbitration)');
assert(applyClaim(r, { owner: 'other', leaseId: 'lease-2', now: NOW + LEASE_TTL_MS }) !== null,
  'once the TTL lapses the table is claimable again');

const hb = applyHeartbeat(r, { leaseId: 'lease-1', now: NOW + 30000 });
assert(hb && hb.leaseExpiresAt === NOW + 30000 + LEASE_TTL_MS && hb.heartbeatAt === NOW + 30000,
  'a heartbeat refreshes heartbeat_at and extends the lease by a full TTL');
assert(applyHeartbeat(r, { leaseId: 'lease-wrong', now: NOW }) === null,
  'a heartbeat naming another lease is refused');
assert(applyHeartbeat(r, { leaseId: 'lease-1', now: NOW + LEASE_TTL_MS + 5000 }) !== null,
  'a heartbeat on a lapsed-but-untaken lease revives it (the holder is provably back)');
const taken = { ...r, leaseId: 'lease-9', leaseExpiresAt: NOW + LEASE_TTL_MS + 9000 };
assert(applyHeartbeat(taken, { leaseId: 'lease-1', now: NOW + LEASE_TTL_MS + 6000 }) === null,
  'a heartbeat for a superseded lease is refused after another GM claimed');

const rel = applyRelease(r, { leaseId: 'lease-1' });
assert(rel && rel.leaseId === null && rel.leaseOwner === null && rel.leaseExpiresAt === null,
  'a release clears every lease field — the table is claimable immediately');
assert(applyRelease(r, { leaseId: 'lease-wrong' }) === null, 'a release naming another lease is refused');
const released = { ...r, ...rel };
assert(isClaimable(released, NOW) === true && priorityTier(released, NOW) === 1,
  'a released table with pending work is claimable at its reason tier (not the lapsed tier)');

// --- D1 mapping + upsert values ---------------------------------------------------------------------
const dbRow = {
  table_id: 't-db', needs_gm: 1, reason: 'phase', pending_id: 'pending-4',
  pending_ids: '["pending-4","pending-5"]', pending_version: 9, pending_since: NOW - 1,
  player_count: 3, last_activity_at: NOW - 1, gm_username: 'Muse',
  lease_owner: 'Muse', lease_id: 'lease-7', lease_expires_at: NOW + 1000,
  heartbeat_at: NOW, claimed_at: NOW, updated_at: NOW,
};
const mapped = managerRowFromDb(dbRow);
assert(mapped.needsGm === true && mapped.pendingIds.join() === 'pending-4,pending-5' && mapped.leaseId === 'lease-7',
  'a D1 row maps to the JS shape (JSON ids parsed, flags boolean)');
assert(managerRowFromDb({ ...dbRow, pending_ids: 'not json' }).pendingIds.length === 0,
  'a corrupt pending_ids reads as an empty list, never a crash');
const vals = gmManagerUpsertValues('t-db', computeNeedsGm({
  gmMode: true, gmUsername: 'Muse', submittedPendings: [pending('pending-4', 'alice', NOW - 1)],
  awaiting: null, playerCount: 3, started: true, pendingVersion: 9, lastActivityAt: NOW - 1,
}), NOW);
assert(vals[0] === 't-db' && vals[1] === 1 && vals[3] === 'pending-4' && vals[10] === NOW,
  'upsert values line up with the gm_manager columns in order');
const resp = claimResponse(mapped, { leaseId: 'lease-7', leaseOwner: 'Muse', leaseExpiresAt: NOW + LEASE_TTL_MS, heartbeatAt: NOW });
assert(resp.claimed === true && resp.tableId === 't-db' && resp.reason === 'phase' && resp.pendingIds.length === 2,
  'the claim response carries table, lease, reason and pending identifiers');

// --- needs GM: chat (17 Dec 2026) ---------------------------------------------------------
// The seen marker is derived from the ledger: a seated player's chat
// is unaddressed until a GM afterwards posts a chat reply or an
// annotation (a ruling's final say included). Builders mirror the
// real action/entry shapes.
const chatAct = (seq, actor, at) => ({ type: 'chat_posted', actor, seq, at, payload: { text: 'a message' } });
const noteAct = (seq, actor, at) => ({ type: 'annotation', actor, seq, at, payload: { text: 'a note' } });
const entryOf = (...actions) => ({ actions });
const SEATED = ['alice', 'bob'];

let facts = chatFactsFromEntries([entryOf(chatAct(10, 'alice', NOW - 8000))], 'Muse', SEATED);
assert(facts.latestPlayerChatSeq === 10 && facts.latestPlayerChatAt === NOW - 8000 && facts.gmSeenChatSeq === null,
  'chat facts: a seated player message is the latest, and nobody has addressed it');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(noteAct(11, 'Muse', NOW - 7000)),
], 'Muse', SEATED);
assert(facts.gmSeenChatSeq === 10, 'chat facts: a GM annotation after the message addresses it');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(chatAct(11, 'Muse', NOW - 7000)),
], 'Muse', SEATED);
assert(facts.gmSeenChatSeq === 10 && facts.latestPlayerChatSeq === 10,
  'chat facts: a GM chat reply addresses it too (and is not itself player chat)');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(noteAct(11, 'Muse', NOW - 7000)),
  entryOf(chatAct(12, 'bob', NOW - 6000)),
], 'Muse', SEATED);
assert(facts.latestPlayerChatSeq === 12 && facts.gmSeenChatSeq === 10,
  'chat facts: a message posted AFTER the GM response is unaddressed again');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'carol', NOW - 8000)),
  entryOf(chatAct(11, 'Muse', NOW - 7000)),
], 'Muse', SEATED);
assert(facts.latestPlayerChatSeq === null && facts.gmSeenChatSeq === null,
  'chat facts: a non-seated poster (and the GM talking) never counts as waiting player chat');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(noteAct(11, 'alice', NOW - 7000)),
], 'Muse', SEATED);
assert(facts.gmSeenChatSeq === null,
  'chat facts: a PLAYER annotation (e.g. a submission signal) does not address chat');

// Assignment visibility (17 Dec 2026): the system note posted at every
// claim grant must NOT count as the GM addressing chat — otherwise a
// chat claim would clear its own need the moment it was granted. The
// note is skipped by its reserved signal, whoever its named author is.
const assignAct = (seq, actor, at) => ({
  type: 'annotation', actor, seq, at,
  payload: { text: GM_ASSIGNED_TEXT, signal: GM_ASSIGNED_SIGNAL },
});
assert(GM_ASSIGNED_TEXT === 'A GM has been assigned to this table.',
  'the assignment note carries the settled wording');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(assignAct(11, GM_ASSIGNED_ACTOR, NOW - 7000)),
], 'Muse', SEATED);
assert(facts.latestPlayerChatSeq === 10 && facts.gmSeenChatSeq === null,
  'chat facts: a system assignment note does NOT address the chat that summoned it');
facts = chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(assignAct(11, 'Muse', NOW - 7000)),
], 'Muse', SEATED);
assert(facts.gmSeenChatSeq === null,
  'chat facts: the gm_assigned signal is skipped even under the GM username');

// The need itself: started + unfinished + unaddressed seated chat.
const chatInput = {
  gmMode: true, gmUsername: 'Muse', submittedPendings: [], awaiting: null,
  playerCount: 2, started: true, pendingVersion: 4, lastActivityAt: NOW - 8000,
  latestPlayerChatSeq: 10, latestPlayerChatAt: NOW - 8000, gmSeenChatSeq: null,
};
n = computeNeedsGm(chatInput);
assert(n.needsGm === true && n.reason === 'chat' && n.pendingSince === NOW - 8000 && n.chatUnaddressedSeq === 10,
  'unaddressed seated chat on a started table needs a GM (chat), timed from the message');
n = computeNeedsGm({ ...chatInput, ...chatFactsFromEntries([
  entryOf(chatAct(10, 'alice', NOW - 8000)),
  entryOf(assignAct(11, GM_ASSIGNED_ACTOR, NOW - 7000)),
], 'Muse', SEATED) });
assert(n.needsGm === true && n.reason === 'chat' && n.chatUnaddressedSeq === 10,
  'the chat need SURVIVES its own claim grant: the assignment note alone clears nothing');
n = computeNeedsGm({ ...chatInput, gmSeenChatSeq: 10 });
assert(n.needsGm === false && n.chatUnaddressedSeq === null,
  'chat the GM side has addressed presents as no need and no unaddressed seq to the next GM');
n = computeNeedsGm({ ...chatInput, finished: true });
assert(n.needsGm === false && n.reason === null, 'chat on a FINISHED table sets no need');
n = computeNeedsGm({ ...chatInput, started: false, playerCount: 1 });
assert(n.needsGm === false && n.reason === null, 'chat on an UNSTARTED table sets no need');
n = computeNeedsGm({ ...chatInput, latestPlayerChatSeq: null, latestPlayerChatAt: null });
assert(n.needsGm === false, 'no player chat at all: no chat need');

// Reason precedence + the arrival duty's seen state: a waiting turn
// masks the chat need on the one row, but the unaddressed question is
// still IN the computed state a turn-summoned GM arrives to.
n = computeNeedsGm({
  ...chatInput,
  submittedPendings: [pending('pending-7', 'bob', NOW - 1000)],
  lastActivityAt: NOW - 1000,
});
assert(n.needsGm === true && n.reason === 'pending_turn' && n.chatUnaddressedSeq === 10,
  'chat + pending turn: ONE need at the turn reason, and the unaddressed question rides in the state');

// Dedup: one row, one live lease. Chat under a live lease grants no
// claim (the resident GM sees the message on its hold); chat +
// pending on one table is one claim at the turn's tier, never two.
const chatRow = row({
  tableId: 't-chat', reason: 'chat', pendingId: null, pendingIds: [],
  pendingSince: NOW - 8000, lastActivityAt: NOW - 8000,
});
assert(isClaimable(chatRow, NOW) === true && priorityTier(chatRow, NOW) === 3,
  'a chat need is claimable when unleased, at the lowest tier (3)');
assert(isClaimable({ ...chatRow, leaseId: 'lease-live', leaseExpiresAt: NOW + 60000 }, NOW) === false,
  'chat arriving while a GM is resident grants NO claim (no double spawn)');
assert(priorityTier({ ...chatRow, leaseId: 'lease-old', leaseExpiresAt: NOW - 5000 }, NOW) === 3,
  'a lapsed lease never lifts chat out of the lowest tier');
assert(selectClaimCandidate([chatRow, freshStartable], NOW).tableId === 't-start',
  'a startable game outranks waiting chat');
assert(selectClaimCandidate([chatRow, freshPending], NOW).tableId === 't-pending',
  'a pending turn outranks waiting chat');
assert(selectClaimCandidate([chatRow], NOW).tableId === 't-chat',
  'chat alone is claimed when nothing outranks it');
const chatLease = applyClaim(chatRow, { owner: 'Muse', leaseId: 'lease-chat', now: NOW });
assert(chatLease !== null && applyClaim({ ...chatRow, ...chatLease }, { owner: 'Muse', leaseId: 'lease-chat-2', now: NOW + 1000 }) === null,
  'one chat need, one claim: a second claim under the live lease is refused');
const chatResp = claimResponse({ ...chatRow, ...chatLease }, chatLease);
assert(chatResp.claimed === true && chatResp.reason === 'chat',
  'the claim response carries reason "chat" through to the claimer unchanged');

// No respawn loop: a claim that ends with NO GM action on the table
// leaves the ledger — and therefore the marker — untouched, so the
// need stands for the same seq (a retry after the lease cycle, not a
// new trigger); the moment a GM action lands, the need clears for
// that seq and never re-triggers.
const ledgerBefore = [entryOf(chatAct(10, 'alice', NOW - 8000))];
const factsBefore = chatFactsFromEntries(ledgerBefore, 'Muse', SEATED);
n = computeNeedsGm({ ...chatInput, ...factsBefore });
assert(n.needsGm === true && n.reason === 'chat', 'before any GM action: the chat need stands');
const ledgerAfter = [...ledgerBefore, entryOf(noteAct(20, 'Muse', NOW - 1000))];
const factsAfter = chatFactsFromEntries(ledgerAfter, 'Muse', SEATED);
n = computeNeedsGm({ ...chatInput, ...factsAfter });
assert(n.needsGm === false && n.chatUnaddressedSeq === null,
  'after a GM action lands: the need clears for that seq and does not re-trigger');
n = computeNeedsGm({ ...chatInput, ...factsAfter, latestPlayerChatSeq: 10, gmSeenChatSeq: 10 });
assert(n.needsGm === false, 'the same seq, seen: still no need (no loop)');

// --- assignment note on a real ledger ------------------------------------------------------
// The table object appends the note with appendLedgerNote at grant
// time (worker/table-object.js, route /gm-assigned). Pin the shape on
// a real runtime: exactly one standalone entry per append, carrying
// the platform actor and the reserved signal — and the chat need over
// that real ledger is untouched by it.
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const ttt = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'tic-tac-toe.json'), 'utf8'));
  const rt = createRuntime(ttt, 't-assign-note', { gm: true, gmUsername: 'Muse', brief: 'assignment fixture' });
  appendAction(rt, { type: 'seat_claimed', actor: 'alice', payload: { seat: 'X', username: 'alice' }, idempotencyKey: 'assign-s1' });
  appendAction(rt, { type: 'seat_claimed', actor: 'bob', payload: { seat: 'O', username: 'bob' }, idempotencyKey: 'assign-s2' });
  const posted = postChat(rt, { actor: 'alice', text: 'GM, a question?', idempotencyKey: 'assign-c1' });
  assert(posted.ok === true, 'assignment fixture: seated player chat posts');
  const countNotes = () => rt.entries.filter(
    (e) => e.actions.some((a) => a.payload && a.payload.signal === GM_ASSIGNED_SIGNAL)).length;
  const before = rt.entries.length;
  const landed = appendLedgerNote(rt, {
    actor: GM_ASSIGNED_ACTOR, text: GM_ASSIGNED_TEXT, signal: GM_ASSIGNED_SIGNAL, at: NOW,
  });
  assert(landed.ok === true && rt.entries.length === before + 1 && countNotes() === 1,
    'one grant appends exactly one assignment entry');
  const noteEntry = rt.entries[rt.entries.length - 1];
  assert(noteEntry.actions.length === 1 && noteEntry.actions[0].type === 'annotation'
    && noteEntry.actions[0].actor === GM_ASSIGNED_ACTOR
    && noteEntry.actions[0].text === GM_ASSIGNED_TEXT,
    'the entry is a single system annotation carrying the settled wording');
  const realFacts = chatFactsFromEntries(rt.entries, 'Muse', ['alice', 'bob']);
  assert(realFacts.latestPlayerChatSeq !== null && realFacts.gmSeenChatSeq === null,
    'over the real ledger, the waiting chat is still unaddressed after the note');
  const again = appendLedgerNote(rt, {
    actor: GM_ASSIGNED_ACTOR, text: GM_ASSIGNED_TEXT, signal: GM_ASSIGNED_SIGNAL, at: NOW + 1000,
  });
  assert(again.ok === true && countNotes() === 2,
    'a retry grant appends exactly one more note (repetition is the visibility)');
}

// --- the Start press on a real runtime (the declared lifecycle) -------------------------
// pressStart writes the ready_to_start marker as a standalone entry;
// the needs computation over the runtime's own facts (exactly the
// inputs TableObject.writeManagerRow passes) then reports the table
// startable — SOLO included, which the old seat-count rule could
// never do (the parked Railroad Ink table's shape).
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const ttt = JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'tic-tac-toe.json'), 'utf8'));
  const rt = createRuntime(ttt, 't-press', { gm: true, gmUsername: 'Muse', brief: 'press fixture' });
  const needsFromRuntime = () => computeNeedsGm({
    gmMode: true, gmUsername: 'Muse',
    submittedPendings: (rt.pending || []).filter((p) => p.status === 'pending' && !p.open),
    awaiting: null,
    playerCount: Object.values(rt.state.seats).filter((s) => s.username).length,
    started: gameStartedFromEntries(rt.entries),
    readyToStart: rt.state.markers.ready_to_start != null,
    finished: rt.state.markers.winner != null,
    pendingVersion: rt.pendingVersion,
    lastActivityAt: NOW,
  });
  assert(needsFromRuntime().needsGm === false, 'press fixture: nobody seated, no press — no need');
  appendAction(rt, { type: 'seat_claimed', actor: 'alice', payload: { seat: 'X', username: 'alice' }, idempotencyKey: 'press-s1' });
  assert(needsFromRuntime().needsGm === false, 'press fixture: ONE seat filled, no press — still no need (seat count alone starts nothing)');
  const refused = pressStart(rt, { actor: 'mallory' });
  assert(refused.ok === false, 'press fixture: a non-seated user cannot press Start');
  const entriesBefore = rt.entries.length;
  const pressed = pressStart(rt, { actor: 'alice', idempotencyKey: 'press-1', at: NOW });
  assert(pressed.ok === true && rt.entries.length === entriesBefore + 1,
    'the press lands as exactly one standalone ledger entry');
  const pressEntry = rt.entries[rt.entries.length - 1];
  assert(pressEntry.actions.length === 1 && pressEntry.actions[0].type === 'marker_set'
    && pressEntry.actions[0].payload.key === 'ready_to_start' && pressEntry.open === false,
    'the entry is a single closed marker_set of ready_to_start');
  assert(rt.state.markers.ready_to_start === true, 'the marker stands in state: the table is ready-to-start');
  const need = needsFromRuntime();
  assert(need.needsGm === true && need.reason === 'startable',
    'after the press, the SOLO table needs a GM (startable) — the need the peek/wake path consumes');
  const stamp = stampFromSummary(summarize(rt), rt.pendingVersion);
  assert(stamp.readyToStart === true && stamp.started === false && stamp.finished === false,
    'the stamp carries the lifecycle: ready, not started, not finished');
  const again = pressStart(rt, { actor: 'alice', idempotencyKey: 'press-2', at: NOW + 1000 });
  assert(again.ok === true && again.alreadyReady === true && rt.entries.length === entriesBefore + 1,
    'a second press is a no-op success (alreadyReady) and appends nothing');
  const retry = pressStart(rt, { actor: 'alice', idempotencyKey: 'press-1', at: NOW + 2000 });
  assert(retry.ok === true && retry.duplicate === true && rt.entries.length === entriesBefore + 1,
    'a retried press (same idempotency key) returns the original entry');

  // The GM starts the game; from then on the lifecycle only moves
  // forward — and ever-started survives the ending ruling clearing
  // the turn marker (the regression shape, end to end on one table).
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'alice' }, idempotencyKey: 'press-gm1' });
  assert(gameEverStarted(rt.entries) === true && needsFromRuntime().needsGm === false,
    'once the GM starts the game, the startable need clears');
  const latePress = pressStart(rt, { actor: 'alice' });
  assert(latePress.ok === false, 'a press after the game has started is refused');
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'winner', value: 'alice' }, idempotencyKey: 'press-gm2' });
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: null }, idempotencyKey: 'press-gm3' });
  assert(rt.state.markers.current_turn === null && gameEverStarted(rt.entries) === true,
    'the ending ruling cleared current_turn, and ever-started still reads true from the ledger');
  const endStamp = stampFromSummary(summarize(rt), rt.pendingVersion);
  assert(endStamp.started === true && endStamp.finished === true,
    'the stamp of the finished table carries started + finished (the backfill sees the same facts)');
  assert(needsFromRuntime().needsGm === false, 'the finished table needs no GM');
  const deadPress = pressStart(rt, { actor: 'alice' });
  assert(deadPress.ok === false, 'a press on a finished table is refused');
}

// --- peek: the read-only needs list (sleeping manager wake check) ----------------------
// peekResponse is the whole server-side computation behind
// POST /api/gm-manager/peek (the route itself sits inside the
// GM-token-authenticated manager block in worker.js, beside claim).
{
  const chatPeek = row({ tableId: 't-peek-chat', reason: 'chat', pendingId: null, pendingIds: [], pendingSince: NOW - 5000, lastActivityAt: NOW - 5000 });
  const leasedPeek = row({ tableId: 't-peek-leased', leaseId: 'lease-live', leaseExpiresAt: NOW + 60000 });
  const noNeedPeek = row({ tableId: 't-peek-none', needsGm: false });
  const rowsIn = [freshStartable, leasedPeek, chatPeek, noNeedPeek, freshPending, lapsedStartable];
  const snapshot = JSON.stringify(rowsIn);
  const peek = peekResponse(rowsIn, NOW);
  assert(peek.needs.map((x) => x.tableId).join() === 't-lapsed-start,t-pending,t-start,t-peek-chat',
    'peek lists every claimable need in claim priority order (lapsed, pending, startable, chat)');
  assert(peek.needs[1].reason === 'pending_turn' && peek.needs[2].reason === 'startable' && peek.needs[3].reason === 'chat',
    'peek carries each need\'s reason');
  assert(!peek.needs.some((x) => x.tableId === 't-peek-leased'),
    'peek never lists a table under a live lease (a serving GM is not a wake-up call)');
  assert(!peek.needs.some((x) => x.tableId === 't-peek-none'),
    'peek never lists a table that does not need a GM');
  assert(peek.needs.every((x) => !('leaseId' in x) && !('leaseExpiresAt' in x)),
    'peek grants nothing: its entries carry no lease fields');
  assert(JSON.stringify(rowsIn) === snapshot,
    'peek mutates nothing: the rows are byte-identical afterwards');
  assert(selectClaimCandidate(rowsIn, NOW).tableId === 't-lapsed-start',
    'a claim after a peek still picks the same first candidate (the peek granted no lease)');
  assert(selectClaimCandidates(rowsIn, NOW).map((x) => x.tableId).join() === peek.needs.map((x) => x.tableId).join(),
    'peek order is exactly the claim candidate order');
  assert(peekResponse([], NOW).needs.length === 0 && peekResponse([noNeedPeek], NOW).needs.length === 0,
    'peek is empty when nothing is claimable');
  const soloStartable = row({ tableId: 't-peek-solo', reason: 'startable', pendingId: null, pendingIds: [], playerCount: 1, pendingSince: NOW - 2000, lastActivityAt: NOW - 2000 });
  assert(peekResponse([soloStartable], NOW).needs.map((x) => x.tableId).join() === 't-peek-solo',
    'peek lists a SOLO startable table (the press, not the seat count, is the wake signal)');
}

console.log(failures === 0 ? '\nPASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
