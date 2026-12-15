// Unit checks for the creation-time stack shuffle (shared/engine.js
// shuffledSetupEvents, applied by createRuntime) — no server needed.
// Run: node test/shuffle.test.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntime } from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const loadSplendor = () =>
  JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', 'splendor.json'), 'utf8'));

// Canonical card identity: the prototype fields a dealt piece carries.
function canon(x) {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  if (x && typeof x === 'object') {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${canon(x[k])}`).join(',')}}`;
  }
  return JSON.stringify(x);
}
const cardOf = (p) => canon({
  kind: p.kind, label: p.label, bonus: p.bonus, points: p.points, cost: p.cost, tier: p.tier,
});

const fileSetup = loadSplendor();
const fileDeck = (tier) =>
  fileSetup.events.find(
    (e) => e.type === 'component_added' && e.payload.component.id === `deck-${tier}`
  ).payload.component.pieces;

// A table's full ordering for one tier: the four slot cards in slot
// order followed by the remaining stack in stored order.
function tierOrder(runtime, tier) {
  const pieces = Object.values(runtime.state.pieces);
  const slots = [1, 2, 3, 4].map((n) =>
    pieces.find((p) => p.location.component === `tier-${tier}-slot-${n}`));
  const stack = runtime.state.components[`deck-${tier}`].pieces;
  return [...slots.map(cardOf), ...stack.map(cardOf)];
}
const tierMultiset = (runtime, tier) => tierOrder(runtime, tier).slice().sort();

for (const tier of [1, 2, 3]) {
  const want = fileDeck(tier).map(cardOf);
  assert(new Set(want).size === want.length,
    `the setup file's tier ${tier} deck holds ${want.length} distinct cards`);
}

// --- two creations from the same setup deal differently -------------------
const setupA = loadSplendor();
const rt1 = createRuntime(setupA, 'shuffle-1', null);
const rt2 = createRuntime(setupA, 'shuffle-2', null);
for (const tier of [1, 2, 3]) {
  assert(tierOrder(rt1, tier).join() !== tierOrder(rt2, tier).join(),
    `tier ${tier}: two tables created from the setup differ in slot cards + deck order`);
  const want = fileDeck(tier).map(cardOf).sort();
  assert(canon(tierMultiset(rt1, tier)) === canon(want) &&
    canon(tierMultiset(rt2, tier)) === canon(want),
    `tier ${tier}: each table still holds the full deck exactly once (slots + stack)`);
}

// --- the ledger's setup entry records the shuffled stack -------------------
// Spawns pop the END of the stack in script order (slot 1, 2, 3, 4), so
// the entry's recorded stack, less its last four, is the state's stack,
// and its last four reversed are the slot cards.
{
  const entry = rt1.entries[0];
  for (const tier of [1, 2, 3]) {
    const rec = entry.actions.find(
      (a) => a.type === 'component_added' && a.payload.component.id === `deck-${tier}`
    ).payload.component.pieces;
    const stateStack = rt1.state.components[`deck-${tier}`].pieces;
    assert(canon(rec.slice(0, -4)) === canon(stateStack),
      `tier ${tier}: the setup entry's stack minus the deal is the stored deck, in order`);
    const dealt = rec.slice(-4).reverse().map(cardOf);
    const pieces = Object.values(rt1.state.pieces);
    const slots = [1, 2, 3, 4].map((n) =>
      cardOf(pieces.find((p) => p.location.component === `tier-${tier}-slot-${n}`)));
    assert(canon(dealt) === canon(slots),
      `tier ${tier}: the setup entry's top four are exactly the dealt slot cards`);
  }
}

// --- the shared setup object is never mutated -------------------------------
{
  const fresh = loadSplendor();
  for (const tier of [1, 2, 3]) {
    assert(canon(setupA.events.find(
      (e) => e.type === 'component_added' && e.payload.component.id === `deck-${tier}`
    ).payload.component.pieces) === canon(fileDeck(tier)),
      `tier ${tier}: creating tables leaves the setup file's baked order untouched`);
    assert(canon(fresh.events.find(
      (e) => e.type === 'component_added' && e.payload.component.id === `deck-${tier}`
    ).payload.component.pieces) === canon(fileDeck(tier)), `tier ${tier}: (fresh load agrees)`);
  }
}

// --- no declaration, no shuffle ----------------------------------------------
{
  const plain = loadSplendor();
  for (const e of plain.events) {
    const c = e.payload && e.payload.component;
    if (c) delete c.shuffle;
  }
  const a = createRuntime(plain, 'plain-1', null);
  const b = createRuntime(plain, 'plain-2', null);
  for (const tier of [1, 2, 3]) {
    assert(tierOrder(a, tier).join() === tierOrder(b, tier).join(),
      `tier ${tier}: without the declaration, creation stays deterministic`);
    const stack = fileDeck(tier);
    const pieces = Object.values(a.state.pieces);
    const slots = [1, 2, 3, 4].map((n) =>
      cardOf(pieces.find((p) => p.location.component === `tier-${tier}-slot-${n}`)));
    assert(canon(slots) === canon([0, 1, 2, 3].map((k) => cardOf(stack[stack.length - 1 - k]))),
      `tier ${tier}: the unshuffled deal is the file's baked order (pops from the end)`);
  }
}

// --- the noble deck declares the shuffle too ---------------------------------
// Which three nobles a game draws is part of the setup, so noble-deck
// carries the same declaration: the full ordering (the three dealt, in
// deal order, then the remaining stack in stored order) differs per
// table, and each table's ten are exactly the file's ten.
const fileNobles = fileSetup.events.find(
  (e) => e.type === 'component_added' && e.payload.component.id === 'noble-deck'
).payload.component.pieces;
// A dealt piece carries spawn bookkeeping beside its prototype fields;
// compare nobles on the prototype fields alone, as cardOf does for cards.
const nobleOf = (p) => canon({ kind: p.kind, label: p.label, points: p.points, cost: p.cost });
function nobleOrder(rt) {
  const dealt = Object.values(rt.state.pieces)
    .filter((p) => p.location.component === 'nobles')
    .sort((a, b) => a.location.x - b.location.x);
  const stack = rt.state.components['noble-deck'].pieces;
  return [...dealt, ...stack];
}
{
  assert(fileSetup.events.find(
    (e) => e.type === 'component_added' && e.payload.component.id === 'noble-deck'
  ).payload.component.shuffle === true, 'the noble deck declares shuffle: true');
  assert(canon(nobleOrder(rt1).map(nobleOf)) !== canon(nobleOrder(rt2).map(nobleOf)),
    'nobles: two tables created from the setup differ in dealt set/order + stack order');
  const want = fileNobles.map(nobleOf).sort();
  assert(canon(nobleOrder(rt1).map(nobleOf).sort()) === canon(want) &&
    canon(nobleOrder(rt2).map(nobleOf).sort()) === canon(want),
    'nobles: each table still holds the full pool of ten exactly once (dealt + stack)');
  // The draw genuinely varies: across six tables the dealt nobles are
  // not the same three every time.
  const dealtSets = new Set();
  for (let i = 0; i < 6; i++) {
    const rt = createRuntime(loadSplendor(), `shuffle-nobles-${i}`, null);
    for (const p of Object.values(rt.state.pieces)) {
      if (p.location.component === 'nobles') dealtSets.add(p.label);
    }
  }
  assert(dealtSets.size > 3,
    'nobles: across six tables, more than three distinct nobles get dealt');
  // The ledger's setup entry records the shuffled noble stack, as with
  // the tiers: spawns pop the END, so the entry's stack less its last
  // three is the stored stack, and its last three reversed are the
  // dealt nobles in deal order.
  const rec = rt1.entries[0].actions.find(
    (a) => a.type === 'component_added' && a.payload.component.id === 'noble-deck'
  ).payload.component.pieces;
  assert(canon(rec.slice(0, -3)) === canon(rt1.state.components['noble-deck'].pieces),
    'nobles: the setup entry\'s stack minus the deal is the stored deck, in order');
  const dealtLabels = Object.values(rt1.state.pieces)
    .filter((p) => p.location.component === 'nobles')
    .sort((a, b) => a.location.x - b.location.x).map((p) => p.label);
  assert(canon(rec.slice(-3).reverse().map((p) => p.label)) === canon(dealtLabels),
    'nobles: the setup entry\'s top three are exactly the dealt nobles');
}

// --- Ninety-nine: the classic pack shuffles at creation too -------------------
{
  const loadNN = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', 'setups', f), 'utf8'));
  const nnSetup = loadNN('ninety-nine.json');
  const nnDeck = nnSetup.events.find(
    (e) => e.type === 'component_added' && e.payload.component.id === 'deck'
  ).payload.component;
  assert(nnDeck.shuffle === true, 'ninety-nine: the deck declares shuffle: true');
  const packLabels = nnDeck.pieces.map((p) => p.label).sort();
  assert(packLabels.length === 36 && new Set(packLabels).size === 36,
    'ninety-nine: the setup file\'s pack holds 36 distinct cards');
  const nnSig = (rt) => Object.values(rt.state.pieces)
    .map((p) => `${p.location.component}:${p.label}`).join('|');
  const nnA = createRuntime(nnSetup, 'nn-1', null);
  const nnB = createRuntime(nnSetup, 'nn-2', null);
  assert(nnSig(nnA) !== nnSig(nnB),
    'ninety-nine: two tables created from the setup deal different hands');
  for (const [rt, name] of [[nnA, 'first'], [nnB, 'second']]) {
    const labels = Object.values(rt.state.pieces).map((p) => p.label).sort();
    assert(canon(labels) === canon(packLabels),
      `ninety-nine: the ${name} table holds the full 36-card pack exactly once`);
    assert(rt.state.components.deck.pieces.length === 0,
      `ninety-nine: the ${name} table's deck is empty — every card was dealt`);
    for (const seat of ['p1', 'p2', 'p3']) {
      const n = Object.values(rt.state.pieces)
        .filter((p) => p.location.component === `${seat}-hand`).length;
      assert(n === 12, `ninety-nine: the ${name} table deals 12 cards to ${seat}`);
    }
  }
  const dummySetup = loadNN('ninety-nine-dummy.json');
  assert(dummySetup.events.find(
    (e) => e.type === 'component_added' && e.payload.component.id === 'deck'
  ).payload.component.shuffle === true,
    'ninety-nine (dummy): the deck declares shuffle: true');
  const dummyLabels = Object.values(createRuntime(dummySetup, 'nn-dummy', null).state.pieces)
    .map((p) => p.label).sort();
  assert(canon(dummyLabels) === canon(packLabels),
    'ninety-nine (dummy): the table holds the full 36-card pack exactly once');
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
