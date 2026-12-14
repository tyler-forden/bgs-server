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
const bearer = (token) => ({ authorization: `Bearer ${token}` });

const send = (tableId, type, actor, payload = {}, key) =>
  req('POST', `/api/tables/${tableId}/events`, {
    type,
    actor,
    payload,
    idempotencyKey: key || `test-${Math.random().toString(36).slice(2)}`,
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
  assert(r.status === 400 && /GM has not passed play/.test(r.data.error || ''),
    'with no turn marker set, even a seated player cannot move — the GM must pass play first');

  // GM passes play to ivan, who holds no seat yet: the seat gate fires.
  r = await send(tg, 'marker_set', 'gina', { key: 'current_turn', value: 'ivan' });
  assert(r.status === 200 && !r.data.pending, 'the GM sets the turn marker — it lands immediately, as a ruling');
  gstate = await getState(tg);
  assert(gstate.markers.current_turn === 'ivan', 'the GM\'s marker is public at once');
  r = await send(tg, 'piece_spawned', 'ivan', { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } });
  assert(r.status === 400 && /holds no seat/.test(r.data.error || ''),
    'unseated movement is rejected on a GM table');

  // ivan claims seat O; henry (seated, but play is with ivan) is marker-gated.
  r = await send(tg, 'seat_claimed', 'ivan', { seat: 'O', username: 'ivan' });
  assert(r.status === 200, 'ivan claims seat O');
  r = await send(tg, 'piece_spawned', 'henry', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  assert(r.status === 400 && /not your turn/.test(r.data.error || ''),
    'a seated player the GM has not passed play to cannot move');

  // ivan's movements collect into a PENDING turn, invisible to the public.
  r = await send(tg, 'piece_spawned', 'ivan', { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } });
  assert(r.status === 200 && r.data.pending === true && !!r.data.pendingId,
    'ivan\'s spawn is accepted as a pending turn');
  const pendingId = r.data.pendingId;
  gstate = await getState(tg);
  assert(Object.keys(gstate.pieces).length === 0 &&
    gstate.components.find((c) => c.id === 'o-supply').remaining === 5,
    'public state is untouched by the pending turn (no piece, supply intact)');
  assert(gstate.pending.length === 0, 'an anonymous read sees no pending entries');
  gentries = await getLedger(tg);
  assert(gentries.every((e) => e.admin || e.actor !== 'ivan'),
    'the public ledger has no ivan turn entry yet (only his admin claim)');
  const feedG = await getEvents(tg);
  assert(!feedG.events.some((a) => a.type === 'piece_spawned'),
    'the public events feed carries no pending actions');

  const ivanView = await getState(tg, 'ivan');
  assert(ivanView.pending.length === 1 && ivanView.pending[0].actions.length === 1,
    'the actor sees their own pending entry');
  const ivanPiece = ivanView.pending[0].actions[0].payload.pieceId;
  assert(typeof ivanPiece === 'string' && ivanPiece.length > 0,
    'the pending spawn already resolved the piece id it will create');
  const ginaView = await getState(tg, 'gina');
  assert(ginaView.pending.length === 1 && ginaView.pending[0].id === pendingId,
    'the GM sees the pending entry');
  const henryView = await getState(tg, 'henry');
  assert(henryView.pending.length === 0, 'another player cannot see ivan\'s pending entry');

  // ivan adds a move to the same pending entry, then submits it (end-turn).
  r = await send(tg, 'piece_moved', 'ivan', { pieceId: ivanPiece, to: { component: 'board', cell: 0 } });
  assert(r.status === 200 && r.data.pendingId === pendingId,
    'ivan\'s second movement joins the same pending entry');
  r = await req('POST', `/api/tables/${tg}/end-turn`, { actor: 'ivan', idempotencyKey: 'ivan-submit-1' });
  assert(r.status === 200 && r.data.closedPendingId === pendingId,
    'end-turn submits ivan\'s pending turn for approval');
  r = await send(tg, 'piece_spawned', 'ivan', { fromSupply: 'o-supply', to: { component: 'board', cell: 1 } });
  assert(r.status === 400 && /waiting for GM approval/.test(r.data.error || ''),
    'ivan cannot add movements while his turn awaits approval');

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

  // ivan plays again; the GM approves and the turn lands publicly.
  r = await send(tg, 'piece_spawned', 'ivan', { fromSupply: 'o-supply', to: { component: 'board', cell: 4 } });
  assert(r.status === 200 && r.data.pending === true && r.data.pendingId !== pendingId,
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

  // The GM's own movements and markers are rulings: they land immediately.
  r = await send(tg, 'piece_moved', 'gina', { pieceId: landed[0].id, to: { component: 'board', cell: 8 } });
  assert(r.status === 200 && !r.data.pending, 'the GM moves a piece directly — nothing pending');
  gstate = await getState(tg);
  assert(Object.values(gstate.pieces)[0].location.cell === 8, 'the GM\'s movement is public at once');
  r = await send(tg, 'marker_set', 'gina', { key: 'current_turn', value: 'henry' });
  assert(r.status === 200, 'the GM passes play on');
  gstate = await getState(tg);
  assert(gstate.markers.current_turn === 'henry', 'the turn marker now names henry');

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

  // noah submits a pending turn; mira approves it authenticated, actor omitted.
  r = await send(tg2, 'piece_spawned', 'noah', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  assert(r.status === 200 && r.data.pending === true, 'noah\'s move is pending on the token-test table');
  const pendingM = r.data.pendingId;
  r = await req('POST', `/api/tables/${tg2}/end-turn`, { actor: 'noah', idempotencyKey: 'noah-submit-1' });
  assert(r.status === 200 && r.data.closedPendingId === pendingM, 'noah submits his pending turn');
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
  r = await send(tg3, 'piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } });
  const regTylerPending = r.data.pendingId;
  assert(r.status === 200 && r.data.pending === true, 'incident replay: Tyler\'s cross is a pending turn');
  r = await req('POST', `/api/tables/${tg3}/end-turn`, { actor: 'Tyler', idempotencyKey: 'reg-tyler-submit' });
  assert(r.status === 200 && r.data.closedPendingId === regTylerPending, 'incident replay: Tyler submits his turn');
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

  // Janelle drafts against the post-ruling state and submits her turn.
  r = await send(tg3, 'piece_spawned', 'Janelle', { fromSupply: 'o-supply', to: { component: 'board', cell: 0 } });
  const regJanellePending = r.data.pendingId;
  assert(r.status === 200 && r.data.pending === true, 'incident replay: Janelle\'s nought is a pending turn');
  const regJanelleView = await getState(tg3, 'Janelle');
  const regJp = regJanelleView.pending.find((p) => p.id === regJanellePending);
  assert(regJp && regJp.prevState.eventCount === countAfterRuling && regJp.prevState.markers.current_turn === 'Janelle',
    'incident replay: Janelle drafted against the post-approval state (the incident\'s starting point)');
  r = await req('POST', `/api/tables/${tg3}/end-turn`, { actor: 'Janelle', idempotencyKey: 'reg-janelle-submit' });
  assert(r.status === 200 && r.data.closedPendingId === regJanellePending, 'incident replay: Janelle submits her turn');

  // Defect A: no player undo can touch the GM's ruling entry.
  r = await req('POST', `/api/tables/${tg3}/undo`, { actor: 'Janelle' });
  assert(r.status === 400 && /only the GM/.test(r.data.error || ''),
    'a player cannot undo at a GM table (defect A)');
  r = await req('POST', `/api/tables/${tg3}/undo`, { actor: 'Tyler' });
  assert(r.status === 400, 'the other player cannot undo at a GM table either');
  r = await req('POST', `/api/tables/${tg3}/undo`, {});
  assert(r.status === 400, 'an actor-less undo is refused at a GM table');
  g3state = await getState(tg3);
  assert(g3state.ledger.actionCount === countAfterRuling && g3state.ledger.entryCount === entriesAfterRuling,
    'the GM approval entry is still in the ledger after the undo attempts');
  assert(g3state.markers.current_turn === 'Janelle',
    'the turn marker still names Janelle — no silent reversion');
  const g3entries = await getLedger(tg3);
  assert(g3entries.some((e) => e.actor === 'Muse' && e.actions.some((a) => a.type === 'marker_set')),
    'the GM\'s pass-play entry survives in the ledger');

  // Defect B: while Janelle's turn awaits approval, Tyler cannot move.
  r = await send(tg3, 'piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  assert(r.status === 400 && /waiting for GM approval/.test(r.data.error || ''),
    'Tyler cannot draft a movement while Janelle\'s turn awaits approval (defect B)');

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
  r = await send(tg4, 'piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 1 } });
  const reg4Draft = r.data.pendingId;
  assert(r.status === 200 && r.data.pending === true, 'mid-draft table: Tyler opens a draft turn');
  await send(tg4, 'marker_set', 'Muse', { key: 'current_turn', value: 'Janelle' });
  await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg4-gm-end-2' });
  r = await send(tg4, 'piece_spawned', 'Janelle', { fromSupply: 'o-supply', to: { component: 'board', cell: 0 } });
  const reg4Janelle = r.data.pendingId;
  assert(r.status === 200 && r.data.pending === true, 'mid-draft table: Janelle drafts her turn');
  r = await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Janelle', idempotencyKey: 'reg4-janelle-submit' });
  assert(r.status === 200 && r.data.closedPendingId === reg4Janelle, 'mid-draft table: Janelle submits');
  r = await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Tyler', idempotencyKey: 'reg4-tyler-submit' });
  assert(r.status === 400 && /waiting for GM approval/.test(r.data.error || ''),
    'Tyler cannot submit his earlier draft while Janelle\'s turn awaits approval (defect B)');
  const reg4TylerView = await getState(tg4, 'Tyler');
  const reg4DraftAfter = reg4TylerView.pending.find((p) => p.id === reg4Draft);
  assert(reg4DraftAfter && reg4DraftAfter.open === true,
    'the blocked submission leaves Tyler\'s draft open and untouched');
  r = await req('POST', `/api/tables/${tg4}/approve-turn`, { actor: 'Muse', pendingId: reg4Janelle });
  assert(r.status === 200, 'mid-draft table: the GM approves Janelle\'s turn');
  await send(tg4, 'marker_set', 'Muse', { key: 'current_turn', value: 'Tyler' });
  await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Muse', idempotencyKey: 'reg4-gm-end-3' });
  r = await req('POST', `/api/tables/${tg4}/end-turn`, { actor: 'Tyler', idempotencyKey: 'reg4-tyler-submit-2' });
  assert(r.status === 200 && r.data.closedPendingId === reg4Draft,
    'once play returns to Tyler, his surviving draft submits normally');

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
  // data for the zoomable board view); the counters stay off the board.
  // The layout is packed tight at card proportions: the card zones declare
  // `holds: 'card'` and their rects are maxima the renderer frames tight
  // around the cards in them, so slots/decks/zones no longer sprawl.
  assert(spc['table-board'] && spc['table-board'].kind === 'board' &&
    spc['table-board'].width === 16 && spc['table-board'].height === 23,
    'splendor declares a 16×23 board surface');
  assert(canon(spc['nobles'].at) === canon({ x: 2.25, y: 0, w: 6, h: 3.5 }),
    'the nobles zone is placed along the top of the board');
  assert(canon(spc['deck-1'].at) === canon({ x: 0, y: 15.5, w: 2, h: 3.5 }),
    'the tier I deck is placed at the left of its row, at card size');
  assert(canon(spc['tier-1-slot-1'].at) === canon({ x: 2.25, y: 15.5, w: 2.5, h: 3.5 }),
    'tier I slot 1 is placed beside its deck, at card proportions');
  assert(canon(spc['tier-3-slot-4'].at) === canon({ x: 10.5, y: 8, w: 2.5, h: 3.5 }),
    'tier III slot 4 is placed at the end of the top tier row');
  assert(canon(spc['gem-gold'].at) === canon({ x: 13.5, y: 13.75, w: 2.5, h: 2.5 }),
    'the gem bank runs down the right edge of the board');
  assert(canon(spc['p1-cards'].at) === canon({ x: 5.25, y: 19.5, w: 7.75, h: 3.5 }) &&
    canon(spc['p2-cards'].at) === canon({ x: 0, y: 4, w: 13, h: 3.5 }),
    'bought-card areas sit along each player\'s own edge of the board');
  assert(spc['nobles'].holds === 'card' && spc['tier-2-slot-3'].holds === 'card' &&
    spc['p1-cards'].holds === 'card' && spc['p2-reserved'].holds === 'card',
    'splendor card zones designate themselves with holds: "card" (config data)');
  {
    const placed = Object.values(spc).filter((c) => c.at);
    const overlap = (a, b) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    let bad = null;
    for (const c of placed) {
      if (c.at.x < 0 || c.at.y < 0 || c.at.x + c.at.w > 16 || c.at.y + c.at.h > 23) bad = `${c.id} out of bounds`;
      for (const o of placed) if (o !== c && overlap(c.at, o.at)) bad = `${c.id} overlaps ${o.id}`;
    }
    assert(bad === null, `splendor board geometry: no overlaps, nothing out of bounds${bad ? ` (${bad})` : ''}`);
  }
  assert(!('at' in spc['p1-prestige']) && !('at' in spc['p2-gem-gold']),
    'splendor counters carry no board placement (side panel)');
  assert(noblePieces.every((p) => typeof p.location.x === 'number' && typeof p.location.y === 'number'),
    'dealt nobles carry their spread positions within the nobles zone');
  for (const z of ['nobles', 'p1-cards', 'p1-reserved', 'p2-cards', 'p2-reserved']) {
    assert(spc[z] && spc[z].kind === 'zone', `splendor zone ${z} exists`);
  }
  for (const p of ['p1', 'p2']) {
    assert(spc[`${p}-prestige`] && spc[`${p}-prestige`].value === 0, `${p} prestige counter starts at 0`);
    for (const g of ['emerald', 'sapphire', 'ruby', 'diamond', 'onyx', 'gold']) {
      assert(spc[`${p}-gem-${g}`] && spc[`${p}-gem-${g}`].value === 0, `${p} ${g} counter starts at 0`);
    }
  }
  assert(spState.seats.length === 2 && spState.seats.every((s) => !s.claimedBy),
    'splendor table seats two players, unclaimed');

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

  // A GM-run Splendor table with no explicit brief inherits the config's.
  r = await req('POST', '/api/tables', { setupId: 'splendor', gm: true, gmUsername: 'SplendorGM' });
  assert(r.status === 201, 'GM-run splendor table created');
  const spGmState = await getState(r.data.tableId);
  assert(spGmState.gmMode === true && typeof spGmState.brief === 'string' &&
    spGmState.brief.includes('15 prestige'),
    'GM splendor table defaults to the bundled brief');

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

  console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures} assertion(s) failed)`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (err) {
  console.log(`\nFAIL — test crashed: ${err.message}`);
  process.exitCode = 1;
} finally {
  if (server) server.kill();
}
