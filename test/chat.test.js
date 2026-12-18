// Board Game Sandbox — in-table CHAT, inline with the ledger
// (test/chat.test.js; Tyler's scope, 16 Dec 2026, with his amendment:
// chat lives IN the ledger, not in a separate store, and the ledger
// view filters All / Chat only / Ledger only).
//
// What is pinned here:
//   ENGINE
//   - a chat post appends a STANDALONE closed entry of one chat_posted
//     action; it advances eventCount (and so lastActivityAt) but never
//     pendingVersion / pendingCount, and changes no game state;
//   - validation: empty/whitespace text refused, the 500-char cap
//     enforced (500 exactly posts), a retried post (same idempotency
//     key) returns the original entry and never double-posts;
//   - chat can never ride a turn: appendAction refuses the type, and
//     a submit-turn batch containing one is refused whole;
//   - on a GM table only a seated player or the GM may post; on an
//     open table any named user may;
//   - chat posted while a turn entry is OPEN leaves the open entry
//     untouched (the message lands as its own entry after it);
//   - chat around a pending turn does not disturb submit/ruling:
//     gmContext still singles out the turn, and an approval lands
//     with the chat entries intact in the ledger;
//   - gmContext carries the chat read: chat.latestSeq (null before
//     anyone speaks) and chat.recent (the last messages);
//   - UNDO SKIPS CHAT: undo after chat posts reverts the last GAME
//     entry, the messages survive in place, entry seqs stay == their
//     indexes, and state stays exactly the fold of the survivors;
//     with nothing but chat after setup, undo refuses (setup stands);
//   - CHECKPOINTS: across 25+ entries with chat interleaved, every
//     entry's before-state reconstructs exactly (stateAtEntry), and a
//     restoreRuntime round trip reproduces state and ledger shape.
//   CLIENT (jsdom, the real web/render.js)
//   - a chat entry renders as a chat block: "Chat — <name>" header,
//     the speaker's name in bold on the message line, the real #seq;
//   - filterLedgerEntries: 'all' keeps order, 'chat' keeps only chat,
//     'ledger' hides chat — the SAME entry objects (true numbering);
//   - the view choice persists via loadLedgerView/saveLedgerView.
//   PLAYBACK
//   - planPlayback plans nothing for a chat entry.
//   HTTP (the local server; BGS_BASE_URL runs it against wrangler dev)
//   - POST /api/tables/:id/chat posts; /events refuses chat_posted;
//   - a held long poll (wait=25) wakes on a chat post;
//   - undo over HTTP after a chat post reverts the previous game entry.
//
// Run:  node test/chat.test.js
//   BGS_BASE_URL=http://127.0.0.1:18799 node test/chat.test.js

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  createRuntime,
  restoreRuntime,
  appendAction,
  postChat,
  endTurn,
  undoLastEntry,
  submitTurnBatch,
  gmContext,
  gmRule,
  summarize,
  stateAtEntry,
  allActions,
  entryIsChat,
  canonicalJson,
  CHAT_TEXT_MAX,
} from '../shared/engine.js';
import { planPlayback } from '../web/playback.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}
const canon = canonicalJson;
const here = path.dirname(fileURLToPath(import.meta.url));
const loadSetup = (name) =>
  JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', name), 'utf8'));
const ttt = loadSetup('tic-tac-toe.json');
const must = (res, what) => {
  if (!res || !res.ok) throw new Error(`${what} failed: ${res && res.error}`);
  return res;
};
let keyN = 0;
const key = (tag) => `chat-test-${tag}-${++keyN}`;
const claim = (rt, actor, seat, username) =>
  must(
    appendAction(rt, {
      type: 'seat_claimed',
      actor,
      payload: { seat, username },
      idempotencyKey: key('claim'),
    }),
    `claim ${seat}`
  );
const spawnX = (rt, actor, cell) =>
  appendAction(rt, {
    type: 'piece_spawned',
    actor,
    payload: { fromSupply: 'x-supply', to: { component: 'board', cell } },
    idempotencyKey: key('spawn'),
  });

// ===========================================================================
// ENGINE — the open table
// ===========================================================================
console.log('engine — chat on an open table');
{
  const rt = createRuntime(ttt, 't-chat-open');
  claim(rt, 'Tyler', 'X', 'Tyler');
  claim(rt, 'Matt', 'O', 'Matt');

  const before = summarize(rt, 'Tyler');
  const stateBefore = structuredClone(rt.state);
  const entriesBefore = rt.entries.length;

  const posted = must(
    postChat(rt, { actor: 'Tyler', text: '  Can I play the centre twice?  ', idempotencyKey: key('c1') }),
    'post chat'
  );
  assert(rt.entries.length === entriesBefore + 1, 'a chat post appends exactly one entry');
  const entry = rt.entries[rt.entries.length - 1];
  assert(entryIsChat(entry) && entry.open === false && !entry.admin,
    'the entry is a standalone closed chat entry');
  assert(entry.actions.length === 1 && entry.actions[0].type === 'chat_posted' &&
    entry.actions[0].payload.text === 'Can I play the centre twice?',
    'the action carries the trimmed message text');
  assert(posted.seq === entry.actions[0].seq && posted.entrySeq === entry.seq,
    'the result names the action seq and entry seq');
  const after = summarize(rt, 'Tyler');
  assert(after.eventCount === before.eventCount + 1, 'eventCount advances by one');
  assert(after.lastActivityAt >= before.lastActivityAt, 'lastActivityAt does not go backwards');
  assert(rt.pendingVersion === 0 && after.pendingCount === 0,
    'pendingVersion and pendingCount are untouched');
  const stateAfter = structuredClone(rt.state);
  assert(stateAfter.eventCount === stateBefore.eventCount + 1 &&
    canon({ ...stateAfter, eventCount: 0 }) === canon({ ...stateBefore, eventCount: 0 }),
    'no game state changes — pieces, counters, markers and seats identical');

  // Validation.
  assert(!postChat(rt, { actor: 'Tyler', text: '', idempotencyKey: key('bad') }).ok,
    'empty text is refused');
  assert(!postChat(rt, { actor: 'Tyler', text: '   ', idempotencyKey: key('bad') }).ok,
    'whitespace-only text is refused');
  assert(!postChat(rt, { actor: 'Tyler', text: 'x'.repeat(CHAT_TEXT_MAX + 1), idempotencyKey: key('bad') }).ok,
    `a ${CHAT_TEXT_MAX + 1}-character message is refused`);
  assert(postChat(rt, { actor: 'Matt', text: 'y'.repeat(CHAT_TEXT_MAX), idempotencyKey: key('max') }).ok,
    `a ${CHAT_TEXT_MAX}-character message posts`);
  assert(!postChat(rt, { text: 'no actor', idempotencyKey: key('bad') }).ok,
    'a post with no actor is refused');
  // An open table lets any named user talk (free play).
  assert(postChat(rt, { actor: 'Spectator', text: 'nice game', idempotencyKey: key('spec') }).ok,
    'on an open table any named user may post');

  // Idempotency: a retried post returns the original, never a copy.
  const k = key('retry');
  const first = must(postChat(rt, { actor: 'Tyler', text: 'once only', idempotencyKey: k }), 'first post');
  const countAfterFirst = rt.entries.length;
  const retry = postChat(rt, { actor: 'Tyler', text: 'once only', idempotencyKey: k });
  assert(retry.ok && retry.duplicate === true && retry.seq === first.seq &&
    rt.entries.length === countAfterFirst,
    'a retried post (same key) returns the original entry and does not double-post');

  // Chat never rides the movement paths.
  const viaEvents = appendAction(rt, {
    type: 'chat_posted', actor: 'Tyler', payload: { text: 'sneaky' }, idempotencyKey: key('sneak'),
  });
  assert(!viaEvents.ok && /chat operation/.test(viaEvents.error),
    'appendAction refuses chat_posted and points at the chat operation');
}

// ===========================================================================
// ENGINE — chat while a turn is open, and undo skipping chat
// ===========================================================================
console.log('engine — chat during an open turn; undo skips chat');
{
  const rt = createRuntime(ttt, 't-chat-undo');
  claim(rt, 'Tyler', 'X', 'Tyler');
  claim(rt, 'Matt', 'O', 'Matt');

  // Tyler opens a turn; Matt chats mid-turn; the turn closes after.
  must(spawnX(rt, 'Tyler', 4), 'Tyler opens a turn');
  const openEntry = rt.openEntry;
  const openActions = openEntry.actions.length;
  must(postChat(rt, { actor: 'Matt', text: 'bold move', idempotencyKey: key('mid') }), 'chat mid-turn');
  assert(rt.openEntry === openEntry && openEntry.open === true &&
    openEntry.actions.length === openActions,
    'a chat post leaves the open turn entry untouched');
  must(endTurn(rt, { actor: 'Tyler' }), 'close the turn');
  const turnEntry = rt.entries[rt.entries.length - 2];
  const chatEntry = rt.entries[rt.entries.length - 1];
  assert(!turnEntry.open && entryIsChat(chatEntry) && chatEntry.seq === turnEntry.seq + 1,
    'the message sits as its own entry right after the turn it was said during');

  // More chat on top, then undo: the GAME entry goes, the chat stays.
  must(postChat(rt, { actor: 'Tyler', text: 'thanks!', idempotencyKey: key('top1') }), 'chat on top 1');
  must(postChat(rt, { actor: 'Matt', text: 'gg', idempotencyKey: key('top2') }), 'chat on top 2');
  const chatsBefore = rt.entries.filter(entryIsChat).map((e) => e.actions[0].payload.text);
  const undone = must(undoLastEntry(rt, { actor: 'Tyler' }), 'undo over chat');
  assert(undone.ok, 'undo succeeds with chat on top');
  assert(!rt.entries.includes(turnEntry), 'undo reverted the last GAME entry (the turn)');
  assert(rt.entries.filter(entryIsChat).map((e) => e.actions[0].payload.text).join('|') === chatsBefore.join('|'),
    'every chat message survives the undo, in order');
  assert(rt.entries.every((e, i) => e.seq === i),
    'entry seqs still equal their ledger indexes after the splice');
  assert(Object.keys(rt.state.pieces).length === 0,
    'the spawned piece is gone — the state really reverted');
  assert(rt.state.eventCount === allActions(rt).length,
    'eventCount is exactly the fold of the surviving entries');

  // Undo again: only admin entries and chat remain above setup — the
  // next game entry back is a seat claim; undo that too, then the
  // setup entry itself must refuse even with chat on top of it.
  must(postChat(rt, { actor: 'Tyler', text: 'still here', idempotencyKey: key('top3') }), 'chat again');
  let guard = 0;
  while (rt.entries.length > 1 && guard++ < 10) {
    const r = undoLastEntry(rt, { actor: 'Tyler' });
    if (!r.ok) break;
  }
  const refused = undoLastEntry(rt, { actor: 'Tyler' });
  assert(!refused.ok && /setup cannot be undone/.test(refused.error),
    'with only the setup entry and chat left, undo refuses — chat never becomes the target');
  assert(rt.entries.filter(entryIsChat).length >= 3, 'the chat is all still there');
}

// ===========================================================================
// ENGINE — the GM table: who may post, batches, ruling flow, gmContext
// ===========================================================================
console.log('engine — chat on a GM table');
{
  const rt = createRuntime(ttt, 't-chat-gm', { gm: true, gmUsername: 'Muse', brief: 'chat fixture' });
  claim(rt, 'Muse', 'X', 'Tyler');
  claim(rt, 'Muse', 'O', 'Matt');
  must(appendAction(rt, {
    type: 'marker_set', actor: 'Muse',
    payload: { key: 'current_turn', value: 'Tyler' }, idempotencyKey: key('m0'),
  }), 'GM passes play to Tyler');
  must(endTurn(rt, { actor: 'Muse' }), 'GM opens the game');

  const ctx0 = gmContext(rt, 'Muse');
  assert(ctx0.chat && ctx0.chat.latestSeq === null && ctx0.chat.recent.length === 0,
    'gmContext before anyone speaks: chat.latestSeq is null, recent is empty');

  assert(!postChat(rt, { actor: 'Eve', text: 'can I play?', idempotencyKey: key('eve') }).ok,
    'on a GM table a user with no seat cannot post');
  assert(postChat(rt, { actor: 'Muse', text: 'Welcome — ask me about the rules any time.', idempotencyKey: key('gm') }).ok,
    'the GM may post without holding a seat');

  // A batch carrying a chat action is refused whole.
  const badBatch = submitTurnBatch(rt, {
    actor: 'Tyler',
    actions: [
      { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } }, key: key('b1') },
      { type: 'chat_posted', payload: { text: 'and a message' }, key: key('b2') },
    ],
    idempotencyKey: key('batch'),
  });
  assert(!badBatch.ok && /not part of a turn/.test(badBatch.error),
    'a submit-turn batch containing chat_posted is refused');
  assert((rt.pending || []).length === 0, 'the refused batch left nothing pending');

  // A real turn, then chat around it, then the ruling.
  must(submitTurnBatch(rt, {
    actor: 'Tyler',
    actions: [
      { type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } }, key: key('t1') },
    ],
    idempotencyKey: key('turn'),
  }), 'Tyler submits a turn');
  const pvBefore = rt.pendingVersion;
  const q = must(postChat(rt, { actor: 'Matt', text: 'does the centre win?', idempotencyKey: key('q') }),
    'Matt asks a question while the turn waits');
  assert(rt.pendingVersion === pvBefore, 'the question did not move pendingVersion');

  const ctx = gmContext(rt, 'Muse');
  assert(ctx.pendingTurn && ctx.pendingTurn.actor === 'Tyler',
    'gmContext still singles out the waiting turn');
  assert(ctx.chat.latestSeq === q.seq, 'gmContext chat.latestSeq is the question\u2019s action seq');
  const lastMsg = ctx.chat.recent[ctx.chat.recent.length - 1];
  assert(lastMsg.actor === 'Matt' && lastMsg.text === 'does the centre win?' && lastMsg.seq === q.seq,
    'gmContext chat.recent carries the question (actor, text, seq)');

  const ruled = gmRule(rt, {
    actor: 'Muse',
    pendingId: ctx.pendingTurn.id,
    baseEventCount: ctx.baseEventCount,
    verdict: 'approve',
    say: 'Approved. No — the centre alone does not win; you need a line of three.',
    idempotencyKey: key('rule'),
  });
  assert(ruled.ok, 'the ruling lands with chat interleaved around the turn');
  assert(rt.entries.some((e) => entryIsChat(e) && e.actions[0].payload.text === 'does the centre win?'),
    'the question is still in the ledger after the ruling');
  const ctxAfter = gmContext(rt, 'Muse');
  assert(ctxAfter.chat.latestSeq === q.seq,
    'chat.latestSeq is unchanged by the ruling (the GM\u2019s say is an annotation, not chat)');
}

// ===========================================================================
// ENGINE — checkpoints and restore with chat interleaved
// ===========================================================================
console.log('engine — checkpoint reconstruction across chat entries');
{
  const rt = createRuntime(ttt, 't-chat-ckpt');
  claim(rt, 'Tyler', 'X', 'Tyler');
  claim(rt, 'Matt', 'O', 'Matt');
  // truth[i] = the state entry i opened from, captured live. (Entry 0
  // opened from the empty state; the claims are entries 1 and 2 and
  // their openings are the states the drive passes through — captured
  // by the same snap-before-create pattern from here on.)
  const truth = new Map();
  const snap = () => { truth.set(rt.entries.length, structuredClone(rt.state)); };
  let n = 0;
  while (rt.entries.length < 26) {
    n++;
    snap();
    must(postChat(rt, { actor: n % 2 ? 'Tyler' : 'Matt', text: `message ${n}`, idempotencyKey: key('ck') }), 'chat');
    snap();
    must(appendAction(rt, {
      type: 'annotation', actor: 'Tyler', payload: { text: `note ${n}` }, idempotencyKey: key('ck'),
    }), 'annotation turn');
    must(endTurn(rt, { actor: 'Tyler' }), 'end turn');
  }
  assert(rt.entries.length >= 25, `the drive built ${rt.entries.length} entries (past a checkpoint)`);
  assert(rt.entries.some(entryIsChat), 'chat entries are interleaved through the ledger');
  let allExact = true;
  for (const [i, want] of truth) {
    if (canon(stateAtEntry(rt, i)) !== canon(want)) { allExact = false; break; }
  }
  assert(allExact, 'stateAtEntry reconstructs every captured before-state exactly, chat folds included');
  assert(canon(stateAtEntry(rt, rt.entries.length)) === canon(rt.state),
    'stateAtEntry past the end is the live state');

  const restored = restoreRuntime(ttt, {
    config: rt.config,
    state: structuredClone(rt.state),
    entries: structuredClone(rt.entries),
    pending: [],
    nextPendingSeq: rt.nextPendingSeq,
    pendingVersion: rt.pendingVersion,
    sealedRolls: [],
    nextSealedRollSeq: 1,
    idem: {},
    nextActionSeq: rt.nextActionSeq,
  });
  assert(restored.entries.length === rt.entries.length &&
    restored.entries.map((e) => entryIsChat(e)).join() === rt.entries.map((e) => entryIsChat(e)).join(),
    'the restored ledger keeps the same entries, chat in the same places');
  let restoredExact = true;
  for (const [i, want] of truth) {
    if (canon(stateAtEntry(restored, i)) !== canon(want)) { restoredExact = false; break; }
  }
  assert(restoredExact, 'the restored runtime reconstructs the same before-states across the chat entries');
}

// ===========================================================================
// PLAYBACK — chat entries plan nothing
// ===========================================================================
console.log('playback — chat is skipped');
{
  const rt = createRuntime(ttt, 't-chat-playback');
  claim(rt, 'Tyler', 'X', 'Tyler');
  claim(rt, 'Matt', 'O', 'Matt');
  must(spawnX(rt, 'Tyler', 4), 'a move');
  must(endTurn(rt, { actor: 'Tyler' }), 'close the turn');
  must(postChat(rt, { actor: 'Matt', text: 'nice', idempotencyKey: key('pb') }), 'chat after the turn');
  const plans = planPlayback(rt.entries, { username: 'Matt', baseline: -1, playedSeqs: new Set() });
  assert(plans.every((p) => !entryIsChat(rt.entries[p.entrySeq])),
    'no playback plan is made for a chat entry');
  assert(plans.some((p) => rt.entries[p.entrySeq].actions.some((a) => a.type === 'piece_spawned')),
    'the game turn still plans as before');
}

// ===========================================================================
// CLIENT — rendering and the view filter (jsdom, the real render.js)
// ===========================================================================
console.log('client — chat rendering and ledger filter');
{
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
  global.document = dom.window.document;
  global.window = dom.window;
  const render = await import('../web/render.js');

  const chatEntry = {
    seq: 7, actor: 'Tyler', open: false, admin: false, closedAt: Date.now(),
    actions: [{ seq: 42, type: 'chat_posted', actor: 'Tyler', payload: { text: 'Can I take two of the same gem?' }, text: 'Can I take two of the same gem?' }],
  };
  const el = render.ledgerEntryEl(chatEntry);
  assert(el.classList.contains('chat-entry'), 'the entry renders with the chat-entry class');
  const head = el.querySelector('.entry-head');
  assert(head && head.textContent.startsWith('Chat — Tyler'), 'the header reads "Chat — Tyler"');
  const li = el.querySelector('li.chat');
  assert(li && li.textContent.includes('#42') && li.textContent.includes('Can I take two of the same gem?'),
    'the message line keeps its real #seq and shows the text');
  const who = li && li.querySelector('.chat-who');
  assert(who && who.textContent === 'Tyler: ', 'the speaker\u2019s name leads the line');

  const gameEntry = {
    seq: 6, actor: 'Matt', open: false, admin: false, closedAt: Date.now(),
    actions: [{ seq: 41, type: 'piece_spawned', text: 'Matt spawned ○ → Board cell 1' }],
  };
  const mixed = [gameEntry, chatEntry];
  assert(render.filterLedgerEntries(mixed, 'all').length === 2, 'All shows everything');
  const onlyChat = render.filterLedgerEntries(mixed, 'chat');
  assert(onlyChat.length === 1 && onlyChat[0] === chatEntry, 'Chat only keeps the chat entry itself (true numbering)');
  const onlyLedger = render.filterLedgerEntries(mixed, 'ledger');
  assert(onlyLedger.length === 1 && onlyLedger[0] === gameEntry, 'Ledger only hides chat, keeping the game entry itself');
  assert(render.isChatEntry(chatEntry) && !render.isChatEntry(gameEntry), 'isChatEntry tells them apart');

  const store = {
    v: null,
    getItem(k) { return this.v; },
    setItem(k, val) { this.v = val; },
  };
  assert(render.loadLedgerView(store) === 'all', 'the default view is All');
  render.saveLedgerView(store, 'chat');
  assert(render.loadLedgerView(store) === 'chat', 'a saved Chat view loads back');
  render.saveLedgerView(store, 'bogus');
  assert(render.loadLedgerView(store) === 'chat', 'an invalid view is never saved');
  store.v = 'bogus';
  assert(render.loadLedgerView(store) === 'all', 'a corrupt stored value falls back to All');
  const throwing = { getItem() { throw new Error('nope'); }, setItem() { throw new Error('nope'); } };
  assert(render.loadLedgerView(throwing) === 'all', 'a throwing storage falls back to All');
}

// ===========================================================================
// HTTP — the chat route, the long-poll wake, undo over the wire
// ===========================================================================
console.log('http — chat route, long poll, undo');
const appRoot = path.join(here, '..');
const PORT = 18977 + Math.floor(Math.random() * 200);
const EXTERNAL_BASE = process.env.BGS_BASE_URL || null;
const BASE = EXTERNAL_BASE || `http://127.0.0.1:${PORT}`;
async function req(method, pathName, body, headers = {}) {
  const res = await fetch(BASE + pathName, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await req('GET', '/api/tables');
      if (r.status === 200) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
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
  const created = await req('POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const tableId = created.data.tableId;
  assert(!!tableId, 'scratch table created');
  const ev = (type, actor, payload = {}) =>
    req('POST', `/api/tables/${tableId}/events`, { type, actor, payload, idempotencyKey: key('http') });
  await ev('seat_claimed', 'Tyler', { seat: 'X', username: 'Tyler' });
  await ev('seat_claimed', 'Matt', { seat: 'O', username: 'Matt' });

  const st0 = await req('GET', `/api/tables/${tableId}?as=Tyler`);
  const posted = await req('POST', `/api/tables/${tableId}/chat`, {
    actor: 'Tyler', text: 'first message', idempotencyKey: key('http'),
  });
  assert(posted.status === 200 && typeof posted.data.seq === 'number',
    'POST /chat returns 200 with the action seq');
  const st1 = await req('GET', `/api/tables/${tableId}?as=Tyler`);
  assert(st1.data.eventCount === st0.data.eventCount + 1 && st1.data.pendingCount === 0,
    'the state read shows eventCount +1 and no pending change');

  const emptyPost = await req('POST', `/api/tables/${tableId}/chat`, { actor: 'Tyler', text: '  ' });
  assert(emptyPost.status === 400, 'an empty message is a 400');
  const longPost = await req('POST', `/api/tables/${tableId}/chat`, {
    actor: 'Tyler', text: 'z'.repeat(CHAT_TEXT_MAX + 1),
  });
  assert(longPost.status === 400, 'an over-cap message is a 400');
  const viaEvents = await ev('chat_posted', 'Tyler', { text: 'wrong door' });
  assert(viaEvents.status === 400, 'chat_posted through /events is refused');

  const ledger1 = await req('GET', `/api/tables/${tableId}/ledger?as=Tyler`);
  const chatOnWire = ledger1.data.entries.filter((e) => e.actions.some((a) => a.type === 'chat_posted'));
  assert(chatOnWire.length === 1 && chatOnWire[0].actions[0].payload.text === 'first message',
    'the message is in the ledger on the wire, inline');

  // A held long poll wakes on a chat post.
  const stNow = await req('GET', `/api/tables/${tableId}?as=Tyler`);
  const t0 = Date.now();
  const held = req('GET',
    `/api/tables/${tableId}/sync?since=${stNow.data.eventCount}&pv=${stNow.data.pendingVersion ?? 0}&user=Tyler&wait=25`);
  await new Promise((r) => setTimeout(r, 300));
  await req('POST', `/api/tables/${tableId}/chat`, {
    actor: 'Matt', text: 'wake up', idempotencyKey: key('http'),
  });
  const woke = await held;
  const elapsed = Date.now() - t0;
  assert(woke.data.changed === true && elapsed < 10000,
    `the held long poll woke on the chat post (changed:true in ${elapsed}ms)`);
  assert(woke.data.state && woke.data.state.eventCount === stNow.data.eventCount + 1,
    'the woken sync carries the post-chat eventCount');

  // Undo over HTTP: a move, a chat on top, undo — the move goes, the
  // message stays.
  await ev('piece_spawned', 'Tyler', { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } });
  await req('POST', `/api/tables/${tableId}/end-turn`, { actor: 'Tyler', idempotencyKey: key('http') });
  await req('POST', `/api/tables/${tableId}/chat`, {
    actor: 'Matt', text: 'do not eat me', idempotencyKey: key('http'),
  });
  const undoRes = await req('POST', `/api/tables/${tableId}/undo`, { actor: 'Tyler' });
  assert(undoRes.status === 200, 'undo over HTTP succeeds with chat on top');
  const ledger2 = await req('GET', `/api/tables/${tableId}/ledger?as=Tyler`);
  const texts = ledger2.data.entries.flatMap((e) => e.actions.map((a) => a.type));
  assert(!texts.includes('piece_spawned'), 'the move entry was reverted');
  const chatTexts = ledger2.data.entries
    .filter((e) => e.actions.some((a) => a.type === 'chat_posted'))
    .map((e) => e.actions[0].payload.text);
  assert(chatTexts.includes('do not eat me') && chatTexts.includes('first message'),
    'the chat entries survived the undo');

  // The GM read over HTTP.
  const gmCreated = await req('POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'chat fixture',
  });
  const gmId = gmCreated.data.tableId;
  const gev = (type, actor, payload = {}) =>
    req('POST', `/api/tables/${gmId}/events`, { type, actor, payload, idempotencyKey: key('http') });
  await gev('seat_claimed', 'Muse', { seat: 'X', username: 'Tyler' });
  await gev('seat_claimed', 'Muse', { seat: 'O', username: 'Matt' });
  const stranger = await req('POST', `/api/tables/${gmId}/chat`, { actor: 'Eve', text: 'let me in' });
  assert(stranger.status === 400, 'on a GM table a seatless poster is refused over HTTP');
  const asked = await req('POST', `/api/tables/${gmId}/chat`, {
    actor: 'Tyler', text: 'GM, is the centre strong?', idempotencyKey: key('http'),
  });
  assert(asked.status === 200, 'a seated player posts on a GM table');
  const ctxRes = await req('GET', `/api/tables/${gmId}/gm-context?as=Muse`);
  assert(ctxRes.data.chat && ctxRes.data.chat.latestSeq === asked.data.seq &&
    ctxRes.data.chat.recent.some((m) => m.text === 'GM, is the centre strong?'),
    'gm-context over HTTP carries the waiting question in chat.recent');
  const answered = await req('POST', `/api/tables/${gmId}/chat`, {
    actor: 'Muse', text: 'Yes — the centre touches every line.', idempotencyKey: key('http'),
  });
  assert(answered.status === 200, 'the GM answers by posting its own chat message');

  if (!EXTERNAL_BASE) {
    await req('DELETE', `/api/tables/${tableId}`);
    await req('DELETE', `/api/tables/${gmId}`);
  }
} finally {
  if (server) server.kill();
}

console.log(failures === 0 ? '\nALL CHAT TESTS PASSED' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
