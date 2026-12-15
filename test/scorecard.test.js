// Unit checks for the generic scorecard component (shared/engine.js):
// the rows declaration and its validation, the scorecard_cell_set
// movement (free text in a seat's column, recorded like any other
// movement), the GM draft/approve flow it participates in, undo, and
// the rule that totals are never stored — a sum row is display-time
// computation over the cells, so the engine state holds cells only.
// Run: node test/scorecard.test.js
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

const cardSetup = (rows) => ({
  id: 'sc-fixture',
  name: 'Scorecard fixture',
  seats: [
    { id: 'P1', label: 'Player 1' },
    { id: 'P2', label: 'Player 2' },
  ],
  events: [
    {
      type: 'component_added',
      payload: { component: { id: 'card', kind: 'scorecard', label: 'Scores', rows } },
    },
  ],
});
const ROWS = [
  { id: 'ones', label: 'Ones' },
  { id: 'twos', label: 'Twos' },
  { id: 'total', label: 'Total', sum: true },
];
const set = (rt, actor, row, seat, text, key) =>
  appendAction(rt, {
    type: 'scorecard_cell_set',
    actor,
    payload: { scorecardId: 'card', row, seat, text },
    idempotencyKey: key,
  });

// --- The Yahtzee setup itself ---------------------------------------------------
assert(validateSetup(yahtzee).length === 0, 'the Yahtzee setup validates clean');
{
  const rt = createRuntime(yahtzee, 't-sc-yahtzee', { gm: false, gmUsername: null, brief: null });
  const card = rt.state.components.scorecard;
  assert(card && card.kind === 'scorecard', 'the Yahtzee table has the scorecard component');
  assert(card.rows.length === 15 && card.rows.filter((r) => r.sum === true).length === 1 &&
    card.rows[card.rows.length - 1].id === 'total',
    'the card declares the 14 fillable rows (13 categories + Upper Bonus) and one Total sum row, last');
  assert(card.rows.map((r) => r.id).join(',') ===
    'ones,twos,threes,fours,fives,sixes,upper-bonus,three-of-a-kind,four-of-a-kind,full-house,small-straight,large-straight,yahtzee,chance,total',
    'the rows are the Yahtzee categories in scorecard order');
  const hinted = card.rows.filter((r) => typeof r.hint === 'string' && r.hint);
  assert(hinted.length === 14 &&
    card.rows.find((r) => r.id === 'ones').hint === 'Add up all your 1s' &&
    card.rows.find((r) => r.id === 'full-house').hint === 'Three of one number and a pair of another — 25' &&
    card.rows.find((r) => r.id === 'chance').hint === 'Any dice — add them all up' &&
    !('hint' in card.rows.find((r) => r.id === 'total')),
    'every fillable Yahtzee row carries its hint into the table state; the Total sum row declares none');
  assert(Object.keys(card.cells).length === 0, 'a fresh card is blank — no cells, and no stored totals');
  assert(!rt.state.components['p1-score'] && !rt.state.components['p2-score'],
    'the per-player score counters are gone — the card replaced them');
  assert(typeof yahtzee.brief === 'string' && yahtzee.brief.includes('scorecard_cell_set'),
    'the GM brief has scoring happening on the scorecard, as part of the submitted turn');
}

// --- Setup validation -------------------------------------------------------------
assert(validateSetup(cardSetup(ROWS)).length === 0, 'a well-formed scorecard setup validates clean');
assert(validateSetup(cardSetup([])).some((e) => e.includes('rows')),
  'a scorecard with no rows fails setup validation');
assert(validateSetup(cardSetup(null)).some((e) => e.includes('rows')),
  'a scorecard with no "rows" at all fails setup validation');
assert(validateSetup(cardSetup([{ id: 'a', label: 'A' }, { id: 'a', label: 'Again' }]))
  .some((e) => e.includes('duplicate row id')),
  'duplicate row ids fail setup validation');
assert(validateSetup(cardSetup([{ id: 't', label: 'Total', sum: true }, { id: 'a', label: 'A' }]))
  .some((e) => e.includes('no fillable rows above')),
  'a sum row with nothing above it fails setup validation');
assert(validateSetup(cardSetup([{ id: 'a' }])).some((e) => e.includes('label')),
  'a row without a label fails setup validation');
assert(validateSetup(cardSetup([{ id: 'a', label: 'A', hint: 'Add them up' }])).length === 0,
  'a row with a string hint validates clean — the hint is optional');
assert(validateSetup(cardSetup([{ id: 'a', label: 'A', hint: 42 }])).some((e) => e.includes('hint')),
  'a non-string hint (a number) fails setup validation');
assert(validateSetup(cardSetup([{ id: 'a', label: 'A', hint: { text: 'x' } }])).some((e) => e.includes('hint')),
  'a non-string hint (an object) fails setup validation');
{
  const rt = createRuntime(cardSetup([{ id: 'a', label: 'A', hint: 'Add them up' }]),
    't-sc-hint', { gm: false, gmUsername: null, brief: null });
  assert(rt.state.components.card.rows[0].hint === 'Add them up',
    'a declared hint survives setup into the component state the renderer reads');
}

// --- The movement -------------------------------------------------------------------
{
  const rt = createRuntime(cardSetup(ROWS), 't-sc-moves', { gm: false, gmUsername: null, brief: null });
  const r1 = set(rt, 'Tyler', 'ones', 'P1', '3', 'sc-1');
  assert(r1.ok, 'a cell edit applies on an open table');
  const action = rt.entries.at(-1).actions.at(-1);
  assert(action.type === 'scorecard_cell_set' && action.payload.was === null &&
    rt.state.components.card.cells.ones.P1 === '3',
    'the edit is recorded as a scorecard_cell_set action and the cell holds the text');
  assert(action.text === 'Tyler set "Ones" for Player 1 on Scores to "3"',
    `the ledger wording is human-readable (got: "${action.text}")`);

  const r2 = set(rt, 'Tyler', 'ones', 'P1', '4', 'sc-2');
  const action2 = rt.entries.at(-1).actions.at(-1);
  assert(r2.ok && action2.payload.was === '3' && action2.text.includes('(was "3")'),
    'overwriting a cell records what it held before');

  const r3 = set(rt, 'Tyler', 'ones', 'P1', '', 'sc-3');
  assert(r3.ok && !('ones' in rt.state.components.card.cells) &&
    rt.entries.at(-1).actions.at(-1).text.includes('cleared "Ones"'),
    'clearing a cell (empty text) removes it and reads as a clear in the ledger');

  // Free text is free: a dash, a word — stored verbatim, never validated.
  const r4 = set(rt, 'Matt', 'twos', 'P2', '—', 'sc-4');
  assert(r4.ok && rt.state.components.card.cells.twos.P2 === '—',
    'non-numeric text is stored verbatim — the engine never validates a cell as a number');

  // Refusals.
  assert(!set(rt, 'Tyler', 'total', 'P1', '7', 'sc-5').ok,
    'a sum row cannot be filled — it is computed, not editable');
  assert(!set(rt, 'Tyler', 'nope', 'P1', '7', 'sc-6').ok, 'an unknown row is refused');
  assert(!set(rt, 'Tyler', 'ones', 'P9', '7', 'sc-7').ok, 'an unknown seat column is refused');
  assert(!appendAction(rt, {
    type: 'scorecard_cell_set', actor: 'Tyler',
    payload: { scorecardId: 'nope', row: 'ones', seat: 'P1', text: '7' },
    idempotencyKey: 'sc-8',
  }).ok, 'an unknown scorecard is refused');
  assert(!appendAction(rt, {
    type: 'scorecard_cell_set', actor: 'Tyler',
    payload: { scorecardId: 'card', row: 'ones', seat: 'P1', text: 7 },
    idempotencyKey: 'sc-9',
  }).ok, 'non-string cell text is refused');

  // A scorecard holds text, not pieces.
  const spawn = appendAction(rt, {
    type: 'piece_spawned', actor: 'Tyler',
    payload: { piece: { label: 'X' }, to: { component: 'card' } },
    idempotencyKey: 'sc-10',
  });
  assert(!spawn.ok, 'pieces cannot be placed in a scorecard');

  // The replay chain stays exact across cell edits.
  let chainOk = true;
  for (let i = 0; i < rt.entries.length; i++) {
    const out = replayEntry(rt.entries[i], stateAtEntry(rt, i));
    const want = stateAtEntry(rt, i + 1);
    if (canon(out) !== canon(want)) chainOk = false;
  }
  assert(chainOk, 'folding every entry over its prevState reproduces the chain exactly, cell edits included');
  const rebuilt = foldLog(cardSetup(ROWS), 't-sc-moves', rt.entries);
  assert(canon(rebuilt.state) === canon(rt.state),
    'foldLog replays a ledger containing cell edits to the identical state');
}

// --- The GM flow: a cell edit is part of the submitted turn --------------------------
{
  const gm = createRuntime(yahtzee, 't-sc-gm', { gm: true, gmUsername: 'Muse', brief: yahtzee.brief });
  appendAction(gm, { type: 'seat_claimed', actor: 'Tyler', payload: { seat: 'P1', username: 'Tyler' }, idempotencyKey: 'sc-seat-1' });
  appendAction(gm, { type: 'seat_claimed', actor: 'Matt', payload: { seat: 'P2', username: 'Matt' }, idempotencyKey: 'sc-seat-2' });
  appendAction(gm, { type: 'marker_set', actor: 'Muse', payload: { key: 'current_turn', value: 'Tyler' }, idempotencyKey: 'sc-marker' });

  const sub = submitTurnBatch(gm, {
    actor: 'Tyler',
    actions: [
      { type: 'scorecard_cell_set', payload: { scorecardId: 'scorecard', row: 'chance', seat: 'P1', text: '21' } },
    ],
    idempotencyKey: 'sc-turn',
  });
  assert(sub.ok, 'a turn whose only action fills a scorecard cell submits');
  assert(!('chance' in gm.state.components.scorecard.cells),
    'the cell is NOT public while the turn waits — the public card is unchanged');
  const pending = gm.pending.find((p) => p.id === sub.pendingId);
  assert(pending && pending.actions[0].type === 'scorecard_cell_set' &&
    pending.actions[0].text.includes('"Chance"') && pending.actions[0].text.includes('"21"'),
    'the pending turn carries the cell edit with its readable text for the GM to check');

  const ap = approveTurn(gm, { actor: 'Muse', pendingId: sub.pendingId, idempotencyKey: 'sc-approve' });
  assert(ap.ok && gm.state.components.scorecard.cells.chance.P1 === '21',
    'on approval the cell becomes public');
  const approved = gm.entries.at(-1);
  assert(approved.approvedFrom === sub.pendingId &&
    approved.actions.some((a) => a.type === 'scorecard_cell_set'),
    'the approved entry in the public ledger records the cell edit');

  // Undo: the GM reverts the approved turn and the cell goes back to blank.
  const u = undoLastEntry(gm, { actor: 'Muse' });
  assert(u.ok && !('chance' in gm.state.components.scorecard.cells),
    'undoing the turn reverts the cell edit like any other movement');
}

console.log(failures ? `\n${failures} FAILURES` : '\nPASS');
process.exitCode = failures ? 1 : 0;
