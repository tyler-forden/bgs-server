// Board Game Sandbox — the sheet restructure, driven through the
// real table page (test/clientharness.js) plus static pins on
// web/index.html and web/style.css (the harness never parses the
// HTML, so the page's static shape is pinned from the source).
//
// Tyler (16 Dec 2026): the bottom sheet keeps THREE top-level tabs —
// Admin (the Game master section's manual tools), Table (info +
// counters) and Log (chat and ledger as ONE stream; the old Chat and
// Ledger tabs were the same list twice). The annotate form is
// deleted — chat made it redundant; GM annotations arrive through
// the API and render in the Log as before. Replay last turn left the
// Table view for a rewind arrow in the canvas cluster (the cluster
// has since moved, whole, to the action bar above the chat bar —
// Tyler, 18 Dec 2026). And
// a winner is a GM-side act only: the GM sets the `winner` marker
// through the API when a game ends — there is NO player-facing
// control for it — and every client then renders the result; the
// "the GM has not passed play to anyone yet" hint shows only when
// there is no turn set AND no winner declared.
//
// Run:  node test/clientsheet.test.js

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const webDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const html = readFileSync(path.join(webDir, 'index.html'), 'utf8');
const css = readFileSync(path.join(webDir, 'style.css'), 'utf8');
const at = (needle) => html.indexOf(needle);

// --- Static shape: tabs, views, deleted forms -------------------------
assert(at('id="sheet-tab-admin"') >= 0 && at('id="sheet-tab-table"') >= 0 && at('id="sheet-tab-log"') >= 0,
  'the sheet has exactly the Admin / Table / Log tabs');
assert(at('id="sheet-tab-chat"') < 0 && at('id="sheet-tab-ledger"') < 0,
  'the old Chat and Ledger tabs are gone');
assert(at('id="sheet-admin-view"') >= 0 && at('id="sheet-table-view"') >= 0 && at('id="sheet-log-view"') >= 0 &&
  at('id="sheet-chat-view"') < 0 && at('id="sheet-ledger-view"') < 0,
  'the sheet has Admin / Table / Log views and no others');
assert(at('id="sheet-admin-view"') < at('id="gm-block"') && at('id="gm-block"') < at('id="sheet-table-view"'),
  'the Game master tools live in the Admin view');
assert(at('id="annotation-text"') < 0 && at('id="add-annotation"') < 0 && !html.includes('>Annotate<'),
  'the annotate form is deleted (chat made it redundant)');
assert(at('id="replay-turn"') < 0,
  'no Replay button in the sheet — it moved to the canvas cluster');
assert(at('id="sheet-table-view"') < at('id="counters-block"') && at('id="counters-block"') < at('id="sheet-log-view"'),
  'the counters card stays in the Table view');
assert(at('id="sheet-log-view"') < at('id="chat-text"') && at('id="chat-text"') < at('id="ledger"'),
  'the Log view holds the chat composer above the merged stream');
assert(at('id="ledger-view-all"') > at('id="sheet-log-view"') &&
  at('id="ledger-view-chat"') > at('id="sheet-log-view"') &&
  at('id="ledger-view-ledger"') > at('id="sheet-log-view"'),
  'the Log keeps the All / Chat only / Ledger only filters');
assert(!html.includes('winner'),
  'no winner control anywhere in the player UI — declaring one is a GM-side act');

// --- Static shape: no text selection on the canvas ---------------------
{
  const rule = css.match(/\.board-viewport\s*\{[^}]*\}/);
  assert(!!rule && rule[0].includes('user-select: none') && rule[0].includes('-webkit-touch-callout: none'),
    'the canvas viewport carries user-select: none and no touch callout');
  assert(!/\*\s*\{[^}]*user-select/.test(css),
    'the selection ban is scoped to the canvas — no global user-select rule');
}

// --- Static shape: opaque menu panel + safe-area shell -----------------
// Tyler's Android screenshots (17 Dec 2026): the hamburger menu
// rendered see-through over the canvas (its theme variables were
// never defined anywhere, so the panel background resolved to
// nothing), and in the installed PWA the chat bar was clipped by
// Android's gesture area (the fixed shell ignored the safe-area
// insets). Both are CSS-level facts, pinned here.
{
  const root = css.match(/:root\s*\{[^}]*\}/);
  assert(!!root && /--panel:\s*#[0-9a-f]{6}/i.test(root[0]) && /--line:\s*#[0-9a-f]{6}/i.test(root[0]),
    'the theme tokens are defined — --panel/--line resolve to real colours');
  const menu = css.match(/\.menu\s*\{[^}]*\}/);
  assert(!!menu && menu[0].includes('background: var(--panel, #'),
    'the menu panel background carries an opaque fallback — it can never render transparent');
  const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*\.menu[^{]*\{[^}]*\}/);
  assert(!!dark && dark[0].includes('--panel:'),
    'in a dark scheme the menu re-scopes its tokens — panel and items go dark together');
  const chatBar = css.match(/\.chat-bar\s*\{[^}]*\}/);
  assert(!!chatBar && chatBar[0].includes('env(safe-area-inset-bottom'),
    'the chat bar pads its bottom by the device safe-area inset');
  const sheet = css.match(/\.sheet\s*\{[^}]*\}/);
  assert(!!sheet && sheet[0].includes('env(safe-area-inset-bottom'),
    'the bottom sheet pads its bottom by the safe-area inset too');
  assert(html.includes('viewport-fit=cover'),
    'the table page declares viewport-fit=cover so the insets are real');
  const shell = css.match(/body\.table-page\s*\{[^}]*\}/);
  assert(!!shell && shell[0].indexOf('height: 100vh') >= 0 &&
    shell[0].indexOf('height: 100vh') < shell[0].indexOf('height: 100dvh'),
    'the shell height keeps the vh fallback before the dvh rule');
}

// --- Cascade: a hidden sheet view must compute to display:none --------
// Tyler's screenshot (17 Dec 2026): with the Log tab selected, the
// Game master section and the Table card still rendered above the
// Log stream — every tab showed everything. applySheet had set the
// hidden property correctly all along, but .side-panel's
// display:flex in style.css overrides the UA [hidden] rule, so the
// two <aside> views never actually hid. (The Log view, a plain div,
// was the only one that ever swapped.) The live harness below
// computes no cascade, so this section runs the REAL index.html +
// REAL style.css through jsdom (the clientcascade pattern) and
// checks COMPUTED display — the assertion that would have caught it.
{
  for (const id of ['sheet-admin-view', 'sheet-table-view', 'sheet-log-view']) {
    assert(new RegExp(`#${id}\\[hidden\\]\\s*\\{[^}]*display:\\s*none`).test(css),
      `style.css carries an explicit #${id}[hidden] display:none rule`);
  }
  const dom = new JSDOM(html, { pretendToBeVisual: true });
  const doc = dom.window.document;
  const style = doc.createElement('style');
  style.textContent = css;
  doc.head.appendChild(style);
  const displayOf = (id) => dom.window.getComputedStyle(doc.getElementById(id)).display;
  const views = ['sheet-admin-view', 'sheet-table-view', 'sheet-log-view'];
  for (const active of views) {
    // Exactly what applySheet does when this tab is chosen.
    for (const id of views) doc.getElementById(id).hidden = id !== active;
    assert(displayOf(active) !== 'none',
      `cascade: with ${active} active, it is displayed`);
    for (const id of views) {
      if (id === active) continue;
      assert(displayOf(id) === 'none',
        `cascade: with ${active} active, ${id} computes to display:none`);
    }
  }
}

// --- Static shape: the same hamburger menu on every page ----------------
// Tyler (16 Dec 2026): navigation is consistent everywhere — each
// page carries the identical menu markup (same items, including the
// API token page) wired by the one shared module (web/menu.js).
{
  const pages = ['index.html', 'join.html', 'games.html', 'gallery.html',
    'lab.html', 'create.html', 'name.html', 'token.html'];
  const items = ['href="/create.html"', 'href="/gallery.html"', 'href="/games.html"',
    'href="/lab.html"', 'href="/join.html"', 'href="/token.html"', 'id="menu-change-name"'];
  for (const page of pages) {
    const src = readFileSync(path.join(webDir, page), 'utf8');
    assert(src.includes('id="menu-btn"') && src.includes('id="menu"') &&
      items.every((item) => src.includes(item)),
      `${page} carries the shared hamburger menu with every item`);
  }
  const wired = { 'app.js': "from './menu.js'", 'join.js': "from './menu.js'",
    'games.js': "from './menu.js'", 'gallery.js': "from './menu.js'",
    'lab.js': "from './menu.js'", 'create.js': "from './menu.js'",
    'name.js': "from './menu.js'", 'token.html': "from '/menu.js'" };
  for (const [file, needle] of Object.entries(wired)) {
    assert(readFileSync(path.join(webDir, file), 'utf8').includes(needle),
      `${file} wires the shared menu module`);
  }
}

// --- Live: tabs, the gate hint, and the GM-set winner -------------------
const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'splendor', gm: true, gmUsername: 'Muse', brief: 'sheet test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Janelle', 'seat_claimed', { seat: 'P2', username: 'Janelle' });
  // Deliberately NO current_turn marker: a fresh GM table the GM has
  // not passed play on yet.

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const $ = (sel) => h.document.querySelector(sel);
  const floatBtn = (id) => h.findAll((n) => n.id === id)[0] || null;
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const supplyOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.supply') : null;
  };
  const attemptTake = async () => {
    h.click(slotOf('gem-emerald').querySelector('.piece')); // pick up the spawn
    await h.settle(120);
    h.click(supplyOf('p1-gems-emerald')); // drop it into Tyler's pool
    await h.settle(250);
  };

  await h.until(() => slotOf('p1-gems-emerald'), 'the Splendor board renders');

  // The shared hamburger menu, live on the table page: it opens,
  // its Change name link carries this table, and it closes again.
  const menuWas = $('#menu').hidden;
  h.click($('#menu-btn'));
  assert($('#menu').hidden === !menuWas, 'the hamburger toggles the menu open/closed');
  h.click($('#menu-btn'));
  assert($('#menu').hidden === menuWas, 'the hamburger toggles it back');

  // Tabs: Table is the chat bar's Table-button view; Admin holds the
  // GM tools on a GM table; Log is one stream. Every tab must show
  // ONLY its own view — all three hidden flags are checked per tab
  // (Tyler's screenshot, 17 Dec 2026: all three rendered at once;
  // the cascade section above proves the flags become invisible).
  const sheetViews = ['sheet-admin-view', 'sheet-table-view', 'sheet-log-view'];
  const partition = (activeId, msg) => {
    for (const id of sheetViews) {
      assert($(`#${id}`).hidden === (id !== activeId),
        `${msg}: #${id} is ${id === activeId ? 'the shown view' : 'hidden'}`);
    }
  };
  h.click($('#chat-bar-table'));
  assert($('#sheet').hidden === false, 'the Table button opens the sheet');
  partition('sheet-table-view', 'GM table, Table tab');
  h.click($('#sheet-tab-admin'));
  assert($('#gm-block').hidden === false && $('#admin-empty').hidden === true,
    'the Admin view holds the Game master tools on a GM table');
  partition('sheet-admin-view', 'GM table, Admin tab');
  h.click($('#sheet-tab-log'));
  partition('sheet-log-view', 'GM table, Log tab');
  h.click($('#sheet-close'));

  // No turn, no winner: the old hint, word for word.
  await attemptTake();
  assert($('#message').textContent ===
    'the GM has not passed play to anyone yet — no movements until the GM sets whose turn it is',
    'no turn and no winner: the not-passed-play hint shows');

  // The GM ends the game through their own path: the winner marker
  // set over the API (the same marker action the GM uses for
  // current_turn), the turn marker cleared.
  await ev('Muse', 'marker_set', { key: 'winner', value: 'Tyler' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: null });
  await h.until(() => $('#turn-pill').textContent === '🏆 Tyler wins',
    'the pill reads as the result once the GM declares a winner');
  assert($('#status').textContent.includes('🏆 Game over — Tyler wins'),
    'the Table view status carries "Game over — Tyler wins"');
  const asJanelle = await apiRaw(base, 'GET', `/api/tables/${tableId}?as=Janelle`);
  assert(asJanelle.markers && asJanelle.markers.winner === 'Tyler',
    'the winner is a shared table fact — the opponent\'s client reads the same marker');
  await attemptTake();
  assert($('#message').textContent === 'the game is over — Tyler wins',
    'with a winner declared, the gate speaks of the result, not the missing turn');

  // The GM clears the declaration (a mistaken one must be
  // reversible) and passes play: normal wording everywhere.
  await ev('Muse', 'marker_set', { key: 'winner', value: null });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
  await h.until(() => $('#turn-pill').textContent === 'Tyler to move',
    'winner cleared: the pill falls back to the player to move');
  assert(!$('#status').textContent.includes('Game over'),
    'winner cleared: no game-over wording in the status');
  await attemptTake();
  assert($('#message').textContent === '' && floatBtn('float-end-turn').disabled === false,
    'winner cleared and play passed: Tyler drafts again');

  // The same tab partition on an OPEN table, in a child process
  // (one live client boot per process — see clientsheet-open.js).
  const openRun = spawnSync('node',
    [path.join(path.dirname(fileURLToPath(import.meta.url)), 'clientsheet-open.js')],
    { encoding: 'utf8' });
  process.stdout.write(openRun.stdout || '');
  if (openRun.stderr) process.stderr.write(openRun.stderr);
  assert(openRun.status === 0, 'open table: the sheet partitions by tab there too');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
