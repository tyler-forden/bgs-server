// Board Game Sandbox — waking the sync loop on the real table page.
//
// Tyler (16 Dec 2026): "on mobile, we need a way to wake up the
// client-server poll when i exit and enter, perhaps a tap if nothing
// else." A phone browser suspends a backgrounded tab's timers AND
// its in-flight requests; on return the page could sit stale on a
// sync request that would never settle. The page now tracks its live
// sync request and answers every wake signal — visibility, focus,
// pageshow, tap — by the bookkeeping (web/polling.js
// syncWakeDecision): a genuinely live request is left alone; one
// hanging past the 10s stale line is aborted and re-issued at once;
// with nothing in flight, a return polls when the last completed
// sync is a few seconds old, and a tap only when the loop is
// genuinely stale.
//
// This suite drives the real page as Tyler on a GM tic-tac-toe table
// (his turn — the 30s slow cadence, so any extra sync is the wake's
// doing) with a fetch hook that can suspend sync requests the way a
// backgrounded phone does: the request is issued and never answers
// until its AbortSignal fires.
//
// Run:  node test/clientwake.test.js   (takes ~20s — the stale line
// is a real 10s, and the suite waits it out once)

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'wake test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const chat = (actor, text) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/chat`, { actor, text });
  await ev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'O', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  // Fault injection: while armed, a sync request hangs — issued,
  // counted, and silent until the page aborts it.
  let hangSyncs = false;
  const fetchHook = (url, opts) => {
    if (hangSyncs && url.includes('/sync')) {
      return new Promise((_, reject) => {
        const sig = opts && opts.signal;
        if (sig) {
          if (sig.aborted) { reject(new Error('AbortError')); return; }
          sig.addEventListener('abort', () => reject(new Error('AbortError')));
        }
      });
    }
    return null;
  };

  const h = await bootClient({ base, tableId, username: 'Tyler', fetchHook });
  const $ = (sel) => h.document.querySelector(sel);
  const syncCount = () => h.requests.filter((r) => r.url.includes('/sync')).length;
  const fireDoc = (type) => {
    for (const l of h.document.listeners[type] || []) l.fn({ type });
  };

  await h.until(() => syncCount() >= 1, 'the initial sync load');
  await h.settle(200);
  assert(syncCount() === 1, 'one sync for the initial load');

  // --- Phase A: a genuinely live request is left alone ------------------
  await h.settle(3200); // the last completed sync ages past the return rule
  hangSyncs = true;
  h.click(h.document.body); // pointer return: a poll starts — and hangs
  await h.until(() => syncCount() === 2, 'the return poll is issued');
  await h.settle(300);
  fireDoc('visibilitychange');
  fireDoc('focus');
  h.document.body.dispatchEvent({ type: 'pointerdown' });
  await h.settle(400);
  assert(syncCount() === 2,
    'visibility, focus and a tap all leave a genuinely live request alone — no parallel poll');

  // --- Phase B: a stalled request is aborted and re-issued on return ----
  await chat('Matt', 'back again'); // news lands while the page is stalled
  await h.settle(10200); // the hanging request crosses the 10s stale line
  hangSyncs = false;
  fireDoc('visibilitychange');
  await h.until(() => syncCount() === 3, 'the wake re-issues the sync', 5000);
  await h.until(() => $('#chat-bar-latest').textContent === 'Matt: back again',
    'the re-issued sync catches the page up');
  assert(syncCount() === 3, 'the restart issued exactly one new sync');
  await h.settle(800);
  assert(syncCount() === 3,
    'no second loop: the count stays put once the wake has landed');

  // --- Phase C: pageshow (a bfcache restore) wakes the loop -------------
  await h.settle(3400); // last completed sync ages past the return rule
  await chat('Matt', 'pageshow news');
  fireDoc('pageshow');
  await h.until(() => syncCount() === 4, 'pageshow polls at once', 5000);
  await h.until(() => $('#chat-bar-latest').textContent === 'Matt: pageshow news',
    'the pageshow sync catches the page up');

  // --- Phase D: a tap on a healthy loop does nothing ---------------------
  h.document.body.dispatchEvent({ type: 'pointerdown' });
  await h.settle(500);
  assert(syncCount() === 4,
    'a tap while the loop is fresh is ignored — ordinary play never churns it');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
