// Board Game Sandbox — scripted end-to-end test (Node stdlib only).
//
// Boots the local dev server on a scratch port and exercises the GENERIC
// model through the public HTTP API:
//
//   - a table is created from a setup (a script of generic setup movements);
//   - the ledger groups actions into PER-TURN entries, each carrying a
//     prevState snapshot; folding an entry's actions over its prevState
//     reproduces the next entry's prevState, and the final entry reproduces
//     the server's stored current state exactly;
//   - freedom of play: the "wrong" player moving someone else's piece is
//     ACCEPTED and logged — the engine enforces no turns and no wins;
//   - the old per-game vocabulary (submit_turn, game definitions) is gone;
//   - idempotency, events-since-N catch-up, counters, markers, annotations
//     and per-turn undo all behave;
//   - GM-table durability (regression for the 14 Dec 2026 incident): a
//     player undo cannot revert a GM ruling, and while a submitted turn
//     awaits approval no other player may move or submit.
//   - GM-table turn submission: a player's turn is drafted locally and
//     submitted as ONE batch (POST /submit-turn) — the batch becomes a
//     pending entry only if it folds cleanly onto the current public
//     state; one-at-a-time player movements are refused outright.
//   - The single-trip GM ruling (POST /gm-rule over GET /gm-context):
//     one plan — verdict, bookkeeping, final say, end of the GM turn —
//     applied atomically and refused when its baseEventCount is stale.
//   - Simultaneous phases on GM tables: the GM declares an awaiting
//     set (markers.awaiting), its members submit in any order, the
//     completed phase locks, gm-context lists every pending turn, and
//     one gm-rule plan with a verdicts list rules the whole phase.
//   - The combined sync read (GET /sync over the table stamps): a
//     no-change answer carries no state; a changed answer carries
//     state + ledger delta + new actions in one payload, redacted per
//     viewer; a submission moves the pending version so the GM's poll
//     wakes; the directory rows come from the same stamps.
//
//   node test/e2e.js
//
// By default it boots the local Node server on a scratch port. Set
// BGS_BASE_URL to run the identical assertions against an already-running
// server instead — e.g. the Cloudflare shape under `wrangler dev`:
//
//   wrangler dev --port 18799
//   BGS_BASE_URL=http://127.0.0.1:18799 node test/e2e.js

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replayEntry } from '../shared/engine.js';
import { usernameFromSearch } from '../web/url-params.js';

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18777 + Math.floor(Math.random() * 200);
const EXTERNAL_BASE = process.env.BGS_BASE_URL || null;
const BASE = EXTERNAL_BASE || `http://127.0.0.1:${PORT}`;

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log(`  ok — ${msg}`);
  } else {
    failures++;
    console.log(`  FAIL — ${msg}`);
  }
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

// The state-shaped part of a raw state, in the same shape the server's
// summary returns (minus the ledger bookkeeping block).
function stateShape(state) {
  return {
    tableId: state.tableId,
    setupId: state.setupId,
    setupName: state.setupName,
    seats: Object.values(state.seats),
    components: Object.values(state.components),
    pieces: state.pieces,
    markers: state.markers,
    eventCount: state.eventCount,
    pieceSeq: state.pieceSeq,
  };
}

async function req(method, pathName, body, headers = {}) {
  const res = await fetch(BASE + pathName, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// Raw-text variant for the served web pages (the create/name pages and
// the table page's header shape are part of the contract too).
async function reqText(pathName) {
  const res = await fetch(BASE + pathName);
  return { status: res.status, text: await res.text() };
}
const bearer = (token) => ({ authorization: `Bearer ${token}` });

const send = (tableId, type, actor, payload = {}, key) =>
  req('POST', `/api/tables/${tableId}/events`, {
    type,
    actor,
    payload,
    idempotencyKey: key || `test-${Math.random().toString(36).slice(2)}`,
  });

// A player's whole turn, submitted as one batch — the only way a
// non-GM player's movements enter a GM-run table.
const submitTurn = (tableId, actor, actions, key) =>
  req('POST', `/api/tables/${tableId}/submit-turn`, {
    actor,
    actions,
    idempotencyKey: key || `submit-${Math.random().toString(36).slice(2)}`,
  });

const getState = async (t, as) =>
  (await req('GET', `/api/tables/${t}${as ? `?as=${encodeURIComponent(as)}` : ''}`)).data;
const getLedger = async (t, as) =>
  (await req('GET', `/api/tables/${t}/ledger${as ? `?as=${encodeURIComponent(as)}` : ''}`)).data.entries;
const getEvents = async (t, since = -1) =>
  (await req('GET', `/api/tables/${t}/events?since=${since}`)).data;

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(BASE + '/');
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const server = EXTERNAL_BASE
  ? null
  : spawn('node', [path.join(appRoot, 'local/server.js')], {
      env: { ...process.env, PORT: String(PORT) },
      stdio: 'pipe',
    });

try {
  await waitForServer();
  console.log(
    EXTERNAL_BASE
      ? `testing against ${EXTERNAL_BASE} — exercising the generic movement model…`
      : 'server up — exercising the generic movement model…'
  );

  // --- the old per-game API is gone ------------------------------------------
  let r = await req('POST', '/api/tables', { gameId: 'tic-tac-toe' });
  assert(r.status === 400, 'creating a table by "gameId" is rejected — setups only');

  // --- create a table from the bundled tic-tac-toe SETUP ----------------------
  const created = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  assert(created.status === 201 && created.data.tableId, 'table created from setup');
  const t = created.data.tableId;

  let state = await getState(t);
  assert(state.setupName === 'Tic-Tac-Toe', 'state names the setup, not a game definition');
  assert(!('machineState' in state) && !('currentSeat' in state), 'no state machine in the state summary');
  const board = state.components.find((c) => c.id === 'board');
  const xSupply = state.components.find((c) => c.id === 'x-supply');
  assert(board && board.kind === 'grid' && board.rows === 3 && board.cols === 3, 'setup added a 3×3 grid');
  assert(xSupply && xSupply.remaining === 5, 'setup added the X supply with 5 pieces');
  assert(state.seats.every((s) => s.username === null), 'both seats empty');
  assert(Object.keys(state.pieces).length === 0, 'no pieces on the table yet');
  assert(state.eventCount === 3, 'the 3 setup movements were applied');
  assert(state.ledger.entryCount === 1 && state.ledger.openEntry === null,
    'setup script is one closed ledger entry');

  // --- the setup entry carries a prevState snapshot ----------------------------
  let entries = await getLedger(t);
  assert(entries.length === 1 && entries[0].actor === 'setup', 'entry 0 belongs to "setup"');
  assert(entries[0].actions.length === 3 && entries[0].open === false, 'setup entry holds its 3 movements, closed');
  assert(Object.keys(entries[0].prevState.components).length === 0 && entries[0].prevState.eventCount === 0,
    'setup entry prevState is the empty table');

  // --- seating: usernames unique per table (identity only, no turn rights) -----
  r = await send(t, 'seat_claimed', 'alice', { seat: 'X', username: 'alice' });
  assert(r.status === 200 && r.data.seq === 3 && r.data.entrySeq === 1, 'alice claims seat X (action 3, entry 1)');

  r = await send(t, 'seat_claimed', 'alice', { seat: 'O', username: 'alice' });
  assert(r.status === 400, 'alice cannot hold a second seat (username unique per table)');

  r = await send(t, 'seat_claimed', 'bob', { seat: 'X', username: 'bob' });
  assert(r.status === 400, 'bob cannot take the already-claimed seat X');

  entries = await getLedger(t);
  assert(entries.length === 2 && entries[1].admin === true && entries[1].open === false,
    'a seat claim is a standalone admin entry — the rejected claims added nothing');
  state = await getState(t);
  assert(state.ledger.openEntry === null,
    'no turn entry is open after seat claims (seating is admin, never a turn)');

  r = await send(t, 'seat_claimed', 'bob', { seat: 'O', username: 'bob' });
  assert(r.status === 200 && r.data.entrySeq === 2, 'bob claims seat O (entry 2)');

  // --- alice's turn: spawn + move, grouped in ONE entry -------------------------
  const spawnKey = 'alice-spawn-1';
  r = await send(t, 'piece_spawned', 'alice', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } }, spawnKey);
  assert(r.status === 200, 'alice spawns a cross onto cell 1');
  const spawnSeq = r.data.seq;
  const feed = await getEvents(t);
  const spawnAction = feed.events.find((a) => a.seq === spawnSeq);
  const pieceId = spawnAction.payload.pieceId;
  assert(typeof pieceId === 'string' && pieceId.length > 0, 'spawn action records the piece id it created');
  assert(spawnAction.entrySeq === 3, 'alice\'s spawn opened entry 3 (bob\'s claim entry closed)');

  state = await getState(t);
  assert(state.components.find((c) => c.id === 'x-supply').remaining === 4, 'supply decremented to 4');
  assert(state.pieces[pieceId].location.cell === 0, 'piece is on cell 1 in the stored state');

  r = await send(t, 'piece_moved', 'alice', { pieceId, to: { component: 'board', cell: 4 } });
  assert(r.status === 200 && r.data.entrySeq === 3, 'alice moves her cross — same entry 3');

  entries = await getLedger(t);
  assert(entries[3].actor === 'alice' && entries[3].actions.map((a) => a.type).join(',') === 'piece_spawned,piece_moved',
    'entry 3 groups alice\'s spawn + move as one turn');
  assert(Object.keys(entries[3].prevState.pieces).length === 0,
    'entry 3 prevState predates the spawn (snapshot at turn start)');
  assert(entries[3].actions[1].payload.from.cell === 0, 'move action records where the piece came from');
  assert(entries[2].open === false, 'bob\'s admin entry is closed (a claim never opens a turn)');

  // --- freedom of play: the "wrong" player moves alice's piece — ACCEPTED -------
  r = await send(t, 'piece_moved', 'bob', { pieceId, to: { component: 'board', cell: 8 } });
  assert(r.status === 200 && r.data.entrySeq === 4,
    'bob moves ALICE\'s piece and it is accepted (no turn enforcement)');
  state = await getState(t);
  assert(state.pieces[pieceId].location.cell === 8, 'the piece really moved to cell 9');
  entries = await getLedger(t);
  assert(entries[4].actor === 'bob' && entries[4].actions[0].actor === 'bob',
    'bob\'s move is logged under bob\'s own entry');

  // --- end_turn closes the open entry --------------------------------------------
  r = await req('POST', `/api/tables/${t}/end-turn`, { actor: 'bob', idempotencyKey: 'bob-end-1' });
  assert(r.status === 200 && r.data.closedEntrySeq === 4, 'end_turn closes bob\'s entry 4');
  r = await req('POST', `/api/tables/${t}/end-turn`, { actor: 'bob', idempotencyKey: 'bob-end-1' });
  assert(r.status === 200 && r.data.duplicate === true && r.data.closedEntrySeq === 4,
    'repeated end_turn key is a duplicate, closes nothing new');
  state = await getState(t);
  assert(state.ledger.openEntry === null, 'no open entry after end_turn');

  // --- a GM annotation is its own entry -------------------------------------------
  r = await send(t, 'annotation', 'claudia', { text: 'GM: bob moving alice\'s cross stands — this table plays freeform.' });
  assert(r.status === 200 && r.data.entrySeq === 5, 'GM annotation opens a GM entry (entry 5)');

  // --- a marker is set by hand; the engine just stores it ---------------------------
  r = await send(t, 'marker_set', 'alice', { key: 'current_turn', value: 'alice' });
  assert(r.status === 200 && r.data.entrySeq === 6, 'alice sets the current_turn marker (entry 6)');
  state = await getState(t);
  assert(state.markers.current_turn === 'alice', 'marker stored in state, uninterpreted');

  // --- a rejected movement must not open or close any entry --------------------------
  r = await send(t, 'piece_moved', 'bob', { pieceId: 'no-such-piece', to: { component: 'board', cell: 1 } });
  assert(r.status === 400, 'moving an unknown piece is rejected');
  entries = await getLedger(t);
  assert(entries.length === 7 && entries[6].open === true && entries[6].actor === 'alice',
    'the failed movement left the ledger untouched (alice\'s entry still open)');

  // --- the old vocabulary is gone ------------------------------------------------------
  r = await send(t, 'submit_turn', 'alice');
  assert(r.status === 400, '"submit_turn" is not a movement — rejected as unknown');

  // --- idempotency: replaying alice's spawn key changes nothing -------------------------
  const before = await getEvents(t);
  r = await send(t, 'piece_spawned', 'alice', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } }, spawnKey);
  assert(r.status === 200 && r.data.duplicate === true && r.data.seq === spawnSeq && r.data.entrySeq === 3,
    'duplicate idempotency key returns the original action, no new entry or action');
  const after = await getEvents(t);
  assert(after.events.length === before.events.length, 'action count unchanged after duplicate');

  // --- per-turn verification: folding each entry reproduces the next prevState ------------
  entries = await getLedger(t);
  state = await getState(t);
  let chainOk = true;
  for (let i = 0; i < entries.length; i++) {
    const folded = replayEntry(entries[i]);
    const expected = i + 1 < entries.length ? entries[i + 1].prevState : null;
    if (expected && canon(folded) !== canon(expected)) chainOk = false;
    if (!expected && canon(stateShape(folded)) !== canon(stateShape(state))) chainOk = false;
  }
  assert(chainOk, 'every entry folds from its prevState to the next entry\'s prevState; the final entry reproduces the stored current state');
  assert(entries.every((e) => e.prevState && typeof e.prevState === 'object'),
    'every ledger entry carries its prevState snapshot');

  // --- gapless action seqs + events-since-N ----------------------------------------------
  const flat = entries.flatMap((e) => e.actions);
  assert(flat.every((a, i) => a.seq === i), `action seqs are gapless 0..${flat.length - 1} across entries`);
  assert(state.eventCount === flat.length, 'state eventCount matches the ledger action total');
  const tail = await getEvents(t, flat.length - 3);
  assert(tail.events.length === 2 && tail.latest === flat.length - 1,
    'events-since-N returns exactly the missed tail');

  // --- undo: reverting an entry restores its prevState --------------------------------------
  r = await req('POST', `/api/tables/${t}/undo`, { actor: 'alice' });
  assert(r.status === 200 && r.data.revertedEntrySeq === 6, 'undo reverts alice\'s open marker entry');
  state = await getState(t);
  assert(state.markers.current_turn === undefined, 'the marker is gone — state restored to the entry\'s prevState');
  assert(state.ledger.entryCount === 6, 'the reverted entry was dropped from the ledger');
  r = await req('POST', `/api/tables/${t}/undo`, { actor: 'alice' });
  assert(r.status === 200 && r.data.revertedEntrySeq === 5, 'a second undo reverts the GM annotation entry');
  state = await getState(t);
  const remaining = (await getLedger(t)).flatMap((e) => e.actions);
  assert(state.eventCount === remaining.length, 'after undos, state still matches the surviving ledger');

  // --- incremental ledger reads (?since=<actionSeq>) ------------------------------
  // The polling client no longer re-downloads the whole ledger on every
  // change: it asks only for the entries that changed since its action
  // watermark, plus ALWAYS the final entry (the only one that can change
  // without gaining an action — end_turn closes it in place).
  const getLedgerPage = async (since) =>
    (await req('GET', `/api/tables/${t}/ledger?since=${since}`)).data;

  let page = await getLedgerPage(7); // watermark at the latest action (seq 7)
  assert(page.entries.length === 1 && page.entries[0].seq === 4,
    'ledger?since=<latest> returns only the final entry');
  assert(Array.isArray(page.pending) && page.pending.length === 0,
    'the incremental ledger read still carries the pending list');

  page = await getLedgerPage(4);
  assert(page.entries.map((e) => e.seq).join(',') === '3,4',
    'ledger?since=4 returns exactly the entries holding newer actions (3 and 4)');

  page = await getLedgerPage(-1);
  assert(page.entries.length === 5, 'ledger?since=-1 returns the full ledger');
  assert((await getLedger(t)).length === 5,
    'ledger without ?since still returns the full ledger (unchanged contract)');

  // A growing open entry is re-sent whole, so a client merging by entry
  // seq sees the growth: alice opens entry 5 with one spawn, then extends
  // it with a second.
  r = await send(t, 'piece_spawned', 'alice', { fromSupply: 'x-supply', to: { component: 'board', cell: 1 } });
  assert(r.status === 200 && r.data.seq === 8 && r.data.entrySeq === 5, 'alice opens entry 5 (action 8)');
  page = await getLedgerPage(7);
  assert(page.entries.length === 1 && page.entries[0].seq === 5 && page.entries[0].open === true
    && page.entries[0].actions.length === 1,
    'since the old watermark, only the new open entry comes back');
  r = await send(t, 'piece_spawned', 'alice', { fromSupply: 'x-supply', to: { component: 'board', cell: 2 } });
  assert(r.status === 200 && r.data.seq === 9 && r.data.entrySeq === 5, 'alice extends entry 5 (action 9)');
  page = await getLedgerPage(8);
  assert(page.entries.length === 1 && page.entries[0].seq === 5 && page.entries[0].actions.length === 2,
    'the grown open entry is re-sent whole on the next incremental read');

  // A pure end_turn adds no action, yet the incremental read still
  // delivers the just-closed final entry.
  r = await req('POST', `/api/tables/${t}/end-turn`, { actor: 'alice', idempotencyKey: 'alice-end-incr' });
  assert(r.status === 200 && r.data.closedEntrySeq === 5, 'end_turn closes entry 5');
  page = await getLedgerPage(9); // watermark at the latest action — nothing newer exists
  assert(page.entries.length === 1 && page.entries[0].seq === 5 && page.entries[0].open === false,
    'after a pure end_turn, the incremental read still returns the final entry, now closed');

  // --- second table: counters and a free zone, all one player's turn ---------------------------
  const setup2 = {
    id: 'counter-test',
    name: 'Counter Test',
    events: [
      { type: 'component_added', payload: { component: { id: 'gems', kind: 'counter', label: 'Gems', value: 2, min: 0, max: 10 } } },
      { type: 'component_added', payload: { component: { id: 'table', kind: 'zone', label: 'Table' } } },
    ],
  };
  const created2 = await req('POST', '/api/tables', { setup: setup2 });
  assert(created2.status === 201, 'second table created from an inline setup');
  const t2 = created2.data.tableId;

  r = await send(t2, 'counter_changed', 'dave', { counterId: 'gems', delta: 3 });
  assert(r.status === 200, 'dave bumps the gem counter by +3');
  r = await send(t2, 'counter_changed', 'dave', { counterId: 'gems', value: 9 });
  assert(r.status === 200, 'dave sets the gem counter to 9');
  r = await send(t2, 'counter_changed', 'dave', { counterId: 'gems', delta: 5 });
  assert(r.status === 200, 'dave bumps past the cap');
  let state2 = await getState(t2);
  assert(state2.components.find((c) => c.id === 'gems').value === 10, 'counter clamped at its declared max (10)');
  r = await send(t2, 'counter_changed', 'dave', { counterId: 'gems', delta: -25 });
  state2 = await getState(t2);
  assert(state2.components.find((c) => c.id === 'gems').value === 0, 'counter clamped at its declared min (0)');

  r = await send(t2, 'piece_spawned', 'dave', { piece: { label: '★', kind: 'star' }, to: { component: 'table', x: 0.5, y: 0.5 } });
  assert(r.status === 200, 'dave spawns a fresh piece into the free zone');
  const feed2 = await getEvents(t2);
  const star = feed2.events.find((a) => a.type === 'piece_spawned');
  r = await send(t2, 'piece_moved', 'dave', { pieceId: star.payload.pieceId, to: { component: 'table', x: 0.25, y: 0.75 } });
  assert(r.status === 200, 'dave moves the piece within the free zone');
  state2 = await getState(t2);
  const starPiece = state2.pieces[star.payload.pieceId];
  assert(starPiece.location.x === 0.25 && starPiece.location.y === 0.75, 'free-zone position stored as given');

  const entries2 = await getLedger(t2);
  assert(entries2.length === 2 && entries2[1].actor === 'dave' && entries2[1].actions.length === 6,
    'all six of dave\'s movements grouped into his single turn entry');
  const folded2 = replayEntry(entries2[1]);
  assert(canon(stateShape(folded2)) === canon(stateShape(state2)),
    'folding dave\'s entry over its prevState reproduces table 2\'s stored state');

  // --- removing a piece returns it to its supply ----------------------------------------------
  const created3 = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const t3 = created3.data.tableId;
  r = await send(t3, 'piece_spawned', 'erin', { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } });
  const feed3 = await getEvents(t3);
  const erinPiece = feed3.events.find((a) => a.type === 'piece_spawned').payload.pieceId;
  r = await send(t3, 'piece_removed', 'erin', { pieceId: erinPiece });
  assert(r.status === 200, 'erin removes her piece');
  const state3 = await getState(t3);
  assert(Object.keys(state3.pieces).length === 0 && state3.components.find((c) => c.id === 'o-supply').remaining === 5,
    'piece gone and the supply count restored');

  // --- GM-run tables: seating gates, pending turns, approval -------------------
  const BRIEF = 'Tic-Tac-Toe. Standard rules, three in a row wins. House rule: no corner openings. GM verifies every turn before it lands.';
  r = await req('POST', '/api/tables', { setupId: 'tic-tac-toe', gm: true });
  assert(r.status === 400, 'creating a GM table without a gmUsername is rejected');
  const createdGm = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe',
    gm: true,
    gmUsername: 'gina',
    brief: BRIEF,
  });
  assert(createdGm.status === 201 && createdGm.data.tableId, 'GM table created with a named GM and a brief');
  const tg = createdGm.data.tableId;

  let gstate = await getState(tg);
  assert(gstate.gmMode === true && gstate.gmUsername === 'gina', 'state reports GM mode and the GM username');
  assert(gstate.brief === BRIEF, 'the game brief is stored and returned on state reads');

  // Seating is admin on GM tables too; with no marker set, nobody can move.
  r = await send(tg, 'seat_claimed', 'henry', { seat: 'X', username: 'henry' });
  assert(r.status === 200, 'henry claims seat X on the GM table');
  let gentries = await getLedger(tg);
  assert(gentries.length === 2 && gentries[1].admin === true && gentries[1].open === false,
    'the claim is an admin entry on the GM table too — not a turn');
  r = await send(tg, 'piece_spawned', 'henry', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  assert(r.status === 400 && /not accepted one at a time/.test(r.data.error || ''),
    'a player movement sent one at a time is refused — turns are drafted locally and submitted whole');
  r = await submitTurn(tg, 'henry', [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } }]);
  assert(r.status === 400 && /GM has not passed play/.test(r.data.error || ''),
    'with no turn marker set, even a seated player cannot submit a turn — the GM must pass play first');

  // GM passes play to ivan, who holds no seat yet: the seat gate fires.
  r = await send(tg, 'marker_set', 'gina', { key: 'current_turn', value: 'ivan' });
  assert(r.status === 200 && !r.data.pending, 'the GM sets the turn marker — it lands immediately, as a ruling');
  gstate = await getState(tg);
  assert(gstate.markers.current_turn === 'ivan', 'the GM\'s marker is public at once');
  r = await submitTurn(tg, 'ivan', [{ type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } } }]);
  assert(r.status === 400 && /holds no seat/.test(r.data.error || ''),
    'an unseated player cannot submit a turn with movements on a GM table');

  // ivan claims seat O; henry (seated, but play is with ivan) is marker-gated.
  r = await send(tg, 'seat_claimed', 'ivan', { seat: 'O', username: 'ivan' });
  assert(r.status === 200, 'ivan claims seat O');
  r = await submitTurn(tg, 'henry', [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } }]);
  assert(r.status === 400 && /not your turn/.test(r.data.error || ''),
    'a seated player the GM has not passed play to cannot submit a turn');

  // ivan drafts his turn locally (nothing reaches the server while he
  // drafts) and submits it as ONE batch: it becomes a PENDING turn,
  // invisible to the public. The batch's second action moves the piece
  // the first one spawns — addressed by the id the fold over the
  // current public state resolves, exactly as ivan's local fold did.
  const ivanState = await getState(tg);
  const ivanPiece = `p${ivanState.pieceSeq + 1}`;
  r = await submitTurn(tg, 'ivan', [
    { type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } } },
    { type: 'piece_moved', payload: { pieceId: ivanPiece, to: { component: 'board', cell: 0 } } },
  ], 'ivan-batch-1');
  assert(r.status === 200 && !!r.data.pendingId, 'ivan\'s submitted batch becomes a pending turn');
  const pendingId = r.data.pendingId;
  gstate = await getState(tg);
  assert(Object.keys(gstate.pieces).length === 0 &&
    gstate.components.find((c) => c.id === 'o-supply').remaining === 5,
    'public state is untouched by the pending turn (no piece, supply intact)');
  assert(gstate.pending.length === 0, 'an anonymous read sees no pending entries');
  gentries = await getLedger(tg);
  assert(gentries.every((e) => e.admin || e.actor !== 'ivan' ||
    (e.actions.length === 1 && e.actions[0].type === 'annotation')),
    'the public ledger has no ivan turn entry yet (only his admin claim and the submission note)');
  const feedG = await getEvents(tg);
  assert(!feedG.events.some((a) => a.type === 'piece_spawned'),
    'the public events feed carries no pending actions');

  // The submission itself IS public, immediately: a standalone ledger
  // note — "<name> submitted a move", signal 'turn_submitted' — naming
  // only the submitter (none of the turn's actions), visible to
  // everyone at the table while the turn itself stays invisible
  // pending the GM's ruling.
  const noteOf = (entries) => entries.find((e) =>
    e.actions.length === 1 && e.actions[0].type === 'annotation' &&
    e.actions[0].payload && e.actions[0].payload.signal === 'turn_submitted');
  const subNote = noteOf(gentries);
  assert(subNote && subNote.actor === 'ivan' && subNote.open === false &&
    subNote.actions[0].text === 'ivan submitted a move' &&
    subNote.actions[0].actor === 'ivan',
    'the submission appends a public ledger note: "ivan submitted a move" (signal turn_submitted)');
  assert(!!noteOf(await getLedger(tg, 'ivan')) && !!noteOf(await getLedger(tg, 'henry')),
    'the submission note reads the same for the submitter and the opponent');
  assert(feedG.events.some((a) => a.type === 'annotation' &&
    a.payload && a.payload.signal === 'turn_submitted'),
    'the events feed carries the submission note at once');

  const ivanView = await getState(tg, 'ivan');
  assert(ivanView.pending.length === 1 && ivanView.pending[0].actions.length === 2,
    'the actor sees their own pending entry with both batched actions');
  assert(ivanView.pending[0].actions[0].payload.pieceId === ivanPiece,
    'the submitted spawn resolved the piece id it creates');
  assert(ivanView.pending[0].open === false && ivanView.pending[0].status === 'pending',
    'a submitted batch is a closed pending entry awaiting approval (the shape the GM connector works with)');
  const ginaView = await getState(tg, 'gina');
  assert(ginaView.pending.length === 1 && ginaView.pending[0].id === pendingId,
    'the GM sees the pending entry');
  const henryView = await getState(tg, 'henry');
  assert(henryView.pending.length === 0, 'another player cannot see ivan\'s pending entry');

  // While it awaits approval, ivan cannot stack a second submission on
  // top of it — and nothing can dribble in one movement at a time.
  r = await submitTurn(tg, 'ivan', [{ type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 1 } } }]);
  assert(r.status === 400 && /still waiting for GM approval/.test(r.data.error || ''),
    'ivan cannot submit a second turn while his first awaits approval');
  r = await send(tg, 'piece_spawned', 'ivan', { fromSupply: 'o-supply', to: { component: 'board', cell: 1 } });
  assert(r.status === 400 && /not accepted one at a time/.test(r.data.error || ''),
    'ivan cannot add a movement one at a time while his turn awaits approval');

  // Only the GM can reject, and a reason is required.
  r = await req('POST', `/api/tables/${tg}/reject-turn`, { actor: 'henry', pendingId, text: 'not allowed' });
  assert(r.status === 400, 'a non-GM cannot reject a turn');
  r = await req('POST', `/api/tables/${tg}/reject-turn`, { actor: 'gina', pendingId });
  assert(r.status === 400, 'a rejection without a reason is refused');
  r = await req('POST', `/api/tables/${tg}/reject-turn`, {
    actor: 'gina',
    pendingId,
    text: 'GM: a nought cannot open on the corner in this house game — play again.',
  });
  assert(r.status === 200 && r.data.rejectedPendingId === pendingId,
    'the GM rejects ivan\'s turn with a reason');
  gstate = await getState(tg);
  assert(Object.keys(gstate.pieces).length === 0, 'the rejected turn never entered public state');
  const ivanAfter = await getState(tg, 'ivan');
  const rejected = ivanAfter.pending.find((p) => p.id === pendingId);
  assert(rejected && rejected.status === 'rejected' && rejected.rejection && /corner/.test(rejected.rejection.text),
    'ivan can see his rejected turn and the GM\'s reason');
  assert(rejected.actions.some((a) => a.type === 'annotation' && a.actor === 'gina'),
    'the reason is recorded as a GM annotation inside the rejected entry');
  assert((await getLedger(tg)).some((e) => e.seq === subNote.seq &&
    e.actions[0].text === 'ivan submitted a move'),
    'the submission note survives the rejection unchanged (it records that a submission happened)');

  // ivan plays again; the GM approves and the turn lands publicly.
  r = await submitTurn(tg, 'ivan', [{ type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } } }], 'ivan-batch-2');
  assert(r.status === 200 && !!r.data.pendingId && r.data.pendingId !== pendingId,
    'ivan submits a fresh pending turn after the rejection');
  const pending2 = r.data.pendingId;
  r = await req('POST', `/api/tables/${tg}/approve-turn`, { actor: 'ivan', pendingId: pending2 });
  assert(r.status === 400, 'a non-GM cannot approve a turn');
  r = await req('POST', `/api/tables/${tg}/approve-turn`, { actor: 'gina', pendingId: pending2 });
  assert(r.status === 200 && typeof r.data.approvedEntrySeq === 'number', 'the GM approves ivan\'s turn');
  gstate = await getState(tg);
  const landed = Object.values(gstate.pieces);
  assert(landed.length === 1 && landed[0].location.cell === 4 &&
    gstate.components.find((c) => c.id === 'o-supply').remaining === 4,
    'approval folds the turn into public state (piece on the centre, supply decremented)');
  gentries = await getLedger(tg);
  const approvedEntry = gentries[r.data.approvedEntrySeq];
  assert(approvedEntry && approvedEntry.actor === 'ivan' &&
    approvedEntry.approvedFrom === pending2 && approvedEntry.open === false,
    'the approved turn is a normal public ledger entry under ivan\'s name');
  const foldedG = replayEntry(approvedEntry);
  assert(canon(stateShape(foldedG)) === canon(stateShape(gstate)),
    'folding the approved entry over its prevState reproduces the public state');
  const ginaAfter = await getState(tg, 'gina');
  assert(ginaAfter.pending.every((p) => p.id !== pending2),
    'the approved entry leaves the pending list');
  {
    // Both submissions announced themselves; both notes survive the
    // approval, and the second note precedes the turn it announced.
    const notes = gentries.filter((e) =>
      e.actions.length === 1 && e.actions[0].type === 'annotation' &&
      e.actions[0].payload && e.actions[0].payload.signal === 'turn_submitted');
    assert(notes.length === 2 && notes.every((e) => e.actor === 'ivan' &&
      e.actions[0].text === 'ivan submitted a move'),
      'each submission left its own public note; both survive the approval');
    assert(notes[1].seq < approvedEntry.seq,
      'the second submission note precedes the approved turn it announced');
  }

  // The GM's own movements and markers are rulings: they land immediately.
  r = await send(tg, 'piece_moved', 'gina', { pieceId: landed[0].id, to: { component: 'board', cell: 8 } });
  assert(r.status === 200 && !r.data.pending, 'the GM moves a piece directly — nothing pending');
  gstate = await getState(tg);
  assert(Object.values(gstate.pieces)[0].location.cell === 8, 'the GM\'s movement is public at once');
  r = await send(tg, 'marker_set', 'gina', { key: 'current_turn', value: 'henry' });
  assert(r.status === 200, 'the GM passes play on');
  gstate = await getState(tg);
  assert(gstate.markers.current_turn === 'henry', 'the turn marker now names henry');

  // A batch with an illegal action is rejected WHOLE: no pending entry,
  // no public change — its legal first action does not land either.
  // (The submitting player's local draft is untouched by design: it
  // never left their client, so there is nothing server-side to lose.)
  const henryPiecesBefore = Object.keys(gstate.pieces).length;
  r = await submitTurn(tg, 'henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } },
    { type: 'piece_moved', payload: { pieceId: 'no-such-piece', to: { component: 'board', cell: 1 } } },
  ]);
  assert(r.status === 400 && /no longer applies/.test(r.data.error || ''),
    'a batch whose second action is illegal is rejected with the reason');
  gstate = await getState(tg, 'gina');
  assert(!gstate.pending.some((p) => p.actor === 'henry'),
    'the rejected batch created no pending entry');
  assert(Object.keys(gstate.pieces).length === henryPiecesBefore &&
    gstate.components.find((c) => c.id === 'x-supply').remaining === 5,
    'the rejected batch changed nothing publicly (its legal first action did not land)');

  // Submission is idempotent: the same key returns the same pendingId
  // and creates nothing new.
  r = await submitTurn(tg, 'henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } },
  ], 'henry-batch-1');
  assert(r.status === 200 && !!r.data.pendingId, 'henry submits a clean batch');
  const henryPending = r.data.pendingId;
  r = await submitTurn(tg, 'henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } },
  ], 'henry-batch-1');
  assert(r.status === 200 && r.data.duplicate === true && r.data.pendingId === henryPending,
    'repeating the submission with the same key is a duplicate, not a second turn');
  gstate = await getState(tg, 'gina');
  assert(gstate.pending.filter((p) => p.actor === 'henry' && p.status === 'pending').length === 1,
    'the duplicate submission created no second pending entry');
  r = await req('POST', `/api/tables/${tg}/reject-turn`, {
    actor: 'gina', pendingId: henryPending, text: 'GM: tidy-up rejection of the idempotency probe.',
  });
  assert(r.status === 200, 'the GM rejects henry\'s probe turn to leave the table clean');

  // Malformed submissions are refused outright.
  r = await submitTurn(tg, 'henry', []);
  assert(r.status === 400, 'an empty batch is refused');
  r = await submitTurn(tg, 'gina', [{ type: 'annotation', payload: { text: 'gm note' } }]);
  assert(r.status === 400 && /does not submit turns/.test(r.data.error || ''),
    'the GM cannot submit a batch — GM movements land immediately');
  r = await submitTurn(t, 'alice', [{ type: 'annotation', payload: { text: 'hi' } }]);
  assert(r.status === 400 && /not GM-run/.test(r.data.error || ''),
    'submitting a turn to an open table is refused');

  // Open tables keep the free behaviour exactly: no seat needed, moves land.
  const createdOpen = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const to2 = createdOpen.data.tableId;
  r = await send(to2, 'piece_spawned', 'zoe', { fromSupply: 'x-supply', to: { component: 'board', cell: 2 } });
  assert(r.status === 200 && !r.data.pending,
    'on an open table an unseated player moves freely, as before');
  const ostate = await getState(to2);
  assert(ostate.gmMode === false && ostate.brief === null && ostate.gmUsername === null,
    'an open table reports no GM mode, no GM and no brief');

  // --- API tokens: issuance, pinning, authenticated GM approve flow ---------
  r = await req('POST', '/api/tokens', {});
  assert(r.status === 400, 'issuing a token without a username is rejected');
  const issuedMira = await req('POST', '/api/tokens', { username: 'mira' });
  assert(issuedMira.status === 201 && typeof issuedMira.data.token === 'string' && issuedMira.data.token.length > 20,
    'a token is issued for a username and returned once');
  const miraToken = issuedMira.data.token;
  assert(!('tokenHash' in issuedMira.data) && !JSON.stringify(issuedMira.data).includes('hash'),
    'the issuance response carries no hash — only the one-time token');

  r = await req('GET', `/api/tables/${tg}`, null, bearer('bgs_deadbeef-not-a-real-token'));
  assert(r.status === 401, 'an unknown token is refused (401)');

  // A fresh GM table run end-to-end on the token: GM 'mira', player 'noah'.
  const createdGm2 = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'mira', brief: BRIEF,
  });
  const tg2 = createdGm2.data.tableId;
  r = await send(tg2, 'seat_claimed', 'noah', { seat: 'X', username: 'noah' });
  assert(r.status === 200, 'noah claims seat X on the token-test GM table');

  // Authenticated act with NO actor in the body: the token names the actor.
  r = await req('POST', `/api/tables/${tg2}/events`, {
    type: 'marker_set', payload: { key: 'current_turn', value: 'noah' },
    idempotencyKey: 'mira-marker-1',
  }, bearer(miraToken));
  assert(r.status === 200 && !r.data.pending, 'the GM token sets the turn marker with no actor field — token is the identity');
  let g2state = await getState(tg2, 'mira');
  assert(g2state.markers.current_turn === 'noah', 'the authenticated marker landed publicly');

  // The token cannot act as someone else, in body or in ?as=.
  r = await req('POST', `/api/tables/${tg2}/events`, {
    type: 'annotation', actor: 'noah', payload: { text: 'spoofed' }, idempotencyKey: 'spoof-1',
  }, bearer(miraToken));
  assert(r.status === 403, 'a token presented with a different actor is refused (403)');
  r = await req('GET', `/api/tables/${tg2}?as=noah`, null, bearer(miraToken));
  assert(r.status === 403, 'a token presented with a different ?as= reader is refused (403)');
  r = await req('GET', `/api/tables/${tg2}?as=mira`, null, bearer(miraToken));
  assert(r.status === 200, 'a token read as its own username works');

  // noah submits his drafted turn as one batch; mira approves it
  // authenticated, actor omitted.
  r = await submitTurn(tg2, 'noah', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } },
  ], 'noah-batch-1');
  assert(r.status === 200 && !!r.data.pendingId, 'noah\'s submitted batch is a pending turn on the token-test table');
  const pendingM = r.data.pendingId;
  r = await req('POST', `/api/tables/${tg2}/end-turn`, { actor: 'noah', idempotencyKey: 'noah-end-1' });
  assert(r.status === 200 && !r.data.closedPendingId,
    'end-turn has nothing to submit for noah — the batch already submitted the turn');
  r = await req('POST', `/api/tables/${tg2}/approve-turn`, { pendingId: pendingM, idempotencyKey: 'mira-approve-1' }, bearer(miraToken));
  assert(r.status === 200 && typeof r.data.approvedEntrySeq === 'number',
    'the GM approves the turn authenticated by token alone');
  r = await req('POST', `/api/tables/${tg2}/approve-turn`, { pendingId: pendingM, idempotencyKey: 'mira-approve-1' }, bearer(miraToken));
  assert(r.status === 200 && r.data.duplicate === true && typeof r.data.approvedEntrySeq === 'number',
    'repeating the approve call with the same idempotency key is a duplicate, not an error');
  g2state = await getState(tg2);
  assert(Object.keys(g2state.pieces).length === 1, 'the token-approved turn is in the public state');

  // The directory endpoint lists tables for the connector's list_tables.
  r = await req('GET', '/api/tables', null, bearer(miraToken));
  assert(r.status === 200 && Array.isArray(r.data.tables) &&
    r.data.tables.some((x) => x.tableId === tg2 && x.gmUsername === 'mira'),
    'GET /api/tables lists the GM table with its GM username');
  const listedTg2 = r.data.tables.find((x) => x.tableId === tg2);
  assert(listedTg2 && 'currentTurn' in listedTg2 && typeof listedTg2.lastActivityAt === 'number',
    'the directory row carries currentTurn and lastActivityAt (what the Games list sorts by)');

  // Phase 2 pages: creation moved to its own page (create.js is the one
  // home of the create call + setup picker), the name gate is its own
  // page, and the table page's header no longer carries the create form.
  const createPage = await reqText('/create.html');
  assert(createPage.status === 200 && createPage.text.includes('setup-picker') &&
    createPage.text.includes('create.js'),
    'GET /create.html serves the creation form page');
  const createJs = await reqText('/create.js');
  assert(createJs.status === 200 && createJs.text.includes('/api/setups') &&
    createJs.text.includes("api('POST', '/api/tables'"),
    'create.js carries the setup picker and the create call');
  const namePage = await reqText('/name.html');
  assert(namePage.status === 200 && namePage.text.includes('name-input') &&
    namePage.text.includes('name.js'),
    'GET /name.html serves the name-choosing gate page');
  const nameJs = await reqText('/name.js');
  assert(nameJs.status === 200 && nameJs.text.includes('bgs-username'),
    'name.js commits the name through the shared localStorage path');
  const homePage = await reqText('/');
  assert(homePage.status === 200 && homePage.text.includes('menu-btn') &&
    !homePage.text.includes('setup-picker') && !homePage.text.includes('create-table'),
    'the table page header has the hamburger menu and no create form');

  // Re-issuing revokes the old token; the new one works.
  const reissued = await req('POST', '/api/tokens', { username: 'mira' });
  assert(reissued.status === 201 && reissued.data.token !== miraToken, 're-issuing returns a fresh token');
  r = await req('GET', `/api/tables/${tg2}?as=mira`, null, bearer(miraToken));
  assert(r.status === 401, 'the revoked (previous) token no longer works');
  r = await req('GET', `/api/tables/${tg2}?as=mira`, null, bearer(reissued.data.token));
  assert(r.status === 200, 'the replacement token works');

  // Unauthenticated requests keep the original behaviour exactly.
  r = await req('GET', `/api/tables/${tg2}?as=mira`);
  assert(r.status === 200, 'requests without a token still work as before (web UI unaffected)');

  // --- shared-link username (?user=): the name a link carries is the user ---
  // The page resolves the username from its URL with web/url-params.js (the
  // module imported above — unit-covered in test/url-params.test.js) and
  // commits it exactly like a typed entry; from then on the name is simply
  // the actor on writes and the ?as= reader on reads. Exercise that exact
  // contract here: resolve a name from a link, act under it, read as it.
  const linkName = usernameFromSearch('?table=t-whatever&user=linkplayer');
  assert(linkName === 'linkplayer', 'the shared-link resolver takes the username from ?user=');
  const createdLink = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const tl = createdLink.data.tableId;
  r = await send(tl, 'seat_claimed', linkName, { seat: 'X', username: linkName });
  assert(r.status === 200, 'a link-opened page acts under the link username (seat claim accepted)');
  const linkEntries = await getLedger(tl);
  assert(linkEntries.some((e) => e.admin && e.actor === 'linkplayer'),
    'the claim is recorded in the ledger under the link username');
  const linkView = await getState(tl, linkName);
  assert(linkView.seats.find((s) => s.id === 'X').username === 'linkplayer',
    'the state read made as the link username (?as=) shows her seat');
  const servedApp = await (await fetch(BASE + '/app.js')).text();
  assert(servedApp.includes('usernameFromSearch') && servedApp.includes('url-params'),
    'the served front end carries the ?user= wiring (resolver import in app.js)');

  // --- component gallery: served, and built from the shared pieces ------------
  // The gallery is Tyler's visual vocabulary for the table UI: it must be
  // reachable and it must render through the SAME builders and stylesheet
  // as the live table (web/render.js), never a lookalike copy.
  const galleryRes = await fetch(BASE + '/gallery.html');
  assert(galleryRes.status === 200, 'the component gallery page is served');
  const galleryHtml = await galleryRes.text();
  assert(galleryHtml.includes('style.css') && galleryHtml.includes('gallery.js'),
    'the gallery page pulls the shared stylesheet and its own script');
  assert(galleryHtml.includes('id="gallery-tabs"'),
    'the gallery page carries the per-game tab bar (Components / Tic-tac-toe / Splendor)');
  const galleryJs = await (await fetch(BASE + '/gallery.js')).text();
  assert(galleryJs.includes("from './render.js'") && galleryJs.includes("from './ghost.js'"),
    'the gallery script renders through the shared render helpers and ghost fold');
  const renderRes = await fetch(BASE + '/render.js');
  assert(renderRes.status === 200, 'the shared render module is served');
  const renderJs = await renderRes.text();
  assert(renderJs.includes('ghostPieceEl') && renderJs.includes('pendingEntryEl') && renderJs.includes('ledgerEntryEl'),
    'the shared render module carries the real component builders');
  assert(servedApp.includes("from './render.js'"),
    'the live table renders through the same shared builders as the gallery');

  // --- end-turn signal (open tables): served wiring ---------------------------
  // The signal is front-end behaviour over the generic annotation action:
  // the table page must carry the toast container, app.js must send the
  // flagged annotation and hook the toast to the poll, and the pure
  // toast decision must be served with polling.js.
  assert(homePage.text.includes('id="toasts"'),
    'the table page carries the toast container');
  assert(servedApp.includes("signal: 'end_turn'") && servedApp.includes('ended their turn'),
    'the served front end sends the flagged end-turn annotation on open tables');
  assert(servedApp.includes('endTurnToasts') && servedApp.includes('notifyEndTurnSignals'),
    'the served front end hooks the toast decision into the poll');
  const pollingJs = await (await fetch(BASE + '/polling.js')).text();
  assert(pollingJs.includes('endTurnToasts'),
    'the served polling module carries the pure toast decision');
  const styleCss = await (await fetch(BASE + '/style.css')).text();
  assert(styleCss.includes('.toast'),
    'the served stylesheet carries the toast styles');

  // --- GM section accordion: served wiring --------------------------------------
  // The Game master block is an accordion, shrunk by default (Tyler,
  // 15 Dec 2026): the static markup itself must start collapsed (body
  // hidden, aria-expanded=false), and app.js must drive it through the
  // pure accordion state so the choice survives poll re-renders. The
  // state rules themselves are pinned in test/accordion.test.js.
  assert(homePage.text.includes('id="gm-toggle"') && homePage.text.includes('aria-expanded="false"'),
    'the table page carries the GM accordion header, collapsed by default');
  assert(homePage.text.includes('id="gm-body" hidden'),
    'the GM accordion body starts hidden in the served markup');
  assert(servedApp.includes("from './accordion.js'") && servedApp.includes('gmAccordion'),
    'the served front end drives the GM section through the accordion state');
  const accordionRes = await fetch(BASE + '/accordion.js');
  assert(accordionRes.status === 200, 'the accordion module is served');
  const accordionJs = await accordionRes.text();
  assert(accordionJs.includes('createAccordion') && accordionJs.includes('applyAccordion'),
    'the served accordion module carries the state + apply helpers');
  assert(styleCss.includes('.accordion-toggle'),
    'the served stylesheet carries the accordion header styles');

  // --- regression: GM rulings are durable; play waits on the GM --------------
  // The 14 Dec 2026 incident on the live table (Tyler vs Janelle, GM Muse):
  // the GM approved Tyler's turn, annotated it and passed play to Janelle;
  // Janelle drafted against that state and submitted. A PLAYER's undo then
  // silently reverted the GM's whole follow-up entry — state, ledger and
  // turn marker all restored from its prevState, so play appeared to be
  // Tyler's again while Janelle's turn still awaited approval — and Tyler
  // could draft and submit a turn of his own into that gap. Both halves are
  // now refused server-side; this section replays the sequence exactly.
  const createdGm3 = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: BRIEF,
  });
  const tg3 = createdGm3.data.tableId;
  r = await send(tg3, 'seat_claimed', 'Tyler', { seat: 'X', username: 'Tyler' });
  assert(r.status === 200, 'incident replay: Tyler claims seat X');
  r = await send(tg3, 'seat_claimed', 'Janelle', { seat: 'O', username: 'Janelle' });
  assert(r.status === 200, 'incident replay: Janelle claims seat O');
  r = await send(tg3, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  assert(r.status === 200, 'incident replay: the GM passes play to Tyler');
  r = await req('POST', `/api/tables/${tg3}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg-gm-end-1' });
  assert(r.status === 200, 'incident replay: the GM closes their entry');
  r = await submitTurn(tg3, 'Tyler', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } },
  ], 'reg-tyler-batch');
  const regTylerPending = r.data.pendingId;
  assert(r.status === 200 && !!regTylerPending, 'incident replay: Tyler\'s submitted batch is a pending turn');
  r = await req('POST', `/api/tables/${tg3}/approve-turn`, { actor: 'Muse', pendingId: regTylerPending });
  assert(r.status === 200, 'incident replay: the GM approves Tyler\'s turn');
  r = await send(tg3, 'annotation', 'Muse', { text: 'Approved: Tyler takes the centre. Janelle to play.' });
  assert(r.status === 200, 'incident replay: the GM annotates the ruling');
  r = await send(tg3, 'marker_set', 'Muse', { key: 'current_turn', value: 'Janelle' });
  assert(r.status === 200, 'incident replay: the GM passes play to Janelle');
  r = await req('POST', `/api/tables/${tg3}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg-gm-end-2' });
  assert(r.status === 200, 'incident replay: the GM closes the ruling entry');
  let g3state = await getState(tg3);
  const countAfterRuling = g3state.ledger.actionCount;
  const entriesAfterRuling = g3state.ledger.entryCount;
  assert(g3state.markers.current_turn === 'Janelle', 'incident replay: play is with Janelle after the ruling');

  // Janelle submits a batch folded over the post-ruling state.
  r = await submitTurn(tg3, 'Janelle', [
    { type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 0 } } },
  ], 'reg-janelle-batch');
  const regJanellePending = r.data.pendingId;
  assert(r.status === 200 && !!regJanellePending, 'incident replay: Janelle\'s submitted batch is a pending turn');
  const regJanelleView = await getState(tg3, 'Janelle');
  const regJp = regJanelleView.pending.find((p) => p.id === regJanellePending);
  assert(regJp && regJp.prevState.eventCount === countAfterRuling && regJp.prevState.markers.current_turn === 'Janelle',
    'incident replay: Janelle\'s batch folded over the post-approval state (the incident\'s starting point)');
  // Her submission also announced itself in the ledger (the public
  // turn_submitted note), so the counts the undo attempts below must
  // preserve are taken now, after it — not at the ruling.
  const g3PostSubmit = await getState(tg3);
  const countAfterSubmit = g3PostSubmit.ledger.actionCount;
  const entriesAfterSubmit = g3PostSubmit.ledger.entryCount;

  // Defect A: no player undo can touch the GM's ruling entry.
  r = await req('POST', `/api/tables/${tg3}/undo`, { actor: 'Janelle' });
  assert(r.status === 400 && /only the GM/.test(r.data.error || ''),
    'a player cannot undo at a GM table (defect A)');
  r = await req('POST', `/api/tables/${tg3}/undo`, { actor: 'Tyler' });
  assert(r.status === 400, 'the other player cannot undo at a GM table either');
  r = await req('POST', `/api/tables/${tg3}/undo`, {});
  assert(r.status === 400, 'an actor-less undo is refused at a GM table');
  g3state = await getState(tg3);
  assert(g3state.ledger.actionCount === countAfterSubmit && g3state.ledger.entryCount === entriesAfterSubmit,
    'the GM approval entry is still in the ledger after the undo attempts');
  assert(g3state.markers.current_turn === 'Janelle',
    'the turn marker still names Janelle — no silent reversion');
  const g3entries = await getLedger(tg3);
  assert(g3entries.some((e) => e.actor === 'Muse' && e.actions.some((a) => a.type === 'marker_set')),
    'the GM\'s pass-play entry survives in the ledger');

  // Defect B: while Janelle's turn awaits approval, Tyler cannot submit.
  r = await submitTurn(tg3, 'Tyler', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } },
  ]);
  assert(r.status === 400 && /waiting for GM approval/.test(r.data.error || ''),
    'Tyler cannot submit a turn while Janelle\'s turn awaits approval (defect B)');
  r = await send(tg3, 'piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  assert(r.status === 400 && /not accepted one at a time/.test(r.data.error || ''),
    'Tyler cannot dribble a movement in one at a time either (defect B)');

  // The GM's own undo still works — durability is about WHO may revert.
  r = await req('POST', `/api/tables/${tg3}/approve-turn`, { actor: 'Muse', pendingId: regJanellePending });
  assert(r.status === 200, 'the GM approves Janelle\'s turn after the undo attempts');
  r = await send(tg3, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  assert(r.status === 200, 'the GM passes play back to Tyler');
  r = await req('POST', `/api/tables/${tg3}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg-gm-end-3' });
  r = await req('POST', `/api/tables/${tg3}/undo`, { actor: 'Muse' });
  assert(r.status === 200 && typeof r.data.revertedEntrySeq === 'number',
    'the GM can still undo their own latest entry at a GM table');
  g3state = await getState(tg3);
  assert(g3state.markers.current_turn === 'Janelle',
    'the GM\'s undo reverted the pass-play entry — the marker is Janelle\'s again');

  // Defect B, second half: a draft opened BEFORE the other player's turn
  // landed cannot be submitted while that turn awaits approval — and the
  // draft itself survives, submittable once play legitimately returns.
  const createdGm4 = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: BRIEF,
  });
  const tg4 = createdGm4.data.tableId;
  await send(tg4, 'seat_claimed', 'Tyler', { seat: 'X', username: 'Tyler' });
  await send(tg4, 'seat_claimed', 'Janelle', { seat: 'O', username: 'Janelle' });
  await send(tg4, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg4-gm-end-1' });
  // Tyler's draft is CLIENT-LOCAL now: at this point in the old flow he
  // opened a server-side draft; now there is by design no API call to
  // make and nothing for anyone else to see — his batch exists only in
  // his client until he submits it.
  const reg4TylerBatch = [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 1 } } },
  ];
  const reg4GmView = await getState(tg4, 'Muse');
  assert(!reg4GmView.pending.some((p) => p.actor === 'Tyler'),
    'mid-draft table: the GM sees nothing of Tyler\'s unsubmitted draft');
  await send(tg4, 'marker_set', 'Muse', { key: 'current_turn', value: 'Janelle' });
  await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg4-gm-end-2' });
  r = await submitTurn(tg4, 'Janelle', [
    { type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 0 } } },
  ], 'reg4-janelle-batch');
  const reg4Janelle = r.data.pendingId;
  assert(r.status === 200 && !!reg4Janelle, 'mid-draft table: Janelle submits her turn as a batch');
  r = await submitTurn(tg4, 'Tyler', reg4TylerBatch, 'reg4-tyler-batch-1');
  assert(r.status === 400 && /waiting for GM approval/.test(r.data.error || ''),
    'Tyler cannot submit his earlier draft while Janelle\'s turn awaits approval (defect B)');
  const reg4TylerView = await getState(tg4, 'Tyler');
  assert(!reg4TylerView.pending.some((p) => p.actor === 'Tyler'),
    'the blocked submission created nothing server-side — Tyler\'s draft survives in his client alone');
  r = await req('POST', `/api/tables/${tg4}/approve-turn`, { actor: 'Muse', pendingId: reg4Janelle });
  assert(r.status === 200, 'mid-draft table: the GM approves Janelle\'s turn');
  await send(tg4, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg4-gm-end-3' });
  r = await submitTurn(tg4, 'Tyler', reg4TylerBatch, 'reg4-tyler-batch-2');
  assert(r.status === 200 && !!r.data.pendingId,
    'once play returns to Tyler, his surviving draft submits normally');
  const reg4Landed = (await getState(tg4, 'Tyler')).pending.find((p) => p.id === r.data.pendingId);
  assert(reg4Landed && reg4Landed.actions.length === 1 && reg4Landed.open === false,
    'the resubmitted draft is one closed pending entry holding its action');

  // === Setup registry + Splendor (game configs as data) =====================
  r = await req('GET', '/api/setups');
  assert(r.status === 200 && Array.isArray(r.data.setups), 'GET /api/setups lists the bundled registry');
  const registryIds = (r.data.setups || []).map((s) => s.id);
  assert(registryIds.includes('tic-tac-toe') && registryIds.includes('splendor'),
    'registry contains tic-tac-toe and splendor');
  const splendorEntry = (r.data.setups || []).find((s) => s.id === 'splendor');
  assert(splendorEntry && /Splendor/.test(splendorEntry.name) &&
    typeof splendorEntry.brief === 'string' && splendorEntry.brief.includes('15 prestige'),
    'splendor registry entry carries its name and bundled default brief');

  // A Splendor table created from the picker data (setupId only).
  r = await req('POST', '/api/tables', { setupId: 'splendor' });
  assert(r.status === 201, 'splendor table created from its setupId');
  const sp = r.data.tableId;
  let spState = await getState(sp);
  const spComps = (st) => Object.fromEntries(st.components.map((c) => [c.id, c]));
  const spc = spComps(spState);
  for (const g of ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx']) {
    assert(spc[`gem-${g}`] && spc[`gem-${g}`].remaining === 4, `splendor bank: 4 ${g} gems (2-player count)`);
  }
  assert(spc['gem-gold'] && spc['gem-gold'].remaining === 5, 'splendor bank: 5 gold gems');
  const emeraldProto = spc['gem-emerald'].piece;
  assert(emeraldProto.image === '/assets/splendor/gems/emerald.svg' &&
    emeraldProto.color === '#1a9e54' && emeraldProto.kind === 'gem',
    'gem prototype carries its hosted image path and declared colour (asset spec in data)');
  assert(spc['deck-1'].remaining === 36 && spc['deck-2'].remaining === 26 && spc['deck-3'].remaining === 16,
    'splendor decks hold 36/26/16 after dealing four face-up each');
  assert(Array.isArray(spc['deck-1'].pieces) && spc['deck-1'].pieces.length === 36,
    'deck stack shrinks as cards are dealt');
  assert(spc['noble-deck'].remaining === 7, 'nobles deck holds 7 after dealing three');
  const spPieces = Object.values(spState.pieces);
  const slotCards = spPieces.filter((p) => /^tier-\d-slot-\d$/.test(p.location.component));
  assert(slotCards.length === 12, 'twelve face-up cards dealt into the tier slots');
  assert(slotCards.every((p) => p.kind === 'card' && p.bonus && typeof p.points === 'number' &&
    Array.isArray(p.cost) && typeof p.bonus.image === 'string' && typeof p.bonus.color === 'string'),
    'face-up cards carry bonus/points/cost as engine-opaque data');
  const noblePieces = spPieces.filter((p) => p.location.component === 'nobles');
  assert(noblePieces.length === 3 && noblePieces.every((p) => p.kind === 'noble' && p.points === 3 && Array.isArray(p.cost)),
    'three nobles face up, each worth 3 with a bonus cost');

  // The Splendor table is laid out on a board surface (placement is config
  // data for the zoomable board view); the prestige counters stay off the
  // board, and held gems are the stock of the on-board per-colour pool
  // SUPPLIES. The layout is Tyler's seven-column band (16 Dec 2026,
  // drafted in the gallery and saved on his approval): per player, five
  // colour columns — that colour's pool (2 units tall) above its bought-
  // cards zone, which declares the vertical fan — plus, at the band's
  // left edge behind a wider gap with a divider frame in it, the gold
  // column (the gold pool above the player's nobles zone, where won
  // nobles cascade) and the reserved column (one zone spanning the
  // band's full height, its cards stacked with no overlap); a frame
  // declaring the player's seat outlines the whole band, every band
  // component inset 0.2 units inside it. The card zones declare
  // `holds: 'card'` and their rects are maxima the renderer frames
  // tight around the cards in them.
  assert(spc['table-board'] && spc['table-board'].kind === 'board' &&
    spc['table-board'].width === 19 && spc['table-board'].height === 30.25,
    'splendor declares a 19×30.25 board surface (seven-column player bands, tightened shop/bank spacing, 16 Dec 2026)');
  assert(canon(spc['nobles'].at) === canon({ x: 2.15, y: 9.05, w: 6, h: 2.9 }),
    'the nobles zone sits in the row above the tier rows, beside the noble deck');
  assert(canon(spc['deck-1'].at) === canon({ x: 0, y: 18.2, w: 2, h: 2.9 }),
    'the tier I deck is placed at the left of its row, at card size');
  assert(canon(spc['tier-1-slot-1'].at) === canon({ x: 2.15, y: 18.2, w: 2.25, h: 2.9 }),
    'tier I slot 1 is placed beside its deck, at true card proportions');
  assert(canon(spc['tier-3-slot-4'].at) === canon({ x: 9.35, y: 12.1, w: 2.25, h: 2.9 }),
    'tier III slot 4 is placed at the end of the top tier row');
  assert(canon(spc['gem-gold'].at) === canon({ x: 14.5, y: 16.9, w: 2.6, h: 2.25 }),
    'the gem bank is a compact 2×3 block immediately right of the tier rows');
  assert(Math.abs(spc['tier-1-slot-1'].at.x - (spc['deck-1'].at.x + spc['deck-1'].at.w) - 0.15) < 1e-9 &&
    Math.abs(spc['tier-1-slot-2'].at.x - (spc['tier-1-slot-1'].at.x + spc['tier-1-slot-1'].at.w) - 0.15) < 1e-9 &&
    Math.abs(spc['gem-onyx'].at.x - (spc['tier-1-slot-4'].at.x + spc['tier-1-slot-4'].at.w) - 0.15) < 1e-9 &&
    Math.abs(spc['gem-gold'].at.x - (spc['gem-onyx'].at.x + spc['gem-onyx'].at.w) - 0.15) < 1e-9,
    'the shop items and the shop-to-bank gap all use the tightened 0.15-unit gutter');
  assert(canon(spc['p1-cards-diamond'].at) === canon({ x: 5.9, y: 23.95, w: 2.4, h: 6 }) &&
    canon(spc['p2-cards-onyx'].at) === canon({ x: 16.1, y: 2.75, w: 2.4, h: 6 }),
    'each colour\'s bought-cards zone stands in its own column along the player\'s edge');
  assert(canon(spc['p1-gems-emerald'].at) === canon({ x: 11, y: 21.7, w: 2.4, h: 2 }) &&
    canon(spc['p2-gems-emerald'].at) === canon({ x: 11, y: 0.5, w: 2.4, h: 2 }),
    'each colour\'s gem pool sits directly above its bought-cards zone in the same column, 2 units tall');
  assert(canon(spc['p1-gems-gold'].at) === canon({ x: 0.2, y: 21.7, w: 2.4, h: 2 }) &&
    canon(spc['p1-nobles'].at) === canon({ x: 0.2, y: 23.95, w: 2.4, h: 6 }) &&
    canon(spc['p2-nobles'].at) === canon({ x: 0.2, y: 2.75, w: 2.4, h: 6 }),
    'the gold column at the band\'s edge carries the gold pool above the player\'s nobles zone');
  assert(canon(spc['p1-reserved'].at) === canon({ x: 2.75, y: 21.7, w: 2.4, h: 8.25 }) &&
    canon(spc['p2-reserved'].at) === canon({ x: 2.75, y: 0.5, w: 2.4, h: 8.25 }),
    'the reserved column beside the gold column spans the band\'s full height');
  assert(spc['p1-reserved'].at.x + spc['p1-reserved'].at.w < spc['p1-cards-diamond'].at.x - 0.5 &&
    canon(spc['p1-divider'].at) === canon({ x: 5.485, y: 21.7, w: 0.08, h: 8.25 }) &&
    canon(spc['p2-divider'].at) === canon({ x: 5.485, y: 0.5, w: 0.08, h: 8.25 }),
    'the reserved section is set apart: a noticeably wider gap before the first bought column, with a divider frame standing in it');
  assert(spc['p1-frame'].kind === 'frame' && spc['p2-frame'].kind === 'frame' &&
    canon(spc['p1-frame'].at) === canon({ x: 0, y: 21.5, w: 18.7, h: 8.65 }) &&
    canon(spc['p2-frame'].at) === canon({ x: 0, y: 0.3, w: 18.7, h: 8.65 }) &&
    spc['p1-frame'].seat === 'P1' && spc['p2-frame'].seat === 'P2',
    'a frame outlines each player\'s whole band (all seven columns) and declares the player\'s seat, so it carries their name as its title');
  assert(spc['nobles'].holds === 'card' && spc['tier-2-slot-3'].holds === 'card' &&
    spc['p1-cards-ruby'].holds === 'card' && spc['p2-reserved'].holds === 'card' &&
    spc['p1-nobles'].holds === 'card' && spc['p2-nobles'].holds === 'card',
    'splendor card zones designate themselves with holds: "card" (config data)');
  {
    // The display declarations (16 Dec 2026), all generic config data:
    // every zone hides its header title — except the reserved zones,
    // which declare their title as text shown ON the zone itself; the
    // bought-cards zones declare the vertical fan; every gem pool —
    // bank supplies and player pools alike — declares its gem's
    // colour on the component itself for the shade + outline.
    const zoneIds = Object.values(spc).filter((c) => c.kind === 'zone').map((c) => c.id);
    assert(zoneIds.length > 0 && zoneIds.every((id) =>
      id.endsWith('-reserved') ? spc[id].title === 'Reserved' : spc[id].title === false),
      'splendor zones hide their header titles, except the reserved zones, which declare title: "Reserved" (on the zone itself)');
    assert(['diamond', 'sapphire', 'emerald', 'ruby', 'onyx'].every((g) =>
      spc[`p1-cards-${g}`].fan === 'vertical' && spc[`p2-cards-${g}`].fan === 'vertical') &&
      spc['p1-nobles'].fan === 'vertical' && spc['p2-nobles'].fan === 'vertical',
      'the bought-cards zones AND the nobles zones declare fan: "vertical" — won nobles cascade like bought cards');
    assert(spc['p1-reserved'].stack === 'vertical' && spc['p2-reserved'].stack === 'vertical' &&
      !('fan' in spc['p1-reserved']) && !('fan' in spc['p2-reserved']),
      'the reserved zones declare stack: "vertical" and no fan — their cards sit at full size, one below another, no overlap');
    assert(['emerald', 'sapphire', 'ruby', 'diamond', 'onyx', 'gold'].every((g) =>
      typeof spc[`gem-${g}`].color === 'string') &&
      ['diamond', 'sapphire', 'emerald', 'ruby', 'onyx', 'gold'].every((g) =>
        typeof spc[`p1-gems-${g}`].color === 'string' && typeof spc[`p2-gems-${g}`].color === 'string'),
      'the bank supplies and every per-colour player pool declare their gem colour on the component itself');
    const gemDisplayNames = {
      diamond: 'Diamonds', sapphire: 'Sapphires', emerald: 'Emeralds',
      ruby: 'Rubies', onyx: 'Onyx', gold: 'Gold',
    };
    assert(Object.entries(gemDisplayNames).every(([g, displayName]) =>
      spc[`gem-${g}`].displayName === displayName &&
      spc[`p1-gems-${g}`].displayName === displayName &&
      spc[`p2-gems-${g}`].displayName === displayName),
      'the bank supplies and every player pool declare their friendly gem display names');
    const boughtZoneColors = {
      diamond: '#7d94a8', sapphire: '#2569c4', emerald: '#1a9e54',
      ruby: '#cf2e35', onyx: '#2b2b30',
    };
    assert(Object.entries(boughtZoneColors).every(([g, color]) =>
      spc[`p1-cards-${g}`].color === color && spc[`p2-cards-${g}`].color === color) &&
      !('color' in spc['p1-reserved']) && !('color' in spc['p2-reserved']) &&
      !('color' in spc['p1-nobles']) && !('color' in spc['p2-nobles']),
      'each bought-cards zone declares the colour of card that belongs there; reserved and nobles zones declare no colour');
    assert(!('color' in spc['deck-1']) && !('color' in spc['noble-deck']),
      'the decks declare NO component colour (their backs\' colours are prototype data, never a pool tint)');
  }
  {
    // Zone sort order is config data too: the bought-cards zones declare
    // the arrival order ('arrival' — purchase order, the latest buy at
    // the fan's front; Tyler, 17 Dec 2026, replacing the old bonus
    // colour / points / tier key sort); the reserved zones declare
    // theirs (points, then tier, then bonus colour — a mixed-colour
    // zone, so points leads); the player nobles zones declare theirs
    // (points, then label — a deterministic cascade); pools and the
    // shop nobles zone declare none.
    const reservedSort = [
      'points', 'tier',
      { key: 'bonus.gem', order: ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx'] },
    ];
    assert(spc['p1-cards-ruby'].sort === 'arrival' &&
      spc['p2-cards-emerald'].sort === 'arrival' &&
      canon(spc['p1-reserved'].sort) === canon(reservedSort) &&
      canon(spc['p2-reserved'].sort) === canon(reservedSort) &&
      canon(spc['p1-nobles'].sort) === canon(['points', 'label']) &&
      canon(spc['p2-nobles'].sort) === canon(['points', 'label']) &&
      !('sort' in spc['p1-gems-ruby']) && !('sort' in spc['nobles']),
      'splendor bought-cards, reserved and nobles zones declare their sort orders; pools and the shop nobles zone declare none');
  }
  {
    // Frames are exempt from the pairwise overlap check by design: a
    // band frame CONTAINS its band's slots, and a divider stands inside
    // its band's frame. Everything else must tile cleanly.
    const placed = Object.values(spc).filter((c) => c.at);
    const tiled = placed.filter((c) => c.kind !== 'frame');
    const overlap = (a, b) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    let bad = null;
    for (const c of placed) {
      if (c.at.x < 0 || c.at.y < 0 || c.at.x + c.at.w > 19 || c.at.y + c.at.h > 30.25) bad = `${c.id} out of bounds`;
    }
    for (const c of tiled) {
      for (const o of tiled) if (o !== c && overlap(c.at, o.at)) bad = `${c.id} overlaps ${o.id}`;
    }
    assert(bad === null, `splendor board geometry: no overlaps (frames excepted), nothing out of bounds${bad ? ` (${bad})` : ''}`);
  }
  assert(
    spc['p1-prestige'].at && spc['p2-prestige'].at &&
      spc['p1-prestige'].at.x === 8.45 && spc['p2-prestige'].at.x === 13.55 &&
      spc['p1-prestige'].at.y === 9.2 && spc['p2-prestige'].at.y === 9.2,
    'splendor prestige counters are placed on the board as tiles beside the nobles row (canvas evolution, 16 Dec 2026 — they used to sit in the side panel)');
  assert(!spc['p1-gem-emerald'] && !spc['p2-gem-gold'],
    'splendor has no held-gem counters — held gems are the stock of the pool supplies');
  assert(noblePieces.every((p) => typeof p.location.x === 'number' && typeof p.location.y === 'number'),
    'dealt nobles carry their spread positions within the nobles zone');
  for (const z of ['nobles', 'p1-cards-ruby', 'p1-reserved', 'p2-cards-emerald', 'p2-reserved', 'p1-nobles', 'p2-nobles']) {
    assert(spc[z] && spc[z].kind === 'zone', `splendor zone ${z} exists`);
  }
  for (const s of ['p1-gems-diamond', 'p1-gems-gold', 'p2-gems-onyx', 'p2-gems-gold']) {
    assert(spc[s] && spc[s].kind === 'supply' && spc[s].remaining === 0,
      `splendor player pool ${s} is a supply starting empty`);
  }
  for (const p of ['p1', 'p2']) {
    assert(spc[`${p}-prestige`] && spc[`${p}-prestige`].value === 0, `${p} prestige counter starts at 0`);
    assert(['emerald', 'sapphire', 'ruby', 'diamond', 'onyx', 'gold'].every((g) => !spc[`${p}-gem-${g}`]),
      `${p} has no held-gem counters (its tokens live in the ${p} pool)`);
  }
  assert(spState.seats.length === 2 && spState.seats.every((s) => !s.claimedBy),
    'splendor table seats two players, unclaimed');

  // === Creation-time shuffle (Splendor + Ninety-nine declare it) ============
  // The setup files' baked orders are deterministic (fixtures and the
  // gallery rely on them), but every deck declares `shuffle: true` —
  // Splendor's three tier decks AND its noble deck (which three nobles
  // a game draws is part of the setup), and the Ninety-nine pack — so
  // each NEW table re-randomises them at creation: different slot
  // cards, different deck order, different nobles, different hands,
  // with the full sets still present exactly once.
  assert(spc['deck-1'].shuffle === true && spc['deck-2'].shuffle === true &&
    spc['deck-3'].shuffle === true && spc['noble-deck'].shuffle === true,
    'splendor tier decks and the noble deck declare shuffle: true');
  {
    const cardKey = (p) => canon({
      kind: p.kind, label: p.label, bonus: p.bonus, points: p.points, cost: p.cost, tier: p.tier,
    });
    const fileSetup = JSON.parse(
      fs.readFileSync(path.join(appRoot, 'setups', 'splendor.json'), 'utf8'));
    const tierSig = (st, tier) => {
      const comps = Object.fromEntries(st.components.map((c) => [c.id, c]));
      const pieces = Object.values(st.pieces);
      const slots = [1, 2, 3, 4].map((n) =>
        pieces.find((p) => p.location.component === `tier-${tier}-slot-${n}`));
      return [...slots.map(cardKey), ...comps[`deck-${tier}`].pieces.map(cardKey)];
    };
    r = await req('POST', '/api/tables', { setupId: 'splendor' });
    assert(r.status === 201, 'second splendor table created for the shuffle check');
    const sp2State = await getState(r.data.tableId);
    for (const tier of [1, 2, 3]) {
      assert(tierSig(spState, tier).join() !== tierSig(sp2State, tier).join(),
        `splendor shuffle: tier ${tier} deals a different order on a new table`);
      const want = fileSetup.events.find(
        (e) => e.type === 'component_added' && e.payload.component.id === `deck-${tier}`
      ).payload.component.pieces.map(cardKey).sort();
      assert(canon(tierSig(spState, tier).slice().sort()) === canon(want) &&
        canon(tierSig(sp2State, tier).slice().sort()) === canon(want),
        `splendor shuffle: tier ${tier} still holds the full deck exactly once on both tables`);
    }
    const nobleKey = (p) => canon({ kind: p.kind, label: p.label, points: p.points, cost: p.cost });
    const nobleSig = (st) => {
      const comps = Object.fromEntries(st.components.map((c) => [c.id, c]));
      const dealt = Object.values(st.pieces)
        .filter((p) => p.location.component === 'nobles')
        .sort((a, b) => a.location.x - b.location.x);
      return [...dealt, ...comps['noble-deck'].pieces].map(nobleKey);
    };
    assert(nobleSig(spState).join() !== nobleSig(sp2State).join(),
      'splendor shuffle: the noble draw differs on a new table (set, order, or stack)');
    const nobleWant = fileSetup.events.find(
      (e) => e.type === 'component_added' && e.payload.component.id === 'noble-deck'
    ).payload.component.pieces.map(nobleKey).sort();
    assert(canon(nobleSig(spState).slice().sort()) === canon(nobleWant) &&
      canon(nobleSig(sp2State).slice().sort()) === canon(nobleWant),
      'splendor shuffle: both tables hold the full pool of ten nobles exactly once');
    const nnSig = (st) => Object.values(st.pieces)
      .map((p) => `${p.location.component}:${p.label}`).join('|');
    const nnFile = JSON.parse(
      fs.readFileSync(path.join(appRoot, 'setups', 'ninety-nine.json'), 'utf8'));
    const nnPack = nnFile.events.find(
      (e) => e.type === 'component_added' && e.payload.component.id === 'deck'
    ).payload.component.pieces.map((p) => p.label).sort();
    // Hands are private areas: only a full reader can compare deals,
    // so these two tables are GM-run and read back as their GM.
    const nnGm = { setupId: 'ninety-nine', gm: true, gmUsername: 'shuffle-gm' };
    const nnAState = await getState(
      (await req('POST', '/api/tables', nnGm)).data.tableId, 'shuffle-gm');
    const nnBState = await getState(
      (await req('POST', '/api/tables', nnGm)).data.tableId, 'shuffle-gm');
    assert(nnSig(nnAState) !== nnSig(nnBState),
      'ninety-nine shuffle: two tables deal different hands');
    assert(canon(Object.values(nnAState.pieces).map((p) => p.label).sort()) === canon(nnPack) &&
      canon(Object.values(nnBState.pieces).map((p) => p.label).sort()) === canon(nnPack),
      'ninety-nine shuffle: both tables hold the full 36-card pack exactly once');
  }

  // === Ninety-nine (classic deck; 3-player + 2-player dummy) ================
  assert(registryIds.includes('ninety-nine') && registryIds.includes('ninety-nine-dummy'),
    'registry contains both Ninety-nine setups');
  const nnRegistry = (await req('GET', '/api/setups')).data.setups || [];
  const nnEntry = nnRegistry.find((s) => s.id === 'ninety-nine');
  assert(nnEntry && typeof nnEntry.brief === 'string' && nnEntry.brief.includes('pagat.com') &&
    nnEntry.brief.includes('club = 3'),
    'the Ninety-nine registry entry carries the pagat-sourced brief with the suit-code bidding');
  const nnDummyEntry = nnRegistry.find((s) => s.id === 'ninety-nine-dummy');
  assert(nnDummyEntry && nnDummyEntry.brief.includes('CLUBS trump') && nnDummyEntry.brief.includes('dummy'),
    'the dummy registry entry carries its brief (first deal clubs trump, dummy rules)');

  const zoneCounts = (st) => {
    const counts = {};
    for (const p of Object.values(st.pieces)) {
      const z = p.location.component;
      counts[z] = (counts[z] || 0) + 1;
    }
    return counts;
  };
  const geometryOk = (st) => {
    const comps = Object.fromEntries(st.components.map((c) => [c.id, c]));
    const board = comps['table-board'];
    const placed = Object.values(comps).filter((c) => c.at);
    const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const c of placed) {
      if (c.at.x < 0 || c.at.y < 0 || c.at.x + c.at.w > board.width || c.at.y + c.at.h > board.height) return `${c.id} out of bounds`;
      for (const o of placed) if (o !== c && overlap(c.at, o.at)) return `${c.id} overlaps ${o.id}`;
    }
    return null;
  };

  r = await req('POST', '/api/tables', { setupId: 'ninety-nine' });
  assert(r.status === 201, 'ninety-nine (3-player) table created from its setupId');
  const nn = r.data.tableId;
  const nnState = await getState(nn);
  const nnc = Object.fromEntries(nnState.components.map((c) => [c.id, c]));
  const nnCounts = zoneCounts(nnState);
  assert(nnCounts['p1-hand'] === 12 && nnCounts['p2-hand'] === 12 && nnCounts['p3-hand'] === 12 &&
    Object.values(nnState.pieces).length === 36,
    'ninety-nine deals 12 cards to each of the three hands (36-card pack, fully dealt)');
  assert(nnc['deck'] && nnc['deck'].remaining === 0, 'the ninety-nine deck is empty after the deal');
  {
    // Read anonymously, the dealt hands are already private (see the
    // redaction section below): 36 unique playing-card pieces is what
    // an outsider can verify. The pack's ranks and suit colours are
    // pinned where a full read is legitimate — the deck tests, and the
    // owner/GM reads in the redaction section.
    const dealt = Object.values(nnState.pieces);
    assert(dealt.length === 36 && new Set(dealt.map((p) => p.id)).size === 36 &&
      dealt.every((p) => p.kind === 'playing-card'),
      'the deal puts 36 unique playing-card pieces on the table');
  }
  assert(nnc['table-board'].width === 17.5 && nnc['table-board'].height === 15.5 &&
    geometryOk(nnState) === null,
    'ninety-nine board geometry: 17.5×15.5, no overlaps, nothing out of bounds');
  assert(nnc['p1-hand'].holds === 'card' && nnc['trick'].holds === 'card' &&
    nnc['p1-score'].value === 0 && nnc['p3-score'].value === 0 && !('at' in nnc['p1-score']),
    'ninety-nine hands/trick are card zones; score counters start at 0 in the side panel');
  assert(nnState.seats.length === 3 && nnState.seats.every((s) => !s.claimedBy),
    'ninety-nine table seats three players, unclaimed');

  r = await req('POST', '/api/tables', { setupId: 'ninety-nine-dummy' });
  assert(r.status === 201, 'ninety-nine (2-player + dummy) table created from its setupId');
  const ndState = await getState(r.data.tableId);
  const ndCounts = zoneCounts(ndState);
  assert(ndCounts['p1-hand'] === 12 && ndCounts['p2-hand'] === 12 &&
    ndCounts['dummy-hand'] === 9 && ndCounts['dummy-bid'] === 3 &&
    Object.values(ndState.pieces).length === 36,
    'the dummy game deals 12 to each live player, 9 to the dummy hand and its top 3 to the dummy bid');
  assert(ndState.seats.length === 2 && geometryOk(ndState) === null,
    'the dummy table seats two players; its board geometry is clean');

  // === Private player areas: per-viewer redaction ==========================
  // A zone may declare `private: '<seatId>'`: its contents are returned in
  // full only to that seat's holder and the GM. Everyone else — anonymous
  // included — gets face-down stubs (id, kind, location, count) with NO
  // prototype data, on every read path. Redaction is server-side: the
  // hidden faces are simply not in the payload.
  assert(nnc['p1-hand'].private === 'P1' && nnc['p2-hand'].private === 'P2' &&
    nnc['p3-hand'].private === 'P3' && !('at' in nnc['p1-hand']) && !('at' in nnc['p2-hand']),
    'ninety-nine hands declare their owning seats (private areas) and sit off the board');
  {
    // Zone sort order (display-only config data): every hand declares
    // suit-then-rank; bid and trick zones declare none. The dummy
    // game's hands — the dummy's included — declare it too.
    const handSort = ['suitOrder', 'rankOrder'];
    assert(canon(nnc['p1-hand'].sort) === canon(handSort) &&
      canon(nnc['p2-hand'].sort) === canon(handSort) &&
      canon(nnc['p3-hand'].sort) === canon(handSort) &&
      !('sort' in nnc['p1-bid']) && !('sort' in nnc['trick']),
      'ninety-nine hands declare sort by suit then rank; bid/trick zones declare none');
    const ndc = Object.fromEntries(ndState.components.map((c) => [c.id, c]));
    assert(canon(ndc['p1-hand'].sort) === canon(handSort) &&
      canon(ndc['dummy-hand'].sort) === canon(handSort) &&
      !('sort' in ndc['dummy-bid']),
      'the dummy game\'s hands (dummy included) declare the same sort; its bid zone declares none');
    assert(!('p1-won' in nnc) && !('dummy-won' in ndc) &&
      nnc['p1-tricks'].kind === 'counter' && nnc['p3-tricks'].kind === 'counter' &&
      ndc['dummy-tricks'].kind === 'counter',
      'won tricks are counters now, not zones: no won-tricks zones in either setup; every hand has a tricks counter');
  }
  const handOf = (st, zone) => Object.values(st.pieces).filter((p) => p.location.component === zone);
  await send(nn, 'seat_claimed', 'Tyler', { seat: 'P1', username: 'Tyler' });
  await send(nn, 'seat_claimed', 'Janelle', { seat: 'P2', username: 'Janelle' });
  const asTyler = await getState(nn, 'Tyler');
  const asJanelle = await getState(nn, 'Janelle');
  const asAnon = await getState(nn);
  const tyHand = handOf(asTyler, 'p1-hand');
  assert(tyHand.length === 12 && tyHand.every((p) => typeof p.rank === 'string' && !p.hidden),
    'the owner reads their own private hand in full');
  {
    // The dealt cards carry the deck's declared order indices — the
    // data the hand zones' sort declarations read.
    const suitOrder = { clubs: 0, hearts: 1, spades: 2, diamonds: 3 };
    const rankOrder = (r) => ({ A: 14, K: 13, Q: 12, J: 11 }[r] ?? parseInt(r, 10));
    assert(tyHand.every((p) => p.suitOrder === suitOrder[p.suit] && p.rankOrder === rankOrder(p.rank)),
      'dealt cards carry the deck\'s declared suitOrder/rankOrder indices');
  }
  assert(tyHand.every((p) => ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6'].includes(p.rank) &&
    ((p.suit === 'hearts' || p.suit === 'diamonds') === (p.color === '#c0272d'))),
    'the owner\'s cards are real pack cards declaring their suit colours');
  const jViewOfTy = handOf(asJanelle, 'p1-hand');
  assert(jViewOfTy.length === 12 &&
    jViewOfTy.every((p) => p.hidden === true && !('rank' in p) && !('suit' in p) &&
      !('suitGlyph' in p) && p.label === 'Face-down card'),
    'an opponent reads count-only face-down stubs for Tyler\'s hand (12 cards, no prototype data)');
  assert(handOf(asAnon, 'p1-hand').every((p) => p.hidden === true) &&
    handOf(asAnon, 'p2-hand').every((p) => p.hidden === true),
    'an anonymous reader gets stubs for every private hand');
  {
    const janelleJson = JSON.stringify(asJanelle);
    assert(tyHand.every((p) => !janelleJson.includes(p.label)),
      'no label of any card in Tyler\'s hand appears anywhere in Janelle\'s state payload');
  }
  // Movements into / out of / within a private area.
  const playedCard = tyHand[0];
  await send(nn, 'piece_moved', 'Tyler', { pieceId: playedCard.id, to: { component: 'trick' } });
  const jAfterPlay = await getState(nn, 'Janelle');
  const inTrick = Object.values(jAfterPlay.pieces).find((p) => p.id === playedCard.id);
  assert(inTrick && inTrick.label === playedCard.label && !inTrick.hidden,
    'a card moved out of a private area into a public zone is fully visible to everyone');
  assert(handOf(jAfterPlay, 'p1-hand').length === 11 &&
    handOf(jAfterPlay, 'p1-hand').every((p) => p.hidden),
    'Tyler\'s hand count drops to 11 for Janelle, still face-down');
  const tySecond = handOf(await getState(nn, 'Tyler'), 'p1-hand')[0];
  await send(nn, 'piece_moved', 'Tyler', { pieceId: tySecond.id, to: { component: 'p1-hand' } });
  assert(handOf(await getState(nn, 'Janelle'), 'p1-hand').every((p) => p.hidden),
    'a card moved within a private area stays hidden from opponents');
  // The ledger and the events feed redact too (prevState snapshots + texts).
  const jHandNow = handOf(await getState(nn, 'Janelle'), 'p2-hand');
  await send(nn, 'piece_moved', 'Janelle', { pieceId: jHandNow[0].id, to: { component: 'p2-hand' } });
  const ledgerForTyler = await getLedger(nn, 'Tyler');
  const jMove = ledgerForTyler.flatMap((e) => e.actions).find((a) => a.type === 'piece_moved' && a.actor === 'Janelle');
  assert(jMove && jMove.text === 'Janelle moved a face-down card',
    'the ledger scrubs the text of a movement inside another player\'s private area');
  {
    const ledgerJson = JSON.stringify(ledgerForTyler);
    assert(jHandNow.every((p) => !ledgerJson.includes(p.label)),
      'no card from Janelle\'s hand is named anywhere in Tyler\'s ledger (snapshots included)');
  }
  const feedForTyler = (await req('GET', `/api/tables/${nn}/events?since=-1&as=Tyler`)).data.events;
  const feedMove = feedForTyler.find((a) => a.type === 'piece_moved' && a.actor === 'Janelle');
  assert(feedMove && feedMove.text === 'Janelle moved a face-down card',
    'the events feed scrubs hidden movements for other readers');
  const feedForJanelle = (await req('GET', `/api/tables/${nn}/events?since=-1&as=Janelle`)).data.events;
  const feedOwn = feedForJanelle.find((a) => a.type === 'piece_moved' && a.actor === 'Janelle');
  assert(feedOwn && feedOwn.text.includes(jHandNow[0].label),
    'the actor\'s own feed keeps her movement in full');
  // The GM sees everything; a non-owner on a GM table still sees stubs.
  r = await req('POST', '/api/tables', { setupId: 'ninety-nine', gm: true, gmUsername: 'NinetyGM' });
  const ng = r.data.tableId;
  await send(ng, 'seat_claimed', 'Tyler', { seat: 'P1', username: 'Tyler' });
  assert(handOf(await getState(ng, 'NinetyGM'), 'p1-hand').every((p) => typeof p.rank === 'string'),
    'the GM reads every private hand in full');
  assert(handOf(await getState(ng, 'Janelle'), 'p1-hand').every((p) => p.hidden),
    'on a GM table a non-owner still reads stubs');
  // The dummy's hand deals PRIVATE to the holder 'dummy' (Tyler, 15 Dec
  // 2026 — the pagat rule: every hand is dealt face down, and the dummy
  // is turned face up only after the bids and any declarations, by the
  // GM flipping the zone public — see the zone_privacy_set section
  // below). Until the flip a player reads stubs; an unclaimed seat's
  // hand is hidden from everyone but a GM.
  r = await req('POST', '/api/tables', { setupId: 'ninety-nine-dummy' });
  const ndPublic = await getState(r.data.tableId, 'Tyler');
  assert(handOf(ndPublic, 'dummy-hand').length === 9 &&
    handOf(ndPublic, 'dummy-hand').every((p) => p.hidden === true && !('rank' in p)),
    'the dummy hand deals hidden: a player reads face-down stubs until the GM flips it public');
  assert(handOf(ndPublic, 'p2-hand').every((p) => p.hidden),
    'an unclaimed seat\'s hand is hidden from everyone (no holder, no view)');

  // === Ninety-nine bids: private until the end-of-deal reveal ==============
  // Tyler, 15 Dec 2026: bids must be hidden until the end of the round.
  // Bid zones now declare `private` like the hands (setup data only —
  // the generic mechanism): the bidder and the GM read the faces,
  // opponents and spectators read stubs. The dummy's bid zone names a
  // holder no player can claim ('dummy' — the dummy holds no seat), so
  // only the GM reads it. At the end of the deal the GM flips every bid
  // zone public in place (zone_privacy_set), where everyone can read
  // them; both briefs carry that procedure. There is no Revealed bids
  // zone — Tyler, 15 Dec 2026: pointless now that zones flip.
  assert(nnc['p1-bid'].private === 'P1' && nnc['p2-bid'].private === 'P2' &&
    nnc['p3-bid'].private === 'P3' &&
    !('revealed-bids' in nnc),
    'ninety-nine bid zones are private to their seats; there is no Revealed bids zone — a bid is revealed by flipping its zone public in place');
  assert(nnc['p1-bid'].at.w === 6 && nnc['trick'].at.w === 12,
    'bid slots are 6 units wide — three cards fan side by side at full spread, never a pile (Tyler, 15 Dec 2026); the trick zone spans the middle row at 12');
  {
    const ndc3 = Object.fromEntries(ndState.components.map((c) => [c.id, c]));
    assert(ndc3['p1-bid'].private === 'P1' && ndc3['p2-bid'].private === 'P2' &&
      ndc3['dummy-bid'].private === 'dummy' && ndc3['dummy-hand'].private === 'dummy' &&
      !('revealed-bids' in ndc3),
      'the dummy game: live players\' bid zones are private to their seats; the dummy\'s hand and bid name a holder no player can claim; no Revealed bids zone');
  }
  assert(nnEntry.brief.includes('flip every bid zone public in place') && nnEntry.brief.includes('private area') &&
    nnDummyEntry.brief.includes('flip every bid zone public in place') && nnDummyEntry.brief.includes('hidden from both live players') &&
    !nnEntry.brief.includes('Revealed bids') && !nnDummyEntry.brief.includes('Revealed bids') &&
    nnEntry.brief.includes('deals the next one in the SAME plan') && nnDummyEntry.brief.includes('deals the next one in the SAME plan'),
    'both Ninety-nine briefs carry the private bids, the end-of-deal reveal by flipping bid zones public in place, and the same-plan re-deal');
  {
    const ndTiles = Object.fromEntries(ndState.components.map((c) => [c.id, c]));
    assert(nnc['trump-readout'] && nnc['trump-readout'].kind === 'readout' && nnc['trump-readout'].marker === 'trump' &&
      nnc['lead-readout'] && nnc['lead-readout'].kind === 'readout' && nnc['lead-readout'].marker === 'lead' &&
      ndTiles['trump-readout'] && ndTiles['trump-readout'].marker === 'trump' &&
      ndTiles['lead-readout'] && ndTiles['lead-readout'].marker === 'lead' &&
      nnEntry.brief.includes('lead marker') && nnDummyEntry.brief.includes('lead marker'),
      'both Ninety-nine setups carry two marker readout tiles (Trump, To lead) and both briefs make the GM keep the markers current');
  }
  {
    // Tyler sets his bid on the open table: three cards, hand → bid zone.
    const tyBid = handOf(await getState(nn, 'Tyler'), 'p1-hand').slice(0, 3);
    for (const c of tyBid) {
      await send(nn, 'piece_moved', 'Tyler', { pieceId: c.id, to: { component: 'p1-bid' } });
    }
    const bidForJanelle = handOf(await getState(nn, 'Janelle'), 'p1-bid');
    assert(bidForJanelle.length === 3 &&
      bidForJanelle.every((p) => p.hidden === true && !('rank' in p) && !('suit' in p)),
      'an opponent reads only face-down stubs for a placed bid (3 cards, no faces)');
    const bidForTyler = handOf(await getState(nn, 'Tyler'), 'p1-bid');
    assert(bidForTyler.length === 3 &&
      bidForTyler.every((p) => typeof p.rank === 'string' && !p.hidden),
      'the bidder reads their own bid-cards in full');
    assert(handOf(await getState(nn), 'p1-bid').every((p) => p.hidden),
      'a spectator reads stubs for the bid too');
    {
      const jJson = JSON.stringify(await getState(nn, 'Janelle'));
      assert(tyBid.every((p) => !jJson.includes(p.label)),
        'no bid-card label appears anywhere in the opponent\'s state payload');
    }
    // End of the deal: the bid zone is flipped public in place — the
    // cards never move, and now everyone can read them where they sit.
    await send(nn, 'zone_privacy_set', 'Tyler', { zone: 'p1-bid', private: null });
    const revealed = handOf(await getState(nn, 'Janelle'), 'p1-bid');
    assert(revealed.length === 3 &&
      revealed.every((p) => typeof p.rank === 'string' && !p.hidden) &&
      tyBid.every((p) => revealed.some((q) => q.id === p.id && q.label === p.label)),
      'after the bid zone is flipped public in place, everyone can read the bid where it sits');
  }
  {
    // The dummy game: the deal itself places the dummy's bid — hidden
    // from both live players, readable by the GM, revealed openly.
    r = await req('POST', '/api/tables', { setupId: 'ninety-nine-dummy' });
    const ndBidTable = r.data.tableId;
    await send(ndBidTable, 'seat_claimed', 'Tyler', { seat: 'P1', username: 'Tyler' });
    await send(ndBidTable, 'seat_claimed', 'Janelle', { seat: 'P2', username: 'Janelle' });
    const dummyBidForTyler = handOf(await getState(ndBidTable, 'Tyler'), 'dummy-bid');
    assert(dummyBidForTyler.length === 3 && dummyBidForTyler.every((p) => p.hidden),
      'the dummy\'s bid is hidden from Player 1 (stubs only)');
    assert(handOf(await getState(ndBidTable, 'Janelle'), 'dummy-bid').every((p) => p.hidden),
      'the dummy\'s bid is hidden from Player 2 too');
    const tyDummyBid = handOf(await getState(ndBidTable, 'Tyler'), 'p1-hand').slice(0, 3);
    for (const c of tyDummyBid) {
      await send(ndBidTable, 'piece_moved', 'Tyler', { pieceId: c.id, to: { component: 'p1-bid' } });
    }
    assert(handOf(await getState(ndBidTable, 'Janelle'), 'p1-bid').length === 3 &&
      handOf(await getState(ndBidTable, 'Janelle'), 'p1-bid').every((p) => p.hidden),
      'in the dummy game a placed bid is hidden from the other live player');
    r = await req('POST', '/api/tables', { setupId: 'ninety-nine-dummy', gm: true, gmUsername: 'DummyGM' });
    assert(handOf(await getState(r.data.tableId, 'DummyGM'), 'dummy-bid').length === 3 &&
      handOf(await getState(r.data.tableId, 'DummyGM'), 'dummy-bid')
        .every((p) => typeof p.rank === 'string' && !p.hidden),
      'the GM reads the dummy\'s bid in full');
    await send(ndBidTable, 'zone_privacy_set', 'Tyler', { zone: 'dummy-bid', private: null });
    const dummyRevealed = handOf(await getState(ndBidTable, 'Janelle'), 'dummy-bid');
    assert(dummyRevealed.length === 3 &&
      dummyRevealed.every((p) => typeof p.rank === 'string' && !p.hidden) &&
      dummyBidForTyler.every((s) => dummyRevealed.some((q) => q.id === s.id)),
      'the dummy\'s bid zone, flipped public in place, is readable by everyone');
  }

  // === Zone privacy flips: zone_privacy_set ================================
  // Tyler, 15 Dec 2026: "Do it properly. Allow a zone to flip from
  // private to public and vice versa." A generic movement: the zone's
  // `private` designation is state, set at runtime like any other
  // movement, and redaction follows the CURRENT designation on every
  // read path — history included (a flip to public makes the zone's
  // recorded past readable; a flip back re-hides it).
  {
    r = await req('POST', '/api/tables', { setupId: 'ninety-nine-dummy', gm: true, gmUsername: 'FlipGM' });
    const nf = r.data.tableId;
    await send(nf, 'seat_claimed', 'Tyler', { seat: 'P1', username: 'Tyler' });
    await send(nf, 'seat_claimed', 'Janelle', { seat: 'P2', username: 'Janelle' });
    const compsOf = (st) => Object.fromEntries(st.components.map((c) => [c.id, c]));
    const dealIntoDummy = (entries) => entries.flatMap((e) => e.actions)
      .find((a) => a.type === 'piece_spawned' && a.payload.to && a.payload.to.component === 'dummy-hand');
    assert(handOf(await getState(nf, 'Tyler'), 'dummy-hand').every((p) => p.hidden),
      'flip: before it, a player reads stubs for the dummy hand');
    assert(handOf(await getState(nf, 'FlipGM'), 'dummy-hand').every((p) => typeof p.rank === 'string'),
      'flip: before it, the GM reads the dummy hand in full');
    assert(dealIntoDummy(await getLedger(nf, 'Tyler')).text.includes('face-down'),
      'flip: while the zone is private, the recorded deal into it reads scrubbed for a player');
    // The GM flips the dummy hand public — the post-bidding reveal.
    const eventsBefore = (await getState(nf)).eventCount;
    r = await send(nf, 'zone_privacy_set', 'FlipGM', { zone: 'dummy-hand', private: null });
    assert(r.status === 200, 'the GM flips the dummy hand public');
    const nfPublic = await getState(nf, 'Tyler');
    assert(nfPublic.eventCount === eventsBefore + 1 &&
      !('private' in compsOf(nfPublic)['dummy-hand']) &&
      handOf(nfPublic, 'dummy-hand').every((p) => typeof p.rank === 'string' && !p.hidden),
      'after the flip every player reads the dummy hand in full and the designation is gone');
    const flipAction = (await getLedger(nf, 'Tyler')).flatMap((e) => e.actions)
      .find((a) => a.type === 'zone_privacy_set');
    assert(flipAction && flipAction.text.includes('made "Dummy — hand" public') &&
      flipAction.payload.was === 'dummy' && flipAction.payload.private === null,
      'the ledger records the flip with readable text and the designation it replaced');
    assert(!dealIntoDummy(await getLedger(nf, 'Tyler')).text.includes('face-down'),
      'history follows the current designation: the recorded deal reads openly while the zone is public');
    await req('POST', `/api/tables/${nf}/end-turn`, { actor: 'FlipGM', idempotencyKey: 'flipgm-end-1' });
    // And back: private again — players lose the faces, history re-hides.
    r = await send(nf, 'zone_privacy_set', 'FlipGM', { zone: 'dummy-hand', private: 'dummy' });
    assert(r.status === 200 &&
      compsOf(await getState(nf, 'Tyler'))['dummy-hand'].private === 'dummy' &&
      handOf(await getState(nf, 'Tyler'), 'dummy-hand').every((p) => p.hidden),
      'flipping back to private re-hides the hand from players');
    assert(dealIntoDummy(await getLedger(nf, 'Tyler')).text.includes('face-down'),
      'history follows the flip back: the recorded deal reads scrubbed again');
    // Undo reverts the flip: the designation it replaced is restored.
    r = await req('POST', `/api/tables/${nf}/undo`, { actor: 'FlipGM' });
    assert(r.status === 200 &&
      !('private' in compsOf(await getState(nf, 'Tyler'))['dummy-hand']) &&
      handOf(await getState(nf, 'Tyler'), 'dummy-hand').every((p) => typeof p.rank === 'string'),
      'undoing the flip restores the previous designation (public again)');
    // Validation: only zones flip, and only to a holder string or null.
    r = await send(nf, 'zone_privacy_set', 'FlipGM', { zone: 'no-such-zone', private: null });
    assert(r.status === 400 && r.data.error.includes('unknown component'),
      'a flip naming an unknown component is refused');
    r = await send(nf, 'zone_privacy_set', 'FlipGM', { zone: 'deck', private: null });
    assert(r.status === 400 && r.data.error.includes('only a zone'),
      'a flip naming a non-zone is refused');
    r = await send(nf, 'zone_privacy_set', 'FlipGM', { zone: 'dummy-hand', private: 42 });
    assert(r.status === 400 && r.data.error.includes('holder string'),
      'a flip to a non-string holder is refused');
  }

  // Stack draws deal distinct cards and decrement; returning restores.
  const draw1 = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'deck-1', to: { component: 'p1-reserved' } });
  const draw2 = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'deck-1', to: { component: 'p1-reserved' } });
  assert(draw1.status === 200 && draw2.status === 200, 'drawing from a deck stack succeeds');
  const reserveDraws = async () =>
    (await getEvents(sp)).events.filter(
      (a) => a.type === 'piece_spawned' && a.payload.to && a.payload.to.component === 'p1-reserved'
    );
  const draws = await reserveDraws();
  assert(draws.length === 2 && draws[0].payload.pieceId !== draws[1].payload.pieceId,
    'two draws give two pieces');
  const drawIdA = draws[0].payload.pieceId;
  spState = await getState(sp);
  const drawnA = spState.pieces[drawIdA];
  const drawnB = spState.pieces[draws[1].payload.pieceId];
  assert(drawnA && drawnB &&
    (drawnA.label !== drawnB.label || canon(drawnA.cost) !== canon(drawnB.cost)),
    'stack draws deal distinct card prototypes');
  assert(spComps(spState)['deck-1'].remaining === 34, 'deck count drops by the draws');
  const ret = await send(sp, 'piece_removed', 'Tester', { pieceId: drawIdA });
  assert(ret.status === 200, 'returning a drawn card succeeds');
  spState = await getState(sp);
  const deckAfterReturn = spComps(spState)['deck-1'];
  assert(deckAfterReturn.remaining === 35 && deckAfterReturn.pieces.length === 35,
    'returning a card puts it back on the stack');
  const draw3 = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'deck-1', to: { component: 'p1-reserved' } });
  assert(draw3.status === 200, 'drawing again after a return succeeds');
  spState = await getState(sp);
  const drawsNow = await reserveDraws();
  const drawnC = spState.pieces[drawsNow[drawsNow.length - 1].payload.pieceId];
  assert(drawnC && drawnC.label === drawnA.label &&
    canon(drawnC.cost) === canon(drawnA.cost) && canon(drawnC.bonus) === canon(drawnA.bonus),
    'the returned card is the next one dealt again (stack order preserved)');

  // Taking gems is a pool-to-pool move: a spawn out of a bank supply
  // INTO the player's pool supply for that colour — the ordinary generic
  // spawn with a supply destination, nothing Splendor-specific. No
  // piece is created: the bank counts down and the pool counts up, and
  // the recorded action names both pools (no pieceId is recorded).
  const take1 = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'gem-emerald', to: { component: 'p1-gems-emerald' } });
  const take2 = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'gem-ruby', to: { component: 'p1-gems-ruby' } });
  assert(take1.status === 200 && take2.status === 200, 'taking gems from the bank into a player pool succeeds');
  spState = await getState(sp);
  assert(spComps(spState)['p1-gems-emerald'].remaining === 1 && spComps(spState)['p1-gems-ruby'].remaining === 1,
    'each taken token joins the stock of the pool of its own colour');
  assert(!Object.values(spState.pieces).some((p) => p.location.component.startsWith('p1-gems-')),
    'a take creates no loose token pieces — holdings are pool stock, never pieces');
  assert(spComps(spState)['gem-emerald'].remaining === 3 && spComps(spState)['gem-ruby'].remaining === 3,
    'the bank supplies count down as tokens are taken');
  const takeEvents = (await getEvents(sp)).events.filter(
    (a) => a.type === 'piece_spawned' && a.payload.to && a.payload.to.component === 'p1-gems-emerald');
  assert(takeEvents.length === 1 && !('pieceId' in takeEvents[0].payload) &&
    takeEvents[0].payload.fromSupply === 'gem-emerald',
    'the recorded take names both pools and no piece (playback flies the token pool to pool)');
  // Paying is the same move in reverse: a spawn out of the player's
  // pool into the bank supply.
  const payBack = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'p1-gems-emerald', to: { component: 'gem-emerald' } });
  assert(payBack.status === 200, 'paying a token back to the bank (pool to pool) succeeds');
  spState = await getState(sp);
  assert(spComps(spState)['p1-gems-emerald'].remaining === 0 && spComps(spState)['gem-emerald'].remaining === 4,
    'the paid token leaves the pool stock and rejoins the bank');
  // Spawning from a supply into itself is a recorded no-op.
  const selfSpawn = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'gem-ruby', to: { component: 'gem-ruby' } });
  spState = await getState(sp);
  assert(selfSpawn.status === 200 && spComps(spState)['gem-ruby'].remaining === 3,
    'a spawn from a supply into itself changes no stock');
  // A piece dropped onto a FOREIGN supply is refused: a supply holds
  // only its OWN declared pieces (the supply-membership rule —
  // Tyler's Splendor report, 17 Dec 2026: an Emerald supply must not
  // accept an Onyx token). piece_removed with toSupply naming a gem
  // pool cannot absorb a reserved card; the fold refuses, the card
  // stays where it was, and no stock moves on either side.
  const reservedCard = Object.values(spState.pieces).find((p) => p.location.component === 'p1-reserved');
  const foreign = await send(sp, 'piece_removed', 'Tester', { pieceId: reservedCard.id, toSupply: 'gem-ruby' });
  assert(foreign.status === 400 && /cannot go into supply "gem-ruby"/.test(foreign.data.error || ''),
    'removing a piece into a foreign supply is refused by supply membership');
  spState = await getState(sp);
  assert(spState.pieces[reservedCard.id] && spComps(spState)['gem-ruby'].remaining === 3 &&
    spComps(spState)['deck-1'].remaining === 34,
    'the refused removal moved no stock and the card stays on the table');
  // The foreign pool-to-pool spawn is refused the same way: an Onyx
  // token drawn from its bank cannot be spawned into the Emerald pool.
  const foreignSpawn = await send(sp, 'piece_spawned', 'Tester', { fromSupply: 'gem-onyx', to: { component: 'p1-gems-emerald' } });
  assert(foreignSpawn.status === 400, 'a foreign pool-to-pool spawn is refused by supply membership');
  spState = await getState(sp);
  assert(spComps(spState)['p1-gems-emerald'].remaining === 0 && spComps(spState)['gem-onyx'].remaining === 4,
    'the refused spawn moved no stock on either side');
  // And the plain return still works: the reserved card removed with
  // no toSupply goes home to its deck.
  const returnedHome = await send(sp, 'piece_removed', 'Tester', { pieceId: reservedCard.id });
  assert(returnedHome.status === 200, 'the reserved card removed plainly returns to its origin deck');
  spState = await getState(sp);
  assert(!spState.pieces[reservedCard.id] && spComps(spState)['deck-1'].remaining === 35,
    'the deck count is restored and the card is off the table');

  // A GM-run Splendor table with no explicit brief inherits the config's.
  r = await req('POST', '/api/tables', { setupId: 'splendor', gm: true, gmUsername: 'SplendorGM' });
  assert(r.status === 201, 'GM-run splendor table created');
  const spGmState = await getState(r.data.tableId);
  assert(spGmState.gmMode === true && typeof spGmState.brief === 'string' &&
    spGmState.brief.includes('15 prestige'),
    'GM splendor table defaults to the bundled brief');
  assert(spGmState.brief.includes('pool of that colour') && spGmState.brief.includes('across all six pools'),
    'the bundled brief describes per-colour pools and the six-pool hand limit');
  assert(!spGmState.brief.includes('counter_changed') && !spGmState.brief.includes('bank pool minus'),
    'the brief no longer records held gems as counters');

  // --- end-turn signal on an open table: a social signal, not a gate --------
  // Tyler (14 Dec 2026): on a freeform table a player should be able to
  // signal they are done — the ledger logs "Tyler ended their turn" and
  // the other player's page toasts it. The client sends the signal as an
  // annotation action flagged payload.signal === 'end_turn' (the generic
  // vocabulary — the end-turn endpoint alone creates no entry of its
  // own), then closes the entry with the ordinary end-turn call. This
  // section mirrors those exact calls and checks the ledger shape, the
  // state invariance, and that play stays free afterwards.
  const createdEt = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  assert(createdEt.status === 201, 'end-turn signal: open table created');
  const te = createdEt.data.tableId;
  r = await send(te, 'seat_claimed', 'Tyler', { seat: 'X', username: 'Tyler' });
  assert(r.status === 200, 'end-turn signal: Tyler claims seat X');
  r = await send(te, 'seat_claimed', 'Janelle', { seat: 'O', username: 'Janelle' });
  assert(r.status === 200, 'end-turn signal: Janelle claims seat O');

  // Tyler plays a move (his turn entry opens), then ends his turn.
  r = await send(te, 'piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } });
  assert(r.status === 200, 'end-turn signal: Tyler places his cross');
  const etBefore = await getState(te);
  const etEntriesBefore = (await getLedger(te)).length;
  r = await send(te, 'annotation', 'Tyler', { text: 'Tyler ended their turn', signal: 'end_turn' });
  assert(r.status === 200 && r.data.entrySeq === etEntriesBefore - 1,
    'the signal annotation lands in Tyler\'s open turn entry (no entry of its own)');
  r = await req('POST', `/api/tables/${te}/end-turn`, { actor: 'Tyler', idempotencyKey: 'et-tyler-1' });
  assert(r.status === 200, 'the ordinary end-turn call still closes the entry');
  let etEntries = await getLedger(te);
  const tylerTurn = etEntries[etEntries.length - 1];
  assert(etEntries.length === etEntriesBefore && tylerTurn.actor === 'Tyler' && tylerTurn.open === false,
    'the turn entry is Tyler\'s, closed, and the signal added no extra entry');
  const tylerSignal = tylerTurn.actions[tylerTurn.actions.length - 1];
  assert(tylerTurn.actions.length === 2 && tylerSignal.type === 'annotation' &&
    tylerSignal.text === 'Tyler ended their turn' && tylerSignal.payload.signal === 'end_turn',
    'the entry reads "…placed a piece, Tyler ended their turn" with the signal flag intact');
  const etAfter = await getState(te);
  assert(canon(etAfter.pieces) === canon(etBefore.pieces) &&
    canon(etAfter.markers) === canon(etBefore.markers) &&
    canon(etAfter.seats) === canon(etBefore.seats) &&
    canon(etAfter.components) === canon(etBefore.components),
    'the signal changed no pieces, markers, seats or components');
  assert(etAfter.eventCount === etBefore.eventCount + 1,
    'the only state change is the action counter (the annotation itself)');

  // Janelle has made no moves: her signal stands alone as one new entry.
  const etBeforeJ = await getState(te);
  const etEntriesBeforeJ = (await getLedger(te)).length;
  const etFeedBeforeJ = (await getEvents(te, -1)).latest;
  r = await send(te, 'annotation', 'Janelle', { text: 'Janelle ended their turn', signal: 'end_turn' });
  assert(r.status === 200, 'end-turn signal: Janelle signals with no moves made');
  etEntries = await getLedger(te);
  const janelleTurn = etEntries[etEntries.length - 1];
  assert(etEntries.length === etEntriesBeforeJ + 1 && janelleTurn.actor === 'Janelle' &&
    janelleTurn.actions.length === 1 && janelleTurn.actions[0].type === 'annotation' &&
    janelleTurn.actions[0].payload.signal === 'end_turn',
    'a signal with no moves is exactly one new entry holding exactly the signal action');
  const etAfterJ = await getState(te);
  assert(canon(etAfterJ.pieces) === canon(etBeforeJ.pieces) &&
    canon(etAfterJ.markers) === canon(etBeforeJ.markers) &&
    canon(etAfterJ.seats) === canon(etBeforeJ.seats) &&
    canon(etAfterJ.components) === canon(etBeforeJ.components) &&
    etAfterJ.eventCount === etBeforeJ.eventCount + 1,
    'Janelle\'s standalone signal also changed nothing but the action counter');
  const etFeed = await getEvents(te, etFeedBeforeJ);
  assert(etFeed.events.some((a) => a.type === 'annotation' && a.actor === 'Janelle' &&
    a.payload && a.payload.signal === 'end_turn'),
    'the events feed carries the signal flag (what the other page\'s toast hook consumes)');
  r = await req('POST', `/api/tables/${te}/end-turn`, { actor: 'Janelle', idempotencyKey: 'et-janelle-1' });
  assert(r.status === 200 && (await getLedger(te)).length === etEntriesBeforeJ + 1,
    'Janelle\'s end-turn call closes her signal entry and adds nothing');

  // Freedom of play is untouched: having "ended", Tyler can still move.
  r = await send(te, 'piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  assert(r.status === 200, 'after ending his turn, Tyler can still move — the signal is not a gate');

  // === Directory pendingCount ===================================================
  // The tables directory (GET /api/tables) reports how many submitted
  // turns are waiting on the GM. That count is the table's ACTUAL
  // pending total — not the length of the summary's pending list,
  // which is filtered to what the reader may see (an anonymous reader
  // sees no pending entries at all, and a player only their own).
  // Regression test for the live 15 Dec 2026 bug: t-e430e4a2's
  // directory row said 0 while a submitted turn awaited the GM, and
  // the hamburger menu's "waiting on the GM" note read the same 0.
  {
    const dirRow = async (id, as) => {
      const d = (await req('GET', `/api/tables${as ? `?as=${encodeURIComponent(as)}` : ''}`)).data;
      return (d.tables || []).find((t) => t.tableId === id);
    };
    r = await req('POST', '/api/tables', { setupId: 'tic-tac-toe', gm: true, gmUsername: 'mabel', brief: BRIEF });
    assert(r.status === 201, 'directory-check GM table created');
    const td = r.data.tableId;
    await send(td, 'seat_claimed', 'pete', { seat: 'X', username: 'pete' });
    await send(td, 'marker_set', 'mabel', { key: 'current_turn', value: 'pete' });
    let row = await dirRow(td);
    assert(row && row.pendingCount === 0, 'directory: a fresh GM table shows pendingCount 0');
    r = await submitTurn(td, 'pete', [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } }]);
    assert(r.status === 200 && !!r.data.pendingId, 'pete submits a turn via the batch path');
    const pdId = r.data.pendingId;
    row = await dirRow(td);
    assert(row && row.pendingCount === 1,
      'directory: an anonymous read shows pendingCount 1 while the turn waits on the GM');
    row = await dirRow(td, 'mabel');
    assert(row && row.pendingCount === 1, 'directory: the GM\'s read also shows 1');
    await send(td, 'seat_claimed', 'quinn', { seat: 'O', username: 'quinn' });
    row = await dirRow(td, 'quinn');
    assert(row && row.pendingCount === 1,
      'directory: another player — who cannot see the pending entry itself — still counts it');
    r = await req('POST', `/api/tables/${td}/reject-turn`, { actor: 'mabel', pendingId: pdId, text: 'GM: not this time.' });
    assert(r.status === 200, 'the GM rejects the turn');
    row = await dirRow(td);
    assert(row && row.pendingCount === 0, 'directory: after rejection the count returns to 0');
    r = await submitTurn(td, 'pete', [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 1 } } }]);
    assert(r.status === 200 && !!r.data.pendingId, 'pete submits again');
    const pd2 = r.data.pendingId;
    row = await dirRow(td);
    assert(row && row.pendingCount === 1, 'directory: the fresh submission shows 1 again');
    r = await req('POST', `/api/tables/${td}/approve-turn`, { actor: 'mabel', pendingId: pd2 });
    assert(r.status === 200, 'the GM approves the turn');
    row = await dirRow(td);
    assert(row && row.pendingCount === 0, 'directory: after approval the count returns to 0');
    const dState = await getState(td);
    assert(dState.pendingCount === 0 && dState.pending.length === 0,
      'the state summary itself carries the viewer-independent pendingCount beside the filtered list');
  }

  // === Table deletion (the Games page's tidy-up) ==============================
  // DELETE /api/tables/:id removes a table entirely: directory row,
  // stored state, every read. Explicit DELETE only; a missing table is
  // a clean 404, and other tables are untouched.
  {
    const dirIds = async () =>
      ((await req('GET', '/api/tables')).data.tables || []).map((t) => t.tableId);
    r = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
    assert(r.status === 201, 'a scratch table is created for the deletion check');
    const delId = r.data.tableId;
    assert((await dirIds()).includes(delId), 'the scratch table is in the directory before deletion');
    r = await req('DELETE', `/api/tables/${delId}`);
    assert(r.status === 200 && r.data.deleted === delId, 'DELETE removes the table');
    assert(!(await dirIds()).includes(delId), 'the deleted table is gone from the directory');
    r = await req('GET', `/api/tables/${delId}`);
    assert(r.status === 404, 'a direct read of the deleted table 404s');
    r = await req('DELETE', `/api/tables/${delId}`);
    assert(r.status === 404, 'deleting the same table again is a clean 404, not a crash');
    r = await req('DELETE', '/api/tables/t-never-existed');
    assert(r.status === 404, 'deleting a table that never existed is a clean 404');
    assert((await dirIds()).includes(sp), 'other tables are untouched by the deletion');
  }

  // === Games page: served wiring ==============================================
  // The games list lives on its own page now (it outgrew the
  // hamburger): the page is served, sorts through the pure helper and
  // deletes through the endpoint; the menu only links to it.
  {
    const gamesRes = await reqText('/games.html');
    assert(gamesRes.status === 200 && gamesRes.text.includes('<title>Games') &&
      gamesRes.text.includes('games.js'),
      'the Games page is served with its script');
    const gamesJs = await (await fetch(BASE + '/games.js')).text();
    assert(gamesJs.includes("from './gameslist.js'") && gamesJs.includes('sortTables') &&
      gamesJs.includes("api('DELETE'"),
      'the Games page sorts through the shared helper and deletes through the endpoint');
    assert(homePage.text.includes('href="/games.html"') && !homePage.text.includes('menu-tables'),
      'the hamburger links to the Games page and no longer embeds the tables list');
    assert(!servedApp.includes('menu-tables'),
      'the served front end no longer fetches or renders a tables list into the menu');
  }

  // === Seat-name labels =======================================================
  // A component may declare the seat it belongs to (`seat: '<seatId>'` —
  // config data; a private area's `private` names its seat the same
  // way). While the seat is claimed, NEW server-generated action text
  // naming the component uses the claiming username; the stored label
  // never changes and entries written before the claim keep their words.
  {
    const sc = Object.fromEntries(spState.components.map((c) => [c.id, c]));
    assert(sc['p1-gems-emerald'].seat === 'P1' && sc['p1-cards-ruby'].seat === 'P1' && sc['p1-reserved'].seat === 'P1' &&
      sc['p1-nobles'].seat === 'P1' && sc['p2-nobles'].seat === 'P2' && sc['p1-frame'].seat === 'P1' && sc['p2-frame'].seat === 'P2' &&
      sc['p2-gems-gold'].seat === 'P2' && sc['p1-prestige'].seat === 'P1' && sc['p2-prestige'].seat === 'P2' &&
      !('seat' in sc['nobles']) && !('seat' in sc['gem-emerald']) && !('seat' in sc['p1-divider']),
      'splendor: each player\'s pools, bought, reserved and nobles zones, prestige counter and band frame declare their seat');
    assert(nnc['p1-hand'].seat === 'P1' && nnc['p1-bid'].seat === 'P1' && nnc['p1-tricks'].seat === 'P1' &&
      nnc['p1-score'].seat === 'P1' && nnc['p3-score'].seat === 'P3' && !('seat' in nnc['trick']),
      'ninety-nine: hands, bid zones, tricks counters and score counters declare their seats');
    const ndc2 = Object.fromEntries(ndState.components.map((c) => [c.id, c]));
    assert(ndc2['p1-hand'].seat === 'P1' && ndc2['p2-score'].seat === 'P2' &&
      !('seat' in ndc2['dummy-hand']) && !('seat' in ndc2['dummy-bid']) && !('seat' in ndc2['dummy-score']) && !('seat' in ndc2['dummy-tricks']),
      'ninety-nine dummy: the live players\' components declare seats; the dummy\'s declare none');

    // Action text: generic before the claim, the player's name after.
    r = await req('POST', '/api/tables', { setupId: 'splendor' });
    const sl = r.data.tableId;
    const actionTexts = async () => {
      const entries = await getLedger(sl);
      return entries.flatMap((e) => e.actions.map((a) => a.text || ''));
    };
    await send(sl, 'piece_spawned', 'alice', { fromSupply: 'gem-emerald', to: { component: 'p1-gems-emerald' } });
    let texts = await actionTexts();
    assert(texts.some((t) => t.includes('Player 1 — Emerald pool')) && !texts.some((t) => t.includes('Janelle — Emerald pool')),
      'before any claim, action text uses the generic seat label ("Player 1 — Emerald pool")');
    await send(sl, 'seat_claimed', 'Janelle', { seat: 'P1', username: 'Janelle' });
    await send(sl, 'piece_spawned', 'Janelle', { fromSupply: 'gem-ruby', to: { component: 'p1-gems-ruby' } });
    await send(sl, 'counter_changed', 'Janelle', { counterId: 'p1-prestige', delta: 3 });
    texts = await actionTexts();
    assert(texts.some((t) => t.includes('Janelle — Ruby pool')),
      'after the claim, new action text names the player ("Janelle — Ruby pool")');
    assert(texts.some((t) => t.includes('"Janelle Prestige"')),
      'counter text names the player too ("Janelle Prestige")');
    assert(texts.some((t) => t.includes('Player 1 — Emerald pool')),
      'the entry written before the claim keeps its original generic wording — history is not rewritten');
    const slState = await getState(sl);
    const slPool = slState.components.find((c) => c.id === 'p1-gems-emerald');
    assert(slPool.label === 'Player 1 — Emerald pool' && slPool.seat === 'P1',
      'the stored component label itself never changes — substitution happens where text is generated');
  }

  // === Board canvas (generic board surface + placement data) ==================
  // A board is a component like any other. Placement (`at`) is config data
  // the engine stores verbatim and never interprets; a movement into a
  // board-placed zone is the same generic movement as into any zone, and
  // the board surface itself holds no pieces.
  const boardSetup = {
    id: 'board-check', name: 'Board Check',
    seats: [{ id: 'A', label: 'Seat A' }],
    events: [
      { type: 'component_added', payload: { component: { id: 'canvas', kind: 'board', label: 'Canvas', width: 10, height: 8 } } },
      { type: 'component_added', payload: { component: { id: 'vault', kind: 'zone', label: 'Vault', at: { x: 1, y: 1, w: 4, h: 3 } } } },
      { type: 'component_added', payload: { component: { id: 'tokens', kind: 'supply', label: 'Tokens', count: 3, at: { x: 6, y: 1, w: 3, h: 3 }, piece: { kind: 'token', label: '●' } } } },
      { type: 'component_added', payload: { component: { id: 'score', kind: 'counter', label: 'Score', value: 0 } } },
    ],
  };
  r = await req('POST', '/api/tables', { setup: boardSetup });
  assert(r.status === 201, 'a table with a board surface is created from an inline setup');
  const bt = r.data.tableId;
  let bState = await getState(bt);
  const bc = Object.fromEntries(bState.components.map((c) => [c.id, c]));
  assert(bc.canvas && bc.canvas.kind === 'board' && bc.canvas.width === 10 && bc.canvas.height === 8,
    'the board surface is stored as a component with its declared size');
  assert(canon(bc.vault.at) === canon({ x: 1, y: 1, w: 4, h: 3 }),
    'a placed zone carries its `at` placement verbatim (data, uninterpreted)');
  assert(canon(bc.tokens.at) === canon({ x: 6, y: 1, w: 3, h: 3 }),
    'a placed supply carries its `at` placement verbatim');
  assert(!('at' in bc.score), 'the counter carries no placement (side panel)');
  const bSpawn = await send(bt, 'piece_spawned', 'Tester', { fromSupply: 'tokens', to: { component: 'vault' } });
  assert(bSpawn.status === 200, 'spawning into a board-placed zone succeeds');
  bState = await getState(bt);
  const bPiece = Object.values(bState.pieces)[0];
  assert(bPiece && bPiece.location.component === 'vault',
    'the piece sits in the board zone — the same generic movement as any zone');
  const bBad = await send(bt, 'piece_spawned', 'Tester', { fromSupply: 'tokens', to: { component: 'canvas' } });
  assert(bBad.status === 400, 'pieces cannot be placed into the board surface itself');
  r = await req('POST', '/api/tables', {
    setup: {
      id: 'board-bad', name: 'Bad Board',
      events: [
        { type: 'component_added', payload: { component: { id: 'canvas', kind: 'board', label: 'Canvas', width: 0, height: 8 } } },
      ],
    },
  });
  assert(r.status === 400, 'a board surface without a positive size is rejected at setup');

  // --- dice: the Yahtzee setup, the roll endpoint, undo transparency ------------
  // The acceptance test for dice support, in its physical form: five
  // d6 start in the Dice cup; a roll is made by the SERVER (POST /roll
  // names only the zone) and DUMPS the cup's dice into the Dice tray
  // as it re-faces them — one standalone ledger entry. Keepers move
  // from the tray to the one shared held zone (which declares
  // roll: false — no rerolling the keepers in place); rerolls are
  // made from the tray itself, on the dice remaining in it. And —
  // Tyler's transparency rule — a roll can be undone like anything
  // else, but the undo leaves a permanent note naming the results
  // that were reverted; undoing a whole turn never touches a roll.
  const setupsList = (await req('GET', '/api/setups')).data.setups;
  const yzSetup = setupsList.find((s) => s.id === 'yahtzee');
  assert(yzSetup && yzSetup.name === 'Yahtzee' && typeof yzSetup.brief === 'string' && yzSetup.brief.includes('THREE'),
    'the setup registry carries Yahtzee with its GM brief (the three-roll turn structure)');
  const roll = (tableId, actor, zone, key, pieceIds) =>
    req('POST', `/api/tables/${tableId}/roll`, {
      actor, zone,
      idempotencyKey: key || `roll-${Math.random().toString(36).slice(2)}`,
      ...(pieceIds ? { pieceIds } : {}),
    });
  const diceOf = (st, zone) =>
    Object.values(st.pieces).filter((p) => p.location.component === zone && Array.isArray(p.faces));

  const createdYz = await req('POST', '/api/tables', { setupId: 'yahtzee' });
  assert(createdYz.status === 201 && createdYz.data.tableId, 'Yahtzee table created');
  const yz = createdYz.data.tableId;
  let yzState = await getState(yz);
  assert(diceOf(yzState, 'cup').length === 5 && diceOf(yzState, 'cup').every((p) => p.face === 0),
    'five dice start in the Dice cup, each on its first face');
  const yzCard = yzState.components.find((c) => c.id === 'scorecard');
  assert(yzState.components.find((c) => c.id === 'dice-supply').remaining === 0 &&
    yzCard && yzCard.kind === 'scorecard' && yzCard.rows.length === 15 &&
    Object.keys(yzCard.cells).length === 0 &&
    !yzState.components.some((c) => c.id === 'p1-score' || c.id === 'p2-score'),
    'the dice supply is dealt out; scoring lives on the shared scorecard (15 rows, blank) — no score counters');
  const yzCup = yzState.components.find((c) => c.id === 'cup');
  assert(yzCup && yzCup.rollsInto === 'tray' &&
    yzState.components.some((c) => c.id === 'tray' && c.kind === 'zone'),
    'the cup declares its dump target: the Dice tray zone sits beside it');
  const yzHeld = yzState.components.find((c) => c.id === 'held');
  assert(yzHeld && yzHeld.kind === 'zone' && yzHeld.roll === false &&
    !yzState.components.some((c) => c.id === 'p1-held' || c.id === 'p2-held'),
    'ONE shared Held dice zone serves both players, declaring roll: false — no per-player held zones');

  // The roll: server-generated, recorded, visible to a second viewer —
  // and a DUMP: the dice land in the tray with their new faces.
  const rollKey = 'yz-roll-1';
  r = await roll(yz, 'Tyler', 'cup', rollKey);
  assert(r.status === 200 && r.data.rolls.length === 5 &&
    r.data.rolls.every((x) => x.face >= 0 && x.face <= 5 && x.label === String(x.face + 1)),
    'POST /roll rolls all five cup dice and returns the server-generated results');
  const rolledFaces = Object.fromEntries(r.data.rolls.map((x) => [x.pieceId, x.face]));
  yzState = await getState(yz);
  assert(diceOf(yzState, 'cup').length === 0 &&
    diceOf(yzState, 'tray').length === 5 &&
    diceOf(yzState, 'tray').every((p) => p.face === rolledFaces[p.id]),
    'the roll dumped the cup: all five dice are in the tray showing exactly the faces the roll returned');
  const yzViewer = await getState(yz, 'Matt');
  assert(diceOf(yzViewer, 'tray').every((p) => p.face === rolledFaces[p.id]),
    'a second viewer sees the dumped dice and their new faces');
  let yzEntries = await getLedger(yz);
  const rollEntry = yzEntries[yzEntries.length - 1];
  assert(rollEntry.open === false && !rollEntry.admin && rollEntry.actions.length === 1 &&
    rollEntry.actions[0].type === 'dice_rolled' &&
    /^Tyler rolled 5 dice in Dice cup and dumped them into Dice tray: [1-6](, [1-6]){4}$/.test(rollEntry.actions[0].text),
    'the roll is a standalone closed ledger entry with a readable line ("Tyler rolled 5 dice in Dice cup and dumped them into Dice tray: …")');
  r = await roll(yz, 'Tyler', 'cup', rollKey);
  assert(r.status === 200 && r.data.duplicate === true &&
    (await getLedger(yz)).length === yzEntries.length,
    'a retried roll (same idempotency key) returns the original roll — no re-roll, no new entry');

  // Forgery: a client-posted dice_rolled is refused — results are never client-chosen.
  const aDie = diceOf(yzState, 'tray')[0];
  r = await send(yz, 'dice_rolled', 'Tyler', { zone: 'cup', rolls: [{ pieceId: aDie.id, face: 5 }] });
  assert(r.status === 400 && (await getState(yz)).pieces[aDie.id].face === rolledFaces[aDie.id],
    'posting a dice_rolled action directly is refused and changes nothing');

  // Hold two dice out of the TRAY; the other three go back in the cup,
  // and the next roll touches only the dice physically in the cup.
  const heldDice = diceOf(yzState, 'tray').slice(0, 2);
  for (const d of heldDice) {
    r = await send(yz, 'piece_moved', 'Tyler', { pieceId: d.id, to: { component: 'held' } });
    assert(r.status === 200, 'a die moves out of the tray into the held zone');
  }
  const heldFaces = Object.fromEntries(heldDice.map((d) => [d.id, rolledFaces[d.id]]));
  r = await req('POST', `/api/tables/${yz}/end-turn`, { actor: 'Tyler' });
  assert(r.status === 200, 'the holds are closed off with an end-turn');
  yzState = await getState(yz);
  for (const d of diceOf(yzState, 'tray')) {
    r = await send(yz, 'piece_moved', 'Tyler', { pieceId: d.id, to: { component: 'cup' } });
    assert(r.status === 200, 'a die goes back into the cup for the next roll');
  }
  r = await req('POST', `/api/tables/${yz}/end-turn`, { actor: 'Tyler' });
  assert(r.status === 200, 'the returns are closed off with an end-turn, so the coming roll is the latest entry');
  r = await roll(yz, 'Tyler', 'cup');
  assert(r.status === 200 && r.data.rolls.length === 3, 'the second roll rolls only the three dice put back in the cup');
  yzState = await getState(yz);
  assert(heldDice.every((d) => yzState.pieces[d.id].face === heldFaces[d.id] &&
    yzState.pieces[d.id].location.component === 'held'),
    'the held dice are untouched by the cup roll — faces and place alike');
  assert(diceOf(yzState, 'tray').length === 3 && diceOf(yzState, 'cup').length === 0,
    'the second roll dumped its three dice into the tray again');
  const secondRollText = (await getLedger(yz)).at(-1).actions[0].text;
  r = await roll(yz, 'Tyler', 'held');
  assert(r.status === 400, 'rolling the held zone is refused while it holds dice — it declares roll: false, so keepers are never rerolled in place');

  // Undo transparency: the roll CAN be undone (the dice return to the
  // cup with their previous faces), but the ledger permanently shows
  // what was reverted.
  r = await req('POST', `/api/tables/${yz}/undo`, { actor: 'Tyler' });
  assert(r.status === 200, 'the roll can be undone like any other entry');
  yzState = await getState(yz);
  assert(diceOf(yzState, 'cup').length === 3 &&
    diceOf(yzState, 'cup').every((p) => p.face === rolledFaces[p.id]) &&
    diceOf(yzState, 'tray').length === 0,
    'undoing the roll returns the dice to the cup with the faces the first roll left');
  yzEntries = await getLedger(yz);
  const trace = yzEntries[yzEntries.length - 1];
  assert(trace.actions.length === 1 && trace.actions[0].payload.signal === 'roll_undone' &&
    trace.actions[0].text.includes('undid their roll in Dice cup') &&
    trace.actions[0].text.includes(secondRollText.split(': ')[1]),
    'the undo leaves a permanent trace note naming the results that were reverted');
  const firstRollAfter = yzEntries.find((e) => e.seq === rollEntry.seq);
  assert(firstRollAfter && canon(firstRollAfter) === canon(rollEntry),
    'the first roll still stands in the ledger, unchanged');
  r = await roll(yz, 'Tyler', 'cup');
  assert(r.status === 200, 'rolling again after the undo works');
  yzEntries = await getLedger(yz);
  assert(yzEntries.at(-2).actions[0].payload.signal === 'roll_undone' &&
    yzEntries.at(-1).actions[0].type === 'dice_rolled',
    'roll → undo → re-roll reads in sequence: the trace, then the new roll — the pattern is obvious in the log');

  // Sealed rolls over HTTP on a GM table (Tyler's turn-privacy rule):
  // the player's roll is recorded by the server but SEALED — the
  // roller and the GM see the faces, the other player sees nothing —
  // until the turn is submitted and approved, when the roll
  // materialises in the ledger with exactly the recorded faces.
  const createdYzGm = await req('POST', '/api/tables', {
    setupId: 'yahtzee', gm: true, gmUsername: 'Muse', brief: yzSetup.brief,
  });
  assert(createdYzGm.status === 201 && createdYzGm.data.tableId, 'GM Yahtzee table created');
  const yzg = createdYzGm.data.tableId;
  await send(yzg, 'seat_claimed', 'Tyler', { seat: 'P1', username: 'Tyler' });
  await send(yzg, 'seat_claimed', 'Matt', { seat: 'P2', username: 'Matt' });
  await send(yzg, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  const yzgCupIds = diceOf(await getState(yzg), 'cup').map((p) => p.id);
  r = await roll(yzg, 'Tyler', 'cup', 'yzg-roll', yzgCupIds);
  assert(r.status === 200 && r.data.sealed === true && r.data.rollId && r.data.rolls.length === 5,
    'on a GM table a player roll SEALS: the server records it and returns the faces to the roller only');
  const yzgRollId = r.data.rollId;
  const yzgDie = r.data.rolls[0];
  const yzgMattView = await getState(yzg, 'Matt');
  assert(diceOf(yzgMattView, 'cup').length === 5 && diceOf(yzgMattView, 'cup').every((p) => p.face === 0) &&
    !(yzgMattView.sealedRolls || []).some((x) => x.rollId === yzgRollId) &&
    !(await getLedger(yzg, 'Matt')).some((e) => e.actions.some((a) => a.type === 'dice_rolled')),
    "the other player sees NOTHING of the sealed roll — pre-turn table, no ledger entry, no record");
  const yzgGmView = await getState(yzg, 'Muse');
  assert((yzgGmView.sealedRolls || []).some((x) => x.rollId === yzgRollId &&
      x.results.map((y) => y.face).join(',') === r.data.rolls.map((y) => y.face).join(',')),
    'the GM\'s state read carries the sealed roll with its recorded faces');
  r = await submitTurn(yzg, 'Tyler', [
    { type: 'dice_rolled', payload: { rollRef: yzgRollId } },
    { type: 'piece_moved', payload: { pieceId: yzgDie.pieceId, to: { component: 'held' } } },
  ]);
  assert(r.status === 200 && r.data.pendingId, 'the player submits the turn, spending the sealed roll by reference');
  r = await req('POST', `/api/tables/${yzg}/approve-turn`, { actor: 'Muse', pendingId: r.data.pendingId });
  assert(r.status === 200, 'the GM approves the turn');
  const yzgEntries = await getLedger(yzg);
  const yzgTurnEntry = yzgEntries.at(-1);
  assert(yzgTurnEntry.actions[0].type === 'dice_rolled' &&
    yzgTurnEntry.actions[0].payload.rolls.map((x) => x.face).join(',') ===
      yzgGmView.sealedRolls.find((x) => x.rollId === yzgRollId).results.map((x) => x.face).join(','),
    'on approval the roll materialises in the ledger in sequence, faces exactly as sealed');
  const yzgState = await getState(yzg);
  assert(yzgState.pieces[yzgDie.pieceId].location.component === 'held' &&
    yzgState.pieces[yzgDie.pieceId].face === yzgDie.face,
    'the approved turn lands whole: the held die shows its sealed face');
  // The GM undoes the turn: the materialised roll reverts WITH it,
  // the transparency trace names the reverted results, and the
  // sealed record survives, still consumed.
  r = await req('POST', `/api/tables/${yzg}/undo`, { actor: 'Muse' });
  assert(r.status === 200, 'the GM undoes the approved turn');
  const yzgAfterUndo = await getState(yzg, 'Muse');
  assert(diceOf(yzgAfterUndo, 'cup').length === 5 && diceOf(yzgAfterUndo, 'cup').every((p) => p.face === 0),
    'undoing the turn reverts the materialised roll with it — dice back in the cup, pre-roll faces');
  assert((await getLedger(yzg)).at(-1).actions[0].payload.signal === 'roll_undone',
    'the undo leaves the roll_undone trace naming the reverted results');
  assert((yzgAfterUndo.sealedRolls || []).some((x) => x.rollId === yzgRollId && x.consumed === true),
    'the sealed record survives the undo, still marked consumed');

  // Private dice handling over HTTP: a player moving a DIE on a GM
  // table posts ONE ordinary event and is refused — dice draft like
  // every other piece; nothing lands until a turn is submitted and
  // approved. A NON-die move posted the same way is refused too.
  const yzgCupDie = Object.values(yzgAfterUndo.pieces).find(
    (p) => p.location.component === 'cup' && Array.isArray(p.faces)
  );
  r = await send(yzg, 'piece_moved', 'Tyler', { pieceId: yzgCupDie.id, to: { component: 'held' } });
  assert(r.status === 400,
    'GM table: a player die move posted as one event is refused — it belongs in the turn draft');
  r = await send(yzg, 'counter_changed', 'Tyler', { counterId: 'scorecard', delta: 1 });
  assert(r.status === 400,
    'GM table: a non-die movement posted one-at-a-time is refused the same way');

  // A second turn on the same GM table, played the tray way: cup roll
  // (the dump), two keepers into the shared held zone, and the reroll
  // sealed FROM THE TRAY — the GM counts cup and tray rolls together
  // toward the three. The whole turn reads correctly in the ledger.
  const t2CupIds = diceOf(await getState(yzg), 'cup').map((p) => p.id);
  r = await roll(yzg, 'Tyler', 'cup', 'yzg-roll-t2-1', t2CupIds);
  assert(r.status === 200 && r.data.sealed === true && r.data.rolls.length === 5,
    'second turn: the cup roll seals as before');
  const t2Roll1 = r.data;
  const t2Keepers = t2Roll1.rolls.slice(0, 2).map((x) => x.pieceId);
  const t2Rest = t2Roll1.rolls.slice(2).map((x) => x.pieceId);
  r = await roll(yzg, 'Tyler', 'tray', 'yzg-roll-t2-2', t2Rest);
  assert(r.status === 200 && r.data.sealed === true && r.data.rolls.length === 3 && r.data.rollsInto == null,
    'second turn: the reroll seals FROM THE TRAY — three dice, no dump target');
  const t2Roll2 = r.data;
  const t2Final = new Map();
  for (const x of t2Roll1.rolls) if (t2Keepers.includes(x.pieceId)) t2Final.set(x.pieceId, x.face);
  for (const x of t2Roll2.rolls) t2Final.set(x.pieceId, x.face);
  const t2Chance = [...t2Final.values()].reduce((a, f) => a + f + 1, 0);
  r = await submitTurn(yzg, 'Tyler', [
    { type: 'dice_rolled', payload: { rollRef: t2Roll1.rollId } },
    ...t2Keepers.map((id) => ({ type: 'piece_moved', payload: { pieceId: id, to: { component: 'held' } } })),
    { type: 'dice_rolled', payload: { rollRef: t2Roll2.rollId } },
    { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row: 'chance', seat: 'P1', text: String(t2Chance) } },
  ]);
  assert(r.status === 200 && r.data.pendingId, 'second turn: the whole turn submits — cup roll, holds, tray roll, score');
  r = await req('POST', `/api/tables/${yzg}/approve-turn`, { actor: 'Muse', pendingId: r.data.pendingId });
  assert(r.status === 200, 'second turn: the GM approves');
  const t2Entry = (await getLedger(yzg)).at(-1);
  const t2RollActions = t2Entry.actions.filter((a) => a.type === 'dice_rolled');
  assert(t2RollActions.length === 2 && t2RollActions[0].payload.zone === 'cup' &&
    t2RollActions[1].payload.zone === 'tray' && !('rollsInto' in t2RollActions[1].payload),
    'the approved turn\'s ledger carries both rolls in sequence — the cup dump, then the tray reroll in place');
  const t2State = await getState(yzg);
  assert(t2Keepers.every((id) => t2State.pieces[id].location.component === 'held' && t2State.pieces[id].face === t2Final.get(id)) &&
    t2Rest.every((id) => t2State.pieces[id].location.component === 'tray' && t2State.pieces[id].face === t2Final.get(id)) &&
    t2State.components.find((c) => c.id === 'scorecard').cells.chance.P1 === String(t2Chance),
    'the approved second turn lands whole: keepers held, tray dice on their reroll faces, Chance scored');

  // The tray roll over HTTP on an OPEN table: after the cup dumps,
  // the dice remaining in the tray reroll from the tray, in place.
  const createdTray = await req('POST', '/api/tables', { setupId: 'yahtzee' });
  const yt = createdTray.data.tableId;
  r = await roll(yt, 'Tyler', 'cup');
  assert(r.status === 200 && r.data.rolls.length === 5, 'tray-flow table: the cup roll dumps all five dice');
  const ytTrayDice = diceOf(await getState(yt), 'tray');
  for (const d of ytTrayDice.slice(0, 2)) {
    r = await send(yt, 'piece_moved', 'Tyler', { pieceId: d.id, to: { component: 'held' } });
    assert(r.status === 200, 'tray-flow table: a keeper moves into the shared held zone');
  }
  const ytHeldNow = await getState(yt);
  const ytHeldFaces = Object.fromEntries(
    ytTrayDice.slice(0, 2).map((d) => [d.id, ytHeldNow.pieces[d.id].face]));
  r = await roll(yt, 'Tyler', 'tray');
  assert(r.status === 200 && r.data.rolls.length === 3,
    'the tray roll rerolls only the three dice remaining in the tray');
  const ytState = await getState(yt);
  assert(diceOf(ytState, 'tray').length === 3 && diceOf(ytState, 'cup').length === 0 &&
    ytTrayDice.slice(0, 2).every((d) => ytState.pieces[d.id].location.component === 'held' &&
      ytState.pieces[d.id].face === ytHeldFaces[d.id]),
    'the tray roll is in place: tray dice re-faced where they lie, held keepers untouched');
  const ytEntry = (await getLedger(yt)).at(-1);
  assert(/^Tyler rolled 3 dice in Dice tray: /.test(ytEntry.actions[0].text) &&
    !('rollsInto' in ytEntry.actions[0].payload),
    'the tray roll\'s ledger line names the tray and carries no dump target');
  r = await roll(yt, 'Tyler', 'held');
  assert(r.status === 400, 'rolling the held zone over HTTP is refused — roll: false');

  // --- scorecard: fill, GM approval, undo -----------------------------------------
  // Scoring on the Yahtzee card. Open table: a cell edit lands at once
  // for every viewer and reads in the ledger. GM table: the cell is
  // part of the submitted turn — invisible until approved, reverted
  // by undo.
  const createdSc = await req('POST', '/api/tables', { setupId: 'yahtzee' });
  const sc = createdSc.data.tableId;
  r = await send(sc, 'scorecard_cell_set', 'Tyler', { scorecardId: 'scorecard', row: 'chance', seat: 'P1', text: '21' });
  assert(r.status === 200, 'open table: a scorecard cell edit posts like any movement');
  const scState = await getState(sc, 'Matt');
  assert(scState.components.find((c) => c.id === 'scorecard').cells.chance.P1 === '21',
    'a second viewer sees the filled cell');
  const scLedger = await getLedger(sc);
  assert(scLedger.at(-1).actions.at(-1).text === 'Tyler set "Chance" for Player 1 on Scorecard to "21"',
    'the ledger records the cell edit with readable text');

  const createdScGm = await req('POST', '/api/tables', {
    setupId: 'yahtzee', gm: true, gmUsername: 'Muse', brief: yzSetup.brief,
  });
  const scg = createdScGm.data.tableId;
  await send(scg, 'seat_claimed', 'Tyler', { seat: 'P1', username: 'Tyler' });
  await send(scg, 'seat_claimed', 'Matt', { seat: 'P2', username: 'Matt' });
  await send(scg, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  r = await roll(scg, 'Tyler', 'cup');
  assert(r.status === 200 && r.data.sealed === true,
    'GM scorecard table: the cup roll seals (private until a turn spends it) — the scorecard flow below is unaffected');
  r = await submitTurn(scg, 'Tyler', [
    { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row: 'ones', seat: 'P1', text: '3' } },
  ]);
  assert(r.status === 200 && r.data.pendingId, 'the player submits a turn filling a scorecard cell');
  const scPendingId = r.data.pendingId;
  let scgState = await getState(scg, 'Matt');
  assert(!scgState.components.find((c) => c.id === 'scorecard').cells.ones,
    'while the turn waits, the cell is not public — the other player\'s card view is unchanged');
  const scPending = (await getState(scg, 'Muse')).pending[0];
  assert(scPending && scPending.actions[0].type === 'scorecard_cell_set' &&
    scPending.actions[0].text.includes('"Ones"') && scPending.actions[0].text.includes('"3"'),
    'the pending turn shows the GM the cell edit to check against the dice');
  r = await req('POST', `/api/tables/${scg}/approve-turn`, { actor: 'Muse', pendingId: scPendingId });
  assert(r.status === 200, 'the GM approves the scoring turn');
  scgState = await getState(scg, 'Matt');
  assert(scgState.components.find((c) => c.id === 'scorecard').cells.ones.P1 === '3',
    'on approval the cell is public for both viewers');
  const scgLedger = await getLedger(scg);
  assert(scgLedger.at(-1).actions.some((a) => a.type === 'scorecard_cell_set'),
    'the approved entry in the public ledger records the cell edit');
  // A second category, then undo the turn: the cell reverts.
  await send(scg, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  r = await submitTurn(scg, 'Tyler', [
    { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row: 'twos', seat: 'P1', text: '6' } },
  ]);
  await req('POST', `/api/tables/${scg}/approve-turn`, { actor: 'Muse', pendingId: r.data.pendingId });
  scgState = await getState(scg);
  assert(scgState.components.find((c) => c.id === 'scorecard').cells.twos.P1 === '6',
    'a second category fills the same way');
  r = await req('POST', `/api/tables/${scg}/undo`, { actor: 'Muse' });
  assert(r.status === 200, 'the GM undoes the scoring turn');
  scgState = await getState(scg);
  const cellsAfterUndo = scgState.components.find((c) => c.id === 'scorecard').cells;
  assert(!cellsAfterUndo.twos && cellsAfterUndo.ones.P1 === '3',
    'undo reverts the cell edit — the twos cell is blank again, the earlier one stands');

  // Served wiring: the client carries the roll control, the endpoint
  // call, the playback type and the gallery fixture.
  const yzRenderJs = await reqText('/render.js');
  assert(yzRenderJs.status === 200 && yzRenderJs.text.includes('roll-dice-btn') && yzRenderJs.text.includes('isDieData'),
    'the served renderer draws dice and offers the Roll control on zones holding them');
  const yzAppJs = await reqText('/app.js');
  assert(yzAppJs.status === 200 && yzAppJs.text.includes('/roll') && yzAppJs.text.includes('animateDiceTumble'),
    'the served table page posts rolls to the server endpoint and tumbles the dice');
  assert(yzAppJs.text.includes('sealedDraftRoll') && yzAppJs.text.includes('rollRef') &&
    !yzAppJs.text.includes('instantDieMove'),
    'the served table page seals rolls into the draft by reference on GM tables — no instant die handling remains');
  const yzPlaybackJs = await reqText('/playback.js');
  assert(yzPlaybackJs.status === 200 && yzPlaybackJs.text.includes('dice_rolled'),
    'the served playback machinery knows the dice_rolled step');
  const yzGalleryJs = await reqText('/gallery.js');
  assert(yzGalleryJs.status === 200 && yzGalleryJs.text.includes('Dice — the cup') && yzGalleryJs.text.includes('rollDiceInZone'),
    'the served gallery shows the dice cup fixture, wired to the real roll operation');
  assert(yzRenderJs.text.includes('scorecardEl') && yzRenderJs.text.includes('scorecard-cell'),
    'the served renderer draws the scorecard grid with fillable cells');
  assert(yzAppJs.text.includes('scorecard_cell_set') && yzAppJs.text.includes('pb-cell'),
    'the served table page commits cell edits as scorecard_cell_set movements and flashes them in playback');
  assert(yzPlaybackJs.text.includes('scorecard_cell_set'),
    'the served playback machinery knows the scorecard_cell_set step');
  assert(yzGalleryJs.text.includes("'Scorecard'") && yzGalleryJs.text.includes('scorecardEl'),
    'the served gallery shows the scorecard fixture, built by the real builder');

  // --- the single-trip GM ruling: gm-context + gm-rule ------------------------
  // Tyler's ruling-latency design (15 Dec 2026): after the "GM thinking"
  // annotation, a ruling is ONE context read and ONE plan write — the
  // plan carries the verdict, the GM's bookkeeping movements, the final
  // say and the end of the GM turn, applied atomically and guarded by
  // the context's eventCount.
  const createdRule = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'rule-gina', brief: BRIEF,
  });
  assert(createdRule.status === 201 && createdRule.data.tableId, 'single-trip fixture: GM table created');
  const tr = createdRule.data.tableId;
  await send(tr, 'seat_claimed', 'henry', { seat: 'X', username: 'henry' });
  await send(tr, 'seat_claimed', 'ivan', { seat: 'O', username: 'ivan' });
  await send(tr, 'marker_set', 'rule-gina', { key: 'current_turn', value: 'henry' });
  await req('POST', `/api/tables/${tr}/end-turn`, { actor: 'rule-gina' });
  r = await submitTurn(tr, 'henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } },
  ], 'rule-henry-1');
  assert(r.status === 200 && r.data.pendingId, 'single-trip fixture: henry\'s turn is submitted');
  const rulePending1 = r.data.pendingId;

  r = await req('GET', `/api/tables/${tr}/gm-context?as=rule-gina`);
  assert(r.status === 200 && r.data.pendingTurn && r.data.pendingTurn.id === rulePending1,
    'GET gm-context singles out the waiting turn for the GM');
  assert(typeof r.data.baseEventCount === 'number' && r.data.state.pendingCount === 1,
    'gm-context carries the plan base (eventCount) and the state summary');
  const ruleBase = r.data.baseEventCount;
  r = await req('GET', `/api/tables/${tr}/gm-context?as=ivan`);
  assert(r.status === 200 && r.data.pendingTurn === null,
    'gm-context for the other player names no waiting turn');

  r = await req('POST', `/api/tables/${tr}/gm-rule`, {
    actor: 'rule-gina', pendingId: rulePending1, baseEventCount: ruleBase - 1,
    verdict: 'approve', say: 'GM: Approved.',
  });
  assert(r.status === 400 && /moved on since the context/.test(r.data.error || ''),
    'a plan based on a stale eventCount is refused over HTTP');

  await send(tr, 'annotation', 'rule-gina', { text: 'GM thinking — looking at henry\'s move…' });
  const ruleCtx2 = (await req('GET', `/api/tables/${tr}/gm-context?as=rule-gina`)).data;
  r = await req('POST', `/api/tables/${tr}/gm-rule`, {
    actor: 'rule-gina', pendingId: rulePending1, baseEventCount: ruleCtx2.baseEventCount,
    verdict: 'approve',
    actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'ivan' } }],
    say: 'GM: Approved — centre X, legal.',
    idempotencyKey: 'rule-plan-1',
  }, );
  assert(r.status === 200 && r.data.verdict === 'approve' && r.data.approvedEntrySeq != null,
    'POST gm-rule applies the approval plan in one write');
  assert(r.data.state && r.data.state.markers.current_turn === 'ivan' &&
    Object.keys(r.data.state.pieces).length === 1,
    'the gm-rule response carries the post-ruling state (piece landed, play passed)');
  r = await req('POST', `/api/tables/${tr}/gm-rule`, {
    actor: 'rule-gina', pendingId: rulePending1, baseEventCount: ruleCtx2.baseEventCount,
    verdict: 'approve',
    actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'ivan' } }],
    say: 'GM: Approved — centre X, legal.',
    idempotencyKey: 'rule-plan-1',
  });
  assert(r.status === 200 && r.data.duplicate === true, 'a retried gm-rule returns the original result');
  let ruleState = await getState(tr, 'rule-gina');
  assert(ruleState.pendingCount === 0 && ruleState.ledger.openEntry === null,
    'after the plan: nothing pending, no entry left open');

  // Rejection through a plan: ivan's turn is sent back with the reason
  // recorded in the entry and the default final say in the ledger.
  r = await submitTurn(tr, 'ivan', [
    { type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } } },
  ], 'rule-ivan-1');
  const rulePending2 = r.data.pendingId;
  const ruleCtx3 = (await req('GET', `/api/tables/${tr}/gm-context?as=rule-gina`)).data;
  r = await req('POST', `/api/tables/${tr}/gm-rule`, {
    actor: 'rule-gina', pendingId: rulePending2, baseEventCount: ruleCtx3.baseEventCount,
    verdict: 'reject', reason: 'the centre is already taken — pick another cell',
    idempotencyKey: 'rule-plan-2',
  });
  assert(r.status === 200 && r.data.rejectedPendingId === rulePending2, 'POST gm-rule rejects through a plan');
  ruleState = await getState(tr, 'ivan');
  const rejectedSeen = ruleState.pending.find((p) => p.id === rulePending2);
  assert(rejectedSeen && rejectedSeen.status === 'rejected' && /already taken/.test(rejectedSeen.rejection.text),
    'the rejected turn is visible to its player with the reason');
  assert(Object.keys(ruleState.pieces).length === 1, 'the rejected turn landed nothing');

  // Hold through a plan: play passes back to henry, he submits, the GM
  // holds with a question — the turn stays pending — then approves it
  // from a fresh context.
  await send(tr, 'marker_set', 'rule-gina', { key: 'current_turn', value: 'henry' });
  await req('POST', `/api/tables/${tr}/end-turn`, { actor: 'rule-gina' });
  r = await submitTurn(tr, 'henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 8 } } },
  ], 'rule-henry-2');
  const rulePending3 = r.data.pendingId;
  const ruleCtx4 = (await req('GET', `/api/tables/${tr}/gm-context?as=rule-gina`)).data;
  r = await req('POST', `/api/tables/${tr}/gm-rule`, {
    actor: 'rule-gina', pendingId: rulePending3, baseEventCount: ruleCtx4.baseEventCount,
    verdict: 'hold', say: 'GM: Quick check — corner or centre?',
    idempotencyKey: 'rule-plan-3',
  });
  assert(r.status === 200 && r.data.verdict === 'hold', 'POST gm-rule holds a turn with a question');
  ruleState = await getState(tr, 'rule-gina');
  assert(ruleState.pendingCount === 1, 'the held turn is still waiting');
  const ruleCtx5 = (await req('GET', `/api/tables/${tr}/gm-context?as=rule-gina`)).data;
  r = await req('POST', `/api/tables/${tr}/gm-rule`, {
    actor: 'rule-gina', pendingId: rulePending3, baseEventCount: ruleCtx5.baseEventCount,
    verdict: 'approve', say: 'GM: Approved — corner confirmed.',
    idempotencyKey: 'rule-plan-4',
  });
  assert(r.status === 200 && Object.keys(r.data.state.pieces).length === 2,
    'the held turn approves from a fresh context');

  // --- simultaneous phases: the awaiting set + the multi-verdict plan ---------
  // Tyler's design (15 Dec 2026): the GM declares an awaiting set
  // (markers.awaiting); every player in the set submits in any order;
  // when the set empties the phase locks; ONE gm-rule plan carrying a
  // verdicts list rules the whole phase.
  const createdPhase = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'phase-gina', brief: BRIEF,
  });
  assert(createdPhase.status === 201 && createdPhase.data.tableId, 'phase fixture: GM table created');
  const tp = createdPhase.data.tableId;
  await send(tp, 'seat_claimed', 'henry', { seat: 'X', username: 'henry' });
  await send(tp, 'seat_claimed', 'ivan', { seat: 'O', username: 'ivan' });
  await send(tp, 'marker_set', 'phase-gina', { key: 'awaiting', value: ['henry', 'ivan'] });
  await req('POST', `/api/tables/${tp}/end-turn`, { actor: 'phase-gina' });

  let phaseState = await getState(tp, 'henry');
  assert(phaseState.awaiting && phaseState.awaiting.remaining.join() === 'henry,ivan' && phaseState.awaiting.locked === false,
    'the state summary carries the open phase: both players still to act');
  r = await req('GET', '/api/tables');
  const phaseRow = (r.data.tables || []).find((t) => t.tableId === tp);
  assert(phaseRow && Array.isArray(phaseRow.awaiting) && phaseRow.awaiting.join() === 'henry,ivan',
    'the directory row carries the phase\'s still-to-act list');

  r = await submitTurn(tp, 'ivan', [
    { type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 0 } } },
  ], 'phase-ivan-1');
  assert(r.status === 200 && r.data.pendingId, 'phase: ivan submits first, out of order');
  const phasePendingIvan = r.data.pendingId;
  phaseState = await getState(tp, 'ivan');
  assert(phaseState.awaiting.remaining.join() === 'henry' && phaseState.awaiting.submitted.join() === 'ivan',
    'the summary crosses ivan off the set');
  r = await submitTurn(tp, 'henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } },
  ], 'phase-henry-1');
  assert(r.status === 200 && r.data.pendingId, 'phase: henry submits second, alongside ivan\'s waiting turn');
  const phasePendingHenry = r.data.pendingId;
  r = await submitTurn(tp, 'ivan', [
    { type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 1 } } },
  ], 'phase-ivan-2');
  assert(r.status === 400 && /already submitted this phase/.test(r.data.error || ''),
    'phase: a second submission from the same player is refused over HTTP');

  r = await req('GET', `/api/tables/${tp}/gm-context?as=phase-gina`);
  assert(r.status === 200 && r.data.pendingTurns && r.data.pendingTurns.length === 2 &&
    r.data.awaiting && r.data.awaiting.locked === true,
    'gm-context carries BOTH phase turns and the locked phase shape');
  const phaseBase = r.data.baseEventCount;
  r = await req('GET', `/api/tables/${tp}/gm-context?as=henry`);
  assert(r.status === 200 && r.data.pendingTurns.length === 1 && r.data.pendingTurns[0].actor === 'henry',
    'a phase player\'s context shows only their own turn — the other stays sealed');

  r = await req('GET', `/api/tables/${tp}/sync?since=-1`);
  assert(r.status === 200 && r.data.changed === true && r.data.state.awaiting && r.data.state.awaiting.locked === true,
    'the sync payload carries the phase shape in its state');

  r = await req('POST', `/api/tables/${tp}/gm-rule`, {
    actor: 'phase-gina', baseEventCount: phaseBase,
    verdicts: [
      { pendingId: phasePendingIvan, verdict: 'approve' },
      { pendingId: phasePendingHenry, verdict: 'approve' },
    ],
    actions: [
      { type: 'marker_set', payload: { key: 'awaiting', value: null } },
      { type: 'marker_set', payload: { key: 'current_turn', value: 'henry' } },
    ],
    say: 'GM: Both moves stand — play opens.',
    idempotencyKey: 'phase-plan-1',
  });
  assert(r.status === 200 && r.data.verdict === 'multi' && Array.isArray(r.data.verdicts) &&
    r.data.verdicts.length === 2 && r.data.verdicts.every((v) => v.verdict === 'approve'),
    'POST gm-rule rules the whole phase in one multi-verdict plan');
  assert(Object.keys(r.data.state.pieces).length === 2 && r.data.state.awaiting === null &&
    r.data.state.pendingCount === 0,
    'the plan\'s response state: both pieces landed, the phase cleared, nothing pending');

  // --- the combined sync read + table stamps -----------------------------------
  // The client's poll is ONE request (15 Dec 2026): it carries the
  // version of the state it holds (eventCount, plus the pending
  // version), and the server answers {changed:false} from the table's
  // stamp — D1 on the Worker, the in-memory map locally — without
  // waking the table's object; on a mismatch, ONE payload carries the
  // state, the ledger delta, the visible pending list and the new
  // actions. eventCount is exactly the number of ledger actions (the
  // engine's invariant), so the delta watermark is the version − 1.
  const getSync = (t, since, pv, user) =>
    req('GET', `/api/tables/${t}/sync?since=${since}${pv != null ? `&pv=${pv}` : ''}${user ? `&user=${encodeURIComponent(user)}` : ''}`);

  const createdSync = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  assert(createdSync.status === 201 && createdSync.data.tableId, 'sync fixture: table created');
  const tsyn = createdSync.data.tableId;
  const syn0 = await getState(tsyn);
  r = await getSync(tsyn, -1);
  assert(r.status === 200 && r.data.changed === true && r.data.fullLedger === true,
    'sync with no version returns the full payload, flagged full');
  assert(r.data.state.eventCount === syn0.eventCount && r.data.entries.length === syn0.ledger.entryCount,
    'the full sync carries the current state and the whole ledger');
  assert(r.data.latest === syn0.eventCount - 1 && typeof r.data.pendingVersion === 'number',
    'the full sync carries the action watermark and the pending version');
  const synPv = r.data.pendingVersion;
  r = await getSync(tsyn, syn0.eventCount, synPv);
  assert(r.status === 200 && r.data.changed === false && r.data.eventCount === syn0.eventCount && !('state' in r.data),
    'sync at the current version answers changed:false from the stamp — no state in the reply');
  await send(tsyn, 'seat_claimed', 'sync-alex', { seat: 'X', username: 'sync-alex' });
  const syn1 = await getState(tsyn);
  r = await getSync(tsyn, syn0.eventCount, synPv);
  assert(r.data.changed === true && r.data.fullLedger === false,
    'after a move, sync at the old version returns a delta, not the full ledger');
  assert(r.data.state.eventCount === syn1.eventCount && r.data.latest === syn1.eventCount - 1,
    'the delta sync state and watermark are current');
  assert(r.data.events.length === 1 && r.data.events[0].type === 'seat_claimed',
    'the delta sync carries exactly the new action (the toast feed)');
  assert(r.data.entries.some((e) => e.actions.some((a) => a.seq === syn0.eventCount)),
    'the delta entries include the entry holding the new action');
  r = await getSync(tsyn, syn1.eventCount, r.data.pendingVersion);
  assert(r.data.changed === false, 'caught up again: the next sync is quiet');
  r = await getSync(tsyn, syn1.eventCount + 10);
  assert(r.data.changed === true && r.data.fullLedger === true && r.data.entries.length === syn1.ledger.entryCount,
    'a version AHEAD of the table (an undo rewound the counter) returns the full ledger');
  r = await req('GET', '/api/tables/t-nosuch99/sync?since=-1');
  assert(r.status === 404, 'sync on a missing table 404s');

  // The pending-version channel: a submission moves ONLY the pending
  // version (plus its one ledger note) — the GM's poll must still wake.
  const createdGmSync = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'sync-gm', brief: BRIEF,
  });
  const tgs = createdGmSync.data.tableId;
  await send(tgs, 'seat_claimed', 'sync-henry', { seat: 'X', username: 'sync-henry' });
  await send(tgs, 'seat_claimed', 'sync-ivan', { seat: 'O', username: 'sync-ivan' });
  await send(tgs, 'marker_set', 'sync-gm', { key: 'current_turn', value: 'sync-henry' });
  await req('POST', `/api/tables/${tgs}/end-turn`, { actor: 'sync-gm' });
  r = await getSync(tgs, -1, null, 'sync-gm');
  const gmEc = r.data.state.eventCount;
  const gmPv = r.data.pendingVersion;
  r = await getSync(tgs, gmEc, gmPv, 'sync-gm');
  assert(r.data.changed === false, 'GM sync: a quiet table answers changed:false for the GM too');
  r = await submitTurn(tgs, 'sync-henry', [
    { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } } },
  ], 'sync-sub-1');
  assert(r.status === 200 && r.data.pendingId, 'GM sync fixture: the turn is submitted');
  const gmPendingId = r.data.pendingId;
  const gmAfter = await getState(tgs, 'sync-gm');
  assert(gmAfter.eventCount === gmEc + 1,
    'the submission itself adds exactly one public action (its ledger note); the turn stays private');
  r = await getSync(tgs, gmEc, gmPv, 'sync-gm');
  assert(r.data.changed === true && r.data.pending.some((p) => p.id === gmPendingId),
    'after the submission, the GM sync at the old version returns the waiting turn');
  const gmPv2 = r.data.pendingVersion;
  assert(gmPv2 !== gmPv, 'the submission moved the pending version');
  r = await getSync(tgs, gmAfter.eventCount, gmPv, 'sync-gm');
  assert(r.data.changed === true,
    'a stale pending version alone (eventCount current) still answers changed — the GM sees submissions promptly');
  r = await getSync(tgs, gmAfter.eventCount, gmPv2, 'sync-gm');
  assert(r.data.changed === false, 'with both versions current, the GM sync is quiet again');
  r = await getSync(tgs, -1, null, 'sync-ivan');
  assert(r.data.pending.length === 0 && r.data.state.pendingCount === 1,
    'the opponent\'s sync shows the pending count but not the waiting turn itself');
  {
    const dir = (await req('GET', '/api/tables')).data.tables;
    const row = dir.find((x) => x.tableId === tgs);
    assert(row && row.pendingCount === 1 && row.currentTurn === 'sync-henry' &&
      row.players.join(',') === 'sync-henry,sync-ivan' && row.gmMode === true && row.gmUsername === 'sync-gm',
      'the directory row (stamp-served) carries the submission, the turn and the seated players');
  }

  // Redaction rides the sync payload exactly like the plain reads.
  const created99s = await req('POST', '/api/tables', { setupId: 'ninety-nine' });
  const t99s = created99s.data.tableId;
  await send(t99s, 'seat_claimed', 'sync-tyler', { seat: 'P1', username: 'sync-tyler' });
  const tyState = await getState(t99s, 'sync-tyler');
  const tyHandS = Object.values(tyState.pieces).filter((p) => p.location.component === 'p1-hand');
  assert(tyHandS.length === 12 && tyHandS.every((p) => typeof p.rank === 'string' && !p.hidden),
    'sync redaction fixture: the owner reads his dealt hand in full');
  r = await getSync(t99s, -1, null, 'sync-matt');
  const mattHandS = Object.values(r.data.state.pieces).filter((p) => p.location.component === 'p1-hand');
  assert(mattHandS.length === 12 &&
    mattHandS.every((p) => p.hidden === true && !('rank' in p) && p.label === 'Face-down card'),
    'sync as an opponent: the hand arrives as 12 face-down stubs');
  {
    const syncJson = JSON.stringify(r.data);
    assert(tyHandS.every((p) => !syncJson.includes(p.label)),
      'no label of any card in the owner\'s hand appears anywhere in the opponent\'s sync payload (state or ledger)');
  }
  const playedS = tyHandS[0];
  const beforePlay = await getState(t99s, 'sync-matt');
  await send(t99s, 'piece_moved', 'sync-tyler', { pieceId: playedS.id, to: { component: 'p1-hand' } });
  r = await getSync(t99s, beforePlay.eventCount, null, 'sync-matt');
  assert(r.data.changed === true && r.data.events.length === 1 &&
    r.data.events[0].text === 'sync-tyler moved a face-down card',
    'the delta sync\'s action feed scrubs a move inside the private area');
  const midPlay = await getState(t99s, 'sync-matt');
  await send(t99s, 'piece_moved', 'sync-tyler', { pieceId: playedS.id, to: { component: 'trick' } });
  r = await getSync(t99s, midPlay.eventCount, null, 'sync-matt');
  assert(r.data.changed === true && r.data.fullLedger === false,
    'sync delta after a card is played out of a private hand');
  const trickCard = Object.values(r.data.state.pieces).find((p) => p.id === playedS.id);
  assert(trickCard && trickCard.label === playedS.label && !trickCard.hidden,
    'the played card is fully visible in the delta sync state (it left the private area)');

  // --- the Start press: the declared table lifecycle (18 Dec 2026) ------------
  // A seated player presses Start (its own route, like chat) and the
  // table becomes ready-to-start — with whoever is seated at that
  // moment, solo included. The summary and the directory carry the
  // lifecycle facts; started is EVER started, so the ending ruling's
  // clearing of current_turn can never read as a fresh table again.
  const indexHtml = await reqText('/');
  assert(indexHtml.status === 200 && indexHtml.text.includes('id="start-game"') && indexHtml.text.includes('id="seats"'),
    'the served table page carries the Start button in the Table tab, with the players list');
  const appJsStart = await reqText('/app.js');
  assert(appJsStart.status === 200 && appJsStart.text.includes('/start') && appJsStart.text.includes('start-block'),
    'the served client wires the Start button to the start route');
  const createdStart = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'start-gm', brief: BRIEF,
  });
  const tst = createdStart.data.tableId;
  await send(tst, 'seat_claimed', 'solo-sam', { seat: 'X', username: 'solo-sam' });
  let stState = await getState(tst);
  assert(stState.readyToStart === false && stState.started === false && stState.finished === false,
    'a fresh GM table is not started, not ready, not finished');
  r = await req('POST', `/api/tables/${tst}/start`, { actor: 'mallory' });
  assert(r.status === 400, 'a non-seated user cannot press Start');
  r = await req('POST', `/api/tables/${tst}/start`, { actor: 'solo-sam', idempotencyKey: 'start-1' });
  assert(r.status === 200 && r.data.alreadyReady === false, 'the SOLO seated player presses Start');
  stState = await getState(tst);
  assert(stState.markers.ready_to_start === true && stState.readyToStart === true && stState.started === false,
    'the press stands as the ready_to_start marker; the game itself has not started');
  const pressEntries = (await getLedger(tst)).length;
  r = await req('POST', `/api/tables/${tst}/start`, { actor: 'solo-sam', idempotencyKey: 'start-2' });
  assert(r.status === 200 && r.data.alreadyReady === true && (await getLedger(tst)).length === pressEntries,
    'a second press is a no-op success and appends nothing');
  {
    const dir = (await req('GET', '/api/tables')).data.tables;
    const row = dir.find((x) => x.tableId === tst);
    assert(row && row.readyToStart === true && row.started === false && row.finished === false,
      'the directory row carries the lifecycle: ready, unstarted, unfinished');
  }
  await send(tst, 'marker_set', 'start-gm', { key: 'current_turn', value: 'solo-sam' });
  stState = await getState(tst);
  assert(stState.started === true, 'the GM\'s first turn marker starts the game (ever-started from here on)');
  r = await req('POST', `/api/tables/${tst}/start`, { actor: 'solo-sam', idempotencyKey: 'start-3' });
  assert(r.status === 400, 'a press after the game has started is refused');
  await send(tst, 'marker_set', 'start-gm', { key: 'winner', value: 'solo-sam' });
  await send(tst, 'marker_set', 'start-gm', { key: 'current_turn', value: null });
  stState = await getState(tst);
  assert(stState.markers.current_turn === null && stState.started === true && stState.finished === true,
    'the ending ruling cleared current_turn, and the table still reads started + finished — never fresh again');
  {
    const dir = (await req('GET', '/api/tables')).data.tables;
    const row = dir.find((x) => x.tableId === tst);
    assert(row && row.started === true && row.finished === true,
      'the directory row of the finished table carries started + finished');
  }
  r = await req('POST', `/api/tables/${tst}/start`, { actor: 'solo-sam', idempotencyKey: 'start-4' });
  assert(r.status === 400, 'a press on a finished table is refused');

  // --- Setup editor chunk 3: play mode + publish (18 Dec 2026) -----------------
  // A saved draft plays as a marked preview table; publishing the
  // draft makes it the setup new tables resolve, until revert.
  // Existing tables never change either way. (Runs late: the publish
  // below briefly changes what tic-tac-toe creation resolves, and
  // the revert restores it before the file ends.)
  const edHtml = await reqText('/editor.html');
  assert(edHtml.status === 200 && edHtml.text.includes('id="editor-play"') && edHtml.text.includes('id="editor-publish"') && edHtml.text.includes('id="editor-unpublish"'),
    'the served editor page carries the play, publish and unpublish actions');
  const edJs = await reqText('/editor.js');
  assert(edJs.status === 200 && edJs.text.includes('/play') && edJs.text.includes('/api/setup-overrides/'),
    'the served editor wires play mode and publish to their routes');
  const tttFull = await req('GET', '/api/setups/tic-tac-toe');
  const tttDraft = JSON.parse(JSON.stringify(tttFull.data.setup));
  tttDraft.events
    .find((ev) => ev.type === 'component_added' && ev.payload.component.id === 'x-supply')
    .payload.component.displayName = 'Crosses Jar';
  r = await req('PUT', '/api/setup-drafts/tic-tac-toe', { username: 'e2e-editor', draft: tttDraft });
  assert(r.status === 200, 'the e2e editor draft saves');
  r = await req('POST', '/api/setup-drafts/tic-tac-toe/play', { username: 'e2e-editor' });
  assert(r.status === 201 && r.data.preview === true, 'play mode creates a preview table from the draft');
  const previewState = await getState(r.data.tableId);
  assert(previewState.preview === true && previewState.setupName === 'Preview — Tic-Tac-Toe' && previewState.gmMode === false &&
    previewState.seats[0].username === 'e2e-editor' &&
    previewState.components.find((c) => c.id === 'x-supply').displayName === 'Crosses Jar',
    'the preview table is marked, titled, GM-free, auto-seated, and carries the draft');
  const prePub = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const prePubState = await getState(prePub.data.tableId);
  assert(!prePubState.components.find((c) => c.id === 'x-supply').displayName && !prePubState.preview,
    'a table created before publish uses the bundled setup, unmarked');
  r = await req('POST', '/api/setup-overrides/tic-tac-toe', { username: 'e2e-editor' });
  assert(r.status === 200 && r.data.byUser === 'e2e-editor', 'publish promotes the saved draft');
  const postPub = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const postPubState = await getState(postPub.data.tableId);
  assert(postPubState.components.find((c) => c.id === 'x-supply').displayName === 'Crosses Jar',
    'a table created after publish snapshots the published version');
  const prePubAgain = await getState(prePub.data.tableId);
  assert(canon(stateShape(prePubAgain)) === canon(stateShape(prePubState)),
    'the pre-publish table is unchanged by the publish');
  r = await req('DELETE', '/api/setup-overrides/tic-tac-toe', { username: 'e2e-editor' });
  assert(r.status === 200 && r.data.reverted === true, 'revert removes the published override');
  const postRev = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const postRevState = await getState(postRev.data.tableId);
  assert(!postRevState.components.find((c) => c.id === 'x-supply').displayName,
    'a table created after revert uses the bundled setup again');
  r = await req('DELETE', '/api/setup-drafts/tic-tac-toe', { username: 'e2e-editor' });
  assert(r.status === 200, 'the e2e editor draft cleans up');

  // Served wiring: the client's poll is the sync read with the backoff.
  const appJsSync = await reqText('/app.js');
  assert(appJsSync.status === 200 && appJsSync.text.includes('/sync?since=') && appJsSync.text.includes('pollWaitMs') &&
    appJsSync.text.includes('notePointerActivity') && appJsSync.text.includes('pollOnReturn'),
    'the served client polls the sync endpoint, waits by the engagement-aware rule, and wires pointer activity + return polls');
  const pollingJsSync = await reqText('/polling.js');
  assert(pollingJsSync.status === 200 && pollingJsSync.text.includes('pollBackoffMs') && pollingJsSync.text.includes('MAX_POLL_MS'),
    'the served polling module carries the backoff helper and its cap');

  console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures} assertion(s) failed)`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (err) {
  console.log(`\nFAIL — test crashed: ${err.message}`);
  process.exitCode = 1;
} finally {
  if (server) server.kill();
}
