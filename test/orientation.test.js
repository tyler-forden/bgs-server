// Unit checks for piece ORIENTATION (shared/engine.js): the piece
// toolbar's engine half — `rotate` / `flip` capability declarations on
// a prototype, the spawn normalisation that puts `facing` / `flipped`
// into state, the piece_oriented movement (capability-gated, folded
// like any other movement, so drafts, approval and undo carry it), and
// the GM's state read exposing the orientation.
// Run: node test/orientation.test.js
import {
  createRuntime,
  validateSetup,
  appendAction,
  submitTurnBatch,
  approveTurn,
  undoLastEntry,
  summarize,
} from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const setup = {
  id: 'orientation-fixture',
  name: 'Orientation fixture',
  seats: [
    { id: 'P1', label: 'Player 1' },
    { id: 'P2', label: 'Player 2' },
  ],
  events: [
    { type: 'component_added', payload: { component: { id: 'grid', kind: 'grid', label: 'Grid', rows: 2, cols: 2 } } },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'tiles', kind: 'supply', label: 'Tiles', count: 2,
          piece: {
            label: 'Route tile', kind: 'tile', image: 'tile.svg',
            rotate: true, flip: true, flipImage: 'tile-flipped.svg',
          },
        },
      },
    },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'spinners', kind: 'supply', label: 'Spinners', count: 1,
          piece: { label: 'Spinner', kind: 'tile', rotate: true },
        },
      },
    },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'tokens', kind: 'supply', label: 'Tokens', count: 1,
          piece: { label: 'Plain token', kind: 'token' },
        },
      },
    },
    { type: 'piece_spawned', payload: { fromSupply: 'tiles', to: { component: 'grid', cell: 0 } } },
    { type: 'piece_spawned', payload: { fromSupply: 'spinners', to: { component: 'grid', cell: 1 } } },
    { type: 'piece_spawned', payload: { fromSupply: 'tokens', to: { component: 'grid', cell: 2 } } },
  ],
};

assert(validateSetup(setup).length === 0, 'the orientation setup validates clean');

function openTable(id) {
  return createRuntime(setup, id, { gm: false, gmUsername: null, brief: null });
}
const pieceByLabel = (rt, label) => Object.values(rt.state.pieces).find((p) => p.label === label);
const orient = (rt, actor, pieceId, facing, flipped, key) =>
  appendAction(rt, {
    type: 'piece_oriented', actor,
    payload: { pieceId, facing, flipped },
    idempotencyKey: key,
  });

// --- Spawn normalisation ----------------------------------------------------------
{
  const rt = openTable('t-orient-spawn');
  const tile = pieceByLabel(rt, 'Route tile');
  assert(tile.facing === 0 && tile.flipped === false,
    'a tile declaring rotate+flip spawns upright and unflipped — orientation is in state from the start');
  assert(tile.rotate === true && tile.flip === true && tile.flipImage === 'tile-flipped.svg',
    'the capability declarations and the flipped side\'s asset ride on the piece');
  const spinner = pieceByLabel(rt, 'Spinner');
  assert(spinner.facing === 0 && spinner.flipped === false && spinner.flip !== true,
    'a rotate-only piece carries orientation too, without a flip capability');
  const token = pieceByLabel(rt, 'Plain token');
  assert(!('facing' in token) && !('flipped' in token),
    'a piece declaring neither capability carries NO orientation fields — its state is untouched');
}

// --- Declaration validation ---------------------------------------------------------
function badSetup(mutate) {
  const s = structuredClone(setup);
  const supply = s.events.find(
    (e) => e.payload.component && e.payload.component.id === 'tiles'
  );
  mutate(supply.payload.component.piece);
  return validateSetup(s);
}
assert(badSetup((p) => { p.rotate = 'yes'; }).some((e) => e.includes('rotate')),
  'a non-boolean rotate declaration fails validation');
assert(badSetup((p) => { p.flipImage = 9; }).some((e) => e.includes('flipImage')),
  'a non-string flipImage fails validation');
assert(badSetup((p) => { p.facing = 4; }).some((e) => e.includes('facing')),
  'a starting facing outside 0–3 fails validation');
assert(badSetup((p) => { p.facing = 2; p.flipped = true; }).length === 0,
  'a prototype may seed a starting orientation');
assert(badSetup((p) => { p.shape = 'round'; }).some((e) => e.includes('shape')),
  'an unknown shape declaration fails validation');
assert(badSetup((p) => { p.shape = 'square'; }).length === 0,
  'a prototype may declare the square (tile) shape');

// --- The movement -------------------------------------------------------------------
{
  const rt = openTable('t-orient-move');
  const tileId = pieceByLabel(rt, 'Route tile').id;
  const tileNow = () => pieceByLabel(rt, 'Route tile');
  const right = orient(rt, 'Tyler', tileId, 1, false, 'o-right');
  assert(right.ok && tileNow().facing === 1 && tileNow().flipped === false,
    'rotate right lands: facing 1 in state');
  const entry = rt.entries[rt.entries.length - 1];
  const action = entry.actions[entry.actions.length - 1];
  assert(action.type === 'piece_oriented' && /rotated right/.test(action.text),
    `the ledger text names the gesture (got: "${action.text}")`);
  const left = orient(rt, 'Tyler', tileId, 0, false, 'o-left');
  assert(left.ok && /rotated left/.test(rt.entries.at(-1).actions.at(-1).text),
    'rotating back reads as a left turn');
  const flip = orient(rt, 'Tyler', tileId, 0, true, 'o-flip');
  assert(flip.ok && tileNow().flipped === true && /flipped/.test(rt.entries.at(-1).actions.at(-1).text),
    'a flip lands and reads as a flip');
  const noop = orient(rt, 'Tyler', tileId, 0, true, 'o-noop');
  assert(!noop.ok, 're-applying the current orientation is refused — nothing to change');

  // Capability gates.
  const spinnerId = pieceByLabel(rt, 'Spinner').id;
  const badFlip = orient(rt, 'Tyler', spinnerId, 0, true, 'o-badflip');
  assert(!badFlip.ok && badFlip.error.includes('flip'),
    'a rotate-only piece refuses a flip — the capability is the gate');
  const spin = orient(rt, 'Tyler', spinnerId, 2, false, 'o-spin');
  assert(spin.ok && pieceByLabel(rt, 'Spinner').facing === 2, 'the same piece rotates freely');
  const tokenId = pieceByLabel(rt, 'Plain token').id;
  const badToken = orient(rt, 'Tyler', tokenId, 1, false, 'o-badtoken');
  assert(!badToken.ok && badToken.error.includes('no orientation actions'),
    'a piece with no declarations refuses orientation outright');
  const badFacing = orient(rt, 'Tyler', tileId, 7, false, 'o-badfacing');
  assert(!badFacing.ok, 'a facing outside 0–3 is refused');

  // Undo restores the orientation with the entry (prevState fold).
  const before = tileNow().facing;
  orient(rt, 'Tyler', tileId, (before + 1) % 4, true, 'o-undo-me');
  assert(tileNow().facing !== before || tileNow().flipped !== true, 'the orientation moved');
  const undone = undoLastEntry(rt, { actor: 'Tyler' });
  assert(undone.ok && pieceByLabel(rt, 'Route tile').facing === before,
    'undoing the entry restores the earlier orientation exactly');
}

// --- GM tables: orientation rides the draft → submit → approve path ------------------
{
  const rt = createRuntime(setup, 't-orient-gm', { gm: true, gmUsername: 'Muse', brief: 'fixture' });
  appendAction(rt, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'g-seat-1' });
  appendAction(rt, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: 'g-seat-2' });
  appendAction(rt, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' }, idempotencyKey: 'g-marker' });
  const tile = pieceByLabel(rt, 'Route tile');
  const sub = submitTurnBatch(rt, {
    actor: 'Tyler',
    actions: [{ type: 'piece_oriented', payload: { pieceId: tile.id, facing: 3, flipped: true } }],
    idempotencyKey: 'g-submit',
  });
  assert(sub.ok, 'a player may submit an orientation change as part of their turn');
  assert(pieceByLabel(rt, 'Route tile').facing === 0,
    'the public state does not move while the turn awaits approval');
  const pending = rt.pending.find((p) => p.actor === 'Tyler');
  const app = approveTurn(rt, { actor: 'Muse', pendingId: pending.id, idempotencyKey: 'g-approve' });
  const after = pieceByLabel(rt, 'Route tile');
  assert(app.ok && after.facing === 3 && after.flipped === true,
    'approval lands the orientation — the GM rules on the pattern the tile actually shows');
  const gmRead = summarize(rt, 'Muse');
  const seen = Object.values(gmRead.pieces).find((p) => p.label === 'Route tile');
  assert(seen.facing === 3 && seen.flipped === true,
    'the GM state read exposes facing + flipped on the piece');
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures} assertion(s) failed)`);
process.exit(failures === 0 ? 0 : 1);
