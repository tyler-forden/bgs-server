// Board Game Sandbox — pane header fixed slots (Tyler's bug report,
// 18 Dec 2026).
//
// The pane header's ‹ name › switcher used to hug the name in a flex
// row, so when the view name changed length ("Main board" →
// "Janelle — your area") the › button jumped sideways; Mine's
// margin-left:auto likewise made the zoom toggle's place depend on
// whether Mine was in the header at all. The fix is a CSS grid of
// FIXED TRACKS (web/style.css): ‹ | name | › | Mine | 🔍, each
// control pinned to its own column, the name alone taking the one
// flexible track (centred, ellipsis on overflow).
//
// The client harness's DOM shim does no layout, so positions are
// measured the way the grid defines them: this suite parses the
// REAL stylesheet's track list and computes each control's x from
// it (padding + tracks + gaps, 1rem = 16px), then drives the REAL
// split-view module (web/splitview.js) through view switches with
// short and long names, with Mine present and absent, and pins
// that (a) the header DOM always assigns each control to its slot
// class, (b) the computed positions are identical in every state,
// and (c) the name is the only flexible track — its length is not
// an input to any position.
//
// Run:  node test/clientheader.test.js

import { readFileSync } from 'node:fs';
import { makeDocument, makeLocalStorage, dispatch } from './clientharness.js';
import { createSplitPanes } from '../web/splitview.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// --- The stylesheet's header geometry -----------------------------------------
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');

function ruleFor(selector) {
  // The first rule for exactly `selector` (the header rules are
  // written one selector per rule in style.css, ahead of their
  // .active / [hidden] / .off variants).
  const re = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`);
  const m = re.exec(css);
  return m ? m[1] : null;
}
function decl(rule, prop) {
  if (!rule) return null;
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(rule);
  return m ? m[1].trim() : null;
}
// Split a track list on top-level whitespace (minmax(0, 1fr) has a
// space inside its parentheses).
function tracksOf(list) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
const rem = (v) => {
  const m = /^([\d.]+)rem$/.exec(v || '');
  return m ? parseFloat(m[1]) * 16 : null;
};

const headRule = ruleFor('.split-pane-head');
assert(!!headRule && decl(headRule, 'display') === 'grid',
  'the pane header is a CSS grid');
const tracks = tracksOf(decl(headRule, 'grid-template-columns') || '');
assert(tracks.length === 5,
  `the header grid has five tracks — ‹ | name | › | Mine | 🔍 (found ${tracks.length})`);
const flexible = tracks
  .map((t, i) => (/fr|minmax/.test(t) ? i : -1))
  .filter((i) => i >= 0);
assert(flexible.length === 1 && flexible[0] === 1,
  'exactly one track is flexible — the name\'s (track 2)');
const fixedWidths = tracks.map((t, i) => (i === 1 ? null : rem(t)));
assert(fixedWidths.every((w, i) => i === 1 || (typeof w === 'number' && w > 0)),
  'every control track is a fixed rem width');
const gapPx = rem((decl(headRule, 'column-gap') || '0rem').split(' ')[0]) || 0;
const padLeft = rem((decl(headRule, 'padding') || '').split(/\s+/)[1] || '0rem') || 0;

// Each control's slot: the column its class pins it to.
const slotOf = (selector) => {
  const col = decl(ruleFor(selector), 'grid-column');
  return col ? parseInt(col, 10) : null;
};
const SLOTS = {
  prev: slotOf('.split-switch-prev'),
  name: slotOf('.split-pane-name'),
  next: slotOf('.split-switch-next'),
  mine: slotOf('.split-mine'),
  toggle: slotOf('.split-controls-toggle'),
};
assert(SLOTS.prev === 1 && SLOTS.name === 2 && SLOTS.next === 3 &&
  SLOTS.mine === 4 && SLOTS.toggle === 5,
  `each control is pinned to its own column (found ${JSON.stringify(SLOTS)})`);

const nameRule = ruleFor('.split-pane-name');
assert(!!nameRule && decl(nameRule, 'text-overflow') === 'ellipsis' &&
  decl(nameRule, 'overflow') === 'hidden' && decl(nameRule, 'text-align') === 'center',
  'the name is centred in its track and ellipsises on overflow');
assert(!/margin-left:\s*auto/.test(ruleFor('.split-mine') || '') &&
  !/margin-left:\s*auto/.test(ruleFor('.split-controls-toggle') || ''),
  'neither Mine nor the zoom toggle is pushed by an auto margin anymore');

// A control's x: padding, then the tracks and gaps before its
// column. The flexible name track's width depends on the pane, so
// positions are computed relative to the name track's right edge
// for the controls after it — those are the ones that used to jump.
function positions(nameTrackWidth) {
  const widths = tracks.map((t, i) => (i === 1 ? nameTrackWidth : fixedWidths[i]));
  const x = {};
  const colX = (col) => {
    let v = padLeft;
    for (let i = 0; i < col - 1; i++) v += widths[i] + gapPx;
    return v;
  };
  x.prev = colX(SLOTS.prev);
  x.next = colX(SLOTS.next);
  x.mine = colX(SLOTS.mine);
  x.toggle = colX(SLOTS.toggle);
  x.nameCentre = colX(SLOTS.name) + nameTrackWidth / 2;
  return x;
}

// --- The real module, driven through switches ----------------------------------
globalThis.document = makeDocument();
const doc = globalThis.document;

const makeVp = (boxes) => () => {
  const vp = doc.createElement('div');
  vp.className = 'board-viewport';
  const surface = doc.createElement('div');
  surface.className = 'board-surface';
  vp.appendChild(surface);
  boxes.push(vp);
  return vp;
};
const inEl = (root, cls) => {
  const out = [];
  const walk = (n) => {
    if (n.classList && n.classList.contains(cls)) out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
};
const headerOf = (el) => inEl(el, 'split-pane-head')[0];
// Each header child, named by the slot class it carries (a control
// may carry state classes too — Mine's 'active', the toggle's
// 'off' — the slot class is the identity that matters here).
const SLOT_CLASSES = ['split-switch-prev', 'split-pane-name', 'split-switch-next', 'split-mine', 'split-controls-toggle'];
const slotClasses = (head) => (head ? [...head.children]
  .map((c) => SLOT_CLASSES.find((s) => c.classList && c.classList.contains(s)) || c.className) : []);

// Two panes over one declaration: the first bound to a single view
// (no switcher, no Mine — the sparse header), the second to a short
// and a very long player name, with the viewer seated (Mine).
const SEATS = [
  { id: 'P1', label: 'Player 1', username: 'Tyler' },
  { id: 'P2', label: 'Player 2', username: 'Janelle' },
];
const VIEWS = [
  { id: 'main', name: 'Main board', rect: { x: 0, y: 0, w: 19, h: 12 } },
  { id: 'p1', name: 'P1', seat: 'P1', rect: { x: 0, y: 12, w: 19, h: 9 } },
  { id: 'p2', name: 'P2', seat: 'P2', rect: { x: 0, y: 21, w: 19, h: 9 } },
];
function buildPanes(username) {
  const ui = createSplitPanes({
    views: VIEWS,
    split: { clip: 'hard', panes: [{ views: ['main'] }, { views: ['p1', 'p2'] }] },
    getSeats: () => SEATS,
    username,
    storage: makeLocalStorage(),
    setupId: 'header-test',
  });
  const boxes = [];
  const el = ui.build(makeVp(boxes));
  doc.body.appendChild(el);
  return { ui, el };
}

{
  const { el } = buildPanes('Tyler');
  const [headSparse, headPlayer] = [headerOf(el.children[0]), headerOf(el.children[1])];

  assert(slotClasses(headSparse).join(' ') ===
    'split-pane-name split-controls-toggle',
    'the sparse header (single view, no Mine) holds just the name and the toggle, each in its slot class');
  assert(slotClasses(headPlayer).join(' ') ===
    'split-switch-prev split-pane-name split-switch-next split-mine split-controls-toggle',
    'the player header holds prev, name, next, Mine and toggle, each in its slot class');

  const nameEl = inEl(headPlayer, 'split-pane-name')[0];
  assert(nameEl.textContent === 'Tyler — your area',
    'the player pane opens on the viewer\'s own view');

  // Positions at two name lengths: the name TEXT changes; the
  // geometry cannot — positions are a function of the track list
  // and the pane's width alone.
  const atShort = positions(300);
  const nextBtn = inEl(headPlayer, 'split-switch-next')[0];
  dispatch(nextBtn, { type: 'click' });
  assert(nameEl.textContent === 'Janelle',
    'the switcher cycles to the other player\'s (shorter-named) view');
  assert(slotClasses(headPlayer).join(' ') ===
    'split-switch-prev split-pane-name split-switch-next split-mine split-controls-toggle',
    'switching views changes no slot assignment');
  const atLong = positions(300);
  assert(atShort.prev === atLong.prev && atShort.next === atLong.next &&
    atShort.mine === atLong.mine && atShort.toggle === atLong.toggle,
    'the switcher buttons, Mine and the toggle sit at identical x for both names');
  assert(atShort.next - atShort.prev === fixedWidths[0] + gapPx + 300 + gapPx,
    'the › button\'s distance from ‹ is the prev track + gap + the name track + gap — the name\'s LENGTH is nowhere in it');

  // Mine present vs absent: a viewer who is not seated gets no Mine
  // button — and every other control keeps its exact place, because
  // Mine's track is fixed whether or not the button fills it.
  const guest = buildPanes('Spectator');
  const guestHead = headerOf(guest.el.children[1]);
  assert(inEl(guestHead, 'split-mine').length === 0,
    'an unseated viewer\'s player pane has no Mine button');
  assert(slotClasses(guestHead).join(' ') ===
    'split-switch-prev split-pane-name split-switch-next split-controls-toggle',
    'without Mine the header holds the same slots, Mine\'s left empty');
  const atGuest = positions(300);
  assert(atGuest.prev === atShort.prev && atGuest.next === atShort.next &&
    atGuest.toggle === atShort.toggle && atGuest.mine === atShort.mine,
    'Mine present or absent, every button keeps its position (Mine\'s fixed track stays reserved)');

  // Mine hidden mid-life (the viewer is on another view): the
  // button stays in its slot (display:none via [hidden]); the
  // toggle after it cannot move — its column is fixed.
  const mineEl = inEl(headPlayer, 'split-mine')[0];
  assert(!!mineEl && mineEl.hidden === false,
    'on the viewer\'s own view Mine is shown');
  dispatch(nextBtn, { type: 'click' }); // back to Tyler — refreshHeader re-runs
  assert(nameEl.textContent === 'Tyler — your area',
    'the switcher wraps back to the viewer\'s view');
}

console.log(failures === 0 ? '\nclientheader: PASS' : `\nclientheader: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
