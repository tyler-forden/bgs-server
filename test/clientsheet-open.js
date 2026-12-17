// Board Game Sandbox — the open-table half of the sheet partition
// checks, run as a child process by test/clientsheet.test.js.
//
// One live client boot per process: web/app.js module state wires
// itself to the first document it sees, so the open-table boot
// cannot share the parent suite's process (verified empirically —
// a second bootClient's tab clicks never reach the handlers).
//
// An open table must partition the sheet exactly like a GM table —
// each tab shows ONLY its own view — and its Admin view is the
// nothing-to-administer note.
//
// Run (via clientsheet.test.js):  node test/clientsheet-open.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', { setupId: 'splendor' });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Janelle', 'seat_claimed', { seat: 'P2', username: 'Janelle' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const $ = (sel) => h.document.querySelector(sel);
  await h.until(
    () => h.findAll((n) => n.classList && n.classList.contains('board-slot'))[0],
    'the Splendor board renders');

  const views = ['sheet-admin-view', 'sheet-table-view', 'sheet-log-view'];
  const partition = (activeId, msg) => {
    for (const id of views) {
      assert($(`#${id}`).hidden === (id !== activeId),
        `${msg}: #${id} is ${id === activeId ? 'the shown view' : 'hidden'}`);
    }
  };

  h.click($('#chat-bar-table'));
  assert($('#sheet').hidden === false, 'open table: the Table button opens the sheet');
  partition('sheet-table-view', 'open table, Table tab');
  h.click($('#sheet-tab-admin'));
  partition('sheet-admin-view', 'open table, Admin tab');
  assert($('#admin-empty').hidden === false && $('#gm-block').hidden === true,
    'open table: the Admin view is the nothing-to-administer note');
  h.click($('#sheet-tab-log'));
  partition('sheet-log-view', 'open table, Log tab');
  h.click($('#sheet-tab-table'));
  partition('sheet-table-view', 'open table, back to the Table tab');
  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? 'PASS' : `FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
