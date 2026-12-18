// Board Game Sandbox — supply membership: a supply holds ONLY its own
// declared piece kind (engine fold checks).
//
// Tyler's live Splendor report, 17 Dec 2026: "I picked up a onyx from
// supply and put it in my emerald supply. An emerald supply should not
// accept onyx token." Until this fix the fold accepted ANY item into
// ANY supply on both paths that put an item into a supply's stock:
//   - piece_spawned with a supply destination (pool to pool), and
//   - piece_removed carrying `toSupply` (a piece dropped onto a pool).
// The rule is declared, never inferred, like every engine capability:
// a plain supply declares ONE prototype (`piece`); a stack supply
// declares its whole stack (`pieces`). An item enters only if it IS
// one of the supply's own — by prototype value, or, for a stack, by
// origin (it was dealt from that stack). Play state a piece picked up
// (its current die face, its orientation) is not identity and never
// takes part. The client consults the same predicate to refuse the
// drop gesture itself (test/clientsupplydrop.test.js); what is pinned
// HERE is the fold backstop, exercised through the real runtime fold.
//
// Run:  node test/supplymembership.test.js

import { createRuntime, appendAction, supplyAccepts, prototypesMatch } from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const GEM = (label, color) => ({ kind: 'gem', label, color });
const setup = {
  id: 'supply-membership', name: 'Supply Membership',
  seats: [{ id: 'P1', label: 'Player 1' }, { id: 'P2', label: 'Player 2' }],
  events: [
    { type: 'component_added', payload: { component: { id: 'board', kind: 'grid', label: 'Board', rows: 3, cols: 3 } } },
    { type: 'component_added', payload: { component: { id: 'bank-emerald', kind: 'supply', label: 'Emerald bank', piece: GEM('Emerald', '#1a9e54'), count: 4 } } },
    { type: 'component_added', payload: { component: { id: 'bank-onyx', kind: 'supply', label: 'Onyx bank', piece: GEM('Onyx', '#2b2b30'), count: 4 } } },
    { type: 'component_added', payload: { component: { id: 'pool-emerald', kind: 'supply', label: 'Emerald pool', piece: GEM('Emerald', '#1a9e54'), count: 0 } } },
    { type: 'component_added', payload: { component: { id: 'pool-onyx', kind: 'supply', label: 'Onyx pool', piece: GEM('Onyx', '#2b2b30'), count: 0 } } },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'deck', kind: 'supply', label: 'Deck', shuffle: true,
          piece: { kind: 'card-back', label: 'Card' },
          pieces: [
            { kind: 'card', label: 'Alpha', tier: 1 },
            { kind: 'card', label: 'Beta', tier: 1 },
            { kind: 'card', label: 'Alpha', tier: 1 },
          ],
        },
      },
    },
    {
      type: 'component_added',
      payload: {
        component: {
          id: 'dice-cup', kind: 'supply', label: 'Dice cup',
          piece: { kind: 'die', label: 'D6', faces: ['1', '2', '3', '4', '5', '6'].map((v) => ({ label: v })) },
          count: 2,
        },
      },
    },
    { type: 'component_added', payload: { component: { id: 'hand', kind: 'zone', label: 'Hand' } } },
  ],
};

const rt = createRuntime(setup, 't-supply-membership');
const send = (type, payload) => appendAction(rt, { type, actor: 'Tester', payload });
const remaining = (id) => rt.state.components[id].remaining;

// --- The predicate itself ------------------------------------------------------
assert(supplyAccepts({ id: 's', kind: 'supply', piece: GEM('Emerald', '#1a9e54') }, GEM('Emerald', '#1a9e54')),
  'predicate: a plain supply accepts its own declared prototype');
assert(!supplyAccepts({ id: 's', kind: 'supply', piece: GEM('Emerald', '#1a9e54') }, GEM('Onyx', '#2b2b30')),
  'predicate: same kind word, different label — refused (an Onyx is not an Emerald)');
assert(!prototypesMatch(GEM('Emerald', '#1a9e54'), { ...GEM('Emerald', '#1a9e54'), bonus: 'extra' }),
  'predicate: an extra declared-style field breaks the match — the prototype is the whole identity');
assert(prototypesMatch(
  { kind: 'die', label: 'D6', faces: [{ label: '1' }], face: 0 },
  { kind: 'die', label: 'D6', faces: [{ label: '1' }], face: 4, id: 'p9', fromSupply: 'x', location: { component: 'board', cell: 0 } }),
  'predicate: a live piece matches its prototype — id/origin/location/current face are not identity');

// --- Pool to pool (piece_spawned into a supply) --------------------------------
let r = send('piece_spawned', { fromSupply: 'bank-emerald', to: { component: 'pool-emerald' } });
assert(r.ok && remaining('pool-emerald') === 1 && remaining('bank-emerald') === 3,
  'fold: taking an Emerald from the bank into the Emerald pool succeeds');
r = send('piece_spawned', { fromSupply: 'bank-onyx', to: { component: 'pool-emerald' } });
assert(!r.ok && /cannot go into supply "pool-emerald"/.test(r.error || ''),
  'fold: an Onyx drawn from its bank CANNOT be spawned into the Emerald pool');
assert(remaining('pool-emerald') === 1 && remaining('bank-onyx') === 4,
  'fold: the refused spawn moved no stock on either side');
r = send('piece_spawned', { fromSupply: 'pool-emerald', to: { component: 'bank-emerald' } });
assert(r.ok && remaining('pool-emerald') === 0 && remaining('bank-emerald') === 4,
  'fold: paying an Emerald back to its bank (pool to pool) succeeds');
r = send('piece_spawned', { fromSupply: 'bank-onyx', to: { component: 'bank-onyx' } });
assert(r.ok && remaining('bank-onyx') === 4,
  'fold: spawning a supply into itself is still the recorded no-op');
r = send('piece_spawned', { piece: GEM('Onyx', '#2b2b30'), to: { component: 'pool-onyx' } });
assert(r.ok && remaining('pool-onyx') === 1,
  'fold: an explicitly declared prototype that matches may be spawned into the pool (GM bookkeeping shape)');
r = send('piece_spawned', { piece: GEM('Emerald', '#1a9e54'), to: { component: 'pool-onyx' } });
assert(!r.ok && remaining('pool-onyx') === 1,
  'fold: an explicitly declared foreign prototype is refused the same way');

// --- A loose piece dropped onto a pool (piece_removed with toSupply) ------------
r = send('piece_spawned', { fromSupply: 'bank-onyx', to: { component: 'hand' } });
assert(r.ok, 'fold: a loose Onyx token can be spawned onto the table');
const onyxPiece = Object.values(rt.state.pieces).find((p) => p.label === 'Onyx');
r = send('piece_removed', { pieceId: onyxPiece.id, toSupply: 'pool-emerald' });
assert(!r.ok && /cannot go into supply "pool-emerald"/.test(r.error || ''),
  'fold: the loose Onyx CANNOT be removed into the Emerald pool');
assert(rt.state.pieces[onyxPiece.id] && remaining('pool-emerald') === 0,
  'fold: the refused removal leaves the piece on the table and the pool untouched');
r = send('piece_removed', { pieceId: onyxPiece.id, toSupply: 'pool-onyx' });
assert(r.ok && !rt.state.pieces[onyxPiece.id] && remaining('pool-onyx') === 2,
  'fold: the same piece removed into its OWN colour pool succeeds (the precedents 3/12/13 correction shape)');
r = send('piece_spawned', { fromSupply: 'bank-emerald', to: { component: 'hand' } });
const emeraldPiece = Object.values(rt.state.pieces).find((p) => p.label === 'Emerald');
r = send('piece_removed', { pieceId: emeraldPiece.id });
assert(r.ok && remaining('bank-emerald') === 4,
  'fold: a plain removal still returns the piece to its origin supply, unchecked by the new rule');

// --- Stack supplies (the deck) ---------------------------------------------------
r = send('piece_spawned', { fromSupply: 'deck', to: { component: 'hand' } });
assert(r.ok, 'fold: dealing from the deck succeeds');
const dealt = Object.values(rt.state.pieces).find((p) => p.kind === 'card');
r = send('piece_removed', { pieceId: dealt.id, toSupply: 'deck' });
assert(r.ok && remaining('deck') === 3,
  'fold: a dealt card removed naming its own deck is the plain return');
r = send('piece_spawned', { fromSupply: 'deck', to: { component: 'deck' } });
assert(r.ok && remaining('deck') === 3,
  'fold: spawning the deck into itself is still the recorded no-op');
r = send('piece_spawned', { fromSupply: 'bank-emerald', to: { component: 'deck' } });
assert(!r.ok && remaining('deck') === 3 && remaining('bank-emerald') === 4,
  'fold: a gem token cannot be spawned into the deck stack');
r = send('piece_spawned', { fromSupply: 'bank-onyx', to: { component: 'hand' } });
const onyx2 = Object.values(rt.state.pieces).find((p) => p.label === 'Onyx');
r = send('piece_removed', { pieceId: onyx2.id, toSupply: 'deck' });
assert(!r.ok && rt.state.pieces[onyx2.id] && remaining('deck') === 3,
  'fold: a gem token cannot be removed into the deck stack either');

// --- Dice: current face is play state, not identity ------------------------------
r = send('piece_spawned', { piece: { kind: 'die', label: 'D6', faces: ['1', '2', '3', '4', '5', '6'].map((v) => ({ label: v })) }, to: { component: 'board', cell: 0 } });
assert(r.ok, 'fold: a free die can be spawned onto the board');
const freeDie = Object.values(rt.state.pieces).find((p) => p.kind === 'die');
r = send('piece_removed', { pieceId: freeDie.id, toSupply: 'dice-cup' });
assert(r.ok && remaining('dice-cup') === 3,
  'fold: the free die is absorbed by the dice cup — it IS the cup’s declared piece, face and all');

console.log(failures === 0 ? '\nPASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
