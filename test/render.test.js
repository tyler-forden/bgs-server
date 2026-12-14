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
    style: {},
    dataset: {},
    title: '',
    draggable: false,
    textContent: '',
    classList: {
      add: (c) => classes.add(c),
      contains: (c) => classes.has(c),
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    append(...kids) {
      this.children.push(...kids);
    },
    addEventListener() {},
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

const {
  pieceEl, supplyPieceEl, pieceColor, isCardData, boardComponentEl, placedOnBoard, BOARD_UNIT,
  zoneComponentEl, isCardZone, tightCardLayout, CARD_W, CARD_H, CARD_PAD,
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
const looseCounter = { kind: 'counter', id: 'score', label: 'Score', value: 0, at: { x: 0, y: 0, w: 2, h: 2 } };
assert(placedOnBoard(placedZone, canvasBoard) && placedOnBoard(placedSupply, canvasBoard),
  'components with an `at` are placed on the board');
assert(!placedOnBoard(looseCounter, canvasBoard),
  'a counter is never placed on the board, even if its data carries an `at`');
assert(!placedOnBoard({ kind: 'zone', id: 'loose', label: 'Loose' }, canvasBoard),
  'a component with no `at` stays unplaced (stacked rendering)');
assert(!placedOnBoard({ ...placedZone, at: { x: 0, y: 0, w: 2, h: 2, board: 'other' } }, canvasBoard),
  'an `at` naming a different board does not place on this one');

const emptyView = { piecesAt: () => [], ghostsAt: () => [], removedAt: () => [] };
const boardEl = boardComponentEl(canvasBoard, [canvasBoard, placedZone, placedSupply, looseCounter], emptyView);
assert(boardEl.classList.contains('board-viewport'), 'a board renders as a viewport');
const surface = findAll(boardEl, (n) => n.classList.contains('board-surface'))[0];
assert(surface && surface.style.width === `${10 * BOARD_UNIT}px` && surface.style.height === `${6 * BOARD_UNIT}px`,
  'the surface is sized from the board\'s declared units');
const slots = findAll(boardEl, (n) => n.classList.contains('board-slot'));
assert(slots.length === 2, 'only the placed components get slots (the counter does not)');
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

// --- Tight card zones ------------------------------------------------------------
// On a board, a zone that holds cards frames itself tight around them at
// card size; the declared `at` rect is only a maximum. Off a board, and
// for non-card zones, rendering is unchanged.
const ONE_CARD_W = `${CARD_PAD * 2 + CARD_W}px`;
const ONE_CARD_H = `${CARD_PAD * 2 + CARD_H}px`;
assert(tightCardLayout(1, 500).width === CARD_PAD * 2 + CARD_W &&
  tightCardLayout(1, 500).height === CARD_PAD * 2 + CARD_H,
  'tight layout: one card frames at exactly card size plus padding');
assert(tightCardLayout(0, 500).width === CARD_PAD * 2 + CARD_W,
  'tight layout: an empty zone still frames one card (the drop target)');
assert(tightCardLayout(3, 500).width === CARD_PAD * 2 + CARD_W + 2 * (CARD_W + 6),
  'tight layout: a row of cards spreads at full card spacing while it fits');
{
  const fanned = tightCardLayout(10, 300);
  assert(fanned.width <= 300 && fanned.width > CARD_PAD * 2 + CARD_W && fanned.step < CARD_W,
    'tight layout: a long row fans (shrinking step) to stay inside its maximum width');
  assert(tightCardLayout(100, 200).width === 200,
    'tight layout: the frame never exceeds its declared maximum, however many cards');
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
  emptyZoneEl.style.width === ONE_CARD_W && emptyZoneEl.style.height === ONE_CARD_H,
  'an empty designated card slot on a board renders as one card-sized outline');
const filledZoneEl = zoneElOf(slotOf('slot-f'));
assert(filledZoneEl.classList.contains('zone-tight') && filledZoneEl.style.width === ONE_CARD_W,
  'a board slot holding one card frames it at exactly card size (known from the card data alone)');
const boughtEl = zoneElOf(slotOf('bought'));
assert(boughtEl.classList.contains('zone-tight') &&
  boughtEl.style.width === `${CARD_PAD * 2 + CARD_W + 4 * (CARD_W + 6)}px`,
  'an accumulating card zone frames the row of cards actually in it');
const boughtCards = findAll(boughtEl, (n) => n.classList.contains('card'));
assert(boughtCards.length === 5 && boughtCards[1].style.left === `${CARD_PAD + CARD_W + 6}px`,
  'cards in a tight zone line up in a neat row at card spacing');
const tokenZoneEl = zoneElOf(slotOf('tokens-z'));
assert(!tokenZoneEl.classList.contains('zone-tight') && !tokenZoneEl.style.width,
  'a board zone holding non-card pieces keeps the loose rendering');
const offBoard = zoneElOf(zoneComponentEl(filledSlot, tightView));
assert(!offBoard.classList.contains('zone-tight'),
  'the same card zone off a board keeps the stacked (non-tight) rendering');

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
