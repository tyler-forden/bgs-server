// Unit checks for the polling cadence + incremental ledger merge
// (web/polling.js) — pure functions, no server needed.
// Run: node test/polling.test.js
import {
  FAST_POLL_MS,
  SLOW_POLL_MS,
  MAX_POLL_MS,
  ACTIVE_WINDOW_MS,
  RETURN_POLL_AFTER_MS,
  pollIntervalMs,
  pollBackoffMs,
  pollWaitMs,
  streakGrows,
  shouldPollOnReturn,
  SYNC_STALE_MS,
  syncWakeDecision,
  hasSubmittedTurnAwaiting,
  mergeLedgerEntries,
  endTurnToasts,
} from '../web/polling.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// --- the cadence constants ---------------------------------------------------
assert(FAST_POLL_MS === 3000 && SLOW_POLL_MS === 30000,
  'cadence is 3s fast / 30s slow');

// --- cadence: open tables ------------------------------------------------------
assert(pollIntervalMs({ gmMode: false, gmUsername: null, username: 'alice', currentTurn: 'alice', awaitingApproval: false }) === FAST_POLL_MS,
  'open table polls fast even when the marker names the viewer (anyone can move anytime)');
assert(pollIntervalMs(null) === FAST_POLL_MS && pollIntervalMs({}) === FAST_POLL_MS,
  'no view / no summary yet polls fast');

// --- cadence: GM tables ----------------------------------------------------------
const gm = { gmMode: true, gmUsername: 'claude' };
assert(pollIntervalMs({ ...gm, username: 'alice', currentTurn: 'alice', awaitingApproval: false }) === SLOW_POLL_MS,
  'GM table, my turn, nothing awaiting approval: slow (the public table cannot change under me)');
assert(pollIntervalMs({ ...gm, username: 'alice', currentTurn: 'alice', awaitingApproval: true }) === FAST_POLL_MS,
  'GM table, my turn BUT my submitted turn awaits the GM ruling: fast (I am waiting on the GM)');
assert(pollIntervalMs({ ...gm, username: 'alice', currentTurn: 'bob', awaitingApproval: false }) === FAST_POLL_MS,
  'GM table, someone else\'s turn: fast (I am waiting on them)');
assert(pollIntervalMs({ ...gm, username: 'alice', currentTurn: undefined, awaitingApproval: false }) === FAST_POLL_MS,
  'GM table, no turn marker set yet: fast');
assert(pollIntervalMs({ ...gm, username: 'claude', currentTurn: 'alice', awaitingApproval: false }) === FAST_POLL_MS,
  'the GM polls fast (they wait on player submissions)');
assert(pollIntervalMs({ ...gm, username: '', currentTurn: 'alice', awaitingApproval: false }) === FAST_POLL_MS,
  'an anonymous reader polls fast (no situation to derive)');

// --- cadence: simultaneous phases -------------------------------------------------
const phase = (remaining) => ({ declared: ['alice', 'bob'], submitted: [], remaining, locked: remaining.length === 0 });
assert(pollIntervalMs({ ...gm, username: 'alice', currentTurn: 'alice', awaitingApproval: false, awaiting: phase(['alice', 'bob']) }) === FAST_POLL_MS,
  'a phase member still to submit polls fast even when the marker names them (fellow submissions are news)');
assert(pollIntervalMs({ ...gm, username: 'alice', currentTurn: 'alice', awaitingApproval: false, awaiting: phase(['bob']) }) === SLOW_POLL_MS,
  'a phase member who has submitted (and is not awaiting a ruling read) falls back to the marker rule');
assert(pollIntervalMs({ ...gm, username: 'carol', currentTurn: 'alice', awaitingApproval: false, awaiting: phase(['alice']) }) === FAST_POLL_MS,
  'a non-member watching a phase polls fast (waiting on the members and the GM)');

// --- hasSubmittedTurnAwaiting -----------------------------------------------------
const pending = (actor, status, open) => ({ actor, status, open });
assert(hasSubmittedTurnAwaiting([pending('alice', 'pending', false)], 'alice') === true,
  'my closed pending entry is a submitted turn awaiting approval');
assert(hasSubmittedTurnAwaiting([pending('alice', 'pending', true)], 'alice') === false,
  'my OPEN pending entry is a draft I am still collecting — not awaiting approval');
assert(hasSubmittedTurnAwaiting([pending('alice', 'rejected', false)], 'alice') === false,
  'a rejected entry is not awaiting approval');
assert(hasSubmittedTurnAwaiting([pending('bob', 'pending', false)], 'alice') === false,
  'someone else\'s submitted turn does not count for me');
assert(hasSubmittedTurnAwaiting([], 'alice') === false && hasSubmittedTurnAwaiting(null, 'alice') === false
  && hasSubmittedTurnAwaiting([pending('alice', 'pending', false)], '') === false,
  'no entries / no username: nothing awaiting');

// --- mergeLedgerEntries -------------------------------------------------------------
const entry = (seq, nActions, open = false) => ({
  seq,
  open,
  actions: Array.from({ length: nActions }, (_, i) => ({ seq: seq * 10 + i })),
});

// First load: merging a full page into nothing yields the page.
let held = mergeLedgerEntries([], [entry(0, 3), entry(1, 1), entry(2, 1)]);
assert(held.length === 3 && held.map((e) => e.seq).join(',') === '0,1,2',
  'first load: the full page becomes the held list, in seq order');

// Append: a page carrying a brand-new entry appends it.
held = mergeLedgerEntries(held, [entry(3, 2, true)]);
assert(held.length === 4 && held[3].seq === 3 && held[3].open === true,
  'a new entry appends after the held ones');

// Replace: the still-open entry grows — the incoming version (same seq,
// more actions) replaces the held one, nothing duplicates.
held = mergeLedgerEntries(held, [entry(3, 4, true)]);
assert(held.length === 4 && held[3].actions.length === 4,
  'the open entry is replaced by its grown version (same seq, more actions)');

// Last-entry-only page: a pure end_turn adds no action, but the server
// still sends the final entry — its closed flag must land.
held = mergeLedgerEntries(held, [entry(3, 4, false)]);
assert(held.length === 4 && held[3].open === false,
  'a last-entry-only page still lands (end_turn closing the open entry)');

// Empty page: nothing changes, same array back.
const before = held;
held = mergeLedgerEntries(held, []);
assert(held === before && held.length === 4, 'an empty page changes nothing');

// Several entries at once (a whole turn by another player plus a GM entry).
held = mergeLedgerEntries(held, [entry(4, 1), entry(5, 2, true)]);
assert(held.length === 6 && held.map((e) => e.seq).join(',') === '0,1,2,3,4,5',
  'a multi-entry page merges in seq order');

// --- endTurnToasts ------------------------------------------------------------------
// An end-turn signal as it arrives in the events feed: an annotation
// action whose payload carries the flag the End turn button sends.
const sig = (seq, actor) => ({
  seq,
  type: 'annotation',
  actor,
  payload: { text: `${actor} ended their turn`, signal: 'end_turn' },
  text: `${actor} ended their turn`,
});
const viewer = { since: 10, username: 'janelle', gmMode: false };

assert(endTurnToasts([sig(11, 'tyler')], viewer).join() === 'tyler ended their turn',
  'a fresh end-turn signal from the other player toasts, with its ledger text');
assert(endTurnToasts([sig(11, 'janelle')], viewer).length === 0,
  'my own end-turn signal never toasts for me');
assert(endTurnToasts([sig(11, 'tyler')], { ...viewer, since: -1 }).length === 0,
  'the page-load catch-up (since < 0) never toasts — those signals predate my arrival');
assert(endTurnToasts([sig(10, 'tyler')], viewer).length === 0,
  'a signal at or below my watermark was already seen — no toast');
assert(endTurnToasts([sig(11, 'tyler')], { ...viewer, gmMode: true }).length === 0,
  'GM tables never toast end-turn signals');
assert(endTurnToasts(
  [{ seq: 11, type: 'annotation', actor: 'tyler', payload: { text: 'a ruling' }, text: 'a ruling' }],
  viewer).length === 0,
  'an ordinary annotation (no signal flag) never toasts');
assert(endTurnToasts(
  [{ seq: 11, type: 'piece_moved', actor: 'tyler', payload: {} }], viewer).length === 0,
  'movements never toast');
const twoFresh = endTurnToasts([sig(11, 'tyler'), sig(12, 'tyler')], viewer);
assert(twoFresh.length === 2 && twoFresh[0].includes('tyler'),
  'two fresh signals in one poll toast twice, in feed order');

// --- the no-change backoff ---------------------------------------------------------
assert(MAX_POLL_MS === 30000, 'the backoff cap is 30s');
assert(pollBackoffMs(FAST_POLL_MS, 0) === 3000,
  'streak 0: the base interval, unchanged');
assert(pollBackoffMs(FAST_POLL_MS, 1) === 4500 && pollBackoffMs(FAST_POLL_MS, 2) === 6750,
  'each consecutive no-change poll stretches the wait by ×1.5 (4500, 6750)');
assert(pollBackoffMs(FAST_POLL_MS, 3) === 10125 && pollBackoffMs(FAST_POLL_MS, 4) === 15188
  && pollBackoffMs(FAST_POLL_MS, 5) === 22782,
  'the stretch compounds (10125, 15188, 22782)');
assert(pollBackoffMs(FAST_POLL_MS, 6) === MAX_POLL_MS && pollBackoffMs(FAST_POLL_MS, 40) === MAX_POLL_MS,
  'the stretch caps at 30s and stays there however long the quiet runs');
assert(pollBackoffMs(SLOW_POLL_MS, 0) === SLOW_POLL_MS && pollBackoffMs(SLOW_POLL_MS, 9) === MAX_POLL_MS,
  'a base already at the cap (the GM-table slow situation) stays at the cap');
assert(pollBackoffMs(0, 3) === pollBackoffMs(FAST_POLL_MS, 3) && pollBackoffMs(FAST_POLL_MS, -2) === FAST_POLL_MS,
  'a missing base falls back to fast; a negative streak is no streak');

// --- pointer engagement holds the backoff down --------------------------------------
assert(ACTIVE_WINDOW_MS === 10000, 'the engagement window is 10s of pointer quiet');
assert(pollWaitMs(FAST_POLL_MS, 9, 0) === FAST_POLL_MS,
  'engaged (pointer just moved): the base interval, however long the streak');
assert(pollWaitMs(FAST_POLL_MS, 9, ACTIVE_WINDOW_MS) === FAST_POLL_MS,
  'engaged at the window edge: still the base interval');
assert(pollWaitMs(FAST_POLL_MS, 9, ACTIVE_WINDOW_MS + 1) === MAX_POLL_MS,
  'one ms past the window: idle — the full backoff applies');
assert(pollWaitMs(FAST_POLL_MS, 2, null) === 6750 && pollWaitMs(FAST_POLL_MS, 2, Infinity) === 6750,
  'no pointer activity ever (null/Infinity): the plain backoff');
assert(pollWaitMs(SLOW_POLL_MS, 0, 500) === SLOW_POLL_MS,
  'engaged on a slow-base situation (my GM-table turn): the base itself, no stretch and no snap');
assert(streakGrows(0) === false && streakGrows(ACTIVE_WINDOW_MS) === false,
  'the streak does not grow while the viewer is engaged');
assert(streakGrows(ACTIVE_WINDOW_MS + 1) === true && streakGrows(Infinity) === true && streakGrows(null) === true,
  'the streak grows only once the pointer has been quiet past the window (or never moved)');

// --- returning to the page polls immediately ------------------------------------------
assert(RETURN_POLL_AFTER_MS === 3000, 'the return rule: a poll more than 3s old is stale on return');
assert(shouldPollOnReturn(10000, 0) === true, 'no poll yet: poll on return');
assert(shouldPollOnReturn(10000, 7000) === true, 'last poll exactly 3s ago: poll on return');
assert(shouldPollOnReturn(10000, 7001) === false, 'last poll under 3s ago: no extra poll on return');

// --- waking the sync loop -----------------------------------------------------
assert(SYNC_STALE_MS === 10000, 'the stale line for a sync request is 10s');
assert(syncWakeDecision(20000, { inFlightSinceMs: 15000, lastSyncDoneMs: 0, eager: true }) === 'leave',
  'a live request 5s old is genuinely in flight: a return leaves it alone');
assert(syncWakeDecision(20000, { inFlightSinceMs: 10000, lastSyncDoneMs: 0, eager: true }) === 'leave',
  'a request exactly at the stale line is still left alone');
assert(syncWakeDecision(20001, { inFlightSinceMs: 10000, lastSyncDoneMs: 0, eager: true }) === 'restart',
  'a request past the stale line is stalled: abort and re-issue');
assert(syncWakeDecision(20001, { inFlightSinceMs: 10000, lastSyncDoneMs: 0, eager: false }) === 'restart',
  'a tap restarts a stalled request too');
assert(syncWakeDecision(20000, { inFlightSinceMs: null, lastSyncDoneMs: 0, eager: true }) === 'poll',
  'no sync has ever completed: a return polls');
assert(syncWakeDecision(20000, { inFlightSinceMs: null, lastSyncDoneMs: 16000, eager: true }) === 'poll',
  'a return polls when the last completed sync is over 3s old');
assert(syncWakeDecision(20000, { inFlightSinceMs: null, lastSyncDoneMs: 18000, eager: true }) === 'leave',
  'a return leaves a loop whose last sync completed 2s ago');
assert(syncWakeDecision(20000, { inFlightSinceMs: null, lastSyncDoneMs: 16000, eager: false }) === 'leave',
  'a tap does NOT nudge a loop that is merely a few seconds quiet');
assert(syncWakeDecision(20000, { inFlightSinceMs: null, lastSyncDoneMs: 9000, eager: false }) === 'poll',
  'a tap nudges a loop whose last sync completed past the stale line');
assert(syncWakeDecision(20000, null) === 'poll', 'no bookkeeping at all: poll');

console.log(failures === 0 ? '\nPASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
