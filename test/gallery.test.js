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
assert(componentSections.length === 46,
  `the Components tab holds all 46 sections — the 37 catalogue sections plus the nine storybook kind groups (found ${componentSections.length})`);
const sectionByHeading = (text) =>
  componentSections.find((s) => findAll(s, (n) => n.tagName === 'H3').some((h) => h.textContent === text));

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
assert(spSections.length === 4, 'the Splendor tab shows four states (fresh deal, mid-game, late game, end game)');
assert(findAll(splendorPanel, hasClass('board-viewport')).length === 4,
  'each Splendor state renders a full board through the real board builder');
{
  // Regression: the four Splendor stories render the SAME fixture
  // board, but the board environment keys its live viewport by board
  // id — under the bare fixture id the stories (and Ninety-nine's,
  // which shares it) overwrote each other's live entry and the
  // Splendor canvases sat dead. Each rendered board must carry its
  // own instance id.
  const spIds = findAll(splendorPanel, hasClass('board-viewport')).map((vp) => vp.dataset.boardId);
  assert(spIds.length === 4 && new Set(spIds).size === 4 && spIds.every((id) => id.startsWith('table-board~')),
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
  for (const [i, sec] of spSections.entries()) {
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
// column, in the zone's declared sort order (points ascending within
// the colour). The columns fan vertically: cards cascade downward.
{
  const slotPieces = (section, id) => {
    const slot = findAll(section, hasClass('board-slot'))
      .find((s) => s.dataset.componentId === id);
    return slot ? findAll(slot, hasClass('piece')).map((el) => el.title) : [];
  };
  assert(slotPieces(spSections[2], 'p1-cards-emerald').join(',') === 'lb6,lb1',
    'the late-game emerald column holds Player 1\'s two emerald cards, points ascending (declared sort)');
  assert(slotPieces(spSections[2], 'p1-cards-sapphire').join(',') === 'lb5,lb0',
    'the late-game sapphire column holds Player 1\'s two sapphire cards, points ascending');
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
