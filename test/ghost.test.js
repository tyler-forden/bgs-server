// Unit checks for the ghost-piece fold (web/ghost.js) — pure functions, no
// server needed. Run: node test/ghost.test.js
import { foldPendingPieces, computeGhosts, computeOwnGhosts } from '../web/ghost.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const prevState = {
  pieces: {
    p1: { id: 'p1', label: 'O', kind: 'nought', fromSupply: 'o-supply', location: { component: 'board', cell: 0 } },
  },
  components: {
    board: { id: 'board', kind: 'grid', rows: 3, cols: 3 },
    'x-supply': { id: 'x-supply', kind: 'supply', piece: { label: 'X', kind: 'cross' } },
  },
};
const pub = structuredClone(prevState.pieces);

// The Tyler case: several spawns in one pending turn, none public yet.
const spawnTurn = {
  actor: 'tyler', status: 'pending', open: false, prevState,
  actions: [1, 2, 3, 4].map((cell, i) => ({
    type: 'piece_spawned', actor: 'tyler',
    payload: { fromSupply: 'x-supply', pieceId: `p${10 + i}`, to: { component: 'board', cell } },
  })),
};
let view = computeGhosts(pub, [spawnTurn], 'tyler');
assert(view.ghosts.length === 4 && view.ghosts.every((g) => g.kind === 'spawned' && g.own),
  'four pending spawns become four own ghosts (the repeated-tap case)');
assert(view.ghosts.map((g) => g.piece.location.cell).join(',') === '1,2,3,4',
  'ghosts sit on the cells the spawns targeted');
assert(view.ghosts[0].piece.label === 'X', 'spawn ghost takes its label from the supply prototype');
assert(view.removed.length === 0, 'nothing marked removed');

// Draft (still open) turns ghost too.
view = computeGhosts(pub, [{ ...spawnTurn, open: true, actions: spawnTurn.actions.slice(0, 1) }], 'tyler');
assert(view.ghosts.length === 1, 'an open/draft pending turn ghosts as well');

// Move: ghost at the destination, AND the origin piece itself is
// marked taken-from-here (Tyler, 15 Dec 2026: the render must ghost
// the moved piece at its origin with the cross on it — not leave it
// solid and just add a new ghost at the destination).
const moveTurn = {
  actor: 'tyler', status: 'pending', open: true, prevState,
  actions: [{ type: 'piece_moved', actor: 'tyler', payload: { pieceId: 'p1', to: { component: 'board', cell: 8 } } }],
};
view = computeGhosts(pub, [moveTurn], 'tyler');
assert(view.ghosts.length === 1 && view.ghosts[0].kind === 'moved' && view.ghosts[0].piece.location.cell === 8,
  'a pending move ghosts at its destination');
assert(view.removed.length === 1 && view.removed[0].piece.id === 'p1' && view.removed[0].piece.location.cell === 0,
  'a pending move marks the origin piece itself as taken-from-here');

// Spawn then move within the same turn folds to the final cell.
const spawnMove = {
  actor: 'tyler', status: 'pending', open: true, prevState,
  actions: [
    { type: 'piece_spawned', actor: 'tyler', payload: { fromSupply: 'x-supply', pieceId: 'p9', to: { component: 'board', cell: 1 } } },
    { type: 'piece_moved', actor: 'tyler', payload: { pieceId: 'p9', to: { component: 'board', cell: 5 } } },
  ],
};
view = computeGhosts(pub, [spawnMove], 'tyler');
assert(view.ghosts.length === 1 && view.ghosts[0].piece.location.cell === 5,
  'spawn-then-move in one turn ghosts once, at the final cell');

// Removal: no ghost piece, one removed marker for the public piece.
const removeTurn = {
  actor: 'tyler', status: 'pending', open: true, prevState,
  actions: [{ type: 'piece_removed', actor: 'tyler', payload: { pieceId: 'p1' } }],
};
view = computeGhosts(pub, [removeTurn], 'tyler');
assert(view.ghosts.length === 0 && view.removed.length === 1 && view.removed[0].piece.id === 'p1',
  'a pending removal yields a removed marker at the public location');

// Spawn then remove in the same turn nets to nothing.
const spawnRemove = {
  actor: 'tyler', status: 'pending', open: true, prevState,
  actions: [
    { type: 'piece_spawned', actor: 'tyler', payload: { fromSupply: 'x-supply', pieceId: 'p9', to: { component: 'board', cell: 1 } } },
    { type: 'piece_removed', actor: 'tyler', payload: { pieceId: 'p9' } },
  ],
};
view = computeGhosts(pub, [spawnRemove], 'tyler');
assert(view.ghosts.length === 0 && view.removed.length === 0, 'spawn-then-remove nets to no ghost');

// Rejected turns never land — no ghosts. Non-piece actions are ignored.
view = computeGhosts(pub, [{ ...spawnTurn, status: 'rejected' }], 'tyler');
assert(view.ghosts.length === 0, 'a rejected turn produces no ghosts');
view = computeGhosts(pub, [{
  actor: 'tyler', status: 'pending', open: true, prevState,
  actions: [{ type: 'annotation', actor: 'tyler', payload: { text: 'note' } },
            { type: 'counter_changed', actor: 'tyler', payload: { counterId: 'c', delta: 1 } }],
}], 'tyler');
assert(view.ghosts.length === 0 && view.removed.length === 0, 'non-piece actions are ignored');

// GM viewing someone else's pending turn: ghosts flagged not-own.
view = computeGhosts(pub, [spawnTurn], 'Muse');
assert(view.ghosts.length === 4 && view.ghosts.every((g) => !g.own && g.actor === 'tyler'),
  "GM view: another player's ghosts are flagged own:false with the actor named");

// computeOwnGhosts scopes strictly to the viewer.
view = computeOwnGhosts(pub, [spawnTurn], 'someone-else');
assert(view.ghosts.length === 0, 'computeOwnGhosts gives a bystander nothing');
view = computeOwnGhosts(pub, [spawnTurn], '');
assert(view.ghosts.length === 0, 'computeOwnGhosts gives an anonymous viewer nothing');

// The fold does not mutate its inputs.
const before = JSON.stringify(prevState);
foldPendingPieces(prevState, spawnTurn.actions);
assert(JSON.stringify(prevState) === before, 'foldPendingPieces leaves prevState untouched');

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
