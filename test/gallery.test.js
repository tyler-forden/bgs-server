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
assert(buttons.length === 5 &&
  buttons.map((b) => b.textContent).join('|') === 'Components|Tic-tac-toe|Splendor|Ninety-nine|Railroad Ink',
  'the gallery has five tabs: Components, Tic-tac-toe, Splendor, Ninety-nine, Railroad Ink');
const panels = galleryRoot.children.filter((c) => c.classList && c.classList.contains('gallery-panel'));
assert(panels.length === 5 &&
  panels.map((p) => p.id).join('|') === 'tab-components|tab-tic-tac-toe|tab-splendor|tab-ninety-nine|tab-railroad-ink',
  'each tab has its own panel');
const [componentsPanel, tttPanel, splendorPanel, nnPanel, riPanel] = panels;
assert(componentsPanel.hidden === false && tttPanel.hidden === true && splendorPanel.hidden === true &&
  nnPanel.hidden === true && riPanel.hidden === true &&
  buttons[0].classList.contains('active') && !buttons[1].classList.contains('active'),
  'the Components tab is the default: its panel is shown, the game panels are hidden');

// --- Components tab --------------------------------------------------------------
const componentSections = findAll(componentsPanel, hasClass('gallery-item'));
assert(componentSections.length === 47,
  `the Components tab holds all 47 sections — the 38 catalogue sections plus the nine storybook kind groups (found ${componentSections.length})`);
const sectionByHeading = (text) =>
  componentSections.find((s) => findAll(s, (n) => n.tagName === 'H3').some((h) => h.textContent === text));

// --- The canvas colour story (Tyler, 18 Dec 2026) --------------------------------
// The Components tab shows the canvas colour as a display option:
// the same small board three times — undeclared (cream), with
// a setup-level declared colour, and with a setup-level canvas
// IMAGE over the felt default — each surface AND its viewport
// painted in the resolved colour, so the board reads as one table
// surface; the image covers the canvas itself while the colour
// frames it in the viewport.
{
  const colourSection = sectionByHeading('Board canvas — the canvas colour');
  assert(!!colourSection, 'the Components tab has a canvas colour section');
  const surfaces = colourSection ? findAll(colourSection, hasClass('board-surface')) : [];
  const viewports = colourSection ? findAll(colourSection, hasClass('board-viewport')) : [];
  assert(surfaces.length === 3 && viewports.length === 3,
    'the canvas colour story shows three boards (default, declared colour, declared image)');
  assert(surfaces[0] && surfaces[0].style.backgroundColor === '#f3eddc' &&
    viewports[0] && viewports[0].style.background === '#f3eddc',
    'the undeclared board paints surface and viewport in cream');
  assert(surfaces[1] && surfaces[1].style.backgroundColor === '#7a2233' &&
    viewports[1] && viewports[1].style.background === '#7a2233',
    'the setup-coloured board paints surface and viewport in its declared colour');
  assert(surfaces[2] && surfaces[2].style.backgroundImage.includes('data:image/svg+xml') &&
    surfaces[2].style.backgroundColor === '#f3eddc' &&
    viewports[2] && viewports[2].style.background === '#f3eddc',
    'the setup-image board paints the image on the surface, the colour still framing it');
}

// --- Scorecard: the fixture ------------------------------------------------------
{
  // A plain fixture rendered through the real scorecardEl: headers
  // take the seat-name rule, the Total is the display-time sum, and
  // edits are LOCAL — typing in a cell updates the fixture and the
  // Total re-sums in place (the section note says so, honestly).
  const cardSection = sectionByHeading('Scorecard');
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

// --- Scorecard fold draft ---------------------------------------------------------
{
  // DRAFT (Tyler reviewing, 18 Dec 2026): the Stories — Scorecard
  // group carries the Railroad Ink card in BOTH fold states — the
  // same six hinted rows and four player columns; one story starts
  // folded under its header, the other expanded.
  const storyGroup = sectionByHeading('Stories — Scorecard');
  assert(!!storyGroup, 'the Components tab has a Stories — Scorecard group');
  const stories = findAll(storyGroup, hasClass('story'));
  const byName = (frag) => stories.find((s) =>
    findAll(s, hasClass('story-name')).some((h) => h.textContent.includes(frag)));
  const foldedStory = byName('Railroad Ink card, folded');
  const openStory = byName('Railroad Ink card, expanded');
  assert(!!foldedStory && !!openStory,
    'the fold draft has a folded and an expanded Railroad Ink story');
  const fTable = findAll(foldedStory, hasClass('scorecard'))[0];
  const oTable = findAll(openStory, hasClass('scorecard'))[0];
  const fHead = findAll(foldedStory, hasClass('scorecard-head'))[0];
  const oHead = findAll(openStory, hasClass('scorecard-head'))[0];
  assert(fTable.hidden === true && !fHead.classList.contains('open'),
    'the folded story shows just the Scores header bar — body hidden, header not marked open');
  assert(oTable.hidden === false && oHead.classList.contains('open'),
    'the expanded story shows the same card open under its header');
  const oHints = findAll(openStory, hasClass('scorecard-row-hint'));
  assert(oHints.length === 5,
    `the expanded Railroad Ink card carries its five row hints (found ${oHints.length})`);
  const oHeaders = findAll(openStory, hasClass('scorecard-seat')).map((n) => n.textContent);
  assert(oHeaders.join('|') === 'Tyler|Janelle|Sam|Alex',
    'the Railroad Ink card shows its four player columns');
}

// --- Dice: the cup section -----------------------------------------------------
{
  // The dice cup is a REAL fixture: an engine runtime dealt five dice
  // into a cup zone, rendered through the real zone builder — and its
  // Roll button is wired to the engine's own roll operation, so the
  // gallery's cup genuinely rolls. One keeper already sits in the held
  // zone, which declares roll: false — no Roll control there at all.
  const diceSection = sectionByHeading('Dice — the cup');
  const rollBtns = findAll(diceSection, hasClass('roll-dice-btn')).filter((b) => !b.hidden);
  assert(rollBtns.length === 1 && rollBtns[0].textContent === 'Roll 4 dice',
    'the dice cup shows one live Roll control naming its four dice (the empty tray\'s control is hidden, the held zone offers none)');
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

// --- Gallery fidelity: the view matches the live table's view ------------
{
  // (a) A piece a pending turn removes renders EXACTLY ONCE — as the
  // crossed ghost at its origin — never solid as well. app.js's
  // viewPiecesAt hides the solid copy wherever a removed marker sits;
  // the gallery's makeView now mirrors it (it used to draw both).
  const removalSection = sectionByHeading('Ghost piece — a piece being taken away');
  const p2Els = findAll(removalSection, (n) => n.dataset && n.dataset.pieceId === 'p2');
  assert(p2Els.length === 1 && p2Els[0].classList.contains('ghost-removed'),
    'the removal story draws the taken-away piece once, as its crossed ghost — no solid copy beside it');
  // (b) The storybook playgrounds are live: the Supply playground's
  // stock dropdown re-renders its featured row.
  const supplyGroup = sectionByHeading('Stories — Supply');
  const stockSel = findAll(supplyGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'stock')[0];
  assert(!!stockSel, 'the Supply storybook group carries a controls panel with a stock dropdown');
  const stage = findAll(supplyGroup, hasClass('playground-stage'))[0];
  const countText = () => {
    const c = findAll(stage, hasClass('supply-count'))[0];
    return c ? c.textContent : '';
  };
  assert(countText() === '3x', 'the Supply playground starts at its first control values (stock 3x)');
  stockSel.value = '0';
  for (const fn of stockSel.listeners.change || []) fn({ target: stockSel });
  assert(countText() === 'Empty', 'changing the stock dropdown re-renders the playground instance live (now Empty)');
  // (c) Every storybook kind group exists.
  const groups = ['Supply', 'Zone', 'Grid (board)', 'Board (canvas)', 'Counter', 'Readout', 'Scorecard', 'Frame', 'Dice']
    .map((k) => `Stories — ${k}`);
  assert(groups.every((g) => !!sectionByHeading(g)),
    'the Components tab carries one storybook group per component kind (supply, zone, grid, board, counter, readout, scorecard, frame, dice)');
  // (d) The stack display shows in the Zone group like the other
  // display options: a named story rendering through the stack
  // branch, and a stack dropdown in the Zone playground.
  const zoneGroup = sectionByHeading('Stories — Zone');
  const stackStory = findAll(zoneGroup, hasClass('story-name'))
    .some((h) => h.textContent.includes('stack: "vertical"'));
  assert(stackStory && findAll(zoneGroup, hasClass('zone-stack-vertical')).length >= 1,
    'the Zone storybook group carries the stack story — three cards at full size, no overlap, through the stack branch');
  const stackSel = findAll(zoneGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'stack')[0];
  assert(!!stackSel && [...stackSel.children].some((o) => o.value === 'vertical'),
    'the Zone playground offers the stack display in its dropdowns, like the fans');
  // (e) The pad and border declarations show in the Zone group too:
  // a paired padding story (the same three cards at the default
  // inset and at pad: 0.5 — the padded rendering's first card sits
  // further inside its zone) and a paired border story (only the
  // front rendering carries the overlay ring), plus pad and border
  // dropdowns in the Zone playground.
  const zoneStories = findAll(zoneGroup, hasClass('story'));
  const storyByName = (frag) => zoneStories.find((s) =>
    findAll(s, hasClass('story-name')).some((h) => h.textContent.includes(frag)));
  const padStory = storyByName('Internal padding');
  assert(!!padStory, 'the Zone storybook group carries the internal padding story');
  const padCards = padStory ? findAll(padStory, hasClass('card')) : [];
  assert(padCards.length === 6 && padCards[0].style.left === '6px' && padCards[3].style.left === '24px',
    'the padding story pairs the same cards at the default inset (6px) and at pad: 0.5 (24px)');
  const borderStory = storyByName('Border placement');
  assert(!!borderStory, 'the Zone storybook group carries the border placement story');
  const borderRings = borderStory ? findAll(borderStory, hasClass('zone-border-overlay')) : [];
  assert(borderRings.length === 1,
    'the border story pairs a default zone (no ring) with a border: "front" zone (the overlay ring)');
  const padSel = findAll(zoneGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'pad')[0];
  const borderSel = findAll(zoneGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'border')[0];
  assert(!!padSel && [...padSel.children].some((o) => o.value === '0.5') &&
    !!borderSel && [...borderSel.children].some((o) => o.value === 'front'),
    'the Zone playground offers pad and border dropdowns, like the other display declarations');
  // (f) The rendering mode shows too: a paired story fans nine
  // cards in a six-unit column — under guidance the lowest cards'
  // geometry runs past the frame's bottom (nothing clips them);
  // the contains twin carries .zone-contains, whose rule cuts them
  // at the edge. Plus contains and bare dropdowns in the playground.
  const modeStory = storyByName('Guidance vs contains');
  assert(!!modeStory, 'the Zone storybook group carries the guidance vs contains story');
  const modeZones = modeStory ? findAll(modeStory, hasClass('zone')) : [];
  const modeFans = modeStory ? findAll(modeStory, hasClass('zone-fan-vertical')) : [];
  assert(modeFans.length === 2 && modeZones.filter((z) => z.classList.contains('zone-contains')).length === 1,
    'the mode story pairs a guidance fan (no contains class) with a contains fan (the class stamped)');
  const guidanceCards = modeFans.length ? findAll(modeFans[0], hasClass('card')) : [];
  const lastCard = guidanceCards[guidanceCards.length - 1];
  assert(guidanceCards.length === 9 && !!lastCard &&
    parseFloat(lastCard.style.top) + 116 > parseFloat(modeFans[0].style.height),
    'in the guidance fan the lowest card\'s geometry overhangs the frame\'s bottom — it paints whole past the edge');
  const containsSel = findAll(zoneGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'contains')[0];
  const bareSel = findAll(zoneGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'bare')[0];
  assert(!!containsSel && [...containsSel.children].some((o) => o.value === 'true') &&
    !!bareSel && [...bareSel.children].some((o) => o.value === 'true'),
    'the Zone playground offers contains and bare dropdowns, like the other display declarations');
}

// --- Frame background art (18 Dec 2026) -------------------------------------------
// The Frame group shows the background declaration like every other
// display option: a named story (a printed board inside the frame at
// an inset rect, stamped in board percentages exactly as Railroad
// Ink's art is) and a background dropdown in the Frame playground.
{
  const frameGroup = sectionByHeading('Stories — Frame');
  assert(!!frameGroup, 'the Components tab has a Stories — Frame group');
  const frameStories = findAll(frameGroup, hasClass('story'));
  const artStory = frameStories.find((s) =>
    findAll(s, hasClass('story-name')).some((h) => h.textContent.includes('Background art')));
  assert(!!artStory, 'the Frame storybook group carries the background art story');
  const art = artStory ? findAll(artStory, hasClass('board-frame-bg')) : [];
  assert(art.length === 1 && art[0].dataset.frameId === 'pg-f6' &&
    String(art[0].style.backgroundImage).includes('data:image/svg+xml'),
    'the art story renders its printed board as the frame\'s background element');
  assert(art.length === 1 &&
    art[0].style.left === `${((0.2 + 0.4) / 6.4) * 100}%` &&
    art[0].style.top === `${((0.2 + 0.4) / 4.4) * 100}%` &&
    art[0].style.width === `${(5.2 / 6.4) * 100}%` &&
    art[0].style.height === `${(3.2 / 4.4) * 100}%`,
    'the art is stamped in board percentages — the frame\'s origin plus the declared inset rect');
  const bgSel = findAll(frameGroup, (n) => n.tagName === 'SELECT' && n.dataset.control === 'background')[0];
  assert(!!bgSel && [...bgSel.children].some((o) => o.value === 'art'),
    'the Frame playground offers a background art dropdown');
  const stage = findAll(frameGroup, hasClass('playground-stage'))[0];
  assert(!!stage && findAll(stage, hasClass('board-frame-bg')).length === 0,
    'the Frame playground starts with no background art (the dropdown\'s first value)');
  bgSel.value = 'art';
  for (const fn of bgSel.listeners.change || []) fn({ target: bgSel });
  const liveArt = findAll(stage, hasClass('board-frame-bg'));
  assert(liveArt.length === 1 && liveArt[0].dataset.frameId === 'pg-frame-live',
    'choosing the printed board in the dropdown re-renders the playground frame with its art');
}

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
assert(spSections.length === 5, 'the Splendor tab shows four states (fresh deal, mid-game, late game, end game) plus the split-view draft');
assert(findAll(splendorPanel, hasClass('board-viewport')).length === 6,
  'each Splendor state renders a full board through the real board builder — and the split draft renders it twice, once per pane');
{
  // Regression: the Splendor stories render the SAME fixture
  // board, but the board environment keys its live viewport by board
  // id — under the bare fixture id the stories (and Ninety-nine's,
  // which shares it) overwrote each other's live entry and the
  // Splendor canvases sat dead. Each rendered board must carry its
  // own instance id.
  const spIds = findAll(splendorPanel, hasClass('board-viewport')).map((vp) => vp.dataset.boardId);
  assert(spIds.length === 6 && new Set(spIds).size === 6 && spIds.every((id) => id.startsWith('table-board~')),
    `each Splendor board carries its own instance id (found ${spIds.join(', ')})`);
}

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
// The Splendor fixtures mirror setups/splendor.json in full again —
// the player areas included. (Through 16 Dec 2026 the fixtures carried
// the DRAFT player area Tyler was reviewing — shorter pools, frames
// inset with a clean margin, frame titles, the gold column with the
// nobles zone beneath the gold pool, and the reserved column spanning
// the band's full height, its cards stacked with no overlap — while
// the setup still dealt the previous layout; once he approved the
// draft it was saved into the config, and the pins became setup pins
// again.) The anti-drift check below covers EVERY placement — bands,
// shop and bank alike — and the per-story pins keep the frame titles
// and the frame-margin invariant the draft was judged by.
const spDrift = placementDrift(splendorPanel, 'splendor.json');
assert(spDrift === null,
  `the gallery's Splendor placements match setups/splendor.json exactly${spDrift ? ` (drift: ${spDrift})` : ''}`);
{
  const slotOf = (section, id) => findAll(section, hasClass('board-slot'))
    .find((s) => s.dataset.componentId === id);
  const pctOf = (slot, prop) => parseFloat(slot.style[prop]);
  const SP_BOARD = { w: 19, h: 30.25 };
  // The first four sections are the single-board states; the fifth
  // (the split-view draft) renders the board twice, once per pane,
  // and is pinned by its own block below.
  for (const [i, sec] of spSections.slice(0, 4).entries()) {
    const titles = findAll(sec, hasClass('board-frame-title')).map((t) => t.textContent).sort();
    assert(titles.join('|') === 'Janelle|Tyler',
      `Splendor story ${i + 1}: each player frame carries its player's name as its title (found ${titles.join('|')})`);
    // No band component touches its frame: every p1-*/p2-* slot sits
    // at least 0.15 units inside the frame rect on every side. The
    // prestige counter tiles are not band components — they sit on
    // the board in the strip beside the nobles row — so they are
    // excluded here (their placement is the drift pin's business).
    for (const p of [1, 2]) {
      const frame = slotOf(sec, `p${p}-frame`);
      const fx = (pctOf(frame, 'left') / 100) * SP_BOARD.w;
      const fy = (pctOf(frame, 'top') / 100) * SP_BOARD.h;
      const fw = (pctOf(frame, 'width') / 100) * SP_BOARD.w;
      const fh = (pctOf(frame, 'height') / 100) * SP_BOARD.h;
      const inside = findAll(sec, hasClass('board-slot'))
        .filter((s) => s.dataset.componentId.startsWith(`p${p}-`) &&
          s.dataset.componentId !== `p${p}-frame` &&
          findAll(s, hasClass('counter-tile')).length === 0)
        .every((s) => {
          const x = (pctOf(s, 'left') / 100) * SP_BOARD.w;
          const y = (pctOf(s, 'top') / 100) * SP_BOARD.h;
          const w = (pctOf(s, 'width') / 100) * SP_BOARD.w;
          const h = (pctOf(s, 'height') / 100) * SP_BOARD.h;
          return x - fx >= 0.15 && y - fy >= 0.15 &&
            (fx + fw) - (x + w) >= 0.15 && (fy + fh) - (y + h) >= 0.15;
        });
      assert(inside, `Splendor story ${i + 1}: every Player ${p} band component sits inside its frame with a clean margin — nothing touches the border`);
    }
  }
  const spCounters = findAll(spSections[0], hasClass('counter-tile'))
    .map((t) => {
      const label = findAll(t, hasClass('counter-tile-label'))[0];
      return label ? label.textContent : '';
    });
  assert(spCounters.join('|') === 'Tyler Prestige|Janelle Prestige',
    'the Splendor prestige counters ride on the board as tiles and take the seat-name rule, as on a real table (the fixtures declare their seats, like the config)');
}
const freshPieces = findAll(spSections[0], hasClass('piece'));
assert(freshPieces.length >= 15,
  `the fresh-deal state deals pieces onto the board (found ${freshPieces.length} pieces incl. supply templates)`);

// Per-colour columns, visible: the late-game bought cards were inserted
// in purchase order (a scramble) and each renders in its own colour's
// column, in the zone's declared arrival order — purchase order, NOT
// points order: the emerald column's 2-point card (bought first) stands
// above its 1-point card, and the sapphire column's 3-point card above
// its 1-point card, each column's latest purchase at the fan's front
// (the bottom of the cascade). The columns fan vertically: cards
// cascade downward.
{
  const slotPieces = (section, id) => {
    const slot = findAll(section, hasClass('board-slot'))
      .find((s) => s.dataset.componentId === id);
    return slot ? findAll(slot, hasClass('piece')).map((el) => el.title) : [];
  };
  assert(slotPieces(spSections[2], 'p1-cards-emerald').join(',') === 'lb1,lb6',
    'the late-game emerald column holds Player 1\'s two emerald cards in purchase order (arrival), the latest at the front');
  assert(slotPieces(spSections[2], 'p1-cards-sapphire').join(',') === 'lb0,lb5',
    'the late-game sapphire column holds Player 1\'s two sapphire cards in purchase order (arrival), the latest at the front');
  assert(slotPieces(spSections[2], 'p2-cards-diamond').join(',') === 'lu4',
    'the late-game diamond column holds Player 2\'s one diamond card');
  const emSlot = findAll(spSections[2], hasClass('board-slot'))
    .find((s) => s.dataset.componentId === 'p1-cards-emerald');
  const emZone = emSlot && findAll(emSlot, hasClass('zone'))[0];
  const emCards = emSlot ? findAll(emSlot, hasClass('piece')) : [];
  assert(!!emZone && emZone.classList.contains('zone-fan-vertical') &&
    emCards.length === 2 && parseFloat(emCards[1].style.top) > parseFloat(emCards[0].style.top),
    'the bought-cards column renders as a vertical fan: cards cascade downward, the later card lower');
  const tintedPools = findAll(spSections[0], hasClass('pool-tinted'));
  assert(tintedPools.length >= 12,
    `the fresh deal's pools all carry their colour tint — bank supplies and player pools alike (found ${tintedPools.length})`);
  const boughtZoneColors = {
    diamond: '#7d94a8', sapphire: '#2569c4', emerald: '#1a9e54',
    ruby: '#cf2e35', onyx: '#2b2b30',
  };
  assert(Object.entries(boughtZoneColors).every(([gem, color]) =>
    ['p1', 'p2'].every((player) => {
      const slot = findAll(spSections[0], hasClass('board-slot'))
        .find((s) => s.dataset.componentId === `${player}-cards-${gem}`);
      const zone = slot && findAll(slot, hasClass('zone'))[0];
      return !!zone && zone.classList.contains('pool-tinted') &&
        zone.style.getPropertyValue('--pool-color') === color;
    })),
    'the fresh deal\'s empty bought-card zones are shaded and outlined in the colour of card that belongs there');
  assert(findAll(spSections[0], hasClass('component-title')).every((t) => t.textContent === ''),
    'no zone on the Splendor board renders a header title (every zone suppresses it)');
  const frameSlots = findAll(spSections[0], hasClass('board-slot-frame'));
  assert(frameSlots.length === 4 && frameSlots.every((s) => findAll(s, hasClass('board-frame')).length === 1) &&
    frameSlots.map((s) => s.dataset.componentId).sort().join(',') === 'p1-divider,p1-frame,p2-divider,p2-frame',
    'both player bands carry their outline frame and reserved divider frame, as pointer-transparent frame slots');
  const inlabels = findAll(spSections[0], hasClass('zone-inlabel'));
  assert(inlabels.length === 2 && inlabels.every((t) => t.textContent === 'Reserved'),
    'the two reserved zones carry their "Reserved" title ON the zone itself');

  // The end-game story: the deliberately over-full board. Player 1's
  // emerald column holds eight cards — the cascade at its tightest
  // step — the reserved zones are occupied, and the prestige counters
  // read high.
  const endEm = slotPieces(spSections[3], 'p1-cards-emerald');
  assert(endEm.length === 8,
    `the end-game emerald column is packed: eight bought cards (found ${endEm.length})`);
  const endEmSlot = findAll(spSections[3], hasClass('board-slot'))
    .find((s) => s.dataset.componentId === 'p1-cards-emerald');
  const endEmCards = endEmSlot ? findAll(endEmSlot, hasClass('piece')) : [];
  const endStep = endEmCards.length > 1
    ? parseFloat(endEmCards[1].style.top) - parseFloat(endEmCards[0].style.top) : 0;
  assert(endEmCards.length === 8 && endStep > 0 && endStep < 40,
    `at eight cards the fan's cascade step has shrunk below the full 40px step (found ${endStep}px)`);
  assert(endEm.join(',') === 'eb0,eb1,eb2,eb3,eb4,eb5,eb6,eb7' &&
    parseFloat(endEmCards[7].style.top) > parseFloat(endEmCards[0].style.top),
    'the end-game emerald column stands in purchase order (arrival) — the eighth purchase at the fan\'s front, lowest in the cascade');
  assert(slotPieces(spSections[3], 'p1-reserved').length === 3 &&
    slotPieces(spSections[3], 'p2-reserved').length === 2,
    'the end-game reserved zones are occupied (three cards and two)');
  const endResSlot = findAll(spSections[3], hasClass('board-slot'))
    .find((s) => s.dataset.componentId === 'p1-reserved');
  const endResCards = endResSlot ? findAll(endResSlot, hasClass('piece')) : [];
  const endResZone = endResSlot && findAll(endResSlot, hasClass('zone'))[0];
  assert(!!endResSlot && findAll(endResSlot, hasClass('zone-stack-vertical')).length === 1 &&
    endResCards.length === 3 &&
    endResCards.every((el) => el.style.left === endResCards[0].style.left) &&
    parseFloat(endResCards[1].style.top) - parseFloat(endResCards[0].style.top) === 122 &&
    parseFloat(endResCards[2].style.top) - parseFloat(endResCards[1].style.top) === 122 &&
    parseFloat(endResCards[2].style.top) + 116 <= parseFloat(endResZone.style.height),
    'the end-game reserved cards stack vertically in their column — one below another at the full-card step in points order, no overlap, the third card wholly inside the zone');
  // Won nobles rest in the per-player nobles zones, not in a
  // bought-cards column: the mid-game noble, both late-game nobles
  // and both end-game nobles sit there, rendered by the vertical
  // fan.
  assert(slotPieces(spSections[1], 'p2-nobles').join(',') === 'mu2',
    'the mid-game won noble rests in Player 2\'s nobles zone');
  assert(slotPieces(spSections[2], 'p1-nobles').join(',') === 'lb7' &&
    slotPieces(spSections[2], 'p2-nobles').join(',') === 'lu6',
    'the late-game won nobles rest in their owners\' nobles zones');
  assert(slotPieces(spSections[3], 'p1-nobles').join(',') === 'ebN,ebN2' &&
    slotPieces(spSections[3], 'p2-nobles').join(',') === 'euN',
    'the end-game won nobles rest in their owners\' nobles zones, not in a bought-cards column');
  assert(slotPieces(spSections[3], 'p1-cards-diamond').length === 3,
    'the end-game diamond column holds only its three bought cards now (the noble moved out)');
  const endNobSlot = findAll(spSections[3], hasClass('board-slot'))
    .find((s) => s.dataset.componentId === 'p1-nobles');
  const endNobPieces = endNobSlot ? findAll(endNobSlot, hasClass('piece')) : [];
  assert(!!endNobSlot && findAll(endNobSlot, hasClass('zone-fan-vertical')).length === 1 &&
    endNobPieces.length === 2 &&
    parseFloat(endNobPieces[1].style.top) > parseFloat(endNobPieces[0].style.top) &&
    endNobPieces.every((el) => el.style.left === endNobPieces[0].style.left),
    'the nobles zone renders through the vertical fan — Player 1\'s two won nobles overlap downward beneath the gold pool, one over the other');
  assert(slotPieces(spSections[0], 'p1-nobles').length === 0 &&
    slotPieces(spSections[0], 'p2-nobles').length === 0,
    'the fresh deal\'s nobles zones are present and empty');
  const endCounters = findAll(spSections[3], hasClass('counter-value')).map((el) => el.textContent);
  assert(endCounters.join(',') === '25,23',
    `the end-game prestige counters read high (found ${endCounters.join(',')})`);
}

// --- Splendor split-view draft (18 Dec 2026) -------------------------------------------
// The fifth section renders the mid-game position through the shared
// split-view module (web/splitview.js): two flush panes over the one
// board — the Main board pane, and a player pane bound to both player
// views, opening on the viewer's (Tyler's) area with its switcher and
// Mine button. The declaration lives only in the story; no live setup
// carries it.
{
  const sec = spSections[4];
  assert(!!sec, 'the Splendor tab has a fifth section — the split-view draft');
  const panes = findAll(sec, hasClass('split-pane'));
  assert(panes.length === 2, 'the split draft renders exactly two panes');
  assert(findAll(sec, hasClass('split-panes')).length === 1 &&
    findAll(sec, hasClass('split-story-frame')).length === 1,
    'the panes sit in the story frame, flush in one panes container');
  assert(findAll(sec, hasClass('board-viewport')).length === 2,
    'each pane renders the full board through the real board builder');
  const names = findAll(sec, hasClass('split-pane-name')).map((el) => el.textContent);
  assert(names.join('|') === 'Main board|Tyler — your area',
    `the pane headers read Main board and the viewer's own area (found ${names.join('|')})`);
  assert(findAll(panes[0], hasClass('split-switch')).length === 0,
    'the single-view main pane carries no switcher');
  assert(findAll(panes[1], hasClass('split-switch')).length === 2,
    'the player pane carries the switcher (previous / next)');
  const mine = findAll(panes[1], hasClass('split-mine'));
  assert(mine.length === 1 && mine[0].classList.contains('active'),
    'the player pane carries the Mine button, active on the viewer\'s own view');
  assert(findAll(sec, hasClass('split-controls-toggle')).length === 2,
    'each pane header carries the zoom-controls toggle');
  assert(findAll(sec, hasClass('board-controls')).length === 2,
    'each pane keeps the board\'s own zoom cluster inside its viewport');
  // The mid-game position is really in there: Tyler's bought cards
  // and reserved card render in the player pane's board copy.
  const paneSlotPieces = (root, id) => {
    const slot = findAll(root, hasClass('board-slot')).find((s) => s.dataset.componentId === id);
    return slot ? findAll(slot, hasClass('piece')).map((el) => el.dataset.pieceId) : [];
  };
  assert(paneSlotPieces(panes[1], 'p1-cards-sapphire').join(',') === 'mb1' &&
    paneSlotPieces(panes[1], 'p1-reserved').join(',') === 'mr1',
    'the player pane renders the mid-game position (bought cards, a reserved card)');
  assert(findAll(sec, hasClass('split-story-controls')).length === 1,
    'the story carries its phone/desktop width toggle');
}

// --- Ninety-nine tab ----------------------------------------------------------------------
const nnSections = findAll(nnPanel, hasClass('gallery-item'));
assert(nnSections.length === 4, 'the Ninety-nine tab shows four sections (fresh deal, mid-game, and the private hand from both sides)');
assert(findAll(nnPanel, hasClass('board-viewport')).length === 2,
  'each Ninety-nine state renders a full board through the real board builder');
{
  const nnIds = findAll(nnPanel, hasClass('board-viewport')).map((vp) => vp.dataset.boardId);
  const spIds = findAll(splendorPanel, hasClass('board-viewport')).map((vp) => vp.dataset.boardId);
  assert(new Set(nnIds).size === 2 && nnIds.every((id) => !spIds.includes(id)),
    `the Ninety-nine boards carry instance ids distinct from the Splendor boards' (found ${nnIds.join(', ')})`);
}
const nnDrift = placementDrift(nnPanel, 'ninety-nine.json');
assert(nnDrift === null,
  `the gallery's Ninety-nine placements match setups/ninety-nine.json exactly${nnDrift ? ` (drift: ${nnDrift})` : ''}`);
{
  // The gallery's view now carries seats and markers, as a live
  // table's state read does: the readout tiles show their markers'
  // values instead of permanent dashes, and the seat-owned score
  // counters show their players' names.
  const readoutTexts = (sec) => findAll(sec, hasClass('readout-value')).map((n) => n.textContent);
  assert(readoutTexts(nnSections[0]).join('|') === '—|—',
    'the fresh Ninety-nine deal honestly shows dashes — no trump and no lead marker set yet');
  assert(readoutTexts(nnSections[1]).join('|') === 'Hearts|Janelle',
    'the mid-game readouts show their markers: trump Hearts, and the lead as the claiming player\'s name (Player 2 led)');
  const nnCounters = findAll(nnSections[0], hasClass('counter-row'))
    .map((r) => (r.children[0] ? r.children[0].textContent : ''));
  assert(nnCounters.join('|') === 'Tyler Score|Janelle Score|Sam Score',
    'the Ninety-nine score counters take the seat-name rule, as on a real table');
}
{
  const freshCards = findAll(nnSections[0], hasClass('playing-card'));
  assert(freshCards.length === 36,
    `the fresh-deal state deals all 36 pack cards into the hands (found ${freshCards.length})`);
  const trickCards = findAll(nnSections[1], hasClass('playing-card'));
  const midTrick = findAll(nnSections[1], hasClass('board-slot'))
    .filter((s) => s.dataset.componentId === 'trick');
  assert(trickCards.length === 30 && midTrick.length === 1 &&
    findAll(midTrick[0], hasClass('playing-card')).length === 2,
    'the mid-game state holds 30 cards on the table (the two collected tricks are back in the deck) with a two-card trick in the centre');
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

// --- Railroad Ink tab (the approved layout — the live setup was built against it) ------------
const riSections = findAll(riPanel, hasClass('gallery-item'));
assert(riSections.length === 3, 'the Railroad Ink tab shows three states (fresh game, mid-game drafting, end game scored)');
assert(findAll(riPanel, hasClass('board-viewport')).length === 3,
  'each Railroad Ink state renders a full board through the real board builder');
{
  // The shared strip: a dice tray and the Round counter on every board.
  const trays = findAll(riPanel, hasClass('board-slot')).filter((s) => s.dataset.componentId === 'dice-tray');
  assert(trays.length === 3 && trays.every((t) => findAll(t, hasClass('tray')).length === 1),
    'every Railroad Ink board carries the dice tray as a tray component on the canvas');
  const freshDice = findAll(riSections[0], hasClass('die'));
  assert(freshDice.length === 0, 'the fresh game\u2019s tray is empty — the GM has not rolled yet');
  const midDice = findAll(riSections[1], hasClass('die'));
  assert(midDice.length === 4, `the mid-game tray holds the four custom dice (found ${midDice.length})`);
  const midFaceImgs = midDice.flatMap((d) => findAll(d, hasClass('piece-img')));
  assert(midFaceImgs.length === 4 && midFaceImgs.every((img) => String(img.src).startsWith('data:image/svg+xml')),
    'the custom dice render their drawn faces (generated pattern art), not numbers');
  assert(findAll(riPanel, hasClass('tray-roll-btn')).length === 2,
    'the tray\u2019s roll button appears only where dice sit in it (mid-game and end game — the fresh tray is empty)');
  // The 2×2 arrangement: four seat-titled frames per board.
  const frames = findAll(riSections[0], hasClass('board-frame'));
  assert(frames.length === 4, `each board arranges four player frames (found ${frames.length})`);
  // Orientation is live state on the draft tiles: the flipped tile in
  // the mid-game story renders through the orientation wrapper.
  const oriented = findAll(riSections[1], hasClass('piece-orient'));
  assert(oriented.length >= 1 && oriented.some((o) => String(o.style.transform || '').includes('scaleX(-1)')),
    'a flipped tile renders mirrored through the orientation wrapper');
  // The end game carries the GM\u2019s filled scorecard.
  const cards = findAll(riSections[2], hasClass('scorecard'));
  assert(cards.length === 1 &&
    findAll(riSections[2], (n) => n.textContent === 'Networks').length >= 1,
    'the end-game state shows the filled scorecard with the brief\u2019s categories');
  // The scoring reference rides on the card in EVERY state (the
  // draft Tyler is reviewing): each section's scorecard shows, and
  // its fillable rows declare the brief's scoring rules as hints —
  // the Yahtzee mechanism, a quiet line under the row label.
  riSections.forEach((sec, i) => {
    assert(findAll(sec, hasClass('scorecard')).length === 1,
      `Railroad Ink state ${i + 1} shows the scorecard (empty until the end game, as on a live table)`);
    const hints = findAll(sec, hasClass('scorecard-row-hint')).map((n) => n.textContent);
    assert(hints.length === 5,
      `Railroad Ink state ${i + 1} shows five scorecard row hints (found ${hints.length})`);
    assert(hints[0].includes('2 → 4') && hints[0].includes('12 → 45') && hints[0].includes('0–1 Exits scores 0'),
      'the Networks hint carries the full exits-to-points table');
    assert(hints[1].includes('longest single non-branching path') && hints[2].includes('longest single non-branching path'),
      'the Longest Highway / Longest Railway hints carry the longest-path rule');
    assert(hints[3].includes('central 3×3') && hints[3].includes('rows 3–5, columns C–E'),
      'the Central spaces hint names the central 3×3');
    assert(hints[4].includes('−1 per unconnected route end'),
      'the Errors hint carries the per-end penalty');
  });
}

// --- Railroad Ink: bare cells, square tiles, live scenes -------------------------
{
  const slotOf = (root, id) =>
    findAll(root, hasClass('board-slot')).find((s) => s.dataset.componentId === id);
  const pieceById = (root, id) =>
    findAll(root, (n) => n.dataset && n.dataset.pieceId === id)[0];
  const piecesIn = (root, id) => {
    const slot = slotOf(root, id);
    return slot ? findAll(slot, hasClass('piece')) : [];
  };
  const mid = riSections[1];

  // Bare cells: every cell zone of every board renders bare, in a
  // padding-less slot at full pitch — one continuous grid surface,
  // not 49 dashed boxes per board.
  const cellSlots = findAll(riPanel, hasClass('board-slot'))
    .filter((s) => /^p[1-4]-[a-g][1-7]$/.test(s.dataset.componentId || ''));
  assert(cellSlots.length === 3 * 4 * 49,
    `every Railroad Ink board lays out 49 cells per player (found ${cellSlots.length} cell slots)`);
  assert(cellSlots.every((s) => s.classList.contains('board-slot-bare')),
    'every cell slot is padding-less (board-slot-bare), so the cells butt edge to edge');
  assert(cellSlots.every((s) => findAll(s, hasClass('zone-bare')).length === 1),
    'every cell zone renders bare — no border or background of its own at rest');
  assert(cellSlots.every((s) => s.style.width === `${(1 / 17) * 100}%`),
    'every cell slot spans the full 1-unit pitch of the 17-wide board');
  // The scoping pins: the bare/square presentations are DECLARED by
  // the Railroad Ink cells and tiles, so nothing else in the gallery
  // picks them up.
  assert(findAll(splendorPanel, hasClass('zone-bare')).length === 0 &&
    findAll(componentsPanel, hasClass('zone-bare')).length === 0 &&
    findAll(nnPanel, hasClass('zone-bare')).length === 0,
    'no other gallery scene renders a bare zone — the fix reaches only the zones that declare it');
  assert(findAll(splendorPanel, hasClass('square')).length === 0,
    'no Splendor piece renders square — the tile shape is declared, never inferred');

  // Square tiles: placed tiles, hand tiles and specials render as
  // squares; the tray dice do not (they are dice).
  assert(pieceById(mid, 'p1-t0').classList.contains('square'),
    'a placed route tile renders square');
  assert(pieceById(mid, 'p1-h0').classList.contains('square'),
    'a hand tile renders square');
  assert(pieceById(mid, 'p1-sp-t-station-rail-arm').classList.contains('square'),
    'a special-route tile renders square');
  assert(findAll(mid, hasClass('die')).every((d) => !d.classList.contains('square')),
    'the tray dice do not take the tile shape');

  // The Overpass art (the end story's placed Overpass, P3's C4):
  // the railway runs CONTINUOUSLY under the highway — one
  // full-length rail path, drawn before the highway band, so the
  // band covers the rail's middle and the rail emerges the other
  // side (Tyler's correction, 17 Dec 2026). The earlier gapped
  // drawing — two rail segments stopping short of the band, which
  // read as two dead ends — must not come back.
  {
    const tile = pieceById(riSections[2], 'p3-t6');
    const img = findAll(tile, hasClass('piece-img'))[0];
    const raw = String(img.src);
    const svg = decodeURIComponent(raw.slice(raw.indexOf('utf8,') + 5));
    assert(svg.includes('d="M 98 50 L 2 50"'),
      'the overpass railway is one continuous path across the whole tile');
    assert(!svg.includes('L 69 50') && !svg.includes('M 31 50'),
      'the overpass railway has no gap segments — it does not stop short of the highway band');
    assert(svg.indexOf('M 98 50 L 2 50') < svg.indexOf('M 50 2 L 50 98'),
      'the railway is drawn before the highway, so the band covers the rail\u2019s middle — the train goes under the road');
  }

  // The specials are the standard edition's six (verified against
  // Tyler's physical board, brief D7): the fresh board's specials
  // row holds exactly those six tiles, and no tile anywhere on the
  // tab carries one of the removed wrong-edition patterns.
  {
    const freshKeys = piecesIn(riSections[0], 'p1-specials')
      .map((p) => p.dataset.pieceId.replace('p1-sp-', '')).sort();
    assert(freshKeys.join('|') ===
      'crossroads-highway|crossroads-railway|station-cross|station-cross-mixed|t-station-rail-arm|t-station-road-arm',
      `the fresh board's specials row holds the standard edition's six (found ${freshKeys.join(', ')})`);
    assert(findAll(riPanel, (n) => n.dataset &&
      /double-curve|dead-end|sp-t-station-railway|sp-t-station-highway/.test(n.dataset.pieceId || '')).length === 0,
      'no Double Curve, Dead End or three-end T-Station tile remains anywhere on the tab');
    assert(piecesIn(mid, 'p1-d2').length === 1,
      'the mid-game story\u2019s spent special (the Station Cross) sits on Tyler\u2019s grid at D2');
  }

  // Board backgrounds: every player frame carries the one generated
  // board asset at the declared grid-plus-margin rect, and the grid's
  // dressing — exits, centre outline — lives in that art: there are
  // no exit stub pieces and no tinted cells anywhere on the tab.
  const bgs = findAll(riPanel, hasClass('board-frame-bg'));
  assert(bgs.length === 3 * 4,
    `every Railroad Ink frame renders its background art (found ${bgs.length})`);
  assert(bgs.every((b) => String(b.style.backgroundImage).includes('data:image/svg+xml') &&
    String(b.style.backgroundImage).includes('%23cf3527')),
    'the background art is the generated board asset — its red central outline rides in the SVG');
  assert(bgs.every((b) => b.style.backgroundImage === bgs[0].style.backgroundImage),
    'all twelve frames share the one generated board asset');
  assert(bgs[0].style.left === `${((0.3 + 0.05) / 17) * 100}%` && bgs[0].style.top === `${((14.7 + 1.35) / 26) * 100}%` &&
    bgs[0].style.width === `${(8 / 17) * 100}%` && bgs[0].style.height === `${(8 / 26) * 100}%`,
    'the background is stamped in BOARD percentages — the frame\u2019s origin plus the declared grid-plus-margin rect, exactly as a slot is stamped');
  assert(bgs.every((b) => b.parentElement && b.parentElement.classList.contains('board-surface')),
    'every background art element is a direct child of the board surface — stamped in board geometry, not nested in a frame');
  assert(findAll(riPanel, hasClass('board-frame')).every((f) => findAll(f, hasClass('board-frame-bg')).length === 0),
    'no frame element contains background art — the padding-box inset that misaligned the grid (slot padding + frame border) is gone');
  {
    // Alignment, in the DOM's own numbers, for EVERY grid line —
    // not just the origin and pitch: the art's line at fraction
    // (50 + 100k)/800 of its rect lands on the k-th cell edge, for
    // all eight vertical and all eight horizontal lines, because
    // the art and the cell slots are now percentages of the one
    // board geometry, composed the same way. (The old pins composed
    // the art's percentages through the frame slot's, which is true
    // only if the frame element fills its slot exactly — in a real
    // browser its padding box is inset by the slot padding and the
    // frame border, and Tyler saw the drift.)
    const pct = (v) => parseFloat(v);
    const bg = bgs[0];
    const artL = pct(bg.style.left);
    const artT = pct(bg.style.top);
    const artW = pct(bg.style.width);
    const artH = pct(bg.style.height);
    const lineX = (k) => artL + ((50 + 100 * k) / 800) * artW;
    const lineY = (k) => artT + ((50 + 100 * k) / 800) * artH;
    const cols = 'abcdefg'.split('').map((c) => slotOf(riSections[0], `p1-${c}1`));
    const rows = [1, 2, 3, 4, 5, 6, 7].map((r) => slotOf(riSections[0], `p1-a${r}`));
    assert(cols.every((s, k) => Math.abs(lineX(k) - pct(s.style.left)) < 1e-6) &&
      Math.abs(lineX(7) - (pct(cols[6].style.left) + pct(cols[6].style.width))) < 1e-6,
      'every vertical grid line in the art lands exactly on the cell slots\u2019 left edges, and the border line on the last column\u2019s right edge');
    assert(rows.every((s, k) => Math.abs(lineY(k) - pct(s.style.top)) < 1e-6) &&
      Math.abs(lineY(7) - (pct(rows[6].style.top) + pct(rows[6].style.height))) < 1e-6,
      'every horizontal grid line in the art lands exactly on the cell slots\u2019 top edges, and the border line on the last row\u2019s bottom edge');
    // The red centre outline, in the same numbers: the rect the art
    // draws at 250..550 of 800 lands exactly on the central cells'
    // outer edges — C3's top-left corner to E5's bottom-right.
    const c3 = slotOf(riSections[0], 'p1-c3');
    const e3 = slotOf(riSections[0], 'p1-e3');
    const c5 = slotOf(riSections[0], 'p1-c5');
    assert(Math.abs(artL + (250 / 800) * artW - pct(c3.style.left)) < 1e-6 &&
      Math.abs(artL + (550 / 800) * artW - (pct(e3.style.left) + pct(e3.style.width))) < 1e-6 &&
      Math.abs(artT + (250 / 800) * artH - pct(c3.style.top)) < 1e-6 &&
      Math.abs(artT + (550 / 800) * artH - (pct(c5.style.top) + pct(c5.style.height))) < 1e-6,
      'the red centre outline lands exactly on the central cells\u2019 outer edges');
    // The exits live OUTSIDE the perimeter: decode the generated
    // asset and read its geometry — an 800×800 canvas whose grid
    // occupies 50..750, with one arrowhead polygon per exit and
    // every arrowhead point in the margin, never inside the grid a
    // placed tile fills.
    const encoded = String(bgs[0].style.backgroundImage);
    const svg = decodeURIComponent(encoded.slice(encoded.indexOf('utf8,') + 5).replace(/"\)$/, ''));
    assert(svg.includes('viewBox="0 0 800 800"'),
      'the background asset is an 800×800 canvas — the grid plus its half-cell margin');
    const heads = [...svg.matchAll(/<polygon points="([^"]+)"/g)]
      .map((m) => m[1].trim().split(/\s+/).map((pt) => pt.split(',').map(Number)));
    assert(heads.length === 12, `the background draws one exit arrowhead per exit (found ${heads.length})`);
    assert(heads.every((pts) => pts.every(([x, y]) => x <= 50 || x >= 750 || y <= 50 || y >= 750)),
      'every exit arrowhead sits outside the grid\u2019s border — an edge-cell tile can never cover one');
    assert(svg.indexOf('#cf3527') > svg.indexOf('#2f3338'),
      'the red centre outline is painted last in the background pass — no grid or border stroke in the same pass paints over a segment of it');
  }
  assert(findAll(riPanel, (n) => n.dataset && /-exit-/.test(n.dataset.pieceId || '')).length === 0,
    'no exit stub pieces remain — the exits are printed in the background');
  assert(findAll(riPanel, hasClass('pool-tinted')).length === 0,
    'no Railroad Ink cell carries a pool tint — the central outline is printed in the background, not tinted onto zones');
  assert(findAll(splendorPanel, hasClass('board-frame-bg')).length === 0 &&
    findAll(nnPanel, hasClass('board-frame-bg')).length === 0 &&
    findAll(componentsPanel, hasClass('board-frame-bg'))
      .every((b) => b.dataset.frameId === 'pg-f6' || b.dataset.frameId === 'pg-frame-live'),
    'no other gallery scene renders frame background art — on the Components tab it reaches only the Frame group\'s own demos (the art story and the playground frame), and it reaches only the frames that declare it');

  // The grid dressing is background art now: an empty exit cell
  // holds nothing at all (the printed exit shows through the bare
  // zone), and a placed tile fills its cell alone over the art.
  assert(piecesIn(riSections[0], 'p1-b1').length === 0,
    'the fresh board\u2019s B1 cell is empty — its exit is the background\u2019s printed track');
  assert(piecesIn(mid, 'p1-b1').map((p) => p.dataset.pieceId).join() === 'p1-t0',
    'a tile placed in B1 fills the cell alone, over the printed exit');

  // The scenes are live: tapping a hand tile floats the real piece
  // toolbar; its buttons genuinely re-orient the tile; a drag drops
  // the tile into a cell.
  const tap = (el) => {
    for (const fn of el.listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
  };
  tap(pieceById(mid, 'p1-h0'));
  let handTile = pieceById(mid, 'p1-h0');
  assert(handTile.classList.contains('selected'), 'tapping a hand tile selects it');
  const bar = findAll(handTile, hasClass('piece-toolbar'))[0];
  assert(!!bar, 'the real piece toolbar floats above the tapped tile');
  assert(findAll(bar, hasClass('piece-toolbar-btn')).map((b) => b.textContent).join('') === '⟲⟳⇋',
    'the toolbar offers rotate left, rotate right and flip — icons only');
  const press = (action) => {
    const btn = findAll(pieceById(mid, 'p1-h0'), hasClass('piece-toolbar-btn'))
      .find((b) => b.dataset.action === action);
    for (const fn of btn.listeners.click || []) fn({ stopPropagation() {}, preventDefault() {} });
  };
  press('rotate-right');
  handTile = pieceById(mid, 'p1-h0');
  let orient = findAll(handTile, hasClass('piece-orient'))[0];
  assert(!!orient && String(orient.style.transform).includes('rotate(90deg)'),
    'rotate-right genuinely turns the tile in place (its orientation wrapper rotates 90°)');
  assert(handTile.classList.contains('selected'),
    'the toolbar stays open after a press, so a tile can be turned twice in a row');
  press('flip');
  handTile = pieceById(mid, 'p1-h0');
  orient = findAll(handTile, hasClass('piece-orient'))[0];
  assert(!!orient && String(orient.style.transform).includes('scaleX(-1)'),
    'flip genuinely mirrors the tile in place');
  press('rotate-left');
  handTile = pieceById(mid, 'p1-h0');
  orient = findAll(handTile, hasClass('piece-orient'))[0];
  assert(!!orient && String(orient.style.transform) === 'rotate(0deg) scaleX(-1)',
    'rotate-left turns the tile back — facing 0 again, still flipped');
  const zone = findAll(slotOf(mid, 'p1-c3'), hasClass('zone'))[0];
  for (const fn of zone.listeners.dragover || []) fn({ preventDefault() {} });
  assert(zone.classList.contains('drop-target'),
    'dragging over a bare cell highlights it while dragging (its resting state stays clean)');
  for (const fn of zone.listeners.drop || []) fn({
    preventDefault() {},
    dataTransfer: { getData: () => JSON.stringify({ kind: 'piece', pieceId: 'p1-h1' }) },
  });
  assert(piecesIn(mid, 'p1-c3').map((p) => p.dataset.pieceId).join() === 'p1-h1',
    'dropping a hand tile on a cell moves it there');
  assert(piecesIn(mid, 'p1-hand').every((p) => p.dataset.pieceId !== 'p1-h1'),
    'the dropped tile leaves the hand');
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
