// Board Game Sandbox — renderer unit tests (asset model).
//
// The renderer (web/render.js) is shared by the table page and the gallery.
// These tests pin the asset model Tyler approved on 14 Dec 2026:
//   - a prototype may declare an IMAGE (a path served from the app's own
//     static assets) — the piece renders the image, glyph as fallback;
//   - a prototype may declare a COLOUR — keyed to the prototype itself,
//     so two prototypes sharing a kind render different colours;
//   - card-shaped data (bonus / points / cost pips) is drawn as a card.
//
// render.js needs a DOM; jsdom isn't a dependency, so this file installs a
// minimal element shim — just the surface render.js touches.
//
// Run:  node test/render.test.js

import fs from 'node:fs';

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

// --- Minimal DOM shim --------------------------------------------------------
function makeEl(tag) {
  const classes = new Set();
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    // Plain property bag, plus the CSS custom-property surface the
    // renderer uses for the card tint (stored under the property name,
    // exactly where a real CSSStyleDeclaration would put it).
    style: {
      setProperty(k, v) { this[k] = v; },
      getPropertyValue(k) { return this[k] || ''; },
    },
    dataset: {},
    title: '',
    draggable: false,
    textContent: '',
    parentElement: null,
    listeners: {},
    classList: {
      add: (c) => classes.add(c),
      contains: (c) => classes.has(c),
    },
    appendChild(child) {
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
globalThis.document = {
  createElement: (tag) => makeEl(tag),
  createTextNode: (t) => ({ textContent: t }),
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

// Fire a click at an element and let it bubble up the parent chain,
// honouring stopPropagation — the slice of DOM event behaviour the
// tap-to-drop routing relies on.
function fireClick(el) {
  const ev = {
    type: 'click',
    stopped: false,
    stopPropagation() { this.stopped = true; },
    preventDefault() {},
  };
  for (let node = el; node && !ev.stopped; node = node.parentElement) {
    for (const fn of (node.listeners && node.listeners.click) || []) fn(ev);
  }
  return ev;
}

const {
  pieceEl, supplyPieceEl, supplyRowEl, pieceColor, isCardData, boardComponentEl, placedOnBoard, BOARD_UNIT,
  zoneComponentEl, gridComponentEl, isCardZone, tightCardLayout, CARD_W, CARD_H, CARD_PAD, CARD_GAP, hasZonePosition,
  zonePadPx, zoneDeclaresPad,
  poolColorOf, tightCardColumnLayout, FAN_STEP_FULL, FAN_MIN_STEP, cardStackLayout, STACK_STEP, frameEl, frameTitleText,
  dropTargetFor, ghostPieceEl, cardColor, lightTint, isPlayingCardData, zoneTitleText,
  sortValueAt, compareBySort, sortedPieces,
  seatOfComponent, componentDisplayLabel, counterRowEl,
  isDieData, dieFaceLabel, dieFaceOf,
  scorecardEl, scorecardSum, scorecardSumText, scorecardCellNumber,
  counterTileEl, seatSymbols, legendItems, turnPillText, statusText,
  boardColorOf, canvasColorOf, canvasImageOf, CANVAS_DEFAULT,
} = await import('../web/render.js');

// --- Image pieces ------------------------------------------------------------
const emerald = {
  id: 'g1', label: 'Emerald', kind: 'gem', color: '#1a9e54',
  image: '/assets/splendor/gems/emerald.svg', fromSupply: 'gem-emerald',
  location: { component: 'field', x: 0, y: 0 },
};
const gemEl = pieceEl(emerald);
const imgs = findAll(gemEl, (n) => n.tagName === 'IMG');
assert(imgs.length === 1 && imgs[0].src === '/assets/splendor/gems/emerald.svg',
  'a gem piece renders its declared image asset');
assert(gemEl.textContent === '', 'an image piece does not fall back to its label glyph');

// --- Declared colours are per-prototype --------------------------------------
const rubyGem = { kind: 'gem', label: 'Ruby', color: '#cf2e35' };
const sapphireGem = { kind: 'gem', label: 'Sapphire', color: '#2569c4' };
assert(pieceColor(rubyGem) === '#cf2e35' && pieceColor(sapphireGem) === '#2569c4',
  'two prototypes sharing kind "gem" keep their own declared colours');
assert(pieceEl({ ...rubyGem, id: 'g2', fromSupply: null, location: { component: 'f' } }).style.borderColor === '#cf2e35',
  'the rendered token border uses the declared colour');
const fallback = pieceColor({ kind: 'cross', label: '✕' });
assert(typeof fallback === 'string' && fallback.startsWith('#') && fallback !== '#cf2e35',
  'a prototype with no declared colour still gets a deterministic fallback colour');

// --- Card faces ----------------------------------------------------------------
const card = {
  id: 'c1', label: 'Tier II · Sapphire', kind: 'card', tier: 2, fromSupply: 'deck-2',
  bonus: { gem: 'sapphire', color: '#2569c4', image: '/assets/splendor/gems/sapphire.svg' },
  points: 2,
  cost: [
    { gem: 'sapphire', count: 3, color: '#2569c4', image: '/assets/splendor/gems/sapphire.svg' },
    { gem: 'ruby', count: 2, color: '#cf2e35', image: '/assets/splendor/gems/ruby.svg' },
  ],
  location: { component: 'tier-2-slot-1' },
};
assert(isCardData(card) && !isCardData(emerald), 'card data is detected from cost/points fields');
const cardEl = pieceEl(card);
assert(cardEl.classList.contains('card'), 'a card-shaped piece renders with the card class');
const pointsEls = findAll(cardEl, (n) => n.className === 'card-points');
assert(pointsEls.length === 1 && pointsEls[0].textContent === '2', 'the card shows its prestige points');
const bonusImgs = findAll(cardEl, (n) => n.className === 'card-bonus');
assert(bonusImgs.length === 1 && bonusImgs[0].src.endsWith('sapphire.svg'), 'the card shows its bonus gem icon');
const pips = findAll(cardEl, (n) => n.className === 'pip');
assert(pips.length === 2, 'the card shows one pip per cost colour');
const pipCounts = findAll(cardEl, (n) => n.className === 'pip-count').map((n) => String(n.textContent));
assert(pipCounts.includes('3') && pipCounts.includes('2'), 'pips carry their cost counts');

// --- Deck template ---------------------------------------------------------------
const deck = {
  kind: 'supply', id: 'deck-1', label: 'Tier I deck', remaining: 36,
  piece: { kind: 'card-back', label: 'Tier I', color: '#2e7d46', image: '/assets/splendor/backs/card-back-1.svg' },
  pieces: [card],
};
const deckEl = supplyPieceEl(deck);
assert(deckEl.className.includes('deck'), 'a stack supply template renders as a deck');
const backImgs = findAll(deckEl, (n) => n.tagName === 'IMG');
assert(backImgs.length === 1 && backImgs[0].src === '/assets/splendor/backs/card-back-1.svg',
  'the deck template shows the card-back image');

// --- Board canvas --------------------------------------------------------------
const canvasBoard = { kind: 'board', id: 'canvas', label: 'Canvas', width: 10, height: 6 };
const placedZone = { kind: 'zone', id: 'vault', label: 'Vault', at: { x: 3, y: 0, w: 4, h: 3 } };
const placedSupply = {
  kind: 'supply', id: 'gems', label: 'Gems', count: 4, remaining: 4,
  piece: { kind: 'gem', label: '◆', color: '#1a9e54' }, at: { x: 8, y: 3, w: 2, h: 3 },
};
const placedCounter = { kind: 'counter', id: 'score', label: 'Score', value: 0, at: { x: 0, y: 0, w: 2, h: 2 } };
const panelCounter = { kind: 'counter', id: 'panel-score', label: 'Panel score', value: 0 };
assert(placedOnBoard(placedZone, canvasBoard) && placedOnBoard(placedSupply, canvasBoard),
  'components with an `at` are placed on the board');
assert(placedOnBoard(placedCounter, canvasBoard),
  'a counter WITH a declared `at` is placed on the board (the canvas evolution — it renders as a tile)');
assert(!placedOnBoard(panelCounter, canvasBoard),
  'a counter with no `at` stays unplaced — it belongs to the panel/sheet, as counters always have');
assert(!placedOnBoard({ kind: 'zone', id: 'loose', label: 'Loose' }, canvasBoard),
  'a component with no `at` stays unplaced (stacked rendering)');
assert(!placedOnBoard({ ...placedZone, at: { x: 0, y: 0, w: 2, h: 2, board: 'other' } }, canvasBoard),
  'an `at` naming a different board does not place on this one');

const emptyView = { piecesAt: () => [], ghostsAt: () => [], removedAt: () => [] };
const boardEl = boardComponentEl(canvasBoard, [canvasBoard, placedZone, placedSupply, placedCounter], emptyView);
assert(boardEl.classList.contains('board-viewport'), 'a board renders as a viewport');
const surface = findAll(boardEl, (n) => n.classList.contains('board-surface'))[0];
assert(surface && surface.style.width === `${10 * BOARD_UNIT}px` && surface.style.height === `${6 * BOARD_UNIT}px`,
  'the surface is sized from the board\'s declared units');
const slots = findAll(boardEl, (n) => n.classList.contains('board-slot'));
assert(slots.length === 3, 'the placed components get slots — zone, supply and the placed counter alike');
const counterSlot = slots.find((s) => s.dataset.componentId === 'score');
const counterTile = counterSlot && findAll(counterSlot, (n) => n.classList.contains('counter-tile'))[0];
assert(!!counterTile && counterTile.dataset.counterId === 'score',
  'a placed counter renders in its slot as a counter tile carrying the playback tick hooks');
const tileValue = counterTile && findAll(counterTile, (n) => n.classList.contains('counter-value'))[0];
assert(!!tileValue && String(tileValue.textContent) === '0', 'the counter tile shows the counter\'s value');
const zoneSlot = slots.find((s) => s.dataset.componentId === 'vault');
assert(zoneSlot && zoneSlot.style.left === '30%' && zoneSlot.style.top === '0%' &&
  zoneSlot.style.width === '40%' && zoneSlot.style.height === '50%',
  'a slot sits at its declared position and size on the board');
const supplySlot = slots.find((s) => s.dataset.componentId === 'gems');
assert(supplySlot && supplySlot.style.left === '80%' && supplySlot.style.top === '50%',
  'a placed supply gets its slot too');
for (const cls of ['board-zoom-in', 'board-zoom-out', 'board-zoom-fit']) {
  assert(findAll(boardEl, (n) => n.classList.contains(cls)).length === 1, `the board has a ${cls} control`);
}
const zoomedEl = boardComponentEl(canvasBoard, [placedZone], emptyView, {
  boardTransform: () => ({ tx: 5, ty: 7, scale: 1.5 }),
});
const zoomedSurface = findAll(zoomedEl, (n) => n.classList.contains('board-surface'))[0];
assert(zoomedSurface.style.transform === 'translate(5px, 7px) scale(1.5)',
  'the surface carries the viewport transform the app gives it');
const zoomLevel = findAll(zoomedEl, (n) => n.classList.contains('board-zoom-level'))[0];
assert(zoomLevel && zoomLevel.textContent === '150%', 'the zoom level label follows the transform');

// --- The canvas colour (Tyler, 18 Dec 2026) --------------------------------------
// The surface declaration — Tyler's "mat" — lives at the SETUP
// level (`canvasColor`, with an optional `canvasImage` over it);
// undeclared, the canvas is CREAM #f3eddc — the colour the boards
// rendered in before the colour was customisable (felt green held
// the default for a few hours and was reverted the same day). The
// surface paints in the resolved colour and the viewport around
// it matches, so board and surround read as one continuous table
// surface. A board's own `color` is the LEGACY form of the
// declaration (it was the home for a few hours): still read, under
// the setup colour, so a draft that carries one loses nothing.
assert(CANVAS_DEFAULT === '#f3eddc', 'the undeclared canvas colour is cream #f3eddc');
assert(boardColorOf(canvasBoard) === CANVAS_DEFAULT,
  'a board declaring no colour resolves to cream');
assert(boardColorOf({ ...canvasBoard, color: '#7a2233' }) === '#7a2233',
  'a declared board colour wins over the cream default');
assert(boardColorOf({ ...canvasBoard, color: '' }) === CANVAS_DEFAULT,
  'an empty board colour declaration falls back to cream');
assert(boardEl.style.background === CANVAS_DEFAULT &&
  surface.style.backgroundColor === CANVAS_DEFAULT,
  'the undeclared board paints its viewport and its surface in cream');
{
  const redEl = boardComponentEl({ ...canvasBoard, color: '#7a2233' }, [placedZone], emptyView);
  const redSurface = findAll(redEl, (n) => n.classList.contains('board-surface'))[0];
  assert(redEl.style.background === '#7a2233' && redSurface.style.backgroundColor === '#7a2233',
    'a board declaring a (legacy) colour paints its viewport and its surface in that colour');
}
// The resolution order: setup colour → board legacy colour → cream.
assert(canvasColorOf('#123456', { ...canvasBoard, color: '#7a2233' }) === '#123456',
  'the setup-level canvas colour wins over a board\'s legacy colour');
assert(canvasColorOf(undefined, { ...canvasBoard, color: '#7a2233' }) === '#7a2233',
  'with no setup colour, a board\'s legacy colour still resolves (the fallback)');
assert(canvasColorOf('', canvasBoard) === CANVAS_DEFAULT && canvasColorOf(undefined, undefined) === CANVAS_DEFAULT,
  'with neither declared, the canvas colour is cream');
assert(canvasImageOf(undefined) === null && canvasImageOf('') === null &&
  canvasImageOf('data:image/png;base64,xx') === 'data:image/png;base64,xx',
  'the canvas image resolves only from a non-empty setup declaration');
{
  // The setup colour reaches the surface through the host's env.
  const envEl = boardComponentEl(canvasBoard, [placedZone], emptyView, { canvasColor: '#123456' });
  const envSurface = findAll(envEl, (n) => n.classList.contains('board-surface'))[0];
  assert(envEl.style.background === '#123456' && envSurface.style.backgroundColor === '#123456',
    'a setup colour passed by the host paints viewport and surface');
}
{
  // Image + colour together: the image covers the canvas itself,
  // the colour frames it (viewport, and the surface underneath).
  const imgEl = boardComponentEl(canvasBoard, [placedZone], emptyView,
    { canvasColor: '#123456', canvasImage: 'data:image/png;base64,xx' });
  const imgSurface = findAll(imgEl, (n) => n.classList.contains('board-surface'))[0];
  assert(imgSurface.style.backgroundImage.includes('data:image/png;base64,xx') &&
    imgSurface.style.backgroundColor === '#123456' &&
    imgEl.style.background === '#123456',
    'a setup image paints the surface while its colour frames the canvas');
}

// --- Tight card zones ------------------------------------------------------------
// On a board, a zone that holds cards lines them up in a neat row inside
// its declared slot; the frame is the slot at all times — a zone's size
// comes from its own declaration alone, never from its contents (Tyler,
// 18 Dec 2026: no authority — zone and contents are independent). Off a
// board, and for non-card zones, rendering is unchanged. The layout
// function below still reports the row's own extent and step — the
// arrangement math the row is placed with.
assert(tightCardLayout(1, 500).width === CARD_PAD * 2 + CARD_W &&
  tightCardLayout(1, 500).height === CARD_PAD * 2 + CARD_H,
  'tight layout: one card\'s row extent is exactly card size plus padding');
assert(tightCardLayout(0, 500).width === CARD_PAD * 2 + CARD_W,
  'tight layout: an empty row still spans one card (the drop target)');
assert(tightCardLayout(3, 500).width === CARD_PAD * 2 + CARD_W + 2 * (CARD_W + 6),
  'tight layout: a row of cards spreads at full card spacing while it fits');
{
  const fanned = tightCardLayout(10, 300);
  assert(fanned.width <= 300 && fanned.width > CARD_PAD * 2 + CARD_W && fanned.step < CARD_W,
    'tight layout: a long row fans (shrinking step) to stay inside its maximum width');
  assert(tightCardLayout(100, 200).width === 200,
    'tight layout: the row never exceeds its declared maximum, however many cards');
}
assert(isCardZone({ holds: 'card' }, []) && !isCardZone({}, []) &&
  isCardZone({}, [card]) && !isCardZone({}, [emerald]),
  'card zones are known by designation (holds: "card") or by the card-shaped pieces in them');

const viewWith = (byComp) => ({
  piecesAt: (id) => byComp[id] || [],
  ghostsAt: () => [],
  removedAt: () => [],
});
const zoneElOf = (wrap) => findAll(wrap, (n) => n.classList.contains('zone'))[0];
const tightBoard = { kind: 'board', id: 'tb', label: 'Tight board', width: 16, height: 8 };
const emptySlot = { kind: 'zone', id: 'slot-e', label: 'Empty slot', holds: 'card', at: { x: 0, y: 0, w: 2.5, h: 3.5 } };
const filledSlot = { kind: 'zone', id: 'slot-f', label: 'Filled slot', at: { x: 3, y: 0, w: 2.5, h: 3.5 } };
const boughtZone = { kind: 'zone', id: 'bought', label: 'Bought', holds: 'card', at: { x: 0, y: 4, w: 13, h: 3.5 } };
const tokenZone = { kind: 'zone', id: 'tokens-z', label: 'Tokens', at: { x: 6, y: 0, w: 4, h: 3.5 } };
const inZone = (piece, compId, i) => ({ ...piece, id: `${piece.id}-${compId}-${i}`, location: { component: compId } });
const fiveCards = [0, 1, 2, 3, 4].map((i) => inZone(card, 'bought', i));
const tightView = viewWith({
  'slot-f': [inZone(card, 'slot-f', 0)],
  bought: fiveCards,
  'tokens-z': [inZone(emerald, 'tokens-z', 0)],
});
const tightBoardEl = boardComponentEl(tightBoard,
  [tightBoard, emptySlot, filledSlot, boughtZone, tokenZone], tightView);
const slotOf = (id) => findAll(tightBoardEl, (n) => n.classList.contains('board-slot'))
  .find((s) => s.dataset.componentId === id);
const emptyZoneEl = zoneElOf(slotOf('slot-e'));
assert(emptyZoneEl.classList.contains('zone-tight') &&
  emptyZoneEl.style.width === '116px' && emptyZoneEl.style.height === '164px',
  'an empty designated card slot on a board renders at its declared slot size');
const filledZoneEl = zoneElOf(slotOf('slot-f'));
assert(filledZoneEl.classList.contains('zone-tight') && filledZoneEl.style.width === '116px' &&
  filledZoneEl.style.height === '164px',
  'a board slot holding one card keeps the same declared box (known from the card data alone)');
const boughtEl = zoneElOf(slotOf('bought'));
assert(boughtEl.classList.contains('zone-tight') &&
  boughtEl.style.width === '620px' && boughtEl.style.height === '164px',
  'an accumulating card zone keeps its declared box however many cards land in it');
const boughtCards = findAll(boughtEl, (n) => n.classList.contains('card'));
assert(boughtCards.length === 5 && boughtCards[1].style.left === `${CARD_PAD + CARD_W + 6}px`,
  'cards in a tight zone line up in a neat row at card spacing');
const tokenZoneEl = zoneElOf(slotOf('tokens-z'));
assert(!tokenZoneEl.classList.contains('zone-tight') && !tokenZoneEl.style.width,
  'a board zone holding non-card pieces keeps the loose rendering');
const offBoard = zoneElOf(zoneComponentEl(filledSlot, tightView));
assert(!offBoard.classList.contains('zone-tight'),
  'the same card zone off a board keeps the stacked (non-tight) rendering');

// --- Zone size independence (regression) ---------------------------------------
// No authority: a zone's rendered size comes from its own declaration
// alone and an item's from its own — adding or removing an item changes
// NEITHER (Tyler, 18 Dec 2026). Before the fix the tight frame hugged
// its contents: an accumulating card zone grew card by card (98px at
// one card, 282px at five in a 300px slot), a contents-inferred zone
// flipped from its slot size to the hug on the first card, and the
// Splendor nobles row shrank from 282px to 190px when a noble left.
// Here every board zone kind is filled one item at a time and its box
// is measured at every step.
{
  const slot = { w: 300, h: 200 };
  const boxOf = (comp, pieces) => {
    const wrap = zoneComponentEl(comp,
      { piecesAt: (id) => (id === comp.id ? pieces : []), ghostsAt: () => [], removedAt: () => [], seats: [] },
      null, { slot });
    const zone = zoneElOf(wrap);
    return {
      w: zone.style.width || `${slot.w}px`,
      h: zone.style.height || `${slot.h}px`,
      tight: zone.classList.contains('zone-tight'),
      cardBoxes: findAll(zone, (n) => n.classList.contains('piece'))
        .map((el) => `${el.style.width || ''}x${el.style.height || ''}`),
    };
  };
  const kinds = [
    ['a designated card zone (tight frame)', { kind: 'zone', id: 'rk-tight', label: 'Tight', holds: 'card' },
      (i) => ({ ...card, id: `rk-t-${i}`, location: { component: 'rk-tight' } })],
    ['a contents-inferred card zone', { kind: 'zone', id: 'rk-inf', label: 'Inferred' },
      (i) => ({ ...card, id: `rk-i-${i}`, location: { component: 'rk-inf' } })],
    ['a vertical fan zone', { kind: 'zone', id: 'rk-fan', label: 'Fan', fan: 'vertical' },
      (i) => ({ ...card, id: `rk-f-${i}`, location: { component: 'rk-fan' } })],
    ['a vertical stack zone', { kind: 'zone', id: 'rk-stack', label: 'Stack', stack: 'vertical' },
      (i) => ({ ...card, id: `rk-s-${i}`, location: { component: 'rk-stack' } })],
    ['a plain flow-grid zone', { kind: 'zone', id: 'rk-grid', label: 'Grid' },
      (i) => ({ ...emerald, id: `rk-g-${i}`, location: { component: 'rk-grid' } })],
  ];
  for (const [label, comp, make] of kinds) {
    const pieces = [];
    const boxes = [];
    for (let n = 0; n <= 5; n++) {
      boxes.push(boxOf(comp, pieces));
      pieces.push(make(n));
    }
    assert(boxes.every((b) => b.w === '300px' && b.h === '200px'),
      `${label} renders at its declared slot size at every count 0-5 (got ${boxes.map((b) => `${b.w}x${b.h}`).join(', ')})`);
    assert(boxes.slice(1).every((b) => b.cardBoxes.every((s) => s === 'x')),
      `${label}: its items carry no zone-derived size of their own`);
  }
  // The tray's empty-header exception: a dice tray (title suppressed)
  // must not gain a header element when a die lands in it — in a board
  // slot the header's strip comes out of the zone's own height.
  const trayComp = { kind: 'zone', id: 'rk-tray', label: 'Tray', tray: true, title: false };
  const die = { id: 'rk-d1', kind: 'die', label: 'D6', face: 3, faces: [1, 2, 3, 4, 5, 6], location: { component: 'rk-tray' } };
  const trayTitles = (pieces) => findAll(
    zoneComponentEl(trayComp,
      { piecesAt: (id) => (id === 'rk-tray' ? pieces : []), ghostsAt: () => [], removedAt: () => [], seats: [] }),
    (n) => n.classList.contains('component-title')).length;
  assert(trayTitles([]) === 0 && trayTitles([die]) === 0,
    'a dice tray with a suppressed title grows no header when a die lands in it');
}

// --- Zone auto-arrangement -----------------------------------------------------
// Pieces that arrive in a zone WITHOUT an in-zone position (no x/y
// fractions — tap-to-place drops, tokens a player takes into a pool) flow
// into a wrapping grid inside the zone instead of piling onto a fallback
// spot. Pieces carrying a position keep it exactly, and ghosts of pending
// GM turns follow the same rule.
assert(hasZonePosition({ location: { component: 'z', x: 0.5, y: 0.4 } }) &&
  !hasZonePosition({ location: { component: 'z' } }) &&
  !hasZonePosition({ location: { component: 'z', x: 0.5 } }),
  'a zone position needs both in-zone fractions');
const poolZone = { kind: 'zone', id: 'pool', label: 'Player 1 — gem pool' };
const poolPieces = [
  { ...emerald, id: 'pg1', location: { component: 'pool' } },
  { ...rubyGem, id: 'pg2', location: { component: 'pool' } },
  { ...sapphireGem, id: 'pg3', location: { component: 'pool' } },
  { ...emerald, id: 'pg4', location: { component: 'pool', x: 0.5, y: 0.4 } },
];
const poolGhost = { piece: { ...emerald, id: 'pg5', location: { component: 'pool' } }, own: true, actor: 'Tyler' };
const poolView = {
  piecesAt: (id) => (id === 'pool' ? poolPieces : []),
  ghostsAt: (id) => (id === 'pool' ? [poolGhost] : []),
  removedAt: () => [],
};
const poolEl = zoneElOf(zoneComponentEl(poolZone, poolView));
const grid = findAll(poolEl, (n) => n.classList.contains('zone-grid'))[0];
assert(!!grid, 'a zone holding unpositioned pieces renders the auto-arrangement grid');
const gridPieces = grid ? findAll(grid, (n) => n.classList.contains('piece')) : [];
assert(gridPieces.length === 4, 'the unpositioned pieces flow into the grid (3 pieces + 1 ghost)');
assert(gridPieces.every((el) => !el.style.left && !el.style.top),
  'grid pieces carry no absolute spot of their own');
assert(gridPieces.filter((el) => el.classList.contains('ghost')).length === 1,
  'a pending ghost is arranged in the grid too, where approval would leave it');
const directPieces = poolEl.children.filter((n) => n.classList && n.classList.contains('piece'));
assert(directPieces.length === 1 && directPieces[0].style.left === '50%' && directPieces[0].style.top === '40%',
  'a piece carrying an in-zone position keeps it, outside the grid');
const fieldOnlyView = {
  piecesAt: () => [{ ...emerald, id: 'fp1', location: { component: 'field', x: 0.3, y: 0.35 } }],
  ghostsAt: () => [], removedAt: () => [],
};
const fieldOnlyEl = zoneElOf(zoneComponentEl({ kind: 'zone', id: 'field', label: 'Field' }, fieldOnlyView));
assert(findAll(fieldOnlyEl, (n) => n.classList.contains('zone-grid')).length === 0,
  'a zone whose pieces all carry positions renders no grid (dealt pieces unchanged)');
// On a board, a gem pool (a non-card zone) arranges its tokens in the
// grid inside its slot — it is not a tight card frame.
const poolBoard = { kind: 'board', id: 'b-pool', label: 'Pool board', width: 16, height: 8 };
const boardPoolZone = { kind: 'zone', id: 'pool', label: 'Player 1 — gem pool', at: { x: 0, y: 0, w: 7.5, h: 3.5 } };
const poolBoardEl = boardComponentEl(poolBoard, [poolBoard, boardPoolZone], {
  piecesAt: (id) => (id === 'pool' ? poolPieces.slice(0, 3) : []),
  ghostsAt: () => [], removedAt: () => [],
});
const poolSlot = findAll(poolBoardEl, (n) => n.classList.contains('board-slot'))
  .find((s) => s.dataset.componentId === 'pool');
const poolZoneEl = poolSlot && zoneElOf(poolSlot);
assert(!!poolZoneEl && !poolZoneEl.classList.contains('zone-tight') &&
  findAll(poolZoneEl, (n) => n.classList.contains('zone-grid')).length === 1,
  'on a board, a gem pool zone arranges its tokens in the grid (not a tight card frame)');

// --- Zone internal padding (`pad`) and border placement (`border`) -------------
// A zone may declare `pad` — internal padding in board units, the
// inset between its edge and the items LAID OUT inside it (the tight
// card frame, the fans, the stack, the flow grid). Declared, it
// replaces the built-in default inset; undeclared, every layout runs
// with the default and renders exactly as before. Positioned pieces
// are exempt — they keep their spots. A zone may also declare
// `border: 'front'` to draw its border OVER its contents (an overlay
// ring appended as the zone's last child); undeclared and 'behind'
// render the element's own border under the contents, as always.
assert(JSON.stringify(tightCardLayout(4, 300)) === JSON.stringify(tightCardLayout(4, 300, CARD_PAD)) &&
  JSON.stringify(tightCardColumnLayout(4, 300)) === JSON.stringify(tightCardColumnLayout(4, 300, CARD_PAD)) &&
  JSON.stringify(cardStackLayout(4)) === JSON.stringify(cardStackLayout(4, CARD_PAD)),
  'the card layouts with no pad argument are the layouts at the default pad (undeclared renders identically)');
assert(tightCardLayout(1, 500, 24).width === 24 * 2 + CARD_W &&
  tightCardLayout(1, 500, 24).height === 24 * 2 + CARD_H,
  'a declared pad replaces the tight frame inset');
assert(tightCardColumnLayout(3, 1000, 24).height === 24 * 2 + CARD_H + 2 * FAN_STEP_FULL &&
  cardStackLayout(2, 24).height === 24 * 2 + 2 * CARD_H + CARD_GAP,
  'a declared pad replaces the fan and stack insets');
assert(zonePadPx({}) === CARD_PAD && zonePadPx({ pad: 0.5 }) === 0.5 * BOARD_UNIT &&
  zonePadPx({ pad: 0 }) === 0 && zonePadPx({ pad: -2 }) === CARD_PAD &&
  zonePadPx({ pad: 'wide' }) === CARD_PAD && zoneDeclaresPad({ pad: 0 }) && !zoneDeclaresPad({}),
  'zonePadPx: board units to px, a declared 0 honoured, invalid values fall back to the default');

const padBoard = { kind: 'board', id: 'tb-pad', label: 'Pad board', width: 16, height: 8 };
const shopSlot = (extra) => ({
  kind: 'zone', id: 'shop-p', label: 'Shop slot', holds: 'card',
  at: { x: 0, y: 0, w: 2.5, h: 3.5 }, ...extra,
});
const shopElOf = (zone) => {
  const el = boardComponentEl(padBoard, [padBoard, zone],
    viewWith({ 'shop-p': [inZone(card, 'shop-p', 0)] }));
  const slot = findAll(el, (n) => n.classList.contains('board-slot'))
    .find((s) => s.dataset.componentId === 'shop-p');
  return zoneElOf(slot);
};
const shopDefaultEl = shopElOf(shopSlot({}));
const shopDefaultCard = findAll(shopDefaultEl, (n) => n.classList.contains('card'))[0];
assert(shopDefaultEl.style.width === `${2.5 * BOARD_UNIT - 4}px` &&
  shopDefaultEl.style.height === `${3.5 * BOARD_UNIT - 4}px` &&
  shopDefaultCard.style.left === `${CARD_PAD}px` &&
  shopDefaultCard.style.top === `${CARD_PAD}px`,
  'an undeclared shop slot insets its card by the built-in default (the frame is the slot)');
const shopPadEl = shopElOf(shopSlot({ pad: 0.5 }));
const shopPadCard = findAll(shopPadEl, (n) => n.classList.contains('card'))[0];
assert(shopPadEl.style.width === `${2.5 * BOARD_UNIT - 4}px` && shopPadEl.style.height === `${3.5 * BOARD_UNIT - 4}px` &&
  shopPadCard.style.left === '24px' && shopPadCard.style.top === '24px',
  'pad: 0.5 insets the shop card by half a board unit (24px) instead — the frame stays its slot');

const fanElOf = (zone, count) => {
  const cards = Array.from({ length: count }, (_, i) => inZone(card, zone.id, i));
  const el = boardComponentEl(padBoard, [padBoard, zone], viewWith({ [zone.id]: cards }));
  const slot = findAll(el, (n) => n.classList.contains('board-slot'))
    .find((s) => s.dataset.componentId === zone.id);
  return zoneElOf(slot);
};
const fanBase = { kind: 'zone', id: 'fan-p', label: 'Fan', holds: 'card', fan: 'vertical', at: { x: 0, y: 0, w: 2.4, h: 6 } };
const fanDefaultCards = findAll(fanElOf(fanBase, 2), (n) => n.classList.contains('card'));
assert(fanDefaultCards[0].style.left === '13px' && fanDefaultCards[0].style.top === `${CARD_PAD}px` &&
  fanDefaultCards[1].style.top === `${CARD_PAD + FAN_STEP_FULL}px`,
  'an undeclared vertical fan cascades from the built-in default inset');
const fanPadCards = findAll(fanElOf({ ...fanBase, pad: 0.5 }, 2), (n) => n.classList.contains('card'));
assert(fanPadCards[0].style.left === '24px' && fanPadCards[0].style.top === '24px' &&
  fanPadCards[1].style.top === `${24 + FAN_STEP_FULL}px`,
  'pad: 0.5 moves the vertical fan cascade in by half a board unit');
const stackBase = { kind: 'zone', id: 'stack-p', label: 'Stack', holds: 'card', stack: 'vertical', at: { x: 0, y: 0, w: 2.4, h: 8.25 } };
const stackDefaultCards = findAll(fanElOf(stackBase, 2), (n) => n.classList.contains('card'));
assert(stackDefaultCards[0].style.top === `${CARD_PAD}px` &&
  stackDefaultCards[1].style.top === `${CARD_PAD + STACK_STEP}px`,
  'an undeclared vertical stack starts at the built-in default inset');
const stackPadCards = findAll(fanElOf({ ...stackBase, pad: 0.5 }, 2), (n) => n.classList.contains('card'));
assert(stackPadCards[0].style.top === '24px' &&
  stackPadCards[1].style.top === `${24 + STACK_STEP}px`,
  'pad: 0.5 moves the vertical stack in by half a board unit');

assert(!grid.style.padding, 'an undeclared zone\'s flow grid carries no inline padding (the CSS default stands)');
const padPoolEl = zoneElOf(zoneComponentEl(
  { kind: 'zone', id: 'pool-p', label: 'Padded pool', pad: 0.25 },
  { piecesAt: (id) => (id === 'pool-p' ? [{ ...emerald, id: 'pp1', location: { component: 'pool-p' } }] : []),
    ghostsAt: () => [], removedAt: () => [] }));
const padGrid = findAll(padPoolEl, (n) => n.classList.contains('zone-grid'))[0];
assert(!!padGrid && padGrid.style.padding === '12px',
  'pad: 0.25 insets the flow grid by a quarter board unit (12px)');
const padFieldEl = zoneElOf(zoneComponentEl(
  { kind: 'zone', id: 'field-p', label: 'Field', pad: 1 },
  { piecesAt: () => [{ ...emerald, id: 'pf1', location: { component: 'field-p', x: 0.3, y: 0.35 } }],
    ghostsAt: () => [], removedAt: () => [] }));
const padFieldPiece = findAll(padFieldEl, (n) => n.classList.contains('piece'))[0];
assert(padFieldPiece.style.left === '30%' && padFieldPiece.style.top === '35%',
  'a piece carrying its own position keeps its spot exactly in a padded zone (padding governs laid-out items only)');

const isOverlay = (n) => n.classList.contains('zone-border-overlay');
assert(findAll(poolEl, isOverlay).length === 0 && !poolEl.classList.contains('zone-border-front'),
  'an undeclared zone has no border overlay — its border sits under its contents, as always');
const behindEl = zoneElOf(zoneComponentEl({ kind: 'zone', id: 'bz-b', label: 'Behind', border: 'behind' }, viewWith({})));
assert(findAll(behindEl, isOverlay).length === 0 && !behindEl.classList.contains('zone-border-front'),
  'border: "behind" renders exactly like undeclared');
const frontEl = zoneElOf(zoneComponentEl({ kind: 'zone', id: 'bz-f', label: 'Front', border: 'front' }, viewWith({})));
const frontRings = findAll(frontEl, isOverlay);
assert(frontRings.length === 1 && frontEl.classList.contains('zone-border-front') &&
  frontEl.children[frontEl.children.length - 1] === frontRings[0],
  'border: "front" appends the overlay ring as the zone\'s last child — it paints over every piece');
const shopFrontEl = shopElOf(shopSlot({ border: 'front' }));
assert(findAll(shopFrontEl, isOverlay).length === 1,
  'border: "front" rings a board slot zone too (the tight frame path)');
const shopBehindEl = shopElOf(shopSlot({ border: 'behind' }));
assert(findAll(shopBehindEl, isOverlay).length === 0 && !shopBehindEl.classList.contains('zone-border-front'),
  'border: "behind" on a board slot zone appends no ring either — the tight frame\'s contents paint over its border');

// --- Zone rendering mode (`contains`) -------------------------------------------
// A zone's mode (Tyler, 18 Dec 2026): undeclared, the zone is
// GUIDANCE — its items paint over it and may spill past its edge
// whole; the renderer stamps NO clipping class and no zone rule
// cuts them (the computed clip itself is pinned in
// clientcascade.test.js, which loads the real stylesheet).
// `contains: true` opts into the other mode: the zone carries
// .zone-contains, whose overflow rule cuts its items at its edge —
// on every render path, stamped once in zoneComponentEl.
assert(!shopDefaultEl.classList.contains('zone-contains') &&
  !zoneElOf(zoneComponentEl({ kind: 'zone', id: 'md-g', label: 'Guide' }, viewWith({}))).classList.contains('zone-contains'),
  'an undeclared zone carries no contains class — it is guidance, on the tight path and the generic path alike');
assert(!zoneElOf(zoneComponentEl({ kind: 'zone', id: 'md-f', label: 'False', contains: false }, viewWith({}))).classList.contains('zone-contains'),
  'contains: false renders exactly like undeclared (guidance)');
const containsGenericEl = zoneElOf(zoneComponentEl({ kind: 'zone', id: 'md-c', label: 'Box', contains: true }, viewWith({})));
assert(containsGenericEl.classList.contains('zone-contains'),
  'contains: true stamps the contains class on the generic path');
assert(shopElOf(shopSlot({ contains: true })).classList.contains('zone-contains'),
  'contains: true stamps the contains class on the tight frame path');
assert(fanElOf({ ...fanBase, contains: true }, 2).classList.contains('zone-contains') &&
  fanElOf({ ...stackBase, contains: true }, 2).classList.contains('zone-contains'),
  'contains: true stamps the contains class on the fan and stack paths too — one switch, every path');

// --- Zone sort order ---------------------------------------------------------
// A zone may declare `sort` — an ordered list of keys read from each
// piece's data (plain field paths, dotted paths, or { key, order } when
// the key's values need a declared canonical order). The arrangement the
// zone renders — the auto-arrangement grid and the tight-card fan —
// lines pieces up in that order. Display only: stored state is never
// touched, positioned pieces are exempt, equal keys are stable, and a
// zone with no declaration renders exactly as before.
assert(sortValueAt({ bonus: { gem: 'ruby' } }, 'bonus.gem') === 'ruby' &&
  sortValueAt({ points: 2 }, 'points') === 2 &&
  sortValueAt({ bonus: {} }, 'bonus.gem') === undefined &&
  sortValueAt({}, 'bonus.gem') === undefined,
  'sort keys read plain and dotted field paths from piece data');
const colourSpec = [{ key: 'bonus.gem', order: ['emerald', 'sapphire', 'ruby'] }, 'points', 'tier'];
const mkCard = (id, gem, points, tier) => ({
  id, kind: 'card', label: id, tier, points,
  bonus: { gem, color: '#000000', image: '' },
  cost: [], location: { component: 'bought' },
});
{
  const pile = [
    mkCard('k1', 'ruby', 2, 2), mkCard('k2', 'emerald', 3, 3), mkCard('k3', 'ruby', 1, 1),
    mkCard('k4', 'sapphire', 0, 1), mkCard('k5', 'emerald', 3, 2), mkCard('k6', 'emerald', 3, 3),
  ];
  const sorted = sortedPieces(pile, colourSpec);
  assert(sorted.map((p) => p.id).join(',') === 'k5,k2,k6,k4,k3,k1',
    'sortedPieces orders by the declared colour order, then points, then tier');
  assert(pile.map((p) => p.id).join(',') === 'k1,k2,k3,k4,k5,k6',
    'sortedPieces returns a new array — the stored order is never mutated');
  assert(sortedPieces(pile, null).map((p) => p.id).join(',') === 'k1,k2,k3,k4,k5,k6' &&
    sortedPieces(pile, []).map((p) => p.id).join(',') === 'k1,k2,k3,k4,k5,k6',
    'with no sort declaration the given order comes back unchanged');
}
{
  // Stability: pieces equal on every key keep their arrival order.
  const tied = [mkCard('t1', 'ruby', 2, 2), mkCard('t2', 'ruby', 2, 2), mkCard('t3', 'ruby', 2, 2)];
  assert(sortedPieces(tied, colourSpec).map((p) => p.id).join(',') === 't1,t2,t3',
    'pieces equal on every sort key keep their arrival order (stable)');
  // A piece missing a key settles after pieces that carry it (a noble
  // tile among bought cards: no bonus at all).
  const noble = { id: 'n1', kind: 'noble', label: 'Noble 1', points: 3, cost: [], location: { component: 'bought' } };
  assert(sortedPieces([noble, mkCard('c1', 'onyx', 0, 1)], colourSpec).map((p) => p.id).join(',') === 'c1,n1',
    'a piece missing the sort key settles after pieces that carry it');
  // A value missing from a declared order list settles after listed ones.
  assert(compareBySort(mkCard('u1', 'gold', 0, 1), mkCard('u2', 'ruby', 5, 3), colourSpec) > 0,
    'a value absent from the declared order list sorts after listed values');
  // Numeric keys compare numerically, not lexically.
  assert(compareBySort({ points: 10 }, { points: 9 }, ['points']) > 0,
    'numeric sort keys compare numerically (10 after 9)');
}
// Arrival order: a zone may declare `sort: 'arrival'` in place of a key
// list — its pieces line up in the order they arrived in the zone,
// oldest first, so the newest arrival takes the last place (a fan's
// front). The order is not piece data: the view's arrivalRank lookup
// supplies it (the live page derives it from the ledger). A piece the
// lookup has no rank for settles after every ranked piece, in its given
// order among its fellow unranked; a view with no lookup at all leaves
// the given order standing.
{
  const arr = [mkCard('a1', 'ruby', 1, 1), mkCard('a2', 'ruby', 3, 3), mkCard('a3', 'ruby', 2, 2)];
  const ranks = new Map([['a1', 30], ['a2', 10], ['a3', 20]]);
  const rankOf = (p) => ranks.get(p.id);
  assert(sortedPieces(arr, 'arrival', rankOf).map((p) => p.id).join(',') === 'a2,a3,a1',
    "sortedPieces with 'arrival' orders by the view's arrival ranks, oldest first, newest last");
  assert(arr.map((p) => p.id).join(',') === 'a1,a2,a3',
    "the 'arrival' order returns a new array — the stored order is never mutated");
  assert(sortedPieces(arr, 'arrival').map((p) => p.id).join(',') === 'a1,a2,a3',
    "with no arrival ranks on the view, an 'arrival' zone keeps its given order");
  const withFresh = [...arr, mkCard('a4', 'ruby', 0, 1)];
  assert(sortedPieces(withFresh, 'arrival', rankOf).map((p) => p.id).join(',') === 'a2,a3,a1,a4',
    'a piece the view has no rank for (a local fold placed it) settles after the ranked pieces — it is the newest');
}
// Grid application: unpositioned pieces in a sorted zone line up in the
// declared order; a positioned piece keeps its spot outside the grid.
{
  const sortZone = {
    kind: 'zone', id: 'sz', label: 'Sorted zone',
    sort: [{ key: 'grp', order: ['a', 'b'] }, 'n'],
  };
  const tok = (id, data) => ({ id, kind: 'token', label: id, color: '#123456', ...data, location: { component: 'sz' } });
  const szPieces = [
    tok('s1', { grp: 'b', n: 2 }), tok('s2', { grp: 'a', n: 5 }), tok('s3', { grp: 'b', n: 1 }),
    tok('s4', {}), tok('s5', { grp: 'a', n: 5 }),
    { ...tok('s6', { grp: 'a', n: 0 }), location: { component: 'sz', x: 0.5, y: 0.4 } },
  ];
  const szEl = zoneElOf(zoneComponentEl(sortZone, viewWith({ sz: szPieces })));
  const szGrid = findAll(szEl, (n) => n.classList.contains('zone-grid'))[0];
  const gridTitles = szGrid ? findAll(szGrid, (n) => n.classList.contains('piece')).map((el) => el.title) : [];
  assert(gridTitles.join(',') === 's2,s5,s3,s1,s4',
    'the grid arranges a sorted zone\'s pieces in the declared order (ties stable, missing key last)');
  const szDirect = szEl.children.filter((n) => n.classList && n.classList.contains('piece'));
  assert(szDirect.length === 1 && szDirect[0].title === 's6' && szDirect[0].style.left === '50%',
    'a piece with an explicit in-zone position is exempt from sorting and keeps its spot');
}
// Fan application: a sorted card zone on a board fans its cards in the
// declared order — and a card that lands later takes its sorted place,
// because every render sorts from state.
{
  const pc = (id, rank, suit, suitOrder, rankOrder) => ({
    id, kind: 'playing-card', label: `${rank}${suit}`, rank,
    suit: { 0: 'clubs', 1: 'hearts', 2: 'spades', 3: 'diamonds' }[suitOrder],
    suitGlyph: suit, color: '#23232a', suitOrder, rankOrder,
    location: { component: 'hand-z' },
  });
  const handZone = {
    kind: 'zone', id: 'hand-z', label: 'Hand', holds: 'card',
    sort: ['suitOrder', 'rankOrder'], at: { x: 0, y: 0, w: 13, h: 3.5 },
  };
  const handBoard = { kind: 'board', id: 'hb', label: 'Hand board', width: 16, height: 8 };
  const dealt = [pc('h1', '9', '♠', 2, 9), pc('h2', '6', '♣', 0, 6), pc('h3', 'A', '♣', 0, 14), pc('h4', '8', '♥', 1, 8)];
  const renderHand = (cards) => {
    const el = boardComponentEl(handBoard, [handBoard, handZone], viewWith({ 'hand-z': cards }));
    const slot = findAll(el, (n) => n.classList.contains('board-slot'))
      .find((s) => s.dataset.componentId === 'hand-z');
    return findAll(zoneElOf(slot), (n) => n.classList.contains('piece'));
  };
  const fan1 = renderHand(dealt);
  assert(fan1.map((el) => el.title).join(',') === 'h2,h3,h4,h1',
    'the tight-card fan lays a sorted zone\'s cards out by suit, then ascending rank');
  const lefts = fan1.map((el) => parseFloat(el.style.left));
  assert(lefts.every((v, i) => i === 0 || v > lefts[i - 1]),
    'the fanned cards\' positions follow the sorted order left to right');
  const fan2 = renderHand([...dealt, pc('h5', '7', '♥', 1, 7)]);
  assert(fan2.map((el) => el.title).join(',') === 'h2,h3,h5,h4,h1',
    'a card landing in a sorted zone takes its sorted place in the fan');
}

// --- Tap-to-drop routing -------------------------------------------------------
// With tap-to-pick-up / tap-to-drop, a tap aimed at a drop zone usually
// lands on a piece already inside it once the zone fills up. The piece's
// tap must route to the containing drop target (completing the drop,
// position-less), tapping the in-hand piece itself must deselect it, and
// a tap with empty hands selects as before. The fake env below mirrors
// web/app.js's pick-up state; the routing itself — the builders'
// registered drop targets and the piece tap handler — is the real code.
function tapEnv() {
  const state = { picked: null, drops: [], toggles: [] };
  const handlers = {};
  const env = {
    isPicked: (drag) => !!state.picked && state.picked.kind === drag.kind &&
      state.picked.pieceId === drag.pieceId && state.picked.supplyId === drag.supplyId,
    anyPicked: () => state.picked !== null,
    completeTapDrop: (onDrop) => {
      if (!state.picked) return false;
      const drag = state.picked;
      state.picked = null;
      onDrop(drag, null);
      return true;
    },
    togglePick: (drag) => {
      state.toggles.push(drag);
      state.picked = env.isPicked(drag) ? null : drag;
    },
    wireDrop: () => {},
    zoneDrop: (comp) => (handlers[comp.id] = (drag, ev) => state.drops.push({ into: comp.id, drag, ev })),
    gridDrop: (comp, idx) => (handlers[`${comp.id}:${idx}`] = (drag) => state.drops.push({ into: `${comp.id}:${idx}`, drag })),
    supplyDrop: (supply) => (handlers[supply.id] = (drag) => state.drops.push({ into: supply.id, drag })),
  };
  return { env, state, handlers };
}
const heldDrag = { kind: 'piece', pieceId: 'held-piece' };

{ // A filled zone: tapping a piece inside it drops the in-hand piece there.
  const { env, state, handlers } = tapEnv();
  const vault = { kind: 'zone', id: 'vault', label: 'Vault' };
  const vaultPieces = [
    { ...emerald, id: 'v1', location: { component: 'vault' } },
    { ...emerald, id: 'v2', location: { component: 'vault' } },
  ];
  const wrap = zoneComponentEl(vault, {
    piecesAt: (id) => (id === 'vault' ? vaultPieces : []),
    ghostsAt: () => [], removedAt: () => [],
  }, env);
  const pieceEls = findAll(wrap, (n) => n.classList.contains('piece'));
  assert(pieceEls.length === 2, 'tap routing fixture: the vault holds two pieces');
  assert(dropTargetFor(pieceEls[0]) === handlers.vault,
    'a piece inside a zone resolves to that zone\'s registered drop handler');
  state.picked = heldDrag;
  fireClick(pieceEls[1]);
  assert(state.drops.length === 1 && state.drops[0].into === 'vault' &&
    state.drops[0].drag === heldDrag && state.drops[0].ev === null,
    'tapping a piece inside a filled zone completes the drop into that zone (position-less)');
  assert(state.toggles.length === 0 && state.picked === null,
    'the routed tap neither selects the tapped piece nor keeps the old one in hand');
}
{ // Tapping the in-hand piece itself deselects it — no drop, no reselect.
  const { env, state } = tapEnv();
  const vault = { kind: 'zone', id: 'vault', label: 'Vault' };
  const own = { ...emerald, id: 'mine', location: { component: 'vault' } };
  const wrap = zoneComponentEl(vault, {
    piecesAt: () => [own], ghostsAt: () => [], removedAt: () => [],
  }, env);
  const ownEl = findAll(wrap, (n) => n.classList.contains('piece'))[0];
  state.picked = { kind: 'piece', pieceId: 'mine' };
  fireClick(ownEl);
  assert(state.drops.length === 0 && state.toggles.length === 1 && state.picked === null,
    'tapping the picked-up piece itself deselects it');
  // And with empty hands, a tap selects the piece as before.
  fireClick(ownEl);
  assert(state.toggles.length === 2 && state.picked && state.picked.pieceId === 'mine',
    'tapping a piece with empty hands picks it up');
}
{ // A filled grid cell routes the same way, to that cell.
  const { env, state } = tapEnv();
  const grid = { kind: 'grid', id: 'g1', label: 'Grid', rows: 1, cols: 2 };
  const cellPiece = { ...emerald, id: 'gp', location: { component: 'g1', cell: 0 } };
  const wrap = gridComponentEl(grid, {
    piecesAt: (id, cell) => (cell === 0 ? [cellPiece] : []),
    ghostsAt: () => [], removedAt: () => [],
  }, env);
  const cellPieceEl = findAll(wrap, (n) => n.classList.contains('piece'))[0];
  state.picked = heldDrag;
  fireClick(cellPieceEl);
  assert(state.drops.length === 1 && state.drops[0].into === 'g1:0' && state.drops[0].drag === heldDrag,
    'tapping a piece inside a filled grid cell drops into that cell');
}
{ // The supply template sits inside the supply row's drop target: tapping
  // it in hand returns the held piece; tapping it as the in-hand spawn
  // deselects.
  const { env, state } = tapEnv();
  const supply = {
    kind: 'supply', id: 'gem-ruby', label: 'Ruby gems', count: 4, remaining: 3,
    piece: { kind: 'gem', label: 'Ruby', color: '#cf2e35' },
  };
  const row = supplyRowEl(supply, env);
  const templateEl = findAll(row, (n) => n.classList.contains('piece'))[0];
  state.picked = heldDrag;
  fireClick(templateEl);
  assert(state.drops.length === 1 && state.drops[0].into === 'gem-ruby' && state.drops[0].drag === heldDrag,
    'tapping a supply template while holding a piece routes to the supply\'s drop target');
  state.picked = { kind: 'spawn', supplyId: 'gem-ruby' };
  fireClick(templateEl);
  assert(state.drops.length === 1 && state.picked === null,
    'tapping the in-hand supply template deselects the spawn');
}
{ // A piece inside no drop target at all keeps the old behaviour: the
  // tap switches the pick-up to it.
  const { env, state } = tapEnv();
  const stray = pieceEl({ ...emerald, id: 'stray', location: { component: 'nowhere' } }, env);
  state.picked = heldDrag;
  fireClick(stray);
  assert(state.drops.length === 0 && state.picked && state.picked.pieceId === 'stray',
    'tapping a piece outside any drop target switches the pick-up to it');
}

{ // Draft pieces vs pending ghosts. A GM-table player's LOCAL draft is
  // rendered through the ordinary piece builder (the draft's pieces are
  // fed as the board's pieces) — solid, real, draggable, with NO ghost
  // classes: locally, the player has made those moves. The ghost
  // builder still serves a SUBMITTED turn's presentation (the GM
  // reviewing it, and the history/replay view it is kept for).
  const draftPiece = { ...emerald, id: 'draft-1', location: { component: 'vault' } };
  const solidEl = pieceEl(draftPiece);
  assert(solidEl.classList.contains('piece') && !solidEl.classList.contains('ghost') &&
    !solidEl.classList.contains('ghost-other') && solidEl.draggable === true,
    'a draft piece renders as an ordinary solid piece (no ghost styling)');
  const gmGhostEl = ghostPieceEl({ piece: draftPiece, own: false, actor: 'ivan' });
  assert(gmGhostEl.classList.contains('ghost') && gmGhostEl.classList.contains('ghost-other'),
    'a submitted turn still renders as a tinted ghost for the GM');
  const ownGhostEl = ghostPieceEl({ piece: draftPiece, own: true, actor: 'ivan' });
  assert(ownGhostEl.classList.contains('ghost') && !ownGhostEl.classList.contains('ghost-other'),
    'a submitted turn renders as a ghost (own tint) for its author');
  const removedEl = ghostPieceEl({ piece: draftPiece, own: true, actor: 'ivan' }, true);
  assert(removedEl.classList.contains('ghost-removed'),
    'a submitted turn\'s removal still renders as a removed ghost');
}

// --- Card tint: the declared-colour face wash --------------------------------
// A card-shaped piece that declares a colour gets a LIGHT tinted
// background derived from it (Tyler, 14 Dec 2026): the bonus colour
// reads at a glance across the board. The tint is the no-image default
// — a declared image replaces the generated face wholesale.
{
  assert(lightTint('#000000') === 'rgb(217, 217, 217)' && lightTint('#ffffff') === 'rgb(255, 255, 255)',
    'lightTint mixes a colour toward white at the default ratio');
  assert(lightTint('not-a-colour') === null && lightTint(null) === null && lightTint('#12345') === null,
    'lightTint refuses anything that is not a #rrggbb colour');
  assert(cardColor(card) === '#2569c4',
    'a card\'s declared colour is its bonus colour (the colour its border uses)');
  assert(cardColor({ points: 3, cost: [], color: '#4a2d6e' }) === '#4a2d6e',
    'a card with no bonus falls back to a top-level declared colour');
  assert(cardColor(nobleLike()) === null && cardColor(emerald) === null,
    'card data with no declared colour — and non-card data — declare no card colour');
  function nobleLike() {
    return { points: 3, cost: [{ gem: 'ruby', count: 4, color: '#cf2e35' }] };
  }

  const tintedEl = pieceEl(card);
  assert(tintedEl.style.getPropertyValue('--card-tint') === lightTint('#2569c4'),
    'a colour-declaring card carries the light tint of its bonus colour');
  // Legibility pin: for every Splendor gem colour, the tint stays pale
  // on every channel, so the card's dark text remains readable on it.
  const gemColors = ['#1a9e54', '#2569c4', '#cf2e35', '#7d94a8', '#2b2b30', '#d9a41c'];
  const channels = (rgb) => rgb.match(/\d+/g).map(Number);
  assert(gemColors.every((c) => channels(lightTint(c)).every((v) => v >= 200)),
    'every gem colour\'s tint stays pale (all channels ≥ 200) — dark card text stays legible');

  const nobleEl = pieceEl({ id: 'n9', kind: 'noble', label: 'Noble 9', points: 3,
    cost: [{ gem: 'ruby', count: 4, color: '#cf2e35' }], location: { component: 'nobles' } });
  assert(nobleEl.classList.contains('card') && nobleEl.style.getPropertyValue('--card-tint') === '',
    'a noble (card data, no declared colour of its own) gets no tint');

  const imagedCard = { ...card, id: 'c-img', image: '/assets/cards/face.png' };
  const imagedEl = pieceEl(imagedCard);
  const faceImgs = findAll(imagedEl, (n) => n.tagName === 'IMG' && n.className === 'piece-img');
  assert(faceImgs.length === 1 && faceImgs[0].src === '/assets/cards/face.png' &&
    imagedEl.style.getPropertyValue('--card-tint') === '' &&
    findAll(imagedEl, (n) => n.className === 'card-points').length === 0,
    'a declared image replaces the generated card face — no tint, no drawn face');

  const ghostCardEl = ghostPieceEl({ piece: card, own: true, actor: 'tyler' });
  assert(ghostCardEl.style.getPropertyValue('--card-tint') === lightTint('#2569c4'),
    'a ghost card carries the same tint variable (the ghost wash still paints over it in CSS)');
}

// --- Playing cards: the classic deck's faces -----------------------------------
// A prototype declaring rank + suitGlyph renders as a playing card:
// rank and glyph in the corners, the glyph large in the centre, in the
// declared colour, over the light tint of that colour (the generic
// declared-colour rule). This is the classic deck's asset shape
// (setups/deck.mjs) — the renderer draws the declarations, nothing more.
{
  const aceSpades = {
    id: 'pc1', kind: 'playing-card', label: 'A♠', rank: 'A', suit: 'spades',
    suitGlyph: '♠', color: '#23232a', location: { component: 'p1-hand' },
  };
  assert(isPlayingCardData(aceSpades) && !isPlayingCardData(card) && !isPlayingCardData(emerald),
    'playing-card data is recognised by its declared rank + suitGlyph');
  const el = pieceEl(aceSpades);
  assert(el.classList.contains('card') && el.classList.contains('playing-card'),
    'a playing card renders at card size with the playing-card face');
  const corners = findAll(el, (n) => n.className && n.className.startsWith('pc-corner'));
  const ranks = findAll(el, (n) => n.className === 'pc-rank');
  const centre = findAll(el, (n) => n.className === 'pc-centre');
  assert(corners.length === 2 && ranks.length === 2 && ranks.every((r) => r.textContent === 'A') &&
    centre.length === 1 && centre[0].textContent === '♠',
    'the face draws the rank in both corners and the suit glyph large in the centre');
  assert(el.style.color === '#23232a' &&
    el.style.getPropertyValue('--card-tint') === lightTint('#23232a') &&
    el.style.borderColor === '#23232a',
    'a black-suit card is drawn in its declared colour over that colour\'s light tint');
  const kingHearts = { ...aceSpades, id: 'pc2', label: 'K♥', rank: 'K', suit: 'hearts', suitGlyph: '♥', color: '#c0272d' };
  const redEl = pieceEl(kingHearts);
  assert(redEl.style.color === '#c0272d' &&
    redEl.style.getPropertyValue('--card-tint') === lightTint('#c0272d'),
    'a red-suit card is drawn in red over a pale rose tint');
  const imaged = { ...aceSpades, id: 'pc3', image: '/assets/cards/ace-spades.png' };
  const imagedEl = pieceEl(imaged);
  assert(findAll(imagedEl, (n) => n.tagName === 'IMG').length === 1 &&
    findAll(imagedEl, (n) => n.className === 'pc-centre').length === 0 &&
    imagedEl.style.getPropertyValue('--card-tint') === '',
    'a declared image replaces the drawn playing-card face, as with every card');
  const ghostEl = ghostPieceEl({ piece: aceSpades, own: true, actor: 'tyler' });
  assert(ghostEl.classList.contains('playing-card') &&
    findAll(ghostEl, (n) => n.className === 'pc-centre').length === 1,
    'a ghost playing card draws the same face (the ghost wash paints over it)');
}

// --- Playing cards in a stacked zone: the fan --------------------------------
// Regression pair (15 Dec 2026, Tyler's Ninety-nine hands). First: face-up
// cards in the stacked hand zones showed ONLY the centre glyph — the
// rank/suit corners were missing from the cards and piled up garbled at
// the zone wrap's corners, because the zone-grid's `position: static`
// reset stripped the anchor `.piece.playing-card { position: relative }`
// provides. Then, from Tyler's phone screenshot the same evening: the
// full-size grid itself sprawled — a 12-card hand is four 116px rows
// inside a fixed 220px frame, so the lower rows spilled over the NEXT
// zone's title ("Dummy — hand" sat across card rows), and the cards
// were too big on mobile besides. Stacked zones of nothing but playing
// cards now FAN (render.js): overlapping rows in a .card-fan container,
// the frame growing with its rows, smaller cards under the mobile
// breakpoint (style.css). The DOM half is pinned here (each card still
// carries its own corners, in the zone's sort order); the cascade half
// is pinned in test/clientcascade.test.js, and the stylesheet rules are
// pinned against the real CSS text below, because the DOM shim
// computes no cascade.
{
  const handZone = {
    kind: 'zone', id: 'grid-hand', label: 'Player 1 — hand', holds: 'card',
    sort: ['suitOrder', 'rankOrder'],
  };
  const pc = (id, rank, glyph, suit, suitOrder, rankOrder) => ({
    id, kind: 'playing-card', label: `${rank}${glyph}`, rank, suit,
    suitGlyph: glyph, color: glyph === '♥' || glyph === '♦' ? '#c0272d' : '#23232a',
    suitOrder, rankOrder, location: { component: 'grid-hand' },
  });
  const cards = [
    pc('g1', 'A', '♣', 'clubs', 0, 14), pc('g2', '10', '♠', 'spades', 2, 10),
    pc('g3', '6', '♥', 'hearts', 1, 6), pc('g4', 'K', '♦', 'diamonds', 3, 13),
  ];
  const zoneEl = zoneElOf(zoneComponentEl(handZone, viewWith({ 'grid-hand': cards })));
  assert(zoneEl.classList.contains('zone-cardfan'),
    'a stacked zone of nothing but playing cards becomes a fan zone');
  const fan = findAll(zoneEl, (n) => n.classList.contains('card-fan'))[0];
  assert(!!fan && findAll(zoneEl, (n) => n.classList.contains('zone-grid')).length === 0,
    'the hand renders into the fan container, not the auto-arrangement grid');
  const cardEls = fan ? findAll(fan, (n) => n.classList.contains('playing-card')) : [];
  assert(cardEls.length === 4, 'all four cards render in the fan');
  assert(cardEls.map((el) => el.title).join(',') === 'g1,g3,g2,g4',
    'the fan lays the cards in the zone\'s declared sort order (suit, then rank)');
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  assert(cardEls.every((el) => {
    const want = byId[el.title];
    if (!want) return false;
    const tls = findAll(el, (n) => n.className === 'pc-corner tl');
    const brs = findAll(el, (n) => n.className === 'pc-corner br');
    const ranks = findAll(el, (n) => n.className === 'pc-rank');
    return tls.length === 1 && brs.length === 1 && ranks.length === 2 &&
      ranks.every((r) => r.textContent === want.rank) &&
      findAll(el, (n) => n.className === 'pc-centre').length === 1;
  }), 'every card in the fan contains its own top-left and bottom-right corners, ranked for that card');
  assert(new Set(cardEls.map((el) => byId[el.title] && byId[el.title].rank)).size === 4,
    'the fan shows distinct correct ranks (A, 10, 6, K — not one rank repeated)');

  // A positioned card in the zone keeps the whole zone on the grid
  // path — the fan never swallows a placed spot.
  const placed = { ...cards[0], id: 'g5', location: { component: 'grid-hand', x: 0.3, y: 0.3 } };
  const mixedEl = zoneElOf(zoneComponentEl(handZone, viewWith({ 'grid-hand': [...cards, placed] })));
  assert(!mixedEl.classList.contains('zone-cardfan') &&
    findAll(mixedEl, (n) => n.classList.contains('zone-grid')).length === 1,
    'a zone with a positioned card keeps the grid rendering (the fan takes all-or-nothing zones)');
  const placedEl = mixedEl.children.filter((n) => n.classList && n.classList.contains('piece'))[0];
  assert(!!placedEl && placedEl.style.left === '30%',
    'the positioned card keeps its spot outside the grid');

  const css = fs.readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  const gridCardRule = /\.zone\s+\.zone-grid\s+\.piece\.playing-card\s*\{([^}]*)\}/.exec(css);
  assert(!!gridCardRule && /position:\s*relative/.test(gridCardRule[1]),
    'the stylesheet still re-anchors playing cards in the zone grid (position: relative beats the static reset)');
  const fanCardRule = /\.zone\s+\.card-fan\s+\.piece\.playing-card\s*\{([^}]*)\}/.exec(css);
  assert(!!fanCardRule && /position:\s*relative/.test(fanCardRule[1]),
    'the stylesheet re-anchors playing cards in the fan the same way (corners stay on their card)');
  const fanStepRule = /\.card-fan\s+\.piece\s*\{([^}]*)\}/.exec(css);
  assert(!!fanStepRule && /margin-right:\s*-52px/.test(fanStepRule[1]),
    'fan cards overlap: each card\'s right margin pulls the next one 52px over it (a 34px step)');
  const fanFrameRule = /\.zone\.zone-cardfan\s*\{([^}]*)\}/.exec(css);
  assert(!!fanFrameRule && /height:\s*auto/.test(fanFrameRule[1]),
    'a fan zone\'s frame grows with its rows (height: auto) — no fixed frame for rows to spill out of');
  const mobileBlock = /@media \(max-width: 640px\) \{\s*\.card-fan \{[^}]*\}\s*\.card-fan \.piece \{[^}]*\}\s*\.zone-cardfan \.piece\.card \{([^}]*)\}/.exec(css);
  assert(!!mobileBlock && /width:\s*62px/.test(mobileBlock[1]) && /height:\s*84px/.test(mobileBlock[1]),
    'under the mobile breakpoint the fanned cards shrink to 62×84');
}

// --- The fan's qualification: playing-card look only --------------------------
// Splendor's development cards keep the full-size grid (their text must
// stay readable), a mixed zone keeps the grid, and a hand of face-down
// stubs fans exactly like a face-up one — the stub's drawn form is a
// card back at card size.
{
  const devCard = (id) => ({
    id, kind: 'card', label: id, tier: 1, points: 1,
    bonus: { gem: 'ruby', color: '#b71c1c', image: '' }, cost: [],
    location: { component: 'dev-z' },
  });
  const devZone = { kind: 'zone', id: 'dev-z', label: 'Bought cards' };
  const devEl = zoneElOf(zoneComponentEl(devZone, viewWith({ 'dev-z': [devCard('d1'), devCard('d2')] })));
  assert(!devEl.classList.contains('zone-cardfan') &&
    findAll(devEl, (n) => n.classList.contains('zone-grid')).length === 1,
    'Splendor development cards in a stacked zone keep the grid — no fan, full size');

  const stub = (id) => ({
    id, kind: 'playing-card', label: 'Face-down card', hidden: true,
    fromSupply: 'deck', location: { component: 'opp-hand' },
  });
  const oppZone = { kind: 'zone', id: 'opp-hand', label: 'Player 2 — hand', private: 'P2' };
  const stubs = Array.from({ length: 12 }, (_, i) => stub(`s${i}`));
  const oppEl = zoneElOf(zoneComponentEl(oppZone, viewWith({ 'opp-hand': stubs })));
  const oppFan = findAll(oppEl, (n) => n.classList.contains('card-fan'))[0];
  assert(oppEl.classList.contains('zone-cardfan') && !!oppFan &&
    findAll(oppFan, (n) => n.classList.contains('hidden-card')).length === 12,
    'a 12-card hand of face-down stubs fans like a face-up hand (backs get the same treatment)');

  const pc1 = {
    id: 'm1', kind: 'playing-card', label: 'A♣', rank: 'A', suit: 'clubs',
    suitGlyph: '♣', color: '#23232a', location: { component: 'mix-z' },
  };
  const token = { id: 'm2', kind: 'gem', label: '◆', color: '#1565c0', location: { component: 'mix-z' } };
  const mixZone = { kind: 'zone', id: 'mix-z', label: 'Mixed zone' };
  const mixEl = zoneElOf(zoneComponentEl(mixZone, viewWith({ 'mix-z': [pc1, token] })));
  assert(!mixEl.classList.contains('zone-cardfan') &&
    findAll(mixEl, (n) => n.classList.contains('zone-grid')).length === 1,
    'a zone mixing a playing card with another piece keeps the grid');
}

// --- Bid and trick zones fan their cards side by side -----------------------
// Regression (15 Dec 2026, Tyler): the Ninety-nine bid cards rendered as
// a single stacked pile — only the top card visible. The fan math: the
// bid slot was 2.25 board units wide (a 102px frame, barely one card),
// so tightCardLayout fanned 3 cards at its 14px minimum step. The fix
// is the setup's layout declaration: bid slots are 6 units (a 282px
// frame — three cards at full spread) and the trick slot spans the
// middle row at 12. This block renders the REAL config's zones, so
// shrinking a slot again fails here even though the renderer's fan
// code is unchanged.
{
  const nnSetup = JSON.parse(
    fs.readFileSync(new URL('../setups/ninety-nine.json', import.meta.url), 'utf8'));
  const nnComps = Object.fromEntries(nnSetup.events
    .filter((e) => e.type === 'component_added')
    .map((e) => [e.payload.component.id, e.payload.component]));
  const pc = (id, rank, glyph, component) => ({
    id, kind: 'playing-card', label: `${rank}${glyph}`, rank,
    suit: 'spades', suitGlyph: glyph, color: '#23232a',
    location: { component },
  });
  for (const zoneId of ['p1-bid', 'trick']) {
    const cards = [pc(`${zoneId}-a`, 'A', '♣', zoneId), pc(`${zoneId}-b`, '9', '♥', zoneId),
      pc(`${zoneId}-c`, '6', '♠', zoneId)];
    const el = boardComponentEl(nnComps['table-board'],
      [nnComps['table-board'], nnComps[zoneId]], viewWith({ [zoneId]: cards }));
    const slot = findAll(el, (n) => n.classList.contains('board-slot'))
      .find((s) => s.dataset.componentId === zoneId);
    const cardEls = slot ? findAll(slot, (n) => n.classList.contains('playing-card')) : [];
    assert(cardEls.length === 3, `${zoneId}: three bid cards render as three card elements`);
    const lefts = cardEls.map((c) => parseFloat(c.style.left)).sort((a, b) => a - b);
    assert(lefts.length === 3 && lefts[1] - lefts[0] >= CARD_W && lefts[2] - lefts[1] >= CARD_W,
      `${zoneId}: the three cards sit fully side by side (offsets ${lefts.join('/')}, a card is ${CARD_W}px wide — no overlap, no pile)`);
    const layout = tightCardLayout(3, nnComps[zoneId].at.w * BOARD_UNIT - 6);
    assert(layout.step === CARD_W + CARD_GAP,
      `${zoneId}: the declared slot width fans 3 cards at full spread (step ${layout.step})`);
  }
}

// --- Readout tiles: a board display bound to a marker -------------------------
// A readout renders its declared label over the CURRENT value of the
// marker it names, read from the view's markers. Unset marker → a
// neutral dash (the tile never vanishes); a value naming a seat shows
// that seat's player once claimed; a changed marker shows on the next
// render, because the tile is built from the summary like everything
// else. Uses the REAL Ninety-nine config's tiles.
{
  const nnSetup = JSON.parse(
    fs.readFileSync(new URL('../setups/ninety-nine.json', import.meta.url), 'utf8'));
  const nnComps = Object.fromEntries(nnSetup.events
    .filter((e) => e.type === 'component_added')
    .map((e) => [e.payload.component.id, e.payload.component]));
  const board = nnComps['table-board'];
  const tiles = [board, nnComps['trump-readout'], nnComps['lead-readout']];
  const seats = [{ id: 'P1', label: 'Player 1', username: 'Tyler' }];
  const renderTiles = (markers) => boardComponentEl(board, tiles,
    { ...viewWith({}), seats, markers });
  const tileText = (root, id) => {
    const slot = findAll(root, (n) => n.classList.contains('board-slot'))
      .find((s) => s.dataset.componentId === id);
    const tile = slot ? findAll(slot, (n) => n.classList.contains('readout'))[0] : null;
    return tile ? {
      label: findAll(tile, (n) => n.classList.contains('readout-label'))[0].textContent,
      value: findAll(tile, (n) => n.classList.contains('readout-value'))[0].textContent,
    } : null;
  };
  const set = tileText(renderTiles({ trump: 'Clubs', lead: 'P1' }), 'trump-readout');
  assert(set && set.label === 'Trump' && set.value === 'Clubs',
    'a readout tile shows its label over the bound marker\'s current value');
  const lead = tileText(renderTiles({ trump: 'Clubs', lead: 'P1' }), 'lead-readout');
  assert(lead && lead.label === 'To lead' && lead.value === 'Tyler',
    'a marker value naming a seat displays that seat\'s player once claimed');
  const unset = tileText(renderTiles({}), 'trump-readout');
  assert(unset && unset.value === '—',
    'an unset marker shows a neutral dash — the tile never vanishes');
  const moved = tileText(renderTiles({ trump: 'Spades' }), 'trump-readout');
  assert(moved && moved.value === 'Spades',
    'a changed marker shows its new value on the next render');
}

// --- Hidden pieces: the face-down placeholder ---------------------------------
// A piece the server redacted for this viewer (it sits in another
// player's private area) arrives as a stub flagged `hidden`, carrying
// no prototype data. The renderer draws the generic card back — there
// is nothing to read, by design — and a zone holding stubs titles
// itself with the count.
{
  const stub = {
    id: 'h1', kind: 'playing-card', label: 'Face-down card', hidden: true,
    fromSupply: 'deck', location: { component: 'p2-hand' },
  };
  const el = pieceEl(stub);
  assert(el.classList.contains('card') && el.classList.contains('hidden-card') &&
    findAll(el, (n) => n.className === 'back-frame').length === 1 &&
    findAll(el, (n) => n.className === 'pc-centre').length === 0 &&
    el.style.getPropertyValue('--card-tint') === '',
    'a hidden piece renders as a face-down card back — no face, no tint, nothing to read');
  const ghostStub = ghostPieceEl({ piece: stub, own: false, actor: 'janelle' });
  assert(ghostStub.classList.contains('hidden-card') && ghostStub.classList.contains('ghost'),
    'a ghost of a hidden piece is still just a face-down back under the ghost wash');
  assert(zoneTitleText({ label: 'Player 2 — hand' }, [stub, { ...stub, id: 'h2' }]) ===
    'Player 2 — hand (2 cards)',
    'a zone holding hidden pieces titles itself with the count');
  assert(zoneTitleText({ label: 'Player 2 — hand' }, [stub]) === 'Player 2 — hand (1 card)',
    'the count singularises');
  assert(zoneTitleText({ label: 'Player 1 — hand' }, [aceStubFree()]) === 'Player 1 — hand',
    'a zone of fully visible pieces keeps its plain label');
  function aceStubFree() {
    return { id: 'v1', kind: 'playing-card', label: 'A♠', rank: 'A', location: { component: 'p1-hand' } };
  }
}

// --- Seat-name labels ---------------------------------------------------------
// A component may declare the seat it belongs to (`seat`, or `private`
// for a private player area — the same declaration). While the seat is
// claimed, the component's label displays the claiming username where
// the seat's own name stood; unclaimed seats and seatless components
// keep the configured label. The substitution is display-time only.
{
  const seats = [
    { id: 'P1', label: 'Player 1', username: 'Janelle' },
    { id: 'P2', label: 'Player 2', username: null },
  ];
  const pool = { id: 'p1-gems-emerald', kind: 'zone', label: 'Player 1 — Emerald pool', seat: 'P1' };
  assert(seatOfComponent(pool) === 'P1' && seatOfComponent({ private: 'P2' }) === 'P2' &&
    seatOfComponent({ label: 'Nobles' }) === null,
    'a component\'s owning seat comes from `seat`, or from `private` for a private area');
  assert(componentDisplayLabel(pool, seats) === 'Janelle — Emerald pool',
    'a claimed seat\'s zone label shows the player\'s name in place of "Player 1"');
  assert(componentDisplayLabel({ ...pool, id: 'p2-gems-emerald', label: 'Player 2 — Emerald pool', seat: 'P2' }, seats) ===
    'Player 2 — Emerald pool',
    'an unclaimed seat keeps its generic "Player N" label');
  assert(componentDisplayLabel({ id: 'p1-prestige', kind: 'counter', label: 'P1 Prestige', seat: 'P1' }, seats) ===
    'Janelle Prestige',
    'a label naming the seat by id ("P1 Prestige") shows the name too ("Janelle Prestige")');
  assert(componentDisplayLabel({ id: 'p1-hand', kind: 'zone', label: 'Player 1 — hand', private: 'P1' }, seats) ===
    'Janelle — hand',
    'a private area\'s `private` declaration drives the same substitution');
  assert(componentDisplayLabel(pool, null) === 'Player 1 — Emerald pool' &&
    componentDisplayLabel(pool, { P1: { label: 'Player 1', username: 'Janelle' } }) === 'Janelle — Emerald pool',
    'no seats (or a seatId-keyed map) — the map form substitutes, the missing form keeps the label');
  assert(componentDisplayLabel({ id: 'nobles', kind: 'zone', label: 'Nobles' }, seats) === 'Nobles',
    'a component with no seat keeps its label whatever the seats say');
  assert(componentDisplayLabel({ ...pool, displayName: 'Emeralds' }, seats) === 'Emeralds' &&
    componentDisplayLabel({ ...pool, displayName: 'Emeralds' }, null) === 'Emeralds',
    'a declared displayName is what the label displays as — verbatim, claimed seat or not (the underlying label is untouched)');
  assert(componentDisplayLabel({ ...pool, displayName: '' }, seats) === 'Janelle — Emerald pool',
    'an empty displayName is no declaration — the label (with substitution) shows as before');

  // Through the builders: a zone title and a counter row, claimed and not.
  const emptyView = { piecesAt: () => [], ghostsAt: () => [], removedAt: () => [] };
  const claimedTitle = findAll(
    zoneComponentEl(pool, { ...emptyView, seats }),
    (n) => n.classList.contains('component-title'))[0];
  assert(claimedTitle.textContent === 'Janelle — Emerald pool',
    'a rendered zone title carries the claiming player\'s name');
  const unclaimedTitle = findAll(
    zoneComponentEl({ ...pool, id: 'p2-gems-emerald', label: 'Player 2 — Emerald pool', seat: 'P2' }, { ...emptyView, seats }),
    (n) => n.classList.contains('component-title'))[0];
  assert(unclaimedTitle.textContent === 'Player 2 — Emerald pool',
    'a rendered zone title for an unclaimed seat stays generic');
  const stub = { id: 'h9', kind: 'playing-card', label: 'Face-down card', hidden: true, fromSupply: 'deck', location: { component: 'p1-hand' } };
  assert(zoneTitleText({ id: 'p1-hand', label: 'Player 1 — hand', private: 'P1' }, [stub, stub], seats) ===
    'Janelle — hand (2 cards)',
    'the hidden-count title substitutes the name AND keeps the count');
  const counterEl = counterRowEl({ id: 'p1-prestige', kind: 'counter', label: 'P1 Prestige', value: 3, seat: 'P1' }, {}, seats);
  assert(counterEl.children[0].textContent === 'Janelle Prestige',
    'a rendered counter row shows the claiming player\'s name');
  const counterBare = counterRowEl({ id: 'p1-prestige', kind: 'counter', label: 'P1 Prestige', value: 3, seat: 'P1' }, {});
  assert(counterBare.children[0].textContent === 'P1 Prestige',
    'a counter row without seats keeps the configured label');
}

// --- Dice ----------------------------------------------------------------------
// A die is a piece whose prototype declares a LIST of faces; it renders
// showing the face currently up (the face's label, centred — generic
// over the list, no pip art), and a zone holding dice offers a Roll
// control wired through env.rollDice.
{
  const d6 = { kind: 'die', label: 'D6', faces: [1, 2, 3, 4, 5, 6] };
  assert(isDieData(d6) && !isDieData({ kind: 'gem', label: 'Ruby' }) && !isDieData({ faces: [] }),
    'die data is a non-empty faces list, nothing else');
  assert(dieFaceLabel(6) === '6' && dieFaceLabel({ label: 'Wild' }) === 'Wild' && dieFaceOf({ ...d6, face: 3 }) === 4,
    'face labels and the current face resolve from the list');

  const rolled = { ...d6, id: 'd1', face: 3, fromSupply: 'dice-supply', location: { component: 'cup' } };
  const dieEl = pieceEl(rolled);
  const faceSpans = findAll(dieEl, (n) => n.classList && n.classList.contains('die-face'));
  assert(dieEl.classList.contains('die') && faceSpans.length === 1 && faceSpans[0].textContent === '4',
    'a die renders as a die showing the label of the face currently up (index 3 → "4")');

  const labelDie = { kind: 'die', label: 'Fate', faces: [{ label: 'Blank' }, { label: 'Wild', image: '/wild.svg' }], id: 'd2', face: 0, location: { component: 'cup' } };
  const labelFace = findAll(pieceEl(labelDie), (n) => n.classList && n.classList.contains('die-face'));
  assert(labelFace.length === 1 && labelFace[0].textContent === 'Blank',
    'a custom die with label faces renders the current face\'s label — the model is the list, not pips');
  const imgFace = findAll(pieceEl({ ...labelDie, face: 1 }), (n) => n.tagName === 'IMG');
  assert(imgFace.length === 1 && imgFace[0].src === '/wild.svg',
    'a face declaring an image renders that image');

  const template = supplyPieceEl({ kind: 'supply', id: 'dice-supply', label: 'Dice', count: 5, remaining: 5, piece: d6 });
  const templateFaces = findAll(template, (n) => n.classList && n.classList.contains('die-face'));
  assert(template.classList.contains('die') && templateFaces.length === 1 && templateFaces[0].textContent === 'D6',
    'a supply\'s die template shows the die\'s own label (it has no current face yet)');

  // The Roll control: present exactly when the zone holds dice, naming
  // them, and reporting the zone through env.rollDice.
  const cupZone = { kind: 'zone', id: 'cup', label: 'Dice cup' };
  const cupDice = [0, 1, 2].map((i) => ({ ...d6, id: `cd${i}`, face: i, location: { component: 'cup' } }));
  const cupView = { piecesAt: (id) => (id === 'cup' ? cupDice : []), ghostsAt: () => [], removedAt: () => [], seats: [] };
  let rolledZone = null;
  const cupEl = zoneComponentEl(cupZone, cupView, { rollDice: (comp) => { rolledZone = comp; } });
  const rollBtns = findAll(cupEl, (n) => n.classList && n.classList.contains('roll-dice-btn'));
  assert(rollBtns.length === 1 && rollBtns[0].textContent === 'Roll 3 dice',
    'a zone holding dice shows a Roll control naming how many dice it will roll');
  fireClick(rollBtns[0]);
  assert(rolledZone === cupZone, 'the Roll control reports its zone through env.rollDice');

  const plainEl = zoneComponentEl(cupZone, emptyView, { rollDice: (comp) => { rolledZone = comp; } });
  assert(findAll(plainEl, (n) => n.classList && n.classList.contains('roll-dice-btn')).length === 0,
    'a zone with no dice shows no Roll control');

  // A zone declaring roll: false offers no control however many dice
  // it holds — the keepers in a held zone are never re-rollable in
  // place (the servers refuse the roll itself; this is the render
  // half of the same declaration).
  const heldZone = { kind: 'zone', id: 'cup', label: 'Held dice', roll: false };
  const heldEl = zoneComponentEl(heldZone, cupView, { rollDice: (comp) => { rolledZone = comp; } });
  assert(findAll(heldEl, (n) => n.classList && n.classList.contains('roll-dice-btn')).length === 0 &&
    findAll(heldEl, (n) => n.classList && n.classList.contains('die')).length === 3,
    'a zone declaring roll: false renders its dice but NO Roll control');
  const trayZone = { kind: 'zone', id: 'cup', label: 'Dice tray' };
  const trayEl = zoneComponentEl(trayZone, cupView, { rollDice: (comp) => { rolledZone = comp; } });
  assert(findAll(trayEl, (n) => n.classList && n.classList.contains('roll-dice-btn')).length === 1,
    'a zone without the declaration (the tray) keeps its Roll control — rerolls happen there');
}

// --- Scorecard -------------------------------------------------------------------
// A grid of fillable text cells: declared rows down the left, one
// column per seat (claimed seat → username header, unclaimed → its
// "Player N" label). Sum rows are display-time computation over the
// numeric fillable cells above them — never inputs, never stored.
{
  assert(scorecardCellNumber('5') === 5 && scorecardCellNumber(' 2.5 ') === 2.5 &&
    scorecardCellNumber('') === 0 && scorecardCellNumber('—') === 0 && scorecardCellNumber('used') === 0,
    'a cell\'s number is the number its text names — blank and non-numeric text count as 0');
  const sumComp = {
    rows: [
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' },
      { id: 'sub', label: 'Subtotal', sum: true },
      { id: 'c', label: 'C' }, { id: 'total', label: 'Total', sum: true },
    ],
    cells: { a: { P1: '3' }, b: { P1: '4' }, c: { P1: '10' } },
  };
  assert(scorecardSum(sumComp, 'sub', 'P1') === 7 && scorecardSum(sumComp, 'total', 'P1') === 17 &&
    scorecardSum(sumComp, 'total', 'P2') === 0,
    'a sum row adds the numeric fillable cells above it in its column — including rows below an earlier sum row, which itself contributes nothing');
  assert(scorecardSumText(17) === '17' && scorecardSumText(2.5) === '2.5',
    'sums display whole numbers plainly and fractions trimmed');

  const seats = [
    { id: 'P1', label: 'Player 1', username: 'Tyler' },
    { id: 'P2', label: 'Player 2', username: null },
  ];
  const card = {
    kind: 'scorecard', id: 'card', label: 'Scorecard',
    rows: [
      { id: 'ones', label: 'Ones' },
      { id: 'chance', label: 'Chance' },
      { id: 'total', label: 'Total', sum: true },
    ],
    cells: { ones: { P1: '3' }, chance: { P1: '17', P2: '—' } },
  };
  let committed = null;
  const el = scorecardEl(card, { seats }, {
    scorecardCellSet: (comp, row, seat, text) => { committed = { comp, row, seat, text }; },
  });
  const headers = findAll(el, (n) => n.classList && n.classList.contains('scorecard-seat'))
    .map((n) => n.textContent);
  assert(headers.join('|') === 'Tyler|Player 2',
    'the column headers are the seats: the claiming username, else the "Player N" label');
  const inputs = findAll(el, (n) => n.classList && n.classList.contains('scorecard-cell'));
  assert(inputs.length === 4, 'every fillable cell is a text input (2 rows × 2 seats) — the sum row has none');
  const p1Chance = inputs.find((i) => i.dataset.row === 'chance' && i.dataset.seat === 'P1');
  const p2Ones = inputs.find((i) => i.dataset.row === 'ones' && i.dataset.seat === 'P2');
  assert(p1Chance.value === '17' && p2Ones.value === '' && p1Chance.inputMode === 'numeric',
    'inputs carry the cells\' text (blank where unfilled) and the numeric keyboard hint');
  const sums = findAll(el, (n) => n.classList && n.classList.contains('scorecard-sum'))
    .map((n) => n.textContent);
  assert(sums.join('|') === '20|0',
    'the Total row shows the computed sums (3 + 17 for Tyler; the dash counts as 0 for Player 2)');
  // Committing: a changed value reports through env; an unchanged one doesn't.
  p2Ones.value = '4';
  for (const fn of p2Ones.listeners.change || []) fn({ target: p2Ones });
  assert(committed && committed.comp === card && committed.row === 'ones' &&
    committed.seat === 'P2' && committed.text === '4',
    'committing a changed cell reports (scorecard, row, seat, text) through env.scorecardCellSet');
  committed = null;
  for (const fn of p1Chance.listeners.change || []) fn({ target: p1Chance });
  assert(committed === null, 'an unchanged cell commits nothing — tabbing through the card is free');
}

// --- Scorecard row hints ---------------------------------------------------------
// A row may declare a `hint` — a short explanation of what the row
// scores — rendered quietly under the label. A row without one renders
// exactly as before: the bare label text, no extra elements.
{
  const hintCard = {
    kind: 'scorecard', id: 'card2', label: 'Scorecard',
    rows: [
      { id: 'ones', label: 'Ones', hint: 'Add up all your 1s' },
      { id: 'chance', label: 'Chance' },
      { id: 'total', label: 'Total', sum: true, hint: 'Everything above, added up' },
    ],
    cells: {},
  };
  const seats = [
    { id: 'P1', label: 'Player 1', username: 'Tyler' },
    { id: 'P2', label: 'Player 2', username: null },
  ];
  const el = scorecardEl(hintCard, { seats }, {});
  const hints = findAll(el, (n) => n.classList && n.classList.contains('scorecard-row-hint'))
    .map((n) => n.textContent);
  assert(hints.join('|') === 'Add up all your 1s|Everything above, added up',
    'a declared hint renders with its row — on a fillable row and on a sum row alike');
  const names = findAll(el, (n) => n.classList && n.classList.contains('scorecard-row-name'))
    .map((n) => n.textContent);
  assert(names.join('|') === 'Ones|Total',
    'a hinted row still shows its label, in the name span above the hint');
  const labelCells = findAll(el, (n) => n.classList && n.classList.contains('scorecard-row-label'));
  assert(labelCells.length === 3 && labelCells[1].textContent === 'Chance' &&
    labelCells[1].children.length === 0,
    'a row without a hint renders exactly as before: the bare label, no hint element');
}

// --- Scorecard fold --------------------------------------------------------------
// The card's header is a fold toggle: the whole body folds away under
// the bar, leaving just the header. The starting state is env's call
// (scorecardOpen; default open), and a tap flips the built card in
// place and reports the new state through env.scorecardFoldToggled,
// so the owner (the live table) can keep the viewer's choice across
// re-renders.
{
  const seats = [
    { id: 'P1', label: 'Player 1', username: 'Tyler' },
    { id: 'P2', label: 'Player 2', username: null },
  ];
  const foldCard = {
    kind: 'scorecard', id: 'card3', label: 'Scores',
    rows: [{ id: 'ones', label: 'Ones' }, { id: 'total', label: 'Total', sum: true }],
    cells: { ones: { P1: '3' } },
  };
  const headOf = (el) => findAll(el, (n) => n.classList && n.classList.contains('scorecard-head'))[0];
  const tableOf = (el) => findAll(el, (n) => n.classList && n.classList.contains('scorecard'))[0];
  const labelOf = (el) => findAll(el, (n) => n.classList && n.classList.contains('scorecard-head-label'))[0];

  const elOpen = scorecardEl(foldCard, { seats }, {});
  assert(headOf(elOpen) && labelOf(elOpen).textContent === 'Scores' &&
    tableOf(elOpen).hidden === false && headOf(elOpen).classList.contains('open'),
    'with no env say-so the card starts expanded under its Scores header, as cards always have');

  let reported = null;
  const elShut = scorecardEl(foldCard, { seats }, {
    scorecardOpen: () => false,
    scorecardFoldToggled: (comp, open) => { reported = { comp, open }; },
  });
  assert(tableOf(elShut).hidden === true && !headOf(elShut).classList.contains('open'),
    'env.scorecardOpen starting shut folds the whole body away, leaving just the header bar');
  for (const fn of headOf(elShut).listeners.click || []) fn({ target: headOf(elShut) });
  assert(tableOf(elShut).hidden === false && headOf(elShut).classList.contains('open') &&
    reported && reported.comp === foldCard && reported.open === true,
    'tapping the header opens the card in place and reports (scorecard, open) through env');
  for (const fn of headOf(elShut).listeners.click || []) fn({ target: headOf(elShut) });
  assert(tableOf(elShut).hidden === true && reported && reported.open === false,
    'tapping it again folds the card away and reports the shut state');
}

// --- Pool colour, vertical fan, title suppression ---------------------------
// Three generic display declarations (16 Dec 2026), all config data:
//   - `color` declared on a supply/zone component itself — and only
//     there: the rendered pool is shaded with a light tint of the
//     colour and outlined in the full colour, so an EMPTY pool still
//     reads as its colour — in the supplies panel and in board slots
//     alike. A prototype's colour is NOT a pool colour (no inference);
//   - `fan: 'vertical'` on a board zone: its cards cascade downward,
//     each lower (later) card stacked over the one above, so every
//     card's top strip (colour + points) stays visible;
//   - `title: false` on a zone: its header title doesn't render (a
//     zone holding dice keeps a header carrying only its Roll control).
{
  assert(poolColorOf({ kind: 'zone', color: '#cf2e35' }) === '#cf2e35',
    'a zone\'s declared colour is its pool colour');
  assert(poolColorOf({ kind: 'supply', piece: { color: '#1a9e54' } }) === null,
    'a supply with no component colour gets NO tint from its prototype — colour is declared on the component or not at all');
  assert(poolColorOf({ kind: 'supply', color: '#d9a41c', piece: { color: '#1a9e54' } }) === '#d9a41c',
    'the component\'s declared colour is the pool colour, whatever its prototype declares');
  assert(poolColorOf({ kind: 'zone' }) === null && poolColorOf({ kind: 'supply', piece: {} }) === null &&
    poolColorOf(null) === null,
    'no declaration, no pool colour — never a hash-fallback tint');

  const tintedSupply = supplyRowEl({
    id: 'gem-ruby', kind: 'supply', label: 'Ruby gems', remaining: 0, color: '#cf2e35',
    piece: { kind: 'gem', label: 'Ruby', color: '#cf2e35' },
  });
  assert(tintedSupply.classList.contains('pool-tinted') &&
    tintedSupply.style.getPropertyValue('--pool-color') === '#cf2e35' &&
    tintedSupply.style.getPropertyValue('--pool-tint') === lightTint('#cf2e35'),
    'an EMPTY supply still renders shaded and outlined in its declared colour');
  const plainSupply = supplyRowEl({
    id: 'tokens', kind: 'supply', label: 'Tokens', remaining: 2,
    piece: { kind: 'token', label: '●' },
  });
  assert(!plainSupply.classList.contains('pool-tinted'),
    'a supply with no declared colour renders untinted, exactly as before');

  // The supply presentation: the name line is the display name (or the
  // label); the stock rides with the template piece — a bold "Nx"
  // beside it while any remain, a bold "Empty" at zero. No "N left"
  // wording anywhere.
  const supplyLabelText = (row) => {
    const l = findAll(row, (n) => n.classList.contains('supply-label'))[0];
    return l ? l.textContent : null;
  };
  const supplyCountText = (row) => {
    const c = findAll(row, (n) => n.classList.contains('supply-count'))[0];
    return c ? c.textContent : null;
  };
  assert(supplyLabelText(tintedSupply) === 'Ruby gems' && supplyCountText(tintedSupply) === 'Empty' &&
    findAll(tintedSupply, (n) => n.classList.contains('piece')).length === 0,
    'an empty supply shows its name and a bold "Empty" where the template would sit — no template drawn');
  assert(supplyLabelText(plainSupply) === 'Tokens' && supplyCountText(plainSupply) === '2x' &&
    findAll(plainSupply, (n) => n.classList.contains('piece')).length === 1,
    'a stocked supply shows a bold "2x" beside its template piece');
  const namedSupply = supplyRowEl({
    id: 'gem-diamond', kind: 'supply', label: 'Player 1 — Diamond pool', displayName: 'Diamonds',
    remaining: 2, color: '#7d94a8',
    piece: { kind: 'gem', label: 'Diamond', color: '#7d94a8' },
  });
  assert(supplyLabelText(namedSupply) === 'Diamonds' && supplyCountText(namedSupply) === '2x',
    'a supply declaring a displayName shows the friendly name — "Diamonds · 2x" — not its underlying label');
  const deckSupplyFmt = supplyRowEl({
    id: 'deck-9', kind: 'supply', label: 'Tier I deck', remaining: 36, pieces: [{}],
    piece: { kind: 'card-back', label: 'Tier I', color: '#2e7d46' },
  });
  assert(supplyLabelText(deckSupplyFmt) === 'Tier I deck' && supplyCountText(deckSupplyFmt) === '36x',
    'a stack supply (a deck) takes the same presentation: its label, a bold count, its back as the template');

  const tintBoard = { kind: 'board', id: 'tb-pool', label: 'Pool board', width: 8, height: 4 };
  const tintPool = { kind: 'zone', id: 'pool-r', label: 'Ruby pool', color: '#cf2e35', at: { x: 0, y: 0, w: 2.4, h: 3.5 } };
  const tintBoardEl = boardComponentEl(tintBoard, [tintBoard, tintPool], viewWith({}));
  const tintZone = zoneElOf(findAll(tintBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  assert(!!tintZone && tintZone.classList.contains('pool-tinted') &&
    tintZone.style.getPropertyValue('--pool-color') === '#cf2e35',
    'an empty pool zone on a board renders shaded and outlined in its declared colour');

  const emptyCol = tightCardColumnLayout(0, 284);
  assert(emptyCol.width === CARD_PAD * 2 + CARD_W && emptyCol.height === CARD_PAD * 2 + CARD_H,
    'an empty vertical fan frames exactly one card, like the horizontal fan');
  const threeCol = tightCardColumnLayout(3, 284);
  assert(threeCol.step === FAN_STEP_FULL && threeCol.height === CARD_PAD * 2 + CARD_H + 2 * FAN_STEP_FULL,
    'a short column cascades at the full step — every card\'s top strip visible');
  const tallCol = tightCardColumnLayout(12, 284);
  assert(tallCol.height === 284 && tallCol.step < FAN_STEP_FULL && tallCol.step >= FAN_MIN_STEP,
    'a long column shrinks its step to fit the slot, never below the floor step');

  const fanBoard = { kind: 'board', id: 'tb-fan', label: 'Fan board', width: 8, height: 8 };
  const fanZoneComp = {
    kind: 'zone', id: 'fan-z', label: 'Fan', holds: 'card', fan: 'vertical',
    sort: ['points'], at: { x: 0, y: 0, w: 2.4, h: 6 },
  };
  const fanCards = [2, 0, 1].map((pts, i) => ({
    ...card, id: `fc${i}`, points: pts, location: { component: 'fan-z' },
  }));
  const fanBoardEl = boardComponentEl(fanBoard, [fanBoard, fanZoneComp], viewWith({ 'fan-z': fanCards }));
  const fanSlot = findAll(fanBoardEl, (n) => n.classList.contains('board-slot'))[0];
  const fanZoneEl = zoneElOf(fanSlot);
  assert(fanZoneEl.classList.contains('zone-fan-vertical') && fanZoneEl.classList.contains('zone-tight'),
    'a zone declaring fan: "vertical" renders as a vertical fan frame');
  const fannedEls = findAll(fanZoneEl, (n) => n.classList.contains('card'));
  assert(fannedEls.length === 3 &&
    fannedEls.map((el) => el.style.top).join('|') ===
      [`${CARD_PAD}px`, `${CARD_PAD + FAN_STEP_FULL}px`, `${CARD_PAD + 2 * FAN_STEP_FULL}px`].join('|'),
    'fan cards cascade downward at the full step, in the zone\'s declared sort order');
  const fanLeft = Math.max(CARD_PAD, Math.round((2.4 * BOARD_UNIT - 4 - CARD_W) / 2));
  assert(fannedEls.every((el) => el.style.left === `${fanLeft}px`),
    'fan cards centre in the frame — the one-card-wide cascade sits in the middle of the slot-wide box');
  assert(parseFloat(fanZoneEl.style.width) === 2.4 * BOARD_UNIT - 4,
    'a fan zone fills its slot\'s full width, matching the supply rendered in the slot above it');
  assert(fanZoneEl.style.height === `${6 * BOARD_UNIT - 4}px`,
    'a partly-filled fan zone fills its slot\'s full height (the cascade lays out inside it)');

  const emptyFanComp = { ...fanZoneComp, id: 'fan-empty' };
  const emptyFanBoardEl = boardComponentEl(fanBoard, [fanBoard, emptyFanComp], viewWith({}));
  const emptyFanZoneEl = zoneElOf(findAll(emptyFanBoardEl,
    (n) => n.classList.contains('board-slot'))[0]);
  assert(emptyFanZoneEl.classList.contains('zone-fan-vertical') &&
    emptyFanZoneEl.style.height === `${6 * BOARD_UNIT - 4}px`,
    'an EMPTY fan zone in a slot renders at the slot\'s full height — no collapsed gap');

  // The arrival fan (Tyler, 17 Dec 2026): a fan zone declaring
  // `sort: 'arrival'` lays its cards out in arrival order — oldest at
  // the top of the cascade, the newest arrival at the fan's front (the
  // bottom, stacked last so nothing overlaps it: fully visible, cost
  // and all) — whatever order the state happens to list them in and
  // whatever their points say. The ranks ride on the view; without
  // them the zone keeps its given order (the gallery's fixtures).
  const arrFanComp = {
    kind: 'zone', id: 'fan-arr', label: 'Bought', holds: 'card', fan: 'vertical',
    sort: 'arrival', at: { x: 0, y: 0, w: 2.4, h: 6 },
  };
  const arrCards = [0, 1, 2].map((i) => ({
    ...card, id: `ac${i}`, points: [3, 1, 2][i], location: { component: 'fan-arr' },
  }));
  const arrRanks = new Map([['ac0', 20], ['ac1', 30], ['ac2', 10]]);
  const arrView = {
    piecesAt: (id) => (id === 'fan-arr' ? arrCards : []),
    ghostsAt: () => [], removedAt: () => [],
    arrivalRank: (p) => arrRanks.get(p.id),
  };
  const arrFanEl = zoneElOf(findAll(
    boardComponentEl(fanBoard, [fanBoard, arrFanComp], arrView),
    (n) => n.classList.contains('board-slot'))[0]);
  const arrEls = findAll(arrFanEl, (n) => n.classList.contains('card'));
  assert(arrEls.map((el) => el.title).join(',') === 'ac2,ac0,ac1' &&
    arrEls.map((el) => el.style.top).join('|') ===
      [`${CARD_PAD}px`, `${CARD_PAD + FAN_STEP_FULL}px`, `${CARD_PAD + 2 * FAN_STEP_FULL}px`].join('|'),
    'an arrival fan cascades oldest at the top to newest at the bottom — the latest arrival at the front, fully visible');
  const arrNoRankEl = zoneElOf(findAll(
    boardComponentEl(fanBoard, [fanBoard, arrFanComp], viewWith({ 'fan-arr': arrCards })),
    (n) => n.classList.contains('board-slot'))[0]);
  assert(findAll(arrNoRankEl, (n) => n.classList.contains('card')).map((el) => el.title).join(',') === 'ac0,ac1,ac2',
    'an arrival fan on a view with no arrival ranks keeps the given order');

  const bareView = { piecesAt: () => [], ghostsAt: () => [], removedAt: () => [] };
  const suppressed = zoneComponentEl({ kind: 'zone', id: 'z1', label: 'Hidden title', title: false }, bareView);
  assert(findAll(suppressed, (n) => n.classList.contains('component-title')).length === 0,
    'a zone declaring title: false renders no header title at all');
  const shown = zoneComponentEl({ kind: 'zone', id: 'z2', label: 'Shown title' }, bareView);
  assert(findAll(shown, (n) => n.classList.contains('component-title'))[0].textContent === 'Shown title',
    'a zone without the declaration keeps its title, exactly as before');
  const d6 = { id: 'd1', kind: 'die', label: 'D6', faces: [1, 2, 3, 4, 5, 6], face: 0, location: { component: 'z3' } };
  const diceView = { piecesAt: () => [d6], ghostsAt: () => [], removedAt: () => [] };
  const suppressedDice = zoneComponentEl({ kind: 'zone', id: 'z3', label: 'Dice cup', title: false }, diceView);
  const diceHeader = findAll(suppressedDice, (n) => n.classList.contains('component-title'))[0];
  assert(!!diceHeader && diceHeader.children.length === 1 &&
    diceHeader.children[0].classList.contains('roll-dice-btn'),
    'a title-suppressed zone holding dice keeps a header carrying only its Roll control');

  // Colour is declared, never inferred (16 Dec 2026): a supply whose
  // PROTOTYPE declares a colour but which declares none itself — the
  // Ninety-nine deck, whose back is coloured — renders untinted.
  const protoOnlySupply = supplyRowEl({
    id: 'deck-x', kind: 'supply', label: 'Deck', remaining: 5,
    piece: { kind: 'card-back', label: 'Deck', color: '#2e7d46' },
  });
  assert(!protoOnlySupply.classList.contains('pool-tinted'),
    'a supply with only a prototype colour renders untinted — no inference from contents or prototype');

  // The on-zone title (16 Dec 2026): a zone declaring `title: '<text>'`
  // shows that text ON the zone itself and keeps no header; the layout
  // reserves the label's strip, so the zone's cards start below it.
  const inlabel = zoneComponentEl({ kind: 'zone', id: 'z4', label: 'Player 1 — reserved cards', title: 'Reserved' }, bareView);
  const inlabelEl = findAll(inlabel, (n) => n.classList.contains('zone-inlabel'))[0];
  assert(!!inlabelEl && inlabelEl.textContent === 'Reserved' &&
    findAll(inlabel, (n) => n.classList.contains('component-title')).length === 0,
    'a zone declaring a string title shows that text ON the zone itself, with no header');
  const resBoard = { kind: 'board', id: 'tb-res', label: 'Reserved board', width: 8, height: 8 };
  const resZoneComp = {
    kind: 'zone', id: 'res-z', label: 'Reserved cards', holds: 'card', title: 'Reserved',
    at: { x: 0, y: 0, w: 2.4, h: 6 },
  };
  const resCard = { ...card, id: 'rc0', location: { component: 'res-z' } };
  const resBoardEl = boardComponentEl(resBoard, [resBoard, resZoneComp], viewWith({ 'res-z': [resCard] }));
  const resZoneEl = zoneElOf(findAll(resBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  const resCardEl = findAll(resZoneEl, (n) => n.classList.contains('card'))[0];
  assert(!!resCardEl && resCardEl.style.top === `${CARD_PAD + 20}px` &&
    findAll(resZoneEl, (n) => n.classList.contains('zone-inlabel'))[0].textContent === 'Reserved',
    'on the board, the in-zone title reserves its strip: the zone\'s cards start below it');

  // Frames (16 Dec 2026): a frame renders FIRST — behind every slot it
  // surrounds, even when declared after them — as a pointer-transparent
  // slot holding one empty bordered box: no text of any kind. A
  // declared colour outlines it; undeclared, the neutral border.
  const frameBoard = { kind: 'board', id: 'tb-frame', label: 'Frame board', width: 10, height: 10 };
  const frameComp = { kind: 'frame', id: 'area-1', label: 'Area', at: { x: 0, y: 0, w: 6, h: 6 } };
  const innerZone = { kind: 'zone', id: 'inner-z', label: 'Inner', title: false, at: { x: 1, y: 1, w: 2, h: 2 } };
  const frameBoardEl = boardComponentEl(frameBoard, [frameBoard, innerZone, frameComp], viewWith({}));
  const frameSlots = findAll(frameBoardEl, (n) => n.classList.contains('board-slot'));
  assert(frameSlots.length === 2 && frameSlots[0].dataset.componentId === 'area-1' &&
    frameSlots[0].classList.contains('board-slot-frame') &&
    findAll(frameSlots[0], (n) => n.classList.contains('board-frame')).length === 1 &&
    frameSlots[0].textContent === '',
    'a frame renders first (behind the slots it surrounds), pointer-transparent, holding one empty box — no text');
  const coloredFrame = frameEl({ kind: 'frame', id: 'area-2', color: '#2569c4' });
  assert(coloredFrame.style.borderColor === '#2569c4' && coloredFrame.textContent === '',
    'a frame with a declared colour outlines in it');

  // Frame seat titles (16 Dec 2026, the gallery draft): a frame may
  // declare a seat, and then — only then — it carries ONE title: that
  // seat's identity (the claiming player's username, falling back to
  // the seat label). No seat declared → no title element at all, so
  // existing setups' frames render exactly as before.
  const frameSeats = [
    { id: 'P1', label: 'Player 1', username: 'Tyler' },
    { id: 'P2', label: 'Player 2', username: null },
  ];
  const titledFrame = frameEl(
    { kind: 'frame', id: 'area-3', seat: 'P1' },
    { seats: frameSeats });
  const titleEls = findAll(titledFrame, (n) => n.classList.contains('board-frame-title'));
  assert(titleEls.length === 1 && titleEls[0].textContent === 'Tyler',
    'a frame declaring a claimed seat carries that player\'s name as its one title');
  const unclaimedFrame = frameEl(
    { kind: 'frame', id: 'area-4', seat: 'P2' },
    { seats: frameSeats });
  const unclaimedTitles = findAll(unclaimedFrame, (n) => n.classList.contains('board-frame-title'));
  assert(unclaimedTitles.length === 1 && unclaimedTitles[0].textContent === 'Player 2',
    'a frame declaring an unclaimed seat falls back to the seat label for its title');
  const untitledFrame = frameEl({ kind: 'frame', id: 'area-5' }, { seats: frameSeats });
  assert(findAll(untitledFrame, (n) => n.classList.contains('board-frame-title')).length === 0,
    'a frame declaring no seat renders no title — inert for existing setups');
  assert(frameTitleText({ seat: 'P1' }, frameSeats) === 'Tyler' &&
    frameTitleText({ seat: 'P2' }, frameSeats) === 'Player 2' &&
    frameTitleText({ seat: 'P9' }, frameSeats) === 'P9' &&
    frameTitleText({}, frameSeats) === null &&
    frameTitleText({ seat: 'P1' }, null) === 'P1',
    'frameTitleText resolves username → seat label → seat id, and null without a seat');

  // The declared fan drives its branch ALONE (16 Dec 2026): a zone
  // declaring fan: 'vertical' but NOT holds: 'card', holding pieces
  // that are not card data, still fans vertically — the declaration is
  // the configuration, never re-inferred from holds or contents. (The
  // old gate also required isCardZone, which silently dropped the fan
  // and piled the pieces sideways whenever the contents didn't match —
  // the trap behind the reserved-zone pile Tyler screenshotted.)
  const trapBoard = { kind: 'board', id: 'tb-trap', label: 'Trap board', width: 8, height: 8 };
  const trapZone = { kind: 'zone', id: 'trap-z', label: 'Trap', fan: 'vertical', at: { x: 0, y: 0, w: 2.4, h: 6 } };
  const trapPieces = [0, 1].map((i) => ({ id: `tp${i}`, kind: 'token', label: `T${i}`, location: { component: 'trap-z' } }));
  const trapBoardEl = boardComponentEl(trapBoard, [trapBoard, trapZone], viewWith({ 'trap-z': trapPieces }));
  const trapZoneEl = zoneElOf(findAll(trapBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  const trapEls = findAll(trapZoneEl, (n) => n.classList.contains('piece'));
  assert(trapZoneEl.classList.contains('zone-fan-vertical') && trapEls.length === 2 &&
    parseFloat(trapEls[1].style.top) > parseFloat(trapEls[0].style.top),
    'a zone declaring fan: "vertical" fans on the declaration alone — holds/contents are not re-checked');

  // The horizontal fan (16 Dec 2026, the gallery draft's nobles zone
  // and reserved strip): the row counterpart of the vertical fan — a
  // zone declaring fan: 'horizontal' cascades its cards SIDEWAYS from
  // the top of a frame that fills its slot in both dimensions, so a
  // tall strip holds its full height with the cards resting at the
  // top, and each card's left strip (its points) stays visible as the
  // cascade overlaps. The declaration alone drives the branch, like
  // the vertical fan.
  const rowBoard = { kind: 'board', id: 'tb-rowfan', label: 'Row fan board', width: 14, height: 8 };
  const rowZoneComp = {
    kind: 'zone', id: 'row-z', label: 'Row', holds: 'card', fan: 'horizontal',
    sort: ['points'], at: { x: 0, y: 0, w: 6, h: 5.35 },
  };
  const rowCards = [2, 0, 1].map((pts, i) => ({
    ...card, id: `rf${i}`, points: pts, location: { component: 'row-z' },
  }));
  const rowBoardEl = boardComponentEl(rowBoard, [rowBoard, rowZoneComp], viewWith({ 'row-z': rowCards }));
  const rowZoneEl = zoneElOf(findAll(rowBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  assert(rowZoneEl.classList.contains('zone-fan-horizontal') && rowZoneEl.classList.contains('zone-tight'),
    'a zone declaring fan: "horizontal" renders as a horizontal fan frame');
  const rowEls = findAll(rowZoneEl, (n) => n.classList.contains('card'));
  assert(rowEls.length === 3 &&
    rowEls.map((el) => el.style.left).join('|') ===
      [`${CARD_PAD}px`, `${CARD_PAD + CARD_W + CARD_GAP}px`, `${CARD_PAD + 2 * (CARD_W + CARD_GAP)}px`].join('|') &&
    rowEls.every((el) => el.style.top === `${CARD_PAD}px`),
    'row-fan cards sit side by side at the top of the frame at full spread, in the declared sort order');
  assert(parseFloat(rowZoneEl.style.width) === 6 * BOARD_UNIT - 4 &&
    rowZoneEl.style.height === `${5.35 * BOARD_UNIT - 4}px`,
    'a horizontal fan zone fills its slot in both dimensions — the strip keeps its full height, cards at the top');

  // Crowded into a narrow slot, the row's step shrinks so the tiles
  // overlap — each tile's left strip, where its points live, stays
  // visible (the nobles-zone case: several won nobles in a short row).
  const noblesZoneComp = {
    kind: 'zone', id: 'nob-z', label: 'Nobles', holds: 'card', fan: 'horizontal',
    sort: ['points'], at: { x: 0, y: 0, w: 3.45, h: 2.75 },
  };
  const nobles = [0, 1, 2].map((i) => ({
    ...card, id: `nb${i}`, points: 3, location: { component: 'nob-z' },
  }));
  const nobBoardEl = boardComponentEl(rowBoard, [rowBoard, noblesZoneComp], viewWith({ 'nob-z': nobles }));
  const nobZoneEl = zoneElOf(findAll(nobBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  const nobEls = findAll(nobZoneEl, (n) => n.classList.contains('card'));
  const nobStep = nobEls.length > 1
    ? parseFloat(nobEls[1].style.left) - parseFloat(nobEls[0].style.left) : 0;
  assert(nobEls.length === 3 && nobStep > 0 && nobStep < CARD_W &&
    nobEls.every((el) => el.style.top === `${CARD_PAD}px`),
    `a crowded horizontal fan overlaps its tiles — the step shrinks below a card's width (found ${nobStep}px), points strips showing`);

  // The declaration alone drives this branch too: no holds, non-card
  // pieces — the fan still applies.
  const rowTrapZone = { kind: 'zone', id: 'row-trap', label: 'Row trap', fan: 'horizontal', at: { x: 0, y: 0, w: 6, h: 3 } };
  const rowTrapPieces = [0, 1].map((i) => ({ id: `rt${i}`, kind: 'token', label: `R${i}`, location: { component: 'row-trap' } }));
  const rowTrapEl = boardComponentEl(rowBoard, [rowBoard, rowTrapZone], viewWith({ 'row-trap': rowTrapPieces }));
  const rowTrapZoneEl = zoneElOf(findAll(rowTrapEl, (n) => n.classList.contains('board-slot'))[0]);
  const rowTrapEls = findAll(rowTrapZoneEl, (n) => n.classList.contains('piece'));
  assert(rowTrapZoneEl.classList.contains('zone-fan-horizontal') && rowTrapEls.length === 2 &&
    parseFloat(rowTrapEls[1].style.left) > parseFloat(rowTrapEls[0].style.left),
    'a zone declaring fan: "horizontal" fans on the declaration alone — holds/contents are not re-checked');

  // With an on-zone title, the row starts below the title's strip.
  const resRowComp = {
    kind: 'zone', id: 'res-row', label: 'Reserved cards', holds: 'card', fan: 'horizontal',
    title: 'Reserved', sort: ['points'], at: { x: 0, y: 0, w: 6, h: 5.35 },
  };
  const resRowCard = { ...card, id: 'rr0', points: 1, location: { component: 'res-row' } };
  const resRowEl = boardComponentEl(rowBoard, [rowBoard, resRowComp], viewWith({ 'res-row': [resRowCard] }));
  const resRowZoneEl = zoneElOf(findAll(resRowEl, (n) => n.classList.contains('board-slot'))[0]);
  const resRowCardEl = findAll(resRowZoneEl, (n) => n.classList.contains('card'))[0];
  assert(!!resRowCardEl && resRowCardEl.style.top === `${CARD_PAD + 20}px` &&
    resRowZoneEl.classList.contains('zone-fan-horizontal'),
    'a horizontal fan zone with an on-zone title starts its row below the title strip');

  // The vertical stack (16 Dec 2026, the gallery draft's reserved
  // column): the non-overlapping counterpart of the fans — a zone
  // declaring `stack: 'vertical'` lays its cards one below another at
  // FULL card size in the declared sort order, each wholly visible,
  // under the on-zone title's strip when one is declared. The step is
  // a constant — it never shrinks to fit, so a stack taller than its
  // frame runs past the frame's bottom instead of overlapping.
  const emptyStack = cardStackLayout(0);
  assert(emptyStack.height === CARD_PAD * 2 + CARD_H && emptyStack.step === STACK_STEP &&
    STACK_STEP === CARD_H + CARD_GAP,
    'an empty stack frames exactly one card, like the fans; the stack step is one full card plus its gap');
  const threeStack = cardStackLayout(3);
  assert(threeStack.height === CARD_PAD * 2 + 3 * CARD_H + 2 * CARD_GAP,
    'a three-card stack stands three full cards tall plus padding and gaps — no overlap anywhere');

  const stackBoard = { kind: 'board', id: 'tb-stack', label: 'Stack board', width: 8, height: 10 };
  const stackZoneComp = {
    kind: 'zone', id: 'stack-z', label: 'Reserved cards', holds: 'card', stack: 'vertical',
    title: 'Reserved', sort: ['points'], at: { x: 0, y: 0, w: 2.4, h: 8.25 },
  };
  const stackCards = [3, 0, 1].map((pts, i) => ({
    ...card, id: `sc${i}`, points: pts, location: { component: 'stack-z' },
  }));
  const stackBoardEl = boardComponentEl(stackBoard, [stackBoard, stackZoneComp], viewWith({ 'stack-z': stackCards }));
  const stackZoneEl = zoneElOf(findAll(stackBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  assert(stackZoneEl.classList.contains('zone-stack-vertical') && stackZoneEl.classList.contains('zone-tight'),
    'a zone declaring stack: "vertical" renders as a vertical stack frame');
  const stackEls = findAll(stackZoneEl, (n) => n.classList.contains('card'));
  assert(stackEls.length === 3 &&
    stackEls.map((el) => el.style.top).join('|') ===
      [`${CARD_PAD + 20}px`, `${CARD_PAD + 20 + STACK_STEP}px`, `${CARD_PAD + 20 + 2 * STACK_STEP}px`].join('|'),
    'stacked cards sit one below another at the full-card step, in the declared sort order, below the title strip');
  const stackLeft = Math.max(CARD_PAD, Math.round((2.4 * BOARD_UNIT - 4 - CARD_W) / 2));
  assert(stackEls.every((el) => el.style.left === `${stackLeft}px`),
    'stacked cards centre in the frame, like the vertical fan\'s cascade');
  const stackSlotH = 8.25 * BOARD_UNIT - 4;
  assert(parseFloat(stackZoneEl.style.width) === 2.4 * BOARD_UNIT - 4 &&
    stackZoneEl.style.height === `${stackSlotH}px`,
    'a stack zone fills its slot in both dimensions, like the fans');
  assert(parseFloat(stackEls[2].style.top) + CARD_H <= stackSlotH,
    'three stacked cards under the title strip fit the 8.25-unit slot exactly — every card wholly inside the frame');

  // The step never shrinks: five cards in a shorter slot keep the
  // full-card step and the frame keeps the slot's height — the lower
  // cards run past the frame's bottom (guidance: they show whole
  // beyond it) rather than overlapping.
  const tallStackComp = { ...stackZoneComp, id: 'stack-tall', title: false, at: { x: 0, y: 0, w: 2.4, h: 6 } };
  const tallCards = [0, 1, 2, 3, 4].map((pts, i) => ({
    ...card, id: `st${i}`, points: pts, location: { component: 'stack-tall' },
  }));
  const tallBoardEl = boardComponentEl(stackBoard, [stackBoard, tallStackComp], viewWith({ 'stack-tall': tallCards }));
  const tallZoneEl = zoneElOf(findAll(tallBoardEl, (n) => n.classList.contains('board-slot'))[0]);
  const tallEls = findAll(tallZoneEl, (n) => n.classList.contains('card'));
  assert(tallEls.length === 5 &&
    tallEls.map((el) => el.style.top).join('|') ===
      [0, 1, 2, 3, 4].map((i) => `${CARD_PAD + i * STACK_STEP}px`).join('|') &&
    tallZoneEl.style.height === `${6 * BOARD_UNIT - 4}px`,
    'an over-full stack keeps the full-card step and the slot height — cards extend past the frame whole, never overlap');

  // The declaration alone drives this branch too: no holds, non-card
  // pieces — the stack still applies.
  const stackTrapZone = { kind: 'zone', id: 'stack-trap', label: 'Stack trap', stack: 'vertical', at: { x: 0, y: 0, w: 2.4, h: 6 } };
  const stackTrapPieces = [0, 1].map((i) => ({ id: `sk${i}`, kind: 'token', label: `S${i}`, location: { component: 'stack-trap' } }));
  const stackTrapEl = boardComponentEl(stackBoard, [stackBoard, stackTrapZone], viewWith({ 'stack-trap': stackTrapPieces }));
  const stackTrapZoneEl = zoneElOf(findAll(stackTrapEl, (n) => n.classList.contains('board-slot'))[0]);
  const stackTrapEls = findAll(stackTrapZoneEl, (n) => n.classList.contains('piece'));
  assert(stackTrapZoneEl.classList.contains('zone-stack-vertical') && stackTrapEls.length === 2 &&
    parseFloat(stackTrapEls[1].style.top) > parseFloat(stackTrapEls[0].style.top),
    'a zone declaring stack: "vertical" stacks on the declaration alone — holds/contents are not re-checked');
}

// --- Canvas legend + turn pill -------------------------------------------------
// The legend strip exists only where the setup declares seat symbols:
// a supply declaring a seat whose piece label is a short glyph. The
// tic-tac-toe shape (supplies declaring X and O, glyph pieces) earns
// the strip; a word-labelled supply (a gem pool) declares no symbol.
{
  const tttSummary = {
    setupName: 'Tic-Tac-Toe',
    seats: [
      { id: 'X', label: 'Crosses', username: 'Tyler' },
      { id: 'O', label: 'Noughts', username: 'Janelle' },
    ],
    components: [
      { kind: 'supply', id: 'x-supply', label: 'Crosses supply', seat: 'X', piece: { kind: 'cross', label: '✕' } },
      { kind: 'supply', id: 'o-supply', label: 'Noughts supply', seat: 'O', piece: { kind: 'nought', label: '○' } },
    ],
    markers: { current_turn: 'Tyler' },
    pending: [],
  };
  const symbols = seatSymbols(tttSummary.components);
  assert(symbols.get('X') === '✕' && symbols.get('O') === '○',
    'seatSymbols reads the glyph from the supply that declares the seat');
  const items = legendItems(tttSummary);
  assert(items.length === 2 && items[0].name === 'Tyler' && items[0].symbol === '✕' && items[0].isCurrent === true &&
    items[1].name === 'Janelle' && items[1].isCurrent === false,
    'legendItems names each seat\'s player, carries its symbol, and marks whose turn it is');
  assert(turnPillText(tttSummary, 'Janelle') === '✕ Tyler to move',
    'the turn pill names the player to move, with their symbol');
  const wordy = {
    ...tttSummary,
    components: [
      { kind: 'supply', id: 'gem-ruby', label: 'Ruby gems', seat: 'X', piece: { kind: 'gem', label: 'Ruby' } },
    ],
  };
  assert(legendItems(wordy).length === 0,
    'no declared glyphs, no legend strip — the strip never duplicates what frames and labels already say');
  const phaseSummary = {
    ...tttSummary,
    markers: {},
    awaiting: { declared: ['Tyler', 'Janelle'], submitted: [], remaining: ['Janelle'], locked: false },
  };
  assert(turnPillText(phaseSummary, 'Tyler') === '○ Janelle to move',
    'in a simultaneous phase the pill names who the phase still waits on');
  const lockedSummary = { ...phaseSummary, awaiting: { declared: ['Tyler', 'Janelle'], submitted: ['Tyler', 'Janelle'], remaining: [], locked: true } };
  assert(turnPillText(lockedSummary, 'Tyler') === 'Waiting for the GM',
    'a locked phase reads as waiting for the GM');
  const quietSummary = { ...tttSummary, markers: {}, pending: [] };
  assert(turnPillText(quietSummary, 'Tyler') === null,
    'no turn information in the state, no pill');
  const submittedSummary = {
    ...tttSummary,
    pending: [{ actor: 'Tyler', status: 'pending', open: false }],
  };
  assert(turnPillText(submittedSummary, 'Tyler') === '✕ Tyler — waiting for the GM',
    'my submitted turn waiting on the GM outranks the marker that still names me');
  assert(turnPillText(submittedSummary, 'Muse') === '✕ Tyler — waiting for the GM',
    'the GM, who sees the pending list, gets the same waiting pill');
  // The opponent's summary is filtered by design: her pending list is
  // EMPTY while Tyler's turn awaits — the wait reaches her pill from
  // the shared bookkeeping instead (the public pending count plus the
  // marker that still names the submitter).
  const opponentSummary = { ...tttSummary, pending: [], pendingCount: 1 };
  assert(turnPillText(opponentSummary, 'Janelle') === '✕ Tyler — waiting for the GM',
    'the opponent sees the wait too — from pendingCount + the marker, not her (empty) pending list');
  const opponentQuiet = { ...tttSummary, pending: [], pendingCount: 0 };
  assert(turnPillText(opponentQuiet, 'Janelle') === '✕ Tyler to move',
    'with nothing pending, the opponent\'s pill falls back to the marker');
  const draftOnlySummary = {
    ...tttSummary,
    pending: [{ actor: 'Tyler', status: 'pending', open: true }],
    pendingCount: 0,
  };
  assert(turnPillText(draftOnlySummary, 'Tyler') === '✕ Tyler to move',
    'an open (unsubmitted) entry is not a wait — the marker still rules');
  // A declared winner (the `winner` marker the GM sets through their
  // own path when the game ends) outranks every turn shape, for
  // every viewer: the pill reads as the result, and the status line
  // carries it in the Table view's words.
  const winnerSummary = { ...tttSummary, markers: { current_turn: null, winner: 'Tyler' } };
  assert(turnPillText(winnerSummary, 'Tyler') === '🏆 Tyler wins',
    'a declared winner: the pill reads as the result');
  assert(turnPillText(winnerSummary, 'Janelle') === '🏆 Tyler wins',
    'a declared winner: the opponent\'s pill reads the same result');
  const winnerMidTurn = { ...tttSummary, markers: { current_turn: 'Janelle', winner: 'Tyler' } };
  assert(turnPillText(winnerMidTurn, 'Janelle') === '🏆 Tyler wins',
    'the winner outranks a turn marker that was never cleared');
  const winnerStatus = statusText(
    { ...winnerSummary, ledger: { openEntry: null, actionCount: 587, entryCount: 260 } },
    'Janelle'
  );
  assert(winnerStatus.includes('🏆 Game over — Tyler wins'),
    'the status line carries the result — "Game over — Tyler wins"');
  const quietStatus = statusText(
    { ...tttSummary, markers: {}, ledger: { openEntry: null, actionCount: 3, entryCount: 1 } },
    'Tyler'
  );
  assert(!quietStatus.includes('Game over'),
    'no winner declared, no game-over wording in the status line');
  const tile = counterTileEl(
    { kind: 'counter', id: 'tp', label: 'P1 Prestige', seat: 'P1', value: 12 },
    { seats: [{ id: 'P1', label: 'Player 1', username: 'Tyler' }] },
    {}
  );
  const tileLabel = findAll(tile, (n) => n.classList.contains('counter-tile-label'))[0];
  assert(tile.classList.contains('counter-tile') && tileLabel && tileLabel.textContent === 'Tyler Prestige',
    'the counter tile takes the seat-name rule like the panel row does');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
