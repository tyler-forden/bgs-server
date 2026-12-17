// Board Game Sandbox — ledger display order on the real table page.
//
// Tyler (16 Dec 2026): "fix the ledger so latest is at the top." The
// Log list in the sheet (All / Chat only / Ledger only — one merged
// stream since the sheet restructure) renders NEWEST FIRST. Display
// only: the entries the client holds stay in seq order (the wire
// ledger is untouched, and the chat bar's latest line still names
// the newest message).
//
// Run:  node test/clientledger.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', { setupId: 'tic-tac-toe' });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const chat = (actor, text) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/chat`, { actor, text });

  await ev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'O', username: 'Matt' });
  await chat('Tyler', 'first words');
  await ev('Tyler', 'piece_spawned', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
  await chat('Matt', 'second words');

  // The wire order is seq order (oldest first) — display must not
  // change what the server or the client holds, only what renders.
  const wire = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Tyler`);
  const wireSeqs = wire.entries.map((e) => e.seq);
  assert(wireSeqs.every((s, i) => i === 0 || s > wireSeqs[i - 1]),
    'the wire ledger stays in seq order');

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const $ = (sel) => h.document.querySelector(sel);
  const entryTexts = (el) => [...el.children].map((c) => c.textContent);
  const idxOf = (texts, needle) => texts.findIndex((t) => t.includes(needle));
  // The expected render, derived from the wire: each entry's head
  // line ("Turn N — actor" / "Chat — actor" / "Table admin — actor",
  // possibly with a time suffix), filtered per view and REVERSED.
  const isChat = (e) => e.actions.some((a) => a.type === 'chat_posted');
  const headOf = (e) => e.admin ? `Table admin — ${e.actor}`
    : isChat(e) ? `Chat — ${e.actor}` : `Turn ${e.seq + 1} — ${e.actor}`;
  const expectedHeads = (view) => wire.entries
    .filter((e) => view === 'all' || (view === 'chat') === isChat(e))
    .map(headOf).reverse();
  const renderedHeads = (el) => [...el.children].map((c) => c.children[0].textContent);
  const headsMatch = (el, view) => {
    const got = renderedHeads(el);
    const want = expectedHeads(view);
    return got.length === want.length && got.every((g, i) => g.startsWith(want[i]));
  };

  await h.until(() => $('#ledger').children.length >= wire.entries.length,
    'the ledger renders every entry');
  const all = entryTexts($('#ledger'));
  assert(headsMatch($('#ledger'), 'all'),
    'All view: entries render newest first (the wire order, reversed)');
  assert(idxOf(all, 'second words') === 0 && idxOf(all, 'second words') < idxOf(all, 'first words'),
    'All view: the newest entry sits at the top, above the older chat');

  // The Log is ONE stream: the composer at its top posts into the
  // same list the moves land in (there is no separate chat list).
  const chatInput = $('#chat-text');
  chatInput.value = 'third words';
  h.click($('#send-chat'));
  await h.until(() => entryTexts($('#ledger')).some((t) => t.includes('third words')),
    'a message posted from the Log composer lands in the merged stream');
  const merged = entryTexts($('#ledger'));
  assert(merged.length === wire.entries.length + 1 && idxOf(merged, 'third words') === 0 &&
    idxOf(merged, 'second words') > 0 && idxOf(merged, 'first words') > 0,
    'the merged Log: chats and moves in one list, newest at the top');
  assert($('#chat-bar-latest').textContent === 'Tyler: third words',
    'the chat bar still names the NEWEST message');

  // Chat only filter: chats only, newest first.
  h.click($('#ledger-view-chat'));
  await h.settle(60);
  const chatOnly = entryTexts($('#ledger'));
  assert(chatOnly.length === 3 && idxOf(chatOnly, 'third words') === 0 &&
    idxOf(chatOnly, 'second words') === 1 && idxOf(chatOnly, 'first words') === 2,
    'Chat only view: newest chat at the top');

  // Ledger only filter: no chats, still newest first — the move (the
  // newest non-chat entry) sits at the top.
  h.click($('#ledger-view-ledger'));
  await h.settle(60);
  const ledgerOnly = entryTexts($('#ledger'));
  assert(ledgerOnly.every((t) => !t.includes('words')) &&
    ledgerOnly.length === wire.entries.length - 2 &&
    headsMatch($('#ledger'), 'ledger'),
    'Ledger only view: chat hidden, entries still newest first');

  // Back to All: the whole stream again, the posted chat included.
  h.click($('#ledger-view-all'));
  await h.settle(60);
  assert(entryTexts($('#ledger')).length === wire.entries.length + 1,
    'All view restores the full merged stream');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
