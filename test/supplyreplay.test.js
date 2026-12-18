// Board Game Sandbox — supply membership vs RECORDED history (the
// 17 Dec 2026 production breakage, regression-pinned).
//
// The first supply-membership deploy (7afcef0d) made applyEvent refuse a
// foreign token entering a supply on EVERY fold — including the replay
// folds that reconstruct recorded history (stateAtEntry /
// rebuildFromCheckpoint, behind every ledger read's redactEntries).
// Two live Splendor tables held foreign-token absorptions in their
// history, absorbed legally under the permissive fold they were played
// under:
//
//   - t-0a05c90e seq 96 (Tyler — the very move he reported): an Onyx
//     spawned from the bank into his Emerald pool, then seq 97, the
//     GM's correction spawning it back out into his Onyx pool;
//   - t-986f8049 seq 145 (Jacob): an Emerald spawned into his Ruby pool.
//
// Under 7afcef0d both tables' ledger reads threw (HTTP 500, error 1101)
// while state reads — which never re-fold — kept working. The corrected
// rule: membership refusal is a LIVE-fold rule (appends, submissions,
// approvals, drafts); replaying recorded actions reproduces the recorded
// outcome exactly, absorption included, because every later recorded
// count assumes it.
//
// What is pinned here, on the real Splendor setup, using those exact
// recorded shapes:
//   - a legacy ledger carrying both foreign absorptions imports through
//     foldLog (the recorded-history fold) without throwing, landing on
//     the absorbed counts the old fold produced;
//   - stateAtEntry reconstructs EVERY entry index without throwing and
//     the full reconstruction equals the live state — the read path that
//     500'd;
//   - redactEntries (the /ledger serving path) serves the whole ledger
//     for a player and for the GM without throwing;
//   - replayEntry reproduces the foreign entry's recorded outcome;
//   - the LIVE fold still refuses a fresh foreign spawn, state
//     untouched, and still accepts a matching one.
//
// Run:  node test/supplyreplay.test.js

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyEvent,
  appendAction,
  foldLog,
  stateAtEntry,
  replayEntry,
  redactEntries,
  canonicalJson,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const splendor = JSON.parse(
  fs.readFileSync(path.join(here, '..', 'setups', 'splendor.json'), 'utf8')
);

// --- Build the legacy ledger, in stored shape ---------------------------
// Entry 0 is the setup script, exactly as a stored ledger records it.
let seq = 0;
const act = (entrySeq, type, actor, payload) => ({
  seq: seq++, entrySeq, id: null, key: null, type, actor,
  payload: structuredClone(payload), at: 1000 + seq,
});
const entry = (entrySeq, actor, actions) => ({
  seq: entrySeq, actor, open: false, admin: false,
  closedBy: actor, closedAt: 2000 + entrySeq, actions,
});

const setupActions = splendor.events.map((ev) =>
  act(0, ev.type, 'setup', ev.payload || {}));
const entries = [
  entry(0, 'setup', setupActions),
  // t-0a05c90e seq 96, verbatim shape: Tyler puts an Onyx into his
  // Emerald pool (the old fold absorbed it as Emerald stock).
  entry(1, 'Tyler', [act(1, 'piece_spawned', 'Tyler',
    { fromSupply: 'gem-onyx', to: { component: 'p1-gems-emerald' } })]),
  // t-986f8049 seq 145, verbatim shape: Jacob puts an Emerald into his
  // Ruby pool.
  entry(2, 'Jacob', [act(2, 'piece_spawned', 'Jacob',
    { fromSupply: 'gem-emerald', to: { component: 'p2-gems-ruby' } })]),
  // t-0a05c90e seq 97, the GM correction: back out of the Emerald pool
  // (whose stock now notionally holds the token) into the Onyx pool.
  entry(3, 'Muse', [act(3, 'piece_spawned', 'Muse',
    { fromSupply: 'p1-gems-emerald', to: { component: 'p1-gems-onyx' } })]),
  // An ordinary matching take afterwards.
  entry(4, 'Tyler', [act(4, 'piece_spawned', 'Tyler',
    { fromSupply: 'gem-sapphire', to: { component: 'p1-gems-sapphire' } })]),
];

// --- foldLog: the recorded-history import fold --------------------------
let runtime = null;
let foldError = null;
try {
  runtime = foldLog(splendor, 't-supplyreplay', entries);
} catch (e) {
  foldError = e;
}
assert(!foldError, `legacy ledger folds through foldLog without throwing${foldError ? ` (threw: ${foldError.message})` : ''}`);

if (runtime) {
  const remaining = (id) => runtime.state.components[id].remaining;
  assert(remaining('gem-onyx') === 3, 'bank Onyx counted down by the foreign take (4 → 3)');
  assert(remaining('p1-gems-emerald') === 0, 'Emerald pool: absorbed +1, corrected −1 → 0');
  assert(remaining('p1-gems-onyx') === 1, 'Onyx pool holds the corrected token (1)');
  assert(remaining('gem-emerald') === 3, 'bank Emerald counted down by Jacob’s foreign take (4 → 3)');
  assert(remaining('p2-gems-ruby') === 1, 'Ruby pool holds Jacob’s absorbed Emerald as stock (1)');
  assert(remaining('gem-sapphire') === 3 && remaining('p1-gems-sapphire') === 1,
    'the ordinary matching take after the foreign entries folded normally');

  // --- stateAtEntry: the reconstruction behind every ledger read ------
  let reconError = null;
  let reconOk = true;
  try {
    for (let i = 0; i <= runtime.entries.length; i++) stateAtEntry(runtime, i);
  } catch (e) {
    reconOk = false; reconError = e;
  }
  assert(reconOk, `stateAtEntry reconstructs every index without throwing${reconError ? ` (threw: ${reconError.message})` : ''}`);
  if (reconOk) {
    assert(
      canonicalJson(stateAtEntry(runtime, runtime.entries.length)) === canonicalJson(runtime.state),
      'full reconstruction from the checkpoint chain equals the live state'
    );
    const beforeForeign = stateAtEntry(runtime, 1);
    assert(beforeForeign.components['p1-gems-emerald'].remaining === 0,
      'state before the foreign entry has the Emerald pool empty');
    const afterForeign = stateAtEntry(runtime, 2);
    assert(afterForeign.components['p1-gems-emerald'].remaining === 1,
      'state after the foreign entry carries the absorbed stock (Emerald pool 1)');
  }

  // --- redactEntries: the /ledger serving path that returned 500 ------
  for (const reader of ['Tyler', 'Muse']) {
    let served = null; let err = null;
    try { served = redactEntries(runtime, runtime.entries, reader); } catch (e) { err = e; }
    assert(!err && served && served.length === runtime.entries.length,
      `redactEntries serves the full ledger to ${reader} without throwing${err ? ` (threw: ${err.message})` : ''}`);
  }

  // --- replayEntry reproduces the recorded outcome --------------------
  const replayed = replayEntry(runtime.entries[1], stateAtEntry(runtime, 1));
  assert(replayed.components['p1-gems-emerald'].remaining === 1,
    'replayEntry reproduces the foreign entry’s recorded absorption');

  // --- The LIVE fold still refuses (the fix itself survives) ----------
  const liveForeign = appendAction(runtime, {
    type: 'piece_spawned', actor: 'Tyler',
    payload: { fromSupply: 'gem-ruby', to: { component: 'p1-gems-emerald' } },
  });
  assert(!liveForeign.ok && /cannot go into supply/.test(liveForeign.error || ''),
    'a fresh foreign spawn is still refused by the live fold');
  assert(remaining('p1-gems-emerald') === 0 && remaining('gem-ruby') === 4,
    'the refused live spawn left every count untouched');
  const liveMatching = appendAction(runtime, {
    type: 'piece_spawned', actor: 'Tyler',
    payload: { fromSupply: 'gem-emerald', to: { component: 'p1-gems-emerald' } },
  });
  assert(liveMatching.ok && remaining('p1-gems-emerald') === 1,
    'a fresh matching spawn still folds live');

  // --- The split, pinned at the applyEvent seam -----------------------
  const scratch = stateAtEntry(runtime, runtime.entries.length);
  const foreign = {
    type: 'piece_spawned', actor: 'Tyler',
    payload: { fromSupply: 'gem-ruby', to: { component: 'p1-gems-sapphire' } },
  };
  assert(!applyEvent(structuredClone(scratch), structuredClone(foreign)).ok,
    'applyEvent without opts refuses the foreign spawn');
  assert(applyEvent(structuredClone(scratch), structuredClone(foreign), { replay: true }).ok,
    'applyEvent with { replay: true } reproduces it as recorded history');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nall supply-replay assertions passed');
process.exit(failures ? 1 : 0);
