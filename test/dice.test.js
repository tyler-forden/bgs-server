// Unit checks for dice support (shared/engine.js): the face-list die
// model, the server-side roll operation, the forgery barriers, and the
// undo-transparency rule — a roll CAN be undone, but the undo leaves a
// permanent ledger note naming the results that were reverted. On an
// open table a roll is a standalone entry, so undoing a whole turn
// never touches it; on a GM table a roll materialises INSIDE the
// approved turn it was sealed for, reverts with that turn, and the
// sealed record behind it is never deleted (the full sealed model is
// pinned in sealedrolls.test.js).
// Run: node test/dice.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRuntime,
  validateSetup,
  appendAction,
  submitTurnBatch,
  approveTurn,
  undoLastEntry,
  rollDiceInZone,
  sealRoll,
  summarize,
  isDiePiece,
  dieFaceLabel,
  replayEntry,
  stateAtEntry,
  foldLog,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const yahtzee = JSON.parse(
  fs.readFileSync(path.join(here, '..', 'setups', 'yahtzee.json'), 'utf8')
);

function canon(x) {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  if (x && typeof x === 'object') {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}`;
  }
  return JSON.stringify(x);
}
const diceIn = (rt, zone) =>
  Object.values(rt.state.pieces).filter(
    (p) => p.location && p.location.component === zone && isDiePiece(p)
  );
const facesIn = (rt, zone) => diceIn(rt, zone).map((p) => p.face);

// --- The Yahtzee setup itself --------------------------------------------------
assert(validateSetup(yahtzee).length === 0, 'the Yahtzee setup validates clean');
{
  const rt = createRuntime(yahtzee, 't-dice-setup', { gm: false, gmUsername: null, brief: null });
  const cup = diceIn(rt, 'cup');
  assert(cup.length === 5 && cup.every((p) => p.face === 0),
    'the setup deals five dice into the Dice cup, each on its first face');
  assert(rt.state.components.cup.rollsInto === 'tray' &&
    rt.state.components.tray && rt.state.components.tray.kind === 'zone' &&
    diceIn(rt, 'tray').length === 0,
    'the cup declares its dump target — the Dice tray, an empty zone waiting beside it');
  const heldZone = rt.state.components.held;
  assert(heldZone && heldZone.kind === 'zone' && heldZone.roll === false &&
    !rt.state.components['p1-held'] && !rt.state.components['p2-held'],
    'ONE shared Held dice zone serves both players (no per-player held zones), and it declares roll: false — keepers are never rerolled in place');
  assert(rt.state.components.tray.roll !== false && rt.state.components.cup.roll !== false,
    'the cup and the tray declare no such thing — both keep their Roll control (rerolls are made from the tray)');
  assert(cup.every((p) => Array.isArray(p.faces) && p.faces.join(',') === '1,2,3,4,5,6'),
    'each die carries the declared face list [1,2,3,4,5,6] — the model is the list, not a side count');
  assert(rt.state.components['dice-supply'].remaining === 0, 'the dice supply is spent by the deal');
  const card = rt.state.components.scorecard;
  assert(card && card.kind === 'scorecard' && card.rows.length === 15 &&
    Object.keys(card.cells).length === 0 && !rt.state.components['p1-score'],
    'scoring lives on the shared scorecard (15 rows, blank) — the score counters are gone');
  assert(typeof yahtzee.brief === 'string' && yahtzee.brief.includes('THREE'),
    'the setup carries a GM brief covering the three-roll turn structure');
}

// A prototype whose faces are not a non-empty list is refused at setup.
{
  const bad = structuredClone(yahtzee);
  const supplyEvent = bad.events.find(
    (e) => e.payload && e.payload.component && e.payload.component.id === 'dice-supply'
  );
  supplyEvent.payload.component.piece.faces = [];
  assert(validateSetup(bad).some((e) => e.includes('faces')),
    'a die prototype with an empty face list fails setup validation');
}

// Face labels: primitives label themselves; face objects label by label/value.
assert(dieFaceLabel(4) === '4' && dieFaceLabel('★') === '★' &&
  dieFaceLabel({ label: 'Blank' }) === 'Blank' && dieFaceLabel({ value: 0 }) === '0',
  'face labels resolve generically (primitive, label object, value object)');

// --- The roll operation ---------------------------------------------------------
{
  const rt = createRuntime(yahtzee, 't-dice-roll', { gm: false, gmUsername: null, brief: null });
  const entriesBefore = rt.entries.length;
  const r = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'roll-1' });
  assert(r.ok && r.rolls.length === 5, 'a cup roll rolls all five dice');
  assert(r.rolls.every((x) => x.face >= 0 && x.face <= 5 && x.label === String(x.face + 1)),
    'every result is a face index into the list, with its label');
  assert(facesIn(rt, 'tray').join(',') === r.rolls.map((x) => x.face).join(',') &&
    facesIn(rt, 'cup').length === 0,
    'the roll DUMPS the cup: the table state shows exactly the recorded faces, in the tray');
  const entry = rt.entries[rt.entries.length - 1];
  assert(rt.entries.length === entriesBefore + 1 && entry.open === false && !entry.admin &&
    entry.actions.length === 1 && entry.actions[0].type === 'dice_rolled' &&
    entry.actions[0].payload.rollsInto === 'tray',
    'the roll is one standalone, closed, non-admin ledger entry holding a single dice_rolled action that names the dump target');
  assert(/^Tyler rolled 5 dice in Dice cup and dumped them into Dice tray: [1-6](, [1-6]){4}$/.test(entry.actions[0].text),
    `the ledger wording is human-readable (got: "${entry.actions[0].text}")`);

  // Idempotent retry: the same key returns the original roll, never a re-roll.
  const again = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'roll-1' });
  assert(again.ok && again.duplicate === true &&
    again.rolls.map((x) => x.face).join(',') === r.rolls.map((x) => x.face).join(',') &&
    rt.entries.length === entriesBefore + 1,
    'a retried roll request returns the original results and adds no entry');

  // Only the dice physically present are rolled, per zone: hold two
  // dice out of the TRAY into the shared held zone; the TRAY roll then
  // re-faces only the three remaining, IN PLACE (rolls two and three
  // are made from the tray — no return to the cup needed); and the
  // held zone refuses a roll outright (it declares roll: false).
  const held = diceIn(rt, 'tray').slice(0, 2);
  for (const d of held) {
    const mv = appendAction(rt, {
      type: 'piece_moved', actor: 'Tyler',
      payload: { pieceId: d.id, to: { component: 'held' } },
      idempotencyKey: `hold-${d.id}`,
    });
    assert(mv.ok, 'a die moves out of the tray into the held zone like any piece');
  }
  const heldFaces = facesIn(rt, 'held').join(',');
  const trayRoll = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', idempotencyKey: 'roll-tray' });
  assert(trayRoll.ok && trayRoll.rolls.length === 3, 'a tray roll rolls the three dice remaining in the tray');
  assert(facesIn(rt, 'tray').join(',') === trayRoll.rolls.map((x) => x.face).join(',') &&
    facesIn(rt, 'held').join(',') === heldFaces,
    'the tray roll re-faces its dice in place and the held dice keep their faces, untouched');
  const trayEntry = rt.entries[rt.entries.length - 1];
  assert(!('rollsInto' in trayEntry.actions[0].payload) &&
    /^Tyler rolled 3 dice in Dice tray: [1-6](, [1-6]){2}$/.test(trayEntry.actions[0].text),
    'the tray roll records no dump target — the dice stay where they lie');
  const heldRoll = rollDiceInZone(rt, { actor: 'Tyler', zone: 'held', idempotencyKey: 'roll-held' });
  assert(!heldRoll.ok && /roll: false/.test(heldRoll.error),
    'rolling the held zone is refused while it holds dice — it declares roll: false');

  // The cup still works for any dice put back in it.
  for (const d of diceIn(rt, 'tray')) {
    appendAction(rt, {
      type: 'piece_moved', actor: 'Tyler',
      payload: { pieceId: d.id, to: { component: 'cup' } },
      idempotencyKey: `back-${d.id}`,
    });
  }
  const r2 = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'roll-2' });
  assert(r2.ok && r2.rolls.length === 3, 'the cup roll touches only the three dice put back in the cup');
  assert(facesIn(rt, 'held').join(',') === heldFaces, 'the held dice keep their faces, untouched');

  // Refusals: empty zone, non-zone, unknown zone.
  assert(!rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'roll-empty' }).ok,
    'rolling a zone with no dice is refused cleanly (the cup stands empty after its dump)');
  assert(!rollDiceInZone(rt, { actor: 'Tyler', zone: 'dice-supply' }).ok,
    'rolling a supply (not a zone) is refused');
  assert(!rollDiceInZone(rt, { actor: 'Tyler', zone: 'nope' }).ok,
    'rolling an unknown component is refused');
}

// --- The forgery barriers ---------------------------------------------------------
{
  const rt = createRuntime(yahtzee, 't-dice-forge', { gm: false, gmUsername: null, brief: null });
  const die = diceIn(rt, 'cup')[0];
  const forged = appendAction(rt, {
    type: 'dice_rolled', actor: 'Tyler',
    payload: { zone: 'cup', rolls: [{ pieceId: die.id, face: 5 }] },
    idempotencyKey: 'forge-1',
  });
  assert(!forged.ok && rt.state.pieces[die.id].face === 0,
    'a client-posted dice_rolled action is refused — results can never be client-chosen');

  const gm = createRuntime(yahtzee, 't-dice-forge-gm', { gm: true, gmUsername: 'Muse', brief: yahtzee.brief });
  const batch = submitTurnBatch(gm, {
    actor: 'Tyler',
    actions: [{ type: 'dice_rolled', payload: { zone: 'cup', rolls: [{ pieceId: die.id, face: 5 }] } }],
    idempotencyKey: 'forge-2',
  });
  assert(!batch.ok && /only by reference/.test(batch.error),
    'a dice_rolled smuggled into a submitted turn batch is refused whole — a roll enters a turn only by reference to its sealed record');
}

// --- Undo transparency --------------------------------------------------------------
{
  const rt = createRuntime(yahtzee, 't-dice-undo', { gm: false, gmUsername: null, brief: null });
  const r1 = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'u-roll-1' });
  const shown = r1.rolls.map((x) => x.label).join(', ');
  const rollEntrySeq = rt.entries.length - 1;
  const u = undoLastEntry(rt, { actor: 'Tyler' });
  assert(u.ok && facesIn(rt, 'cup').length === 5 && facesIn(rt, 'cup').every((f) => f === 0) &&
    facesIn(rt, 'tray').length === 0,
    'undoing a dump-roll returns the dice to the cup with their pre-roll faces — the tray is empty again');
  assert(!rt.entries.some((e) => e.seq === rollEntrySeq && e.actions.some((a) => a.type === 'dice_rolled')),
    'the roll entry itself is reverted like any other entry');
  const note = rt.entries[rt.entries.length - 1];
  const noteAction = note.actions[0];
  assert(note.actions.length === 1 && noteAction.type === 'annotation' &&
    noteAction.payload.signal === 'roll_undone' &&
    noteAction.text === `Tyler undid their roll in Dice cup — the dice had shown ${shown}`,
    `the undo leaves a permanent trace naming the reverted results (got: "${noteAction.text}")`);
  // Re-roll: both the trace and the new roll stand in the ledger, in sequence.
  const r2 = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'u-roll-2' });
  const tail = rt.entries.slice(-2);
  assert(r2.ok && tail[0].actions[0].payload.signal === 'roll_undone' &&
    tail[1].actions[0].type === 'dice_rolled',
    'roll → undo → re-roll reads in sequence: the trace note, then the new roll');
  // The replay chain stays exact across roll, note and re-roll.
  let chainOk = true;
  for (let i = 0; i < rt.entries.length; i++) {
    const out = replayEntry(rt.entries[i], stateAtEntry(rt, i));
    const want = stateAtEntry(rt, i + 1);
    if (canon(out) !== canon(want)) chainOk = false;
  }
  assert(chainOk, 'folding every entry over its prevState reproduces the chain exactly, rolls and trace included');
  // foldLog rebuilds the same table from the raw log, rolls included.
  const rebuilt = foldLog(yahtzee, 't-dice-undo', rt.entries);
  assert(canon(rebuilt.state) === canon(rt.state),
    'foldLog replays a ledger containing rolls and the trace note to the identical state');
}

// --- Tyler's pin: a roll inside an approved turn, and its undo ----------------------
// On a GM table a player's roll is SEALED while they draft (Tyler's
// turn-privacy rule) and materialises inside the approved turn. Undoing
// that turn reverts the roll WITH it — the transparency trace is what
// keeps that honest — and the sealed record is never deleted.
{
  const gm = createRuntime(yahtzee, 't-dice-turn-undo', { gm: true, gmUsername: 'Muse', brief: yahtzee.brief });
  // Seat both players and pass play to Tyler, as the GM would at start.
  appendAction(gm, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'seat-1' });
  appendAction(gm, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: 'seat-2' });
  appendAction(gm, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' }, idempotencyKey: 'marker-1' });

  // Tyler seals a roll mid-draft, then submits a turn that spends it
  // and holds a die out of the tray; the GM approves it into the
  // ledger, where the roll stands INSIDE the turn entry.
  const seal = sealRoll(gm, {
    actor: 'Tyler', zone: 'cup',
    pieceIds: diceIn(gm, 'cup').map((d) => d.id),
    idempotencyKey: 'pin-seal',
  });
  assert(seal.ok, 'the roll seals during the draft');
  const die = seal.rolls[0].pieceId;
  const rolledFace = seal.rolls[0].face;
  const sub = submitTurnBatch(gm, {
    actor: 'Tyler',
    actions: [
      { type: 'dice_rolled', payload: { rollRef: seal.rollId } },
      { type: 'piece_moved', payload: { pieceId: die, to: { component: 'held' } } },
    ],
    idempotencyKey: 'pin-turn',
  });
  assert(sub.ok, 'the turn submits, spending the sealed roll by reference');
  const ap = approveTurn(gm, { actor: 'Muse', pendingId: sub.pendingId, idempotencyKey: 'pin-approve' });
  assert(ap.ok, 'the GM approves the turn into the ledger');
  const turnEntry = gm.entries[gm.entries.length - 1];
  assert(turnEntry.actions[0].type === 'dice_rolled' &&
    turnEntry.actions[0].payload.rolls.find((r) => r.pieceId === die).face === rolledFace &&
    gm.state.pieces[die].location.component === 'held' &&
    gm.state.pieces[die].face === rolledFace,
    'the approved turn carries the roll in sequence, with exactly the faces recorded at seal time');

  // The GM undoes the TURN. The roll reverts with it (the die is back
  // in the cup on its pre-roll face), the transparency trace names the
  // reverted results, and the sealed record survives, still consumed.
  const shown = seal.rolls.map((x) => x.label).join(', ');
  const u = undoLastEntry(gm, { actor: 'Muse' });
  assert(u.ok && gm.state.pieces[die].location.component === 'cup' && gm.state.pieces[die].face === 0,
    'undoing the turn reverts the materialised roll with it — dice back in the cup, pre-roll faces');
  const note = gm.entries[gm.entries.length - 1];
  assert(note.actions.length === 1 && note.actions[0].payload.signal === 'roll_undone' &&
    note.actions[0].text === `Muse undid Tyler's roll in Dice cup — the dice had shown ${shown}`,
    `the undo leaves the transparency trace naming the reverted results (got: "${note.actions[0].text}")`);
  const rec = gm.sealedRolls.find((r) => r.rollId === seal.rollId);
  assert(rec && rec.consumed === true,
    'the sealed record survives the undo, still marked consumed — it is never deleted or un-spent');

  // And a sealed roll can be recorded while another player's turn
  // awaits approval: it disturbs nothing — the pending turn stands,
  // the public table is unchanged, and only Matt and the GM can see
  // the record.
  const sub2 = submitTurnBatch(gm, {
    actor: 'Tyler',
    actions: [{ type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row: 'chance', seat: 'P1', text: '20' } }],
    idempotencyKey: 'pin-turn-2',
  });
  assert(sub2.ok, 'a second turn submits');
  const seal2 = sealRoll(gm, {
    actor: 'Matt', zone: 'cup',
    pieceIds: diceIn(gm, 'cup').map((d) => d.id),
    idempotencyKey: 'pin-seal-2',
  });
  assert(seal2.ok && gm.pending.some((p) => p.id === sub2.pendingId && p.status === 'pending'),
    'a sealed roll is recorded while a turn awaits GM approval, and the pending turn is undisturbed');
  assert(!('sealedRolls' in summarize(gm, 'Tyler')) ||
    summarize(gm, 'Tyler').sealedRolls.every((r) => r.actor === 'Tyler'),
    "the other player never sees Matt's sealed roll — only his own records, if any");
  assert(summarize(gm, 'Muse').sealedRolls.some((r) => r.rollId === seal2.rollId),
    'the GM sees every sealed roll on the state read');
}

console.log(failures ? `\n${failures} FAILURES` : '\nPASS');
process.exitCode = failures ? 1 : 0;
