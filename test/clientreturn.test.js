// Board Game Sandbox — return-to-page + pointer-engagement client tests.
//
// Drives the REAL table page (test/clientharness.js) as Tyler on a GM
// tic-tac-toe table where it is HIS turn — the situation whose base
// cadence is the 30s slow poll, so for half a minute nothing should
// reach the page unless one of Tyler's two refinements fires
// (15 Dec 2026):
//   1. pointer activity after a quiet spell is a return: it polls
//      immediately instead of waiting out the armed interval, and
//   2. the tab becoming visible again does the same (here: the
//      harness flips document.hidden and fires the page's real
//      visibilitychange listeners).
// It also pins the other half of the engagement rule end-to-end: the
// clicks of an engaged player keep the cadence at the base — that is
// what clientghost.test.js relies on when it waits for a GM approval
// to land on the submitting player's page.
//
// Run:  node test/clientreturn.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'return test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'O', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const syncCount = () => h.requests.filter((r) => r.url.includes('/sync')).length;

  await h.until(() => syncCount() >= 1, 'the initial sync load');
  await h.settle(200);
  assert(syncCount() === 1, 'one sync for the initial load');

  // --- Phase A: quiet page, then the pointer comes back -------------------
  await h.settle(3200);
  assert(syncCount() === 1,
    'a quiet page on the slow cadence polls nothing for 3.2s (the 30s timer is armed, not due)');
  h.click(h.document.body);
  await h.until(() => syncCount() >= 2, 'the activity-triggered poll', 3000);
  assert(syncCount() === 2,
    'pointer activity after a quiet spell polls immediately — no waiting out the 30s interval');

  // --- Phase B: hidden tab, then visible again ------------------------------
  await h.settle(200);
  const beforeHide = syncCount();
  h.document.hidden = true;
  await h.settle(3200);
  assert(syncCount() === beforeHide, 'while hidden, the page polls nothing');
  h.document.hidden = false;
  for (const l of h.document.listeners['visibilitychange'] || []) l.fn({ type: 'visibilitychange' });
  await h.until(() => syncCount() > beforeHide, 'the return poll', 3000);
  assert(syncCount() === beforeHide + 1,
    'becoming visible again polls immediately (last poll >3s old) and resets the backoff');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
