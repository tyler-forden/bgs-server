// Board Game Sandbox — draft/pending GHOST client tests.
//
// Drives the real table page (test/clientharness.js) on a GM Splendor
// table across two of Tyler's turns:
//   turn 1 — take an Emerald and a Sapphire into his pool, submit,
//            GM approves (the gems are now PUBLIC in the pool);
//   turn 2 — move the Emerald out of the pool to his reserved zone
//            and pay the Sapphire back to the bank, submit, and
//            inspect the pending-turn ghost overlay in the real DOM.
//
// Tyler's report (15 Dec 2026): "the ghost for pieces moving out of
// the drop zone — it adds new ghost instead of ghosting the moved
// piece and putting that cross on it." The established design: a
// piece a pending turn takes out of a zone renders AT ITS ORIGIN as
// that same piece, ghosted, with the cross (the ghost-removed
// marker) — exactly one element for the piece at the origin. The bug
// drew the solid public piece AND an extra ghost element (for a
// removal: the crossed ghost beside the still-solid gem in the same
// zone; for a move: the gem stayed solid at its origin while a new
// ghost appeared at the destination).
//
// Also pinned here: the Replay last turn button is disabled while a
// local draft is active (replay never runs over a draft), and on a
// fresh table with no completed turn.
//
// Run:  node test/clientghost.test.js

import { bootServer, bootClient, apiRaw } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'splendor', gm: true, gmUsername: 'Muse', brief: 'ghost test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'P2', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const slotOf = (componentId) =>
    h.findAll((n) => n.classList && n.classList.contains('board-slot') && n.dataset.componentId === componentId)[0] || null;
  const zoneOf = (componentId) => {
    const slot = slotOf(componentId);
    return slot ? slot.querySelector('.zone') : null;
  };
  const pieceEls = (id) => h.findAll((n) => n.dataset && n.dataset.pieceId === id);
  const pieceIn = (componentId, id) => {
    const slot = slotOf(componentId);
    if (!slot) return null;
    let found = null;
    const walkEl = (n) => {
      for (const c of n.children) {
        if (c.dataset && c.dataset.pieceId === id) found = c;
        walkEl(c);
      }
    };
    walkEl(slot);
    return found;
  };
  const draft = () => {
    const raw = h.localStorage.getItem(`bgs-draft:${tableId}:Tyler`);
    return raw ? JSON.parse(raw) : null;
  };
  const takeGem = async (supplyId) => {
    h.click(slotOf(supplyId).querySelector('.piece')); // pick up the spawn
    await h.settle(120);
    h.click(zoneOf('p1-gems')); // drop it in the pool
    await h.settle(250);
  };
  const submitAndWaitPending = async () => {
    h.click(h.document.querySelector('#end-turn'));
    return h.until(async () => {
      const l = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Tyler`);
      return (l.pending || []).length === 1 ? l.pending[0] : null;
    }, 'the turn is pending');
  };

  await h.until(() => slotOf('p1-gems'), 'the Splendor board renders');
  assert(h.document.querySelector('#replay-turn').disabled === true,
    'with no completed turn yet, Replay last turn is disabled');

  // --- Turn 1: take two gems; they become public on approval. ----------------
  await takeGem('gem-emerald');
  await takeGem('gem-sapphire');
  const spawns = (draft().actions || []).filter((a) => a.type === 'piece_spawned');
  assert(spawns.length === 2, 'turn 1 draft holds two gem takes');
  const emeraldId = spawns.find((a) => a.payload.fromSupply === 'gem-emerald').payload.pieceId;
  const sapphireId = spawns.find((a) => a.payload.fromSupply === 'gem-sapphire').payload.pieceId;
  const pending1 = await submitAndWaitPending();
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, { actor: 'Muse', pendingId: pending1.id });
  // Fixture shortcut: the GM passes play straight back to Tyler.
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
  await h.until(() => {
    const el = pieceIn('p1-gems', emeraldId);
    return el && !el.classList.contains('ghost') ? el : null;
  }, 'the approved gems sit solid and public in the pool');
  await h.settle(200);

  // --- Turn 2: move one gem out of the pool, pay the other back. -------------
  assert(h.document.querySelector('#replay-turn').disabled === false,
    'with a completed turn on the table, Replay last turn is enabled');
  h.click(pieceIn('p1-gems', emeraldId));
  await h.settle(120);
  h.click(zoneOf('p1-reserved'));
  await h.settle(250);
  assert(h.document.querySelector('#replay-turn').disabled === true,
    'Replay last turn is disabled while a draft is active');
  h.click(pieceIn('p1-gems', sapphireId));
  await h.settle(120);
  h.click(slotOf('gem-sapphire').querySelector('.supply'));
  await h.settle(250);
  const actions2 = draft().actions;
  assert(actions2.some((a) => a.type === 'piece_moved' && a.payload.pieceId === emeraldId),
    'turn 2 draft holds the pool → reserved move');
  assert(actions2.some((a) => a.type === 'piece_removed' && a.payload.pieceId === sapphireId),
    'turn 2 draft holds the pool → bank removal');

  await submitAndWaitPending();
  await h.until(
    () => pieceEls(emeraldId).some((el) => el.classList.contains('ghost')),
    'the pending ghost overlay renders'
  );
  await h.settle(300);

  // The moved piece: crossed ghost of ITSELF at the origin, ghost
  // preview at the destination, no solid copy anywhere.
  const emeraldEls = pieceEls(emeraldId);
  const emeraldOrigin = pieceIn('p1-gems', emeraldId);
  const emeraldDest = pieceIn('p1-reserved', emeraldId);
  assert(emeraldEls.length === 2,
    `the moved gem renders exactly twice (origin marker + destination ghost), found ${emeraldEls.length}`);
  assert(!!emeraldOrigin && emeraldOrigin.classList.contains('ghost') && emeraldOrigin.classList.contains('ghost-removed'),
    'at its origin the moved gem is the crossed ghost — the piece itself, ghosted');
  assert(!!emeraldDest && emeraldDest.classList.contains('ghost') && !emeraldDest.classList.contains('ghost-removed'),
    'at its destination the moved gem shows the translucent preview ghost');
  assert(emeraldEls.every((el) => el.classList.contains('ghost')),
    'no solid copy of the moved gem remains anywhere');

  // The removed piece: exactly ONE element — itself, crossed, at its
  // origin. (The bug added a second, extra ghost beside the solid.)
  const sapphireEls = pieceEls(sapphireId);
  assert(sapphireEls.length === 1,
    `the removed gem renders exactly once, found ${sapphireEls.length} elements`);
  assert(sapphireEls.length === 1 && sapphireEls[0].classList.contains('ghost') && sapphireEls[0].classList.contains('ghost-removed'),
    'the removed gem is its own crossed ghost at its origin');
  assert(sapphireEls.length === 1 && pieceIn('p1-gems', sapphireId) === sapphireEls[0],
    'the removed gem\'s single rendering sits in the pool it was taken from');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
