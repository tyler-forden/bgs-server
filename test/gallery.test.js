// Board Game Sandbox — gallery tests.
//
// The gallery (web/gallery.html + web/gallery.js) is tabbed: the generic
// components, then one tab per bundled game showing that game in a few
// states (fresh / mid-game / late-or-finished), all rendered through the
// real render.js builders over fixture state. These tests run the real
// gallery module under a DOM shim (the same approach as render.test.js)
// and pin the structure: the tabs exist and switch, each game tab holds
// its states, and — the anti-drift pin — the Splendor boards the gallery
// renders place their components EXACTLY where the real
// setups/splendor.json config places them.
//
// Run:  node test/gallery.test.js

import { readFileSync } from 'node:fs';

let pass = 0;
let fail = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) {
    pass++;
    console.log(`  ok ${pass + fail} - ${msg}`);
  } else {
    fail++;
    failures.push(msg);
    console.log(`  NOT OK ${pass + fail} - ${msg}`);
  }
}

// --- Minimal DOM shim (render.test.js's, plus the tab surface) ---------------
function makeEl(tag) {
  const classes = new Set();
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    style: {
      setProperty(k, v) { this[k] = v; },
      getPropertyValue(k) { return this[k] || ''; },
    },
    dataset: {},
    title: '',
    draggable: false,
    hidden: false,
    textContent: '',
    parentElement: null,
    listeners: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const on = force == null ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    },
    appendChild(child) {
      // Real DOM semantics: a node has ONE parent — appending a node
      // that already sits somewhere moves it. (The dice fixture's dump
      // relies on this: the die elements move cup → tray.)
      if (child && typeof child === 'object' && child.parentElement) {
        const siblings = child.parentElement.children;
        const at = siblings.indexOf(child);
        if (at >= 0) siblings.splice(at, 1);
      }
      this.children.push(child);
      if (child && typeof child === 'object') child.parentElement = this;
      return child;
    },
    append(...kids) {
      for (const kid of kids) this.appendChild(kid);
    },
    addEventListener(type, fn) {
      (this.listeners[type] = this.listeners[type] || []).push(fn);
    },
    setAttribute() {},
  };
  Object.defineProperty(el, 'className', {
    get: () => [...classes].join(' '),
    set: (v) => {
      classes.clear();
      for (const c of String(v).split(/\s+/)) if (c) classes.add(c);
    },
  });
  return el;
}
const roots = { '#gallery': makeEl('div'), '#gallery-tabs': makeEl('nav') };
globalThis.document = {
  createElement: (tag) => makeEl(tag),
  createTextNode: (t) => ({ textContent: t }),
  querySelector: (sel) => roots[sel] || null,
};

function findAll(el, pred, out = []) {
  for (const child of el.children || []) {
    if (child && typeof child === 'object') {
      if (pred(child)) out.push(child);
      findAll(child, pred, out);
    }
  }
  return out;
}
const hasClass = (cls) => (n) => n.classList && n.classList.contains(cls);

// The real gallery module: builds the tabs and every section on import.
await import('../web/gallery.js');

const tabsNav = roots['#gallery-tabs'];
const galleryRoot = roots['#gallery'];

// --- Tab structure -------------------------------------------------------------
const buttons = tabsNav.children.filter((c) => c.tagName === 'BUTTON');
assert(buttons.length === 4 &&
  buttons.map((b) => b.textContent).join('|') === 'Components|Tic-tac-toe|Splendor|Ninety-nine',
  'the gallery has four tabs: Components, Tic-tac-toe, Splendor, Ninety-nine');
const panels = galleryRoot.children.filter((c) => c.classList && c.classList.contains('gallery-panel'));
assert(panels.length === 4 &&
  panels.map((p) => p.id).join('|') === 'tab-components|tab-tic-tac-toe|tab-splendor|tab-ninety-nine',
  'each tab has its own panel');
const [componentsPanel, tttPanel, splendorPanel, nnPanel] = panels;
assert(componentsPanel.hidden === false && tttPanel.hidden === true && splendorPanel.hidden === true &&
  nnPanel.hidden === true &&
  buttons[0].classList.contains('active') && !buttons[1].classList.contains('active'),
  'the Components tab is the default: its panel is shown, the game panels are hidden');

// --- Components tab --------------------------------------------------------------
const componentSections = findAll(componentsPanel, hasClass('gallery-item'));
assert(componentSections.length === 36,
  `the Components tab holds all 36 generic sections (found ${componentSections.length})`);

// --- Scorecard: the fixture ------------------------------------------------------
{
  // A plain fixture rendered through the real scorecardEl: headers
  // take the seat-name rule, the Total is the display-time sum, and
  // edits are LOCAL — typing in a cell updates the fixture and the
  // Total re-sums in place (the section note says so, honestly).
  const cardSection = componentSections.find((s) => findAll(s, hasClass('scorecard')).length);
  assert(!!cardSection, 'the Components tab has a Scorecard section built by the real scorecard builder');
  const headers = findAll(cardSection, hasClass('scorecard-seat')).map((n) => n.textContent);
  assert(headers.join('|') === 'Tyler|Player 2',
    'the fixture card\'s columns are its seats: username where claimed, "Player N" where not');
  const hintTexts = findAll(cardSection, hasClass('scorecard-row-hint')).map((n) => n.textContent);
  assert(hintTexts.join('|') === 'Any dice — add them all up',
    'the fixture Chance row shows its declared hint under the label');
  const sumTexts = () => findAll(cardSection, hasClass('scorecard-sum')).map((n) => n.textContent);
  assert(sumTexts().join('|') === '20|0',
    'the fixture Total shows the display-time sums (3 + 17; the dash counts as 0)');
  const p2Ones = findAll(cardSection, hasClass('scorecard-cell'))
    .find((i) => i.dataset.row === 'ones' && i.dataset.seat === 'P2');
  p2Ones.value = '4';
  for (const fn of p2Ones.listeners.change || []) fn({ target: p2Ones });
  assert(sumTexts().join('|') === '20|4',
    'editing a fixture cell is local: the Total re-sums in place (Player 2 now has 4)');
}

// --- Dice: the cup section -----------------------------------------------------
{
  // The dice cup is a REAL fixture: an engine runtime dealt five dice
  // into a cup zone, rendered through the real zone builder — and its
  // Roll button is wired to the engine's own roll operation, so the
  // gallery's cup genuinely rolls. One keeper already sits in the held
  // zone, which declares roll: false — no Roll control there at all.
  const rollBtns = findAll(componentsPanel, hasClass('roll-dice-btn')).filter((b) => !b.hidden);
  assert(rollBtns.length === 1 && rollBtns[0].textContent === 'Roll 4 dice',
    'the dice cup shows one live Roll control naming its four dice (the empty tray\'s control is hidden, the held zone offers none)');
  const diceSection = componentSections.find((s) => findAll(s, hasClass('roll-dice-btn')).length);
  const wrapByTitle = (title) =>
    findAll(diceSection, hasClass('zone-wrap')).find((w) =>
      findAll(w, hasClass('component-title')).some((t) => t.textContent.includes(title))) || null;
  const diceIn = (wrap) => findAll(wrap, hasClass('die'));
  const facesIn = (wrap) => findAll(wrap, hasClass('die-face')).map((f) => f.textContent);
  const cupWrap = wrapByTitle('Dice cup');
  const trayWrap = wrapByTitle('Dice tray');
  const heldWrap = wrapByTitle('Held dice');
  assert(!!cupWrap && !!trayWrap && !!heldWrap, 'the dice section renders the cup, the tray and the held zone');
  assert(diceIn(heldWrap).length === 1 &&
    findAll(heldWrap, hasClass('roll-dice-btn')).length === 0,
    'the held zone holds its keeper die and shows NO Roll control — it declares roll: false');
  assert(findAll(diceSection, hasClass('die')).length === 5 &&
    findAll(diceSection, hasClass('die-face')).map((f) => f.textContent).join(',') === '1,1,1,1,1' &&
    diceIn(cupWrap).length === 4 && diceIn(trayWrap).length === 0,
    'five dice, each showing its first face: four in the cup, one keeper held, the tray empty');
  for (const fn of rollBtns[0].listeners.click || []) fn({ preventDefault() {}, stopPropagation() {} });
  const note = findAll(diceSection, hasClass('gallery-note'))
    .map((n) => n.textContent).find((t) => t.startsWith('Ledger:'));
  const m = note && /rolled 4 dice in Dice cup and dumped them into Dice tray: ([0-9, ]+)$/.exec(note);
  assert(!!m && facesIn(trayWrap).join(', ') === m[1],
    'pressing Roll in the gallery rolls the fixture dice for real — the tray faces shown are the results the ledger entry recorded');
  assert(diceIn(cupWrap).length === 0 && diceIn(trayWrap).length === 4 &&
    diceIn(heldWrap).length === 1 && facesIn(heldWrap).join(',') === '1',
    'the roll DUMPED the cup: its four dice now sit in the tray, and the held keeper is untouched');
}
const tintedSomewhere = findAll(galleryRoot,
  (n) => n.style && n.style.getPropertyValue && n.style.getPropertyValue('--card-tint'));
assert(tintedSomewhere.length > 0,
  'a colour-declaring card renders with its light tint (the --card-tint wash) somewhere in the gallery');

// --- Tic-tac-toe tab ---------------------------------------------------------------
const tttSections = findAll(tttPanel, hasClass('gallery-item'));
assert(tttSections.length === 3, 'the Tic-tac-toe tab shows three states (fresh, mid-game, finished)');
const gridPieces = (sec) => {
  const grid = findAll(sec, hasClass('board'))[0];
  return grid ? findAll(grid, hasClass('piece')).length : -1;
};
assert(gridPieces(tttSections[0]) === 0 && findAll(tttSections[0], hasClass('cell')).length === 9,
  'the fresh tic-tac-toe state renders the empty 3×3 grid');
assert(gridPieces(tttSections[1]) === 4, 'the mid-game tic-tac-toe state has four pieces on the grid');
assert(gridPieces(tttSections[2]) === 6, 'the finished tic-tac-toe state has six pieces on the grid (four crosses, two noughts)');

// --- Splendor tab ---------------------------------------------------------------------
const spSections = findAll(splendorPanel, hasClass('gallery-item'));
assert(spSections.length === 3, 'the Splendor tab shows three states (fresh deal, mid-game, late game)');
assert(findAll(splendorPanel, hasClass('board-viewport')).length === 3,
  'each Splendor state renders a full board through the real board builder');

// Anti-drift: every component placement in a real config must appear,
// with identical geometry, among the slots the gallery's boards render.
function placementDrift(panel, configFile) {
  const config = JSON.parse(readFileSync(new URL(`../setups/${configFile}`, import.meta.url), 'utf8'));
  const comps = {};
  for (const ev of config.events) {
    const c = ev.payload && ev.payload.component;
    if (c) comps[c.id] = c;
  }
  const board = comps['table-board'];
  const slots = findAll(panel, hasClass('board-slot')).map((slot) => ({
    id: slot.dataset.componentId,
    left: parseFloat(slot.style.left), top: parseFloat(slot.style.top),
    width: parseFloat(slot.style.width), height: parseFloat(slot.style.height),
  }));
  const pct = (units, total) => (units / total) * 100;
  for (const [id, comp] of Object.entries(comps)) {
    if (!comp.at) continue;
    const want = {
      left: pct(comp.at.x, board.width), top: pct(comp.at.y, board.height),
      width: pct(comp.at.w, board.width), height: pct(comp.at.h, board.height),
    };
    const match = slots.some((s) =>
      s.id === id &&
      Math.abs(s.left - want.left) < 0.01 && Math.abs(s.top - want.top) < 0.01 &&
      Math.abs(s.width - want.width) < 0.01 && Math.abs(s.height - want.height) < 0.01);
    if (!match) return id;
  }
  return null;
}
const spDrift = placementDrift(splendorPanel, 'splendor.json');
assert(spDrift === null,
  `the gallery's Splendor placements match setups/splendor.json exactly${spDrift ? ` (drift: ${spDrift})` : ''}`);
const freshPieces = findAll(spSections[0], hasClass('piece'));
assert(freshPieces.length >= 15,
  `the fresh-deal state deals pieces onto the board (found ${freshPieces.length} pieces incl. supply templates)`);

// Zone sort order, visible: the late-game bought rows were inserted in
// purchase order (a scramble of colours) and render grouped by bonus
// colour — emerald, sapphire, ruby, diamond, onyx — points ascending
// within a colour, the noble tile last (it carries no bonus).
{
  const slotPieces = (section, id) => {
    const slot = findAll(section, hasClass('board-slot'))
      .find((s) => s.dataset.componentId === id);
    return slot ? findAll(slot, hasClass('piece')).map((el) => el.title) : [];
  };
  assert(slotPieces(spSections[2], 'p1-cards').join(',') === 'lb6,lb1,lb5,lb0,lb2,lb3,lb4,lb7',
    'the late-game Player 1 bought row renders grouped by bonus colour (declared sort), noble last');
  assert(slotPieces(spSections[2], 'p2-cards').join(',') === 'lu2,lu5,lu1,lu3,lu4,lu0,lu6',
    'the late-game Player 2 bought row renders grouped by bonus colour (declared sort), noble last');
}

// --- Ninety-nine tab ----------------------------------------------------------------------
const nnSections = findAll(nnPanel, hasClass('gallery-item'));
assert(nnSections.length === 4, 'the Ninety-nine tab shows four sections (fresh deal, mid-game, and the private hand from both sides)');
assert(findAll(nnPanel, hasClass('board-viewport')).length === 2,
  'each Ninety-nine state renders a full board through the real board builder');
const nnDrift = placementDrift(nnPanel, 'ninety-nine.json');
assert(nnDrift === null,
  `the gallery's Ninety-nine placements match setups/ninety-nine.json exactly${nnDrift ? ` (drift: ${nnDrift})` : ''}`);
{
  const freshCards = findAll(nnSections[0], hasClass('playing-card'));
  assert(freshCards.length === 36,
    `the fresh-deal state deals all 36 pack cards into the hands (found ${freshCards.length})`);
  const trickCards = findAll(nnSections[1], hasClass('playing-card'));
  const midTrick = findAll(nnSections[1], hasClass('board-slot'))
    .filter((s) => s.dataset.componentId === 'trick');
  assert(trickCards.length === 36 && midTrick.length === 1 &&
    findAll(midTrick[0], hasClass('playing-card')).length === 2,
    'the mid-game state holds all 36 cards with a two-card trick in the centre');
  // Zone sort order, visible: Player 1's mid-game hand was inserted
  // scrambled (9♠ A♥ 8♥ J♠ Q♣ 6♠) and renders grouped by suit —
  // clubs, hearts, spades, diamonds — ascending rank within a suit.
  const midHand = findAll(nnSections[1], hasClass('board-slot'))
    .find((s) => s.dataset.componentId === 'p1-hand');
  const midHandOrder = midHand
    ? findAll(midHand, hasClass('piece')).map((el) => el.title) : [];
  assert(midHandOrder.join(',') === 'nh1-4,nh1-2,nh1-1,nh1-5,nh1-0,nh1-3',
    'the mid-game hand renders in its declared sort order (suit groups, ascending rank)');
}

{
  // The private-hand pair: one fixture runtime, read through the real
  // summarize() path as the owner and as an opponent.
  const ownerFaces = findAll(nnSections[2], hasClass('pc-centre'));
  const ownerBacks = findAll(nnSections[2], hasClass('hidden-card'));
  assert(ownerFaces.length === 5 && ownerBacks.length === 0,
    'the owner\'s view of a private hand shows the five card faces');
  const oppFaces = findAll(nnSections[3], hasClass('pc-centre'));
  const oppBacks = findAll(nnSections[3], hasClass('hidden-card'));
  const oppTitle = findAll(nnSections[3], hasClass('component-title'))
    .map((t) => t.textContent).join(' ');
  assert(oppBacks.length === 5 && oppFaces.length === 0 && oppTitle.includes('(5 cards)'),
    'the opponent\'s view of the same hand shows five face-down backs and the count — no faces');
}

// --- Tab switching ----------------------------------------------------------------------
for (const fn of buttons[2].listeners.click || []) fn({ preventDefault() {} });
assert(splendorPanel.hidden === false && componentsPanel.hidden === true &&
  buttons[2].classList.contains('active') && !buttons[0].classList.contains('active'),
  'clicking the Splendor tab shows its panel, hides Components, and moves the active marker');
for (const fn of buttons[0].listeners.click || []) fn({ preventDefault() {} });
assert(componentsPanel.hidden === false && splendorPanel.hidden === true,
  'clicking back to Components restores the default view');

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
