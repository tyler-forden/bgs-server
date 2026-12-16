// Unit checks for the physical dice-cup flow (shared/engine.js):
// a zone may declare `rollsInto` — where its dice land when rolled —
// so a roll re-faces the cup's dice AND dumps them into the target
// zone as one atomic ledger entry. On GM-run tables dice follow
// Tyler's turn-privacy rule: a player's die moves DRAFT like every
// other piece (nothing is instant), and a player's roll SEALS
// (sealRoll) — the full sealed flow is pinned in sealedrolls.test.js;
// the GM's own rolls and moves stay public, as always.
// Run: node test/dicecup.test.js
import {
  createRuntime,
  validateSetup,
  appendAction,
  submitTurnBatch,
  approveTurn,
  endTurn,
  undoLastEntry,
  rollDiceInZone,
  sealRoll,
  isDiePiece,
  redactAction,
  summarize,
  replayEntry,
  stateAtEntry,
  foldLog,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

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

// A small dice fixture: five D6 dealt into a cup. `cupExtra` carries
// the cup's own config (rollsInto, when the flow declares it).
function diceSetup(cupExtra = {}, extraEvents = []) {
  return {
    id: 'dicecup-fixture',
    name: 'Dice cup fixture',
    seats: [
      { id: 'P1', label: 'Player 1' },
      { id: 'P2', label: 'Player 2' },
    ],
    events: [
      {
        type: 'component_added',
        payload: {
          component: {
            id: 'dice-supply', kind: 'supply', label: 'Dice', count: 5,
            piece: { kind: 'die', label: 'D6', faces: [1, 2, 3, 4, 5, 6] },
          },
        },
      },
      { type: 'component_added', payload: { component: { id: 'cup', kind: 'zone', label: 'Dice cup', ...cupExtra } } },
      { type: 'component_added', payload: { component: { id: 'tray', kind: 'zone', label: 'Dice tray' } } },
      { type: 'component_added', payload: { component: { id: 'p1-held', kind: 'zone', label: 'Held dice', seat: 'P1', roll: false } } },
      { type: 'component_added', payload: { component: { id: 'tokens', kind: 'supply', label: 'Tokens', count: 3, piece: { kind: 'token', label: 'Token' } } } },
      ...Array.from({ length: 5 }, () => ({
        type: 'piece_spawned',
        payload: { fromSupply: 'dice-supply', to: { component: 'cup' } },
      })),
      ...extraEvents,
    ],
  };
}
const dumpSetup = () => diceSetup({ rollsInto: 'tray' });

// --- Setup validation: the dump target must exist and be a zone ---------------
{
  assert(validateSetup(dumpSetup()).length === 0, 'a cup dumping into a tray validates clean');
  const missing = diceSetup({ rollsInto: 'nowhere' });
  assert(validateSetup(missing).some((e) => e.includes('rollsInto')),
    'a rollsInto naming no component in the setup fails validation');
  const notZone = diceSetup({ rollsInto: 'dice-supply' });
  assert(validateSetup(notZone).some((e) => e.includes('not a zone')),
    'a rollsInto naming a non-zone (a supply) fails validation');
  const onSupply = diceSetup();
  onSupply.events[0].payload.component.rollsInto = 'tray';
  assert(validateSetup(onSupply).some((e) => e.includes('only a zone')),
    'rollsInto declared on a non-zone component fails validation');
  // Order independence: the tray may be added AFTER the cup.
  const late = dumpSetup();
  const trayEv = late.events.splice(2, 1)[0];
  late.events.push(trayEv);
  assert(validateSetup(late).length === 0,
    'the target may be declared after the cup in the setup script — validation reads the folded setup');
}

// --- Setup validation: the roll declaration --------------------------------------
// A zone may declare `roll: false` — it offers no roll at all (the
// fixture's held zone declares it, and every fixture setup above
// already validates clean with it in place).
{
  const notBoolean = diceSetup();
  notBoolean.events[1].payload.component.roll = 'yes';
  assert(validateSetup(notBoolean).some((e) => e.includes('roll') && e.includes('true or false')),
    'a roll declaration that is not a boolean fails validation');
  const onSupply = diceSetup();
  onSupply.events[0].payload.component.roll = false;
  assert(validateSetup(onSupply).some((e) => e.includes('roll') && e.includes('only a zone')),
    'a roll declaration on a non-zone component fails validation');
  const explicitTrue = diceSetup();
  explicitTrue.events[1].payload.component.roll = true;
  assert(validateSetup(explicitTrue).length === 0,
    'roll: true is the ordinary behaviour, declared explicitly — it validates clean');
}

// --- Setup validation: the fan and title display declarations -------------------
// `fan` picks a zone's fan display ('vertical' cascades its cards
// downward, 'horizontal' sideways) and `title` places a zone's title
// (false hides the header; a string is the text shown ON the zone
// itself) — both pure display data, validated in the same folded pass
// as `roll` (16 Dec 2026).
{
  const fanned = diceSetup({ fan: 'vertical', title: false });
  assert(validateSetup(fanned).length === 0,
    'a zone declaring fan: "vertical" and title: false validates clean');
  const rowFanned = diceSetup({ fan: 'horizontal' });
  assert(validateSetup(rowFanned).length === 0,
    'a zone declaring fan: "horizontal" validates clean');
  const badFan = diceSetup({ fan: 'diagonal' });
  assert(validateSetup(badFan).some((e) => e.includes('fan') && e.includes('"vertical"') && e.includes('"horizontal"')),
    'a fan declaration other than "vertical"/"horizontal" fails validation');
  const fanOnSupply = diceSetup();
  fanOnSupply.events[0].payload.component.fan = 'vertical';
  assert(validateSetup(fanOnSupply).some((e) => e.includes('fan') && e.includes('only a zone')),
    'a fan declaration on a non-zone component fails validation');
  const stacked = diceSetup({ stack: 'vertical' });
  assert(validateSetup(stacked).length === 0,
    'a zone declaring stack: "vertical" (the no-overlap stack display) validates clean');
  const badStack = diceSetup({ stack: 'horizontal' });
  assert(validateSetup(badStack).some((e) => e.includes('stack') && e.includes('"vertical"')),
    'a stack declaration other than "vertical" fails validation');
  const stackOnSupply = diceSetup();
  stackOnSupply.events[0].payload.component.stack = 'vertical';
  assert(validateSetup(stackOnSupply).some((e) => e.includes('stack') && e.includes('only a zone')),
    'a stack declaration on a non-zone component fails validation');
  const onZoneTitle = diceSetup({ title: 'Reserved' });
  assert(validateSetup(onZoneTitle).length === 0,
    'a zone declaring a string title (shown on the zone itself) validates clean');
  const badTitle = diceSetup({ title: '' });
  assert(validateSetup(badTitle).some((e) => e.includes('title') && e.includes('true or false')),
    'a title declaration that is neither a boolean nor a non-empty string fails validation');
  const titleOnSupply = diceSetup();
  titleOnSupply.events[0].payload.component.title = false;
  assert(validateSetup(titleOnSupply).some((e) => e.includes('title') && e.includes('only a zone')),
    'a title declaration on a non-zone component fails validation');
}

// --- Setup validation: the displayName declaration -----------------------------
// `displayName` is the friendly name a component displays as, separate
// from its underlying label — pure display data on ANY kind, validated
// in the same folded pass as fan/title (16 Dec 2026).
{
  const named = diceSetup();
  named.events[0].payload.component.displayName = 'Dice';
  assert(validateSetup(named).length === 0,
    'a component declaring a displayName validates clean');
  const emptyName = diceSetup();
  emptyName.events[0].payload.component.displayName = '';
  assert(validateSetup(emptyName).some((e) => e.includes('displayName') && e.includes('non-empty string')),
    'an empty displayName fails validation');
  const numericName = diceSetup();
  numericName.events[0].payload.component.displayName = 7;
  assert(validateSetup(numericName).some((e) => e.includes('displayName') && e.includes('non-empty string')),
    'a non-string displayName fails validation');
}

// --- A no-roll zone refuses both roll operations ----------------------------------
{
  const rt = createRuntime(dumpSetup(), 't-cup-noroll', { gm: false, gmUsername: null, brief: null });
  const die = diceIn(rt, 'cup')[0];
  appendAction(rt, {
    type: 'piece_moved', actor: 'Tyler',
    payload: { pieceId: die.id, to: { component: 'p1-held' } },
    idempotencyKey: 'nr-hold',
  });
  const pub = rollDiceInZone(rt, { actor: 'Tyler', zone: 'p1-held', idempotencyKey: 'nr-roll' });
  assert(!pub.ok && /roll: false/.test(pub.error) && rt.state.pieces[die.id].face === 0 &&
    diceIn(rt, 'p1-held').length === 1,
    'the public roll operation refuses a roll: false zone even while it holds a die — the keeper is untouched');

  const gm = createRuntime(dumpSetup(), 't-cup-noroll-gm', { gm: true, gmUsername: 'Muse', brief: 'fixture' });
  const gmDie = diceIn(gm, 'cup')[0];
  const seal = sealRoll(gm, { actor: 'Tyler', zone: 'p1-held', pieceIds: [gmDie.id], idempotencyKey: 'nr-seal' });
  assert(!seal.ok && /roll: false/.test(seal.error) && gm.sealedRolls.length === 0,
    'the sealed roll operation refuses a roll: false zone too — and leaves no record behind');
  // The tray, declaring nothing, still rolls — in place (no target).
  const trayRoll = rollDiceInZone(gm, { actor: 'Muse', zone: 'cup', idempotencyKey: 'nr-cup' });
  assert(trayRoll.ok && diceIn(gm, 'tray').length === 5,
    'the cup still dumps into the tray as before');
  const inPlace = rollDiceInZone(gm, { actor: 'Muse', zone: 'tray', idempotencyKey: 'nr-tray' });
  assert(inPlace.ok && inPlace.rolls.length === 5 && diceIn(gm, 'tray').length === 5 &&
    !('rollsInto' in gm.entries[gm.entries.length - 1].actions[0].payload),
    'the tray itself rolls in place — no declaration, no dump target in the record');
}

// --- The dump roll: move + re-face, atomically, in one entry -------------------
{
  const rt = createRuntime(dumpSetup(), 't-cup-dump', { gm: false, gmUsername: null, brief: null });
  const entriesBefore = rt.entries.length;
  const r = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'dump-1' });
  assert(r.ok && r.rolls.length === 5, 'the dump roll rolls all five dice');
  assert(rt.entries.length === entriesBefore + 1, 'the dump is exactly ONE new ledger entry');
  const entry = rt.entries[rt.entries.length - 1];
  const action = entry.actions[0];
  assert(entry.actions.length === 1 && action.type === 'dice_rolled' &&
    action.payload.zone === 'cup' && action.payload.rollsInto === 'tray' &&
    action.payload.rolls.length === 5,
    'the single action records the roll AND the dump (zone, rollsInto, five results)');
  assert(diceIn(rt, 'cup').length === 0 && diceIn(rt, 'tray').length === 5,
    'every die moved from the cup into the tray');
  const recorded = Object.fromEntries(action.payload.rolls.map((x) => [x.pieceId, x.face]));
  assert(diceIn(rt, 'tray').every((p) => p.face === recorded[p.id]),
    'the tray dice show exactly the faces the entry recorded — move and re-face are one step');
  assert(action.text.includes('dumped them into Dice tray'),
    `the ledger line says what physically happened (got: "${action.text}")`);
  // The replay chain stays exact across the dump, and foldLog rebuilds it.
  let chainOk = true;
  for (let i = 0; i < rt.entries.length; i++) {
    const out = replayEntry(rt.entries[i], stateAtEntry(rt, i));
    const want = stateAtEntry(rt, i + 1);
    if (canon(out) !== canon(want)) chainOk = false;
  }
  assert(chainOk, 'folding every entry over its prevState reproduces the chain exactly, dump included');
  const rebuilt = foldLog(dumpSetup(), 't-cup-dump', rt.entries);
  assert(canon(rebuilt.state) === canon(rt.state),
    'foldLog replays a dump roll to the identical state — dice in the tray, faces as recorded');
}

// --- A cup without a target keeps today's behaviour ----------------------------
{
  const rt = createRuntime(diceSetup(), 't-cup-plain', { gm: false, gmUsername: null, brief: null });
  const r = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'plain-1' });
  const action = rt.entries[rt.entries.length - 1].actions[0];
  assert(r.ok && diceIn(rt, 'cup').length === 5 && diceIn(rt, 'tray').length === 0 &&
    !('rollsInto' in action.payload) &&
    /^Tyler rolled 5 dice in Dice cup: /.test(action.text),
    'a cup with no rollsInto changes faces in place — no dump, no target in the record, the original wording');
}

// --- Undoing a dump-roll restores the cup, faces and all ------------------------
{
  const rt = createRuntime(dumpSetup(), 't-cup-undo', { gm: false, gmUsername: null, brief: null });
  const r1 = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'u1' });
  const firstFaces = Object.fromEntries(r1.rolls.map((x) => [x.pieceId, x.face]));
  // Second cycle: dice back in the cup, roll again, then undo THAT roll.
  for (const d of diceIn(rt, 'tray')) {
    appendAction(rt, {
      type: 'piece_moved', actor: 'Tyler',
      payload: { pieceId: d.id, to: { component: 'cup' } },
      idempotencyKey: `u-back-${d.id}`,
    });
  }
  // Close Tyler's move entry so the roll is the latest entry.
  endTurn(rt, { actor: 'Tyler' });
  const r2 = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'u2' });
  assert(r2.ok && diceIn(rt, 'tray').length === 5, 'the second dump lands in the tray');
  const u = undoLastEntry(rt, { actor: 'Tyler' });
  assert(u.ok && diceIn(rt, 'cup').length === 5 && diceIn(rt, 'tray').length === 0 &&
    diceIn(rt, 'cup').every((p) => p.face === firstFaces[p.id]),
    'undoing the second dump-roll returns the dice to the CUP with the faces the first roll left — prevState restores place and faces together');
  const trace = rt.entries[rt.entries.length - 1];
  assert(trace.actions[0].payload.signal === 'roll_undone' &&
    trace.actions[0].text.includes('undid their roll in Dice cup'),
    'the undo still leaves the roll_undone trace naming the reverted results');
}

// --- Dice on a GM table: private until submitted (Tyler's rule) ------------------
{
  const gm = createRuntime(dumpSetup(), 't-cup-gm', { gm: true, gmUsername: 'Muse', brief: 'fixture' });
  appendAction(gm, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'g-seat-1' });
  appendAction(gm, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: 'g-seat-2' });
  appendAction(gm, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' }, idempotencyKey: 'g-marker' });

  // A player's roll cannot be made public: the public roll operation
  // refuses it and points at the sealed path; nothing changes.
  const pub = rollDiceInZone(gm, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'g-roll' });
  assert(!pub.ok && /sealed/.test(pub.error) && diceIn(gm, 'cup').length === 5 &&
    diceIn(gm, 'cup').every((p) => p.face === 0),
    'a player roll on a GM table is refused by the public operation — it must seal, and nothing changed');

  // A die move from a player is refused one at a time, exactly like
  // every other piece: it belongs in the turn draft.
  const die = diceIn(gm, 'cup')[0];
  const entriesBefore = gm.entries.length;
  const mv = appendAction(gm, {
    type: 'piece_moved', actor: 'Tyler',
    payload: { pieceId: die.id, to: { component: 'tray' } },
    idempotencyKey: 'g-hold',
  });
  assert(!mv.ok && mv.error.includes('draft the turn locally') &&
    gm.entries.length === entriesBefore && gm.pending.length === 0 &&
    gm.state.pieces[die.id].location.component === 'cup',
    'a player die move on a GM table is refused one at a time — dice draft like every other piece');

  // The same move as a submitted turn: invisible until approved, then
  // public — the other player's read shows the pre-turn table while
  // the turn waits, and the moved die only after approval.
  const sub = submitTurnBatch(gm, {
    actor: 'Tyler',
    actions: [{ type: 'piece_moved', payload: { pieceId: die.id, to: { component: 'tray' } } }],
    idempotencyKey: 'g-turn-move',
  });
  assert(sub.ok && summarize(gm, 'Matt').pieces[die.id].location.component === 'cup',
    'a submitted die move is not public while the turn waits for the GM');
  const ap = approveTurn(gm, { actor: 'Muse', pendingId: sub.pendingId, idempotencyKey: 'g-approve-move' });
  assert(ap.ok && summarize(gm, 'Matt').pieces[die.id].location.component === 'tray',
    'on approval the die move lands for everyone — playback is how the other player learns it');

  // Regression: a NON-die movement from a player is still refused
  // one-at-a-time (the draft path), and still works as a submitted turn.
  const spawn = appendAction(gm, {
    type: 'piece_spawned', actor: 'Tyler',
    payload: { fromSupply: 'tokens', to: { component: 'tray' } },
    idempotencyKey: 'g-spawn',
  });
  assert(!spawn.ok && spawn.error.includes('submit it whole'),
    'a non-die spawn from a player is refused one-at-a-time, as before');
  const spawnTurn = submitTurnBatch(gm, {
    actor: 'Tyler',
    actions: [{ type: 'piece_spawned', payload: { fromSupply: 'tokens', to: { component: 'tray' } } }],
    idempotencyKey: 'g-turn',
  });
  assert(spawnTurn.ok && spawnTurn.pendingId,
    'the same non-die movement still goes through as a submitted turn, exactly as before');
  approveTurn(gm, { actor: 'Muse', pendingId: spawnTurn.pendingId, idempotencyKey: 'g-approve-spawn' });

  // The GM's own roll is unchanged: public at once, dumping the cup.
  const gmRoll = rollDiceInZone(gm, { actor: 'Muse', zone: 'cup', idempotencyKey: 'g-gm-roll' });
  assert(gmRoll.ok && gmRoll.rolls.length === 4 && diceIn(gm, 'tray').length === 5,
    "the GM's own cup roll still dumps publicly — four dice were left in the cup, all five now in the tray");

  // The GM's own die move is unchanged: it lands through the ordinary
  // path (the GM was never drafted).
  const gmDie = diceIn(gm, 'tray')[0];
  const gmMove = appendAction(gm, {
    type: 'piece_moved', actor: 'Muse',
    payload: { pieceId: gmDie.id, to: { component: 'cup' } },
    idempotencyKey: 'g-gm-move',
  });
  assert(gmMove.ok && gm.state.pieces[gmDie.id].location.component === 'cup',
    'the GM moving a die lands as it always did');
}

// --- Redaction: a dump into a private area hides the results ---------------------
{
  const priv = diceSetup({ rollsInto: 'vault' });
  priv.events.splice(3, 0, {
    type: 'component_added',
    payload: { component: { id: 'vault', kind: 'zone', label: 'Vault', private: 'P1' } },
  });
  priv.events[1].payload.component.rollsInto = 'vault';
  const rt = createRuntime(priv, 't-cup-priv', { gm: false, gmUsername: null, brief: null });
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'p-seat' });
  const r = rollDiceInZone(rt, { actor: 'Tyler', zone: 'cup', idempotencyKey: 'p-roll' });
  assert(r.ok && diceIn(rt, 'vault').length === 5, 'the dump lands in the private tray');
  const action = rt.entries[rt.entries.length - 1].actions[0];
  const forMatt = redactAction(rt, action, 'Matt');
  assert(!forMatt.payload.rolls && forMatt.text === 'Tyler rolled dice in a private area',
    'a reader who cannot see the dump target gets neither the results nor the faces — the roll is scrubbed');
  const forTyler = redactAction(rt, action, 'Tyler');
  assert(forTyler.payload.rolls && forTyler.payload.rolls.length === 5,
    'the area\'s owner still reads the full recorded roll');
}

console.log(failures ? `\n${failures} FAILURES` : '\nPASS');
process.exitCode = failures ? 1 : 0;
