// Board Game Sandbox — the canvas-evolution shell, driven through the
// real table page (test/clientharness.js) on a GM Splendor table.
//
// Tyler's redesign (16 Dec 2026): a slim header (game name + turn
// pill), the canvas filling the screen, the turn actions in a slim
// bar above the chat bar (18 Dec 2026 — they floated on the canvas
// before that), chat as a bottom bar that pops
// a sheet up over the canvas (Admin / Table / Log), and Splendor's
// prestige counters riding on the board as tiles instead of living
// in a panel. This suite pins the wired behaviour: the pill's text
// across a submit, the tiles' presence (and the panel block's
// absence), the cluster mirroring the draft state, the sheet's
// open/tab/close, and the chat bar's latest line.
//
// Run:  node test/clientshell.test.js

import { readFileSync } from 'node:fs';
import { bootServer, bootClient, apiRaw } from './clientharness.js';

// This suite pins the single-canvas shell; the live Splendor setup
// declares split views (18 Dec 2026), so its fixture tables are
// created from the same setup with the declaration stripped.
const plainSplendor = () => {
  const s = JSON.parse(readFileSync(new URL('../setups/splendor.json', import.meta.url), 'utf8'));
  delete s.views;
  delete s.split;
  return s;
};

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setup: plainSplendor(), gm: true, gmUsername: 'Muse', brief: 'shell test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Janelle', 'seat_claimed', { seat: 'P2', username: 'Janelle' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const $ = (sel) => h.document.querySelector(sel);
  // The float buttons are created by the page (not present in the
  // static HTML), so the harness's #id stubs are not them — find the
  // real elements by walking the tree.
  const floatBtn = (id) => h.findAll((n) => n.id === id)[0] || null;
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const supplyOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.supply') : null;
  };
  const inViewport = (el) => {
    for (let n = el; n; n = n.parentElement) {
      if (n.classList && n.classList.contains('board-viewport')) return true;
    }
    return false;
  };

  await h.until(() => slotOf('p1-gems-emerald'), 'the Splendor board renders');

  // --- Header: game name + turn pill -----------------------------------
  assert($('#game-title').textContent === 'Splendor',
    'the slim header carries the game\'s name');
  assert($('#turn-pill').hidden === false && $('#turn-pill').textContent === 'Tyler to move',
    'the turn pill names the player to move');

  // --- Prestige on the canvas, not in a panel ---------------------------
  const tiles = h.findAll((n) => n.classList && n.classList.contains('counter-tile'));
  assert(tiles.length === 2 &&
    tiles.map((t) => t.dataset.counterId).sort().join('|') === 'p1-prestige|p2-prestige',
    'both prestige counters render on the canvas as tiles');
  assert($('#counters-block').hidden === true,
    'the sheet\'s counters block is hidden — no counter is left off the canvas');

  // --- The action bar ------------------------------------------------------
  const cluster = h.findAll((n) => n.classList && n.classList.contains('board-actions'))[0] || null;
  const floatSubmit = floatBtn('float-end-turn');
  assert(!!floatSubmit && !!cluster && floatSubmit.parentElement === cluster && !inViewport(floatSubmit),
    'the Submit button sits in the action bar, off the canvas');
  const bodyKids = h.document.body.children;
  assert(cluster.parentElement === h.document.body &&
    bodyKids.indexOf(cluster) < bodyKids.indexOf($('#chat-bar')) &&
    !$('#table-area').contains(cluster),
    'the action bar’s home is the shell, directly above the chat bar');
  assert(floatSubmit.textContent === 'Submit turn' && floatSubmit.disabled === true,
    'on a GM table the floating button is Submit turn, disabled while the draft is empty');
  assert($('#end-turn').hidden === true,
    'the sheet\'s copy hides while the cluster is the actions\' home');
  assert($('#canvas-legend').hidden === true,
    'no legend strip for Splendor — its seats declare no symbols and its frames already title the players');

  // Draft a take: the cluster wakes up.
  h.click(slotOf('gem-emerald').querySelector('.piece')); // pick up the spawn
  await h.settle(120);
  h.click(supplyOf('p1-gems-emerald')); // drop it into Tyler's pool
  await h.settle(250);
  assert(floatSubmit.disabled === false,
    'with a draft move made, the floating Submit enables');
  assert(floatBtn('float-draft-undo').hidden === false && floatBtn('float-discard-draft').hidden === false,
    'the draft controls ride in the cluster while drafting');

  // Submit from the cluster: the pill flips to waiting on the GM.
  h.click(floatSubmit);
  await h.until(async () => {
    const l = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Tyler`);
    return (l.pending || []).length === 1 ? l.pending[0] : null;
  }, 'the turn is pending');
  await h.until(() => $('#turn-pill').textContent === 'Tyler — waiting for the GM',
    'after submitting, the pill names the submitter waiting on the GM');
  assert(floatBtn('float-draft-undo').disabled === true && floatSubmit.disabled === true,
    'once the draft is submitted, the cluster\'s draft controls and Submit disable');
  const floatReplay = floatBtn('float-replay-turn');
  assert(!!floatReplay && floatReplay.parentElement === cluster && !inViewport(floatReplay) && floatReplay.textContent === '↺',
    'the replay rewind rides in the action bar with the other turn actions');
  assert(floatReplay.disabled === true,
    'with no completed turn to replay yet, the rewind is disabled');
  assert(h.findAll((n) => n.id === 'replay-turn').length === 0,
    'the sheet no longer carries a Replay button — it moved to the canvas');

  // --- Chat bar + sheet -----------------------------------------------------
  const chatInput = $('#chat-text');
  chatInput.value = 'nice move';
  h.click($('#send-chat'));
  await h.until(() => $('#chat-bar-latest').textContent.startsWith('Tyler:'),
    'the chat bar shows the latest message');
  assert($('#chat-bar-latest').textContent === 'Tyler: nice move',
    'the chat bar\'s line is the message just posted');
  assert($('#sheet').hidden === true, 'the sheet starts closed');
  h.click($('#chat-bar-open'));
  assert($('#sheet').hidden === false && $('#sheet-log-view').hidden === false &&
    $('#sheet-table-view').hidden === true,
    'tapping the chat bar pops the sheet up on the Log view');
  assert($('#ledger').textContent.includes('nice move'),
    'the Log stream carries the message — chat and ledger in one list');
  h.click($('#sheet-tab-table'));
  assert($('#sheet-table-view').hidden === false && $('#sheet-log-view').hidden === true,
    'the Table tab swaps the sheet to the table view');
  h.click($('#sheet-tab-admin'));
  assert($('#sheet-admin-view').hidden === false && $('#sheet-table-view').hidden === true &&
    $('#gm-block').hidden === false && $('#admin-empty').hidden === true,
    'the Admin tab swaps the sheet to the admin view, holding the Game master tools on a GM table');
  h.click($('#sheet-tab-log'));
  assert($('#sheet-log-view').hidden === false && $('#sheet-admin-view').hidden === true,
    'the Log tab swaps the sheet back to the log view');
  h.click($('#sheet-close'));
  assert($('#sheet').hidden === true, 'the close control drops the sheet');
  h.click($('#chat-bar-table'));
  assert($('#sheet').hidden === false && $('#sheet-table-view').hidden === false,
    'the chat bar\'s Table button pops the sheet up on the Table view');
  h.click($('#sheet-close'));

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
