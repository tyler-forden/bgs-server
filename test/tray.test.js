// Unit checks for the DICE TRAY declarations (shared/engine.js): a
// zone may declare `tray: true` (it is the canvas dice tray) and
// `rollBy` to tighten who may roll its dice ("any" default, "gm",
// "seated") — capability data the roll operations enforce and the
// client mirrors for its controls. Also pins the SUBSET roll: the
// public roll operation naming specific dice (the tray toolbar's
// per-die reroll) rolls exactly those, judged against current state.
// Run: node test/tray.test.js
import {
  createRuntime,
  validateSetup,
  appendAction,
  rollDiceInZone,
  sealRoll,
  isDiePiece,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

function makeSetup(trayDecls) {
  return {
    id: 'tray-fixture',
    name: 'Tray fixture',
    seats: [
      { id: 'P1', label: 'Player 1' },
      { id: 'P2', label: 'Player 2' },
    ],
    events: [
      {
        type: 'component_added',
        payload: {
          component: {
            id: 'dice', kind: 'supply', label: 'Dice', count: 3,
            piece: { label: 'D6', kind: 'die', faces: [1, 2, 3, 4, 5, 6] },
          },
        },
      },
      { type: 'component_added', payload: { component: { id: 'tray', kind: 'zone', label: 'Dice tray', ...trayDecls } } },
      { type: 'component_added', payload: { component: { id: 'elsewhere', kind: 'zone', label: 'Elsewhere' } } },
      { type: 'piece_spawned', payload: { fromSupply: 'dice', to: { component: 'tray' } } },
      { type: 'piece_spawned', payload: { fromSupply: 'dice', to: { component: 'tray' } } },
      { type: 'piece_spawned', payload: { fromSupply: 'dice', to: { component: 'tray' } } },
    ],
  };
}
const diceIn = (rt, zone) =>
  Object.values(rt.state.pieces).filter(
    (p) => p.location && p.location.component === zone && isDiePiece(p)
  );

// --- Declaration validation ---------------------------------------------------------
assert(validateSetup(makeSetup({ tray: true })).length === 0, 'a tray zone validates clean');
assert(validateSetup(makeSetup({ tray: 'yes' })).some((e) => e.includes('tray')),
  'a non-boolean tray declaration fails validation');
assert(validateSetup(makeSetup({ rollBy: 'friends' })).some((e) => e.includes('rollBy')),
  'an unknown rollBy value fails validation');
{
  const s = makeSetup({});
  s.events[1].payload.component = { id: 'tray', kind: 'counter', label: 'Not a zone', tray: true };
  assert(validateSetup(s).some((e) => e.includes('only a zone can be a dice tray')),
    'tray on a non-zone fails validation');
}
assert(validateSetup(makeSetup({ bare: true })).length === 0, 'a bare zone validates clean');
assert(validateSetup(makeSetup({ bare: 'yes' })).some((e) => e.includes('bare')),
  'a non-boolean bare declaration fails validation');
{
  const s = makeSetup({});
  s.events[1].payload.component = { id: 'tray', kind: 'counter', label: 'Not a zone', bare: true };
  assert(validateSetup(s).some((e) => e.includes('only a zone can render bare')),
    'bare on a non-zone fails validation');
}

// --- Frame background art (board backgrounds) ------------------------------------------
// A frame may declare `background: { image, x, y, w, h }` — printed
// board art inside the frame, the rect in board units relative to
// the frame, with the frame's zones mapped onto it.
function makeBgSetup(bgDecl, kind = 'frame') {
  const s = makeSetup({});
  s.events.push({
    type: 'component_added',
    payload: {
      component: {
        id: 'board-frame', kind, label: 'Board frame',
        at: { x: 0, y: 0, w: 8, h: 10 },
        ...(bgDecl !== undefined ? { background: bgDecl } : {}),
      },
    },
  });
  return s;
}
const GOOD_BG = { image: 'data:image/svg+xml;utf8,art', x: 0.5, y: 1.5, w: 7, h: 7 };
assert(validateSetup(makeBgSetup(GOOD_BG)).length === 0,
  'a frame with a well-formed background validates clean');
assert(validateSetup(makeBgSetup(undefined)).length === 0,
  'a frame with no background validates clean (the declaration is opt-in)');
assert(validateSetup(makeBgSetup(GOOD_BG, 'zone')).some((e) => e.includes('only a frame can carry background')),
  'background on a non-frame fails validation');
assert(validateSetup(makeBgSetup('art.png')).some((e) => e.includes('background')),
  'a non-object background declaration fails validation');
assert(validateSetup(makeBgSetup({ ...GOOD_BG, image: '' })).some((e) => e.includes('background image')),
  'a background with an empty image fails validation');
assert(validateSetup(makeBgSetup({ ...GOOD_BG, w: 0 })).some((e) => e.includes('background rect')),
  'a background rect with no width fails validation');
assert(validateSetup(makeBgSetup({ ...GOOD_BG, x: 2 })).some((e) => e.includes('spills outside')),
  'a background rect spilling past the frame fails validation');

// --- Subset rolls (the per-die reroll) -----------------------------------------------
{
  const rt = createRuntime(makeSetup({ tray: true }), 't-tray-subset', { gm: false, gmUsername: null, brief: null });
  const [a, b, c] = diceIn(rt, 'tray');
  const before = new Map(diceIn(rt, 'tray').map((p) => [p.id, p.face]));
  const r = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', pieceIds: [b.id], idempotencyKey: 'sub-1' });
  assert(r.ok && r.rolls.length === 1 && r.rolls[0].pieceId === b.id,
    'a subset roll rolls exactly the named die');
  const entry = rt.entries[rt.entries.length - 1];
  assert(entry.actions[0].type === 'dice_rolled' && entry.actions[0].payload.rolls.length === 1,
    'the recorded roll names only the rerolled die — the others are untouched facts');
  const after = new Map(diceIn(rt, 'tray').map((p) => [p.id, p.face]));
  assert(after.get(a.id) === before.get(a.id) && after.get(c.id) === before.get(c.id),
    'the un-named dice keep their faces');
  assert(after.get(b.id) === r.rolls[0].face, 'the named die shows the recorded face');

  const dup = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', pieceIds: [a.id, a.id], idempotencyKey: 'sub-2' });
  assert(!dup.ok, 'naming one die twice in a subset roll is refused');
  const empty = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', pieceIds: [], idempotencyKey: 'sub-3' });
  assert(!empty.ok, 'an empty subset is refused');
  const ghost = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', pieceIds: ['nope'], idempotencyKey: 'sub-4' });
  assert(!ghost.ok, 'an unknown die id is refused');
  appendAction(rt, {
    type: 'piece_moved', actor: 'Tyler',
    payload: { pieceId: a.id, to: { component: 'elsewhere' } },
    idempotencyKey: 'sub-move',
  });
  const stray = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', pieceIds: [a.id], idempotencyKey: 'sub-5' });
  assert(!stray.ok && stray.error.includes('not in'),
    'a die standing outside the zone cannot be subset-rolled in it');
  const all = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', idempotencyKey: 'sub-6' });
  assert(all.ok && all.rolls.length === 2, 'with no subset named, the roll still takes every die in the zone');
}

// --- rollBy: "seated" ------------------------------------------------------------------
{
  const rt = createRuntime(makeSetup({ tray: true, rollBy: 'seated' }), 't-tray-seated', { gm: false, gmUsername: null, brief: null });
  const anon = rollDiceInZone(rt, { actor: 'Stranger', zone: 'tray', idempotencyKey: 'sb-1' });
  assert(!anon.ok && anon.error.includes('seated'), 'rollBy "seated" refuses a roll from someone holding no seat');
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'sb-seat' });
  const seated = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', idempotencyKey: 'sb-2' });
  assert(seated.ok, 'a seated player rolls freely');
}

// --- rollBy: "gm" on a GM table ---------------------------------------------------------
{
  const rt = createRuntime(makeSetup({ tray: true, rollBy: 'gm' }), 't-tray-gm', { gm: true, gmUsername: 'Muse', brief: 'fixture' });
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'gm-seat-1' });
  appendAction(rt, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: 'gm-seat-2' });
  const ids = diceIn(rt, 'tray').map((d) => d.id);
  const sealed = sealRoll(rt, { actor: 'Tyler', zone: 'tray', pieceIds: ids, idempotencyKey: 'gm-seal' });
  assert(!sealed.ok && sealed.error.includes('GM'),
    'rollBy "gm" refuses a player\'s sealed roll too — the tightening covers both roll operations');
  const gmRoll = rollDiceInZone(rt, { actor: 'Muse', zone: 'tray', idempotencyKey: 'gm-roll' });
  assert(gmRoll.ok && gmRoll.rolls.length === 3, 'the GM rolls the tray — the Railroad Ink round start');
}

// --- No declarations: the sandbox default is unchanged -----------------------------------
{
  const rt = createRuntime(makeSetup({}), 't-tray-open', { gm: false, gmUsername: null, brief: null });
  const r = rollDiceInZone(rt, { actor: 'Anyone', zone: 'tray', idempotencyKey: 'open-1' });
  assert(r.ok && r.rolls.length === 3, 'a zone with no rollBy declaration rolls for anyone, as zones always have');
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures} assertion(s) failed)`);
process.exit(failures === 0 ? 0 : 1);
