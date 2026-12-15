// Board Game Sandbox — sealed-roll CLIENT tests.
//
// These drive the real table page (web/app.js + web/render.js, loaded
// by test/clientharness.js) against a real local server: the clicks
// land on the actual rendered buttons and pieces, through the actual
// handlers. They exist because the sealed-roll bugs of 15 Dec 2026
// were invisible to the engine/HTTP suites:
//
//   1. After a sealed roll the dice did NOT land in the tray in the
//      roller's own draft view (the /roll response never carried the
//      cup's rollsInto, so the draft fold re-faced the dice in the
//      cup instead of dumping them).
//   2. Trying to MOVE a die after a roll fired fresh rolls of the
//      whole cup (three sealed rolls on Tyler's real table
//      t-21f221b2, two of them accidental): the Roll control was a
//      floating overlay pinned over the zone wrap's top-right corner,
//      in the middle of the tap path for the dice — and bug 1 kept
//      the cup armed with all five dice under it.
//   3. The Yahtzee cup/tray lived OFF the canvas (the setup had no
//      board at all). Tyler's canvas-first rule: game components
//      belong on the canvas; the scorecard is the sanctioned
//      exception.
//
// The turn exercised here is the current Yahtzee flow: the cup roll
// dumps into the tray; keepers move into the ONE shared held zone —
// which declares roll: false and so renders NO Roll control, however
// many dice it holds; rerolls are made from the TRAY, on the dice
// remaining in it; a held die moved back into the tray can be
// rerolled there.
//
// Run:  node test/clientroll.test.js

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootServer, bootClient, apiRaw } from './clientharness.js';

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const { base, child } = await bootServer();
try {
  // --- A GM Yahtzee table, seated, play passed to Tyler ---------------------
  const created = await apiRaw(base, 'POST', '/api/tables', {
    setupId: 'yahtzee', gm: true, gmUsername: 'Muse', brief: 'client roll test',
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });
  await ev('Matt', 'seat_claimed', { seat: 'P2', username: 'Matt' });
  await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });

  const stateAs = (name) => apiRaw(base, 'GET', `/api/tables/${tableId}?as=${name}`);
  const before = await stateAs('Tyler');
  const diceIds = Object.values(before.pieces)
    .filter((p) => p.location && p.location.component === 'cup')
    .map((p) => p.id)
    .sort();
  assert(diceIds.length === 5, 'setup: five dice start in the cup');

  // --- Boot Tyler's real page ------------------------------------------------
  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const isEl = (n) => n && n.tagName;
  const hasClass = (cls) => (n) => isEl(n) && n.classList && n.classList.contains(cls);
  // A component's wrap: its board slot on the canvas, else its stacked wrap.
  const wrapOf = (label) =>
    h.findAll((n) => hasClass('zone-wrap')(n) &&
      n.querySelector('.component-title') &&
      n.querySelector('.component-title').textContent.includes(label))[0] || null;
  const zoneOf = (label) => {
    const wrap = wrapOf(label);
    return wrap ? wrap.querySelector('.zone') : null;
  };
  const piecesIn = (label) => {
    const zone = zoneOf(label);
    if (!zone) return [];
    const out = [];
    const walkEl = (n) => {
      for (const c of n.children) {
        if (c.classList && c.classList.contains('piece') && c.dataset.pieceId) out.push(c);
        walkEl(c);
      }
    };
    walkEl(zone);
    return out;
  };
  const faceOf = (pieceEl) => {
    const span = pieceEl.querySelector('.die-face');
    return span ? span.textContent : null;
  };
  const facesById = (label) =>
    Object.fromEntries(piecesIn(label).map((el) => [el.dataset.pieceId, faceOf(el)]));
  const inCanvas = (el) => {
    for (let n = el; n; n = n.parentElement) {
      if (n.classList && n.classList.contains('board-surface')) return true;
    }
    return false;
  };

  await h.until(() => piecesIn('Dice cup').length === 5, 'the cup renders with five dice');

  const sameFaces = (a, b) => {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return JSON.stringify(ka) === JSON.stringify(kb) && ka.every((k) => a[k] === b[k]);
  };

  // --- Canvas-first: the dice areas live on the board canvas -----------------
  for (const label of ['Dice cup', 'Dice tray', 'Held dice']) {
    const wrap = wrapOf(label);
    assert(wrap && inCanvas(wrap), `${label} renders ON the canvas`);
  }
  assert(!wrapOf('Player 1 — held dice') && !wrapOf('Player 2 — held dice'),
    'there are no per-player held zones — one shared Held dice zone serves both players');
  const scorecardEl = h.findAll(hasClass('scorecard'))[0];
  assert(scorecardEl && !inCanvas(scorecardEl),
    'the scorecard stays off-canvas (the sanctioned exception)');

  // --- The Roll control cannot sit over the pieces ---------------------------
  const css = readFileSync(path.join(appRoot, 'web', 'style.css'), 'utf8');
  const rollRule = (css.match(/\.roll-dice-btn\s*\{[^}]*\}/) || [''])[0];
  assert(!/position\s*:\s*absolute/.test(rollRule),
    'the Roll control is not an absolutely-positioned overlay');
  const cupWrap = wrapOf('Dice cup');
  const rollBtn = cupWrap.querySelector('.roll-dice-btn');
  assert(!!rollBtn, 'the cup shows a Roll control');
  const titleEl = cupWrap.querySelector('.component-title');
  assert(rollBtn && titleEl && titleEl.contains(rollBtn),
    'the Roll control sits in the zone header, in the layout flow — not over the zone');

  // --- Roll once: exactly one request; the dice land in the tray -------------
  h.click(rollBtn);
  await h.until(() => h.rollRequests() === 1, 'one sealed-roll request');
  await h.settle(800); // the tumble + act()'s poll + re-render
  const afterRoll = await stateAs('Tyler');
  const sealed1 = (afterRoll.sealedRolls || []).find((r) => !r.consumed);
  assert(!!sealed1, 'the server holds the sealed roll for Tyler');
  // A sealed result names the face INDEX; the label shown on the die
  // is that entry of the piece's own faces list.
  const labelOf = (pieceId, faceIdx) => {
    const faces = (before.pieces[pieceId] || {}).faces || [];
    const v = faces[faceIdx];
    return String(v && typeof v === 'object' ? v.label : v);
  };
  const expected1 = Object.fromEntries(
    (sealed1 ? sealed1.results : []).map((r) => [r.pieceId, labelOf(r.pieceId, r.face)])
  );
  const trayFaces = facesById('Dice tray');
  assert(Object.keys(trayFaces).length === 5,
    `after the roll all five dice are in the tray (found ${Object.keys(trayFaces).length})`);
  assert(sameFaces(trayFaces, expected1),
    'the tray dice show exactly the sealed faces');
  assert(piecesIn('Dice cup').length === 0, 'the cup is empty after the dump');

  // Matt sees nothing of it.
  const mattView = await stateAs('Matt');
  assert((mattView.sealedRolls || []).length === 0,
    'Matt\'s state read carries none of Tyler\'s sealed rolls');
  assert(Object.values(mattView.pieces).every((p) => p.location.component === 'cup' && p.face === 0),
    'Matt still sees the pre-turn table');

  // --- Hold two dice: plain draft movements, never rolls ----------------------
  const heldLabel = 'Held dice'; // the one shared zone — no seat, no name substitution
  const heldIds = diceIds.slice(0, 2);
  for (const id of heldIds) {
    const trayDie = piecesIn('Dice tray').find((el) => el.dataset.pieceId === id);
    h.click(trayDie); // pick it up
    await h.settle();
    h.click(zoneOf(heldLabel)); // drop it in the held zone
    await h.settle(300);
  }
  assert(h.rollRequests() === 1, 'moving dice fired NO further roll request');
  assert(sameFaces(facesById('Dice tray'),
    Object.fromEntries(Object.entries(expected1).filter(([id]) => !heldIds.includes(id)))),
    'the remaining tray dice kept their faces through the holds');
  const heldFaces = facesById(heldLabel);
  assert(heldIds.every((id) => heldFaces[id] === expected1[id]), 'the held dice kept their faces');
  assert(piecesIn(heldLabel).length === 2 &&
    wrapOf(heldLabel).querySelector('.roll-dice-btn') === null,
    'the held zone holds two dice and shows NO Roll control — it declares roll: false');
  const draftJson = h.localStorage.getItem(`bgs-draft:${tableId}:Tyler`);
  const draft = draftJson ? JSON.parse(draftJson) : null;
  assert(!!draft && heldIds.every((id) =>
    draft.actions.some((a) => a.type === 'piece_moved' && a.payload.pieceId === id)),
    'the holds are piece_moved actions in the local draft');
  const draftRoll = draft && draft.actions.find((a) => a.type === 'dice_rolled');
  assert(!!draftRoll && JSON.stringify(draftRoll.payload.rolls.map((r) => [r.pieceId, r.face])) ===
    JSON.stringify((sealed1 ? sealed1.results : []).map((r) => [r.pieceId, r.face])),
    'the draft roll still carries the recorded faces after the holds');

  // Tapping dice and zones (pick up / put back down) never rolls.
  for (const el of [...piecesIn('Dice tray')]) {
    const id = el.dataset.pieceId;
    h.click(el);
    await h.settle(60);
    const again = piecesIn('Dice tray').find((n) => n.dataset.pieceId === id);
    if (again) h.click(again); // clicking the in-hand piece again deselects it
    await h.settle(60);
  }
  assert(h.rollRequests() === 1, 'tapping dice to pick up / deselect fired no roll');

  // --- Second roll: FROM THE TRAY, only the dice remaining in it --------------
  const trayBtn = wrapOf('Dice tray').querySelector('.roll-dice-btn');
  assert(!!trayBtn, 'the tray shows its own Roll control — rerolls are made from the tray');
  h.click(trayBtn);
  await h.until(() => h.rollRequests() === 2, 'the tray sealed-roll request');
  await h.settle(800); // the tumble + act()'s poll + re-render
  const afterRoll2 = await stateAs('Tyler');
  const sealed2 = (afterRoll2.sealedRolls || []).filter((r) => !r.consumed)
    .find((r) => r.rollId !== (sealed1 && sealed1.rollId));
  assert(!!sealed2 && sealed2.zone === 'tray' && sealed2.results.length === 3,
    'the second sealed roll is the tray roll, covering exactly the three dice left in the tray');
  const expected2 = Object.fromEntries(
    (sealed2 ? sealed2.results : []).map((r) => [r.pieceId, labelOf(r.pieceId, r.face)])
  );
  assert(sameFaces(facesById('Dice tray'), expected2),
    'the tray dice show the tray roll\'s faces — rerolled in place, no dump');
  assert(heldIds.every((id) => facesById(heldLabel)[id] === expected1[id]),
    'the held dice were untouched by the tray roll');

  // --- Third roll: a held die returned to the tray can be rerolled ------------
  const backId = heldIds[0];
  const heldDie = piecesIn(heldLabel).find((el) => el.dataset.pieceId === backId);
  h.click(heldDie); // pick the keeper up out of the held zone
  await h.settle();
  h.click(zoneOf('Dice tray')); // drop it back in the tray
  await h.settle(300);
  assert(h.rollRequests() === 2, 'returning a held die to the tray fired no roll');
  assert(piecesIn('Dice tray').length === 4 && piecesIn(heldLabel).length === 1,
    'four dice now sit in the tray, one keeper still held');
  h.click(wrapOf('Dice tray').querySelector('.roll-dice-btn'));
  await h.until(() => h.rollRequests() === 3, 'the third sealed-roll request');
  await h.settle(800);
  const afterRoll3 = await stateAs('Tyler');
  const sealed3 = (afterRoll3.sealedRolls || []).filter((r) => !r.consumed)
    .find((r) => r.rollId !== (sealed1 && sealed1.rollId) && r.rollId !== (sealed2 && sealed2.rollId));
  assert(!!sealed3 && sealed3.zone === 'tray' && sealed3.results.length === 4,
    'the third sealed roll covers the four tray dice — the three rerolled plus the returned keeper');
  const expected3 = Object.fromEntries(
    (sealed3 ? sealed3.results : []).map((r) => [r.pieceId, labelOf(r.pieceId, r.face)])
  );
  assert(sameFaces(facesById('Dice tray'), expected3),
    'the tray shows the third roll\'s faces');
  assert(facesById(heldLabel)[heldIds[1]] === expected1[heldIds[1]],
    'the die still held kept its first-roll face through both tray rolls');

  // --- Score Chance (the sum of all five dice) in the same draft --------------
  const allFaces = [...piecesIn('Dice tray'), ...piecesIn(heldLabel)]
    .map((el) => Number(faceOf(el)));
  const chance = allFaces.reduce((a, b) => a + b, 0);
  const cellTd = h.findAll((n) => n.dataset && n.dataset.cellKey === 'scorecard:chance:P1')[0];
  const cell = cellTd ? cellTd.querySelector('.scorecard-cell') : null;
  assert(!!cell, 'the Chance cell is present on the scorecard');
  cell.value = String(chance);
  cell.dispatchEvent({ type: 'change' });
  await h.settle(300);
  const draft2 = JSON.parse(h.localStorage.getItem(`bgs-draft:${tableId}:Tyler`));
  assert(draft2.actions.some((a) => a.type === 'scorecard_cell_set' && a.payload.text === String(chance)),
    'the score is a scorecard_cell_set in the same draft');

  // --- Submit: the turn leaves the draft; approval materialises it -----------
  h.click(h.document.querySelector('#end-turn'));
  const ledger = await h.until(async () => {
    const l = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Tyler`);
    return (l.pending || []).length === 1 ? l : null;
  }, 'the submitted turn is pending');
  const pendingId = ledger.pending[0].id;
  const mattMid = await stateAs('Matt');
  assert(Object.values(mattMid.pieces).every((p) => p.location.component === 'cup'),
    'while the turn awaits approval Matt still sees the pre-turn table');
  await apiRaw(base, 'POST', `/api/tables/${tableId}/approve-turn`, { actor: 'Muse', pendingId });
  const mattAfter = await apiRaw(base, 'GET', `/api/tables/${tableId}/ledger?as=Matt`);
  const rollActions = (mattAfter.entries || [])
    .flatMap((e) => e.actions || [])
    .filter((a) => a.type === 'dice_rolled');
  assert(rollActions.length === 3, 'all three rolls materialised in Matt\'s ledger on approval');
  const scoreAction = (mattAfter.entries || [])
    .flatMap((e) => e.actions || [])
    .find((a) => a.type === 'scorecard_cell_set');
  assert(!!scoreAction && scoreAction.payload.text === String(chance),
    'the Chance score materialised in Matt\'s ledger on approval');
  const mattFaces = Object.fromEntries(
    Object.values((await stateAs('Matt')).pieces).map((p) => [p.id, p.face])
  );
  const finalExpected = {
    ...Object.fromEntries((sealed1.results || []).map((r) => [r.pieceId, r.face])),
    ...Object.fromEntries((sealed2.results || []).map((r) => [r.pieceId, r.face])),
    ...Object.fromEntries((sealed3.results || []).map((r) => [r.pieceId, r.face])),
  };
  assert(sameFaces(mattFaces, finalExpected),
    'the public faces after approval match the sealed records exactly (latest roll wins per die)');

  h.restore();
} finally {
  child.kill();
}
console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
