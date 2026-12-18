// Unit checks for CUSTOM dice (shared/engine.js): a die whose faces are
// named objects with declared art — the face-list model already carried
// primitives and labels; this suite pins the custom half of the model:
// face-object validation, duplicated faces as weighting (a face printed
// twice is twice as likely — the roll picks a list position uniformly,
// so the list IS the weighting), the spawn normalisation of the current
// face, and the labels a roll reports back.
// Run: node test/customdice.test.js
import {
  createRuntime,
  validateSetup,
  appendAction,
  rollDiceInZone,
  isDiePiece,
  dieFaceLabel,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// A small custom-dice setup: one supply of "route dice" whose faces are
// named patterns with art, one of them printed twice (the weighting),
// plus one station die with three faces each printed twice.
const PATTERN = (label) => ({ label, image: `data:image/svg+xml,${label}` });
const setup = {
  id: 'custom-dice-fixture',
  name: 'Custom dice fixture',
  seats: [{ id: 'P1', label: 'Player 1' }],
  events: [
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'route-dice',
          kind: 'supply',
          label: 'Route dice',
          count: 3,
          piece: {
            label: 'Route die',
            kind: 'die',
            faces: [
              PATTERN('Straight Highway'),
              PATTERN('Curved Highway'),
              PATTERN('Straight Highway'), // printed twice — the weighting
              { label: 'T-Junction Railway', color: '#37474f' },
              'Blank',
              7,
            ],
          },
        },
      },
    },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'station-dice',
          kind: 'supply',
          label: 'Station dice',
          count: 1,
          piece: {
            label: 'Station die',
            kind: 'die',
            faces: [
              PATTERN('Overpass'), PATTERN('Overpass'),
              PATTERN('Straight Station'), PATTERN('Straight Station'),
              PATTERN('Curved Station'), PATTERN('Curved Station'),
            ],
          },
        },
      },
    },
    { type: 'component_added', payload: { component: { id: 'tray', kind: 'zone', label: 'Tray', tray: true } } },
    { type: 'piece_spawned', payload: { fromSupply: 'route-dice', to: { component: 'tray' } } },
    { type: 'piece_spawned', payload: { fromSupply: 'route-dice', to: { component: 'tray' } } },
    { type: 'piece_spawned', payload: { fromSupply: 'route-dice', to: { component: 'tray' } } },
    { type: 'piece_spawned', payload: { fromSupply: 'station-dice', to: { component: 'tray' } } },
  ],
};

assert(validateSetup(setup).length === 0, 'the custom-dice setup validates clean');

{
  const rt = createRuntime(setup, 't-custom-1', { gm: false, gmUsername: null, brief: null });
  const dice = Object.values(rt.state.pieces).filter(isDiePiece);
  assert(dice.length === 4, 'four custom dice stand in the tray');
  assert(dice.every((p) => p.face === 0), 'every die starts on its first declared face');
  const route = dice.find((p) => p.label === 'Route die');
  assert(
    route.faces.length === 6 && route.faces[0].label === 'Straight Highway' &&
      route.faces[2].label === 'Straight Highway' && route.faces[0].image.startsWith('data:image/svg+xml'),
    'the route die carries named faces with art, one face printed twice'
  );
  assert(
    dieFaceLabel(route.faces[3]) === 'T-Junction Railway' &&
      dieFaceLabel(route.faces[4]) === 'Blank' && dieFaceLabel(route.faces[5]) === '7',
    'face objects, string faces and number faces all label generically in one list'
  );
}

// --- Face-object validation -----------------------------------------------------
function badSetup(mutate) {
  const s = structuredClone(setup);
  const supply = s.events.find(
    (e) => e.payload.component && e.payload.component.id === 'route-dice'
  );
  mutate(supply.payload.component.piece);
  return validateSetup(s);
}
assert(
  badSetup((p) => { p.faces = [{ image: 'x.svg' }]; }).some((e) => e.includes('label')),
  'a face object with art but no name fails validation — a face must name itself'
);
assert(
  badSetup((p) => { p.faces = [{ label: 'A', image: 42 }]; }).some((e) => e.includes('image')),
  'a face whose art is not a string asset fails validation'
);
assert(
  badSetup((p) => { p.faces = [null, 'A']; }).some((e) => e.includes('null')),
  'a null face fails validation'
);
assert(
  badSetup((p) => { p.faces = [{ label: 'A', color: 7 }]; }).some((e) => e.includes('color')),
  'a face whose colour is not a string fails validation'
);
assert(
  badSetup((p) => { p.faces = [{ value: 'Zero' }]; }).length === 0,
  'a face object naming itself by value alone is fine'
);

// A directly-declared spawn prototype is judged at spawn time too.
{
  const rt = createRuntime(setup, 't-custom-2', { gm: false, gmUsername: null, brief: null });
  const bad = appendAction(rt, {
    type: 'piece_spawned', actor: 'Tyler',
    payload: {
      piece: { label: 'Bad die', kind: 'die', faces: [{ image: 'x.svg' }] },
      to: { component: 'tray' },
    },
    idempotencyKey: 'bad-spawn',
  });
  assert(!bad.ok && bad.error.includes('label'), 'a nameless face object is refused at spawn, not just at setup');
}

// --- Duplicated faces are the weighting -----------------------------------------
{
  const rt = createRuntime(setup, 't-custom-3', { gm: false, gmUsername: null, brief: null });
  const route = Object.values(rt.state.pieces).find((p) => p.label === 'Route die');
  const counts = new Map();
  for (let i = 0; i < 600; i++) {
    const r = rollDiceInZone(rt, {
      actor: 'Tyler', zone: 'tray', pieceIds: [route.id], idempotencyKey: `w-${i}`,
    });
    if (!r.ok) { assert(false, `subset roll ${i} refused: ${r.error}`); break; }
    counts.set(r.rolls[0].face, (counts.get(r.rolls[0].face) || 0) + 1);
  }
  const straight = (counts.get(0) || 0) + (counts.get(2) || 0);
  const blank = counts.get(4) || 0;
  assert(counts.size >= 5, `the roll lands across the face list (saw ${counts.size} distinct positions)`);
  assert(
    straight > blank * 1.4,
    `the twice-printed face lands roughly twice as often as a single face (Straight Highway ${straight} vs Blank ${blank} in 600 rolls)`
  );
  const any = rollDiceInZone(rt, { actor: 'Tyler', zone: 'tray', pieceIds: [route.id], idempotencyKey: 'w-label' });
  assert(
    any.rolls[0].label === dieFaceLabel(route.faces[any.rolls[0].face]),
    'a roll reports the landed face\'s declared name, never a number'
  );
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures} assertion(s) failed)`);
process.exit(failures === 0 ? 0 : 1);
