// Board Game Sandbox — canvas split views (client tests).
//
// These drive the real table page (web/app.js + web/render.js +
// web/splitview.js, loaded by test/clientharness.js) against a real
// local server, on the real Splendor setup carrying the split
// declaration the gallery draft proposed (the same views/split the
// gallery story declares; the declaration is injected into the
// setup object this test posts, which is also what proves the
// snapshot path: the table's config picks the declaration up from
// its setup at creation). The declaration went live in
// setups/splendor.json on 18 Dec 2026 (Tyler approved the gallery
// draft); the 'plain' scenario below strips it back out to keep
// pinning the no-declaration path.
//
// Covered: the declaration reaches the state read (and is absent
// without one); a malformed declaration is refused at creation; the
// panes render instead of the single canvas; the switcher offers
// only SEATED players' views (it appears when the second seat is
// claimed); Mine returns to the viewer's own view; per-view zoom
// persists (localStorage, keyed by setup + view) and is restored on
// switching back; and a tap move crosses panes — a gem picked up
// from the bank in the MAIN pane lands in the player's pool tapped
// in the PLAYER pane. The no-declaration case boots separately
// (argv 'plain'): one process, one page boot — the single canvas
// renders exactly as before. Also covered: the hard-clip zoom
// floor — zooming out stops AT the home framing (multiplier never
// below 1), a persisted multiplier below 1 loads as the fit
// framing, and under FREE clip zooming out past the fit stays
// allowed (argv 'free', another separate boot). Resizes are
// pinned at module level (argv 'resize'): the fake DOM lets a
// viewport's pixel size be set directly, which the page-level
// harness cannot do (a re-render rebuilds its elements). The
// aspect-true pane layout is pinned at module level too (argv
// 'layout'): each pane's box takes its current view's aspect, so
// at the fit zoom the composed window is exactly the view's rect,
// across window sizes and both form factors. The arrangement
// follows the container's SHAPE (argv 'aspect'): a portrait
// container stacks — pinned at Tyler's iPad Pro size, 1032x1376,
// where the old width rule chose side by side and left the bottom
// half empty — a landscape one sits side by side, a resize across
// square flips the arrangement with zooms and view selections
// intact, and the table's Layout override (Auto / Stacked / Side
// by side) forces either arrangement, persists per setup +
// player, and is ignored by control-less pane sets.
//
// Run:  node test/clientsplitview.test.js

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { bootServer, bootClient, apiRaw, makeDocument, makeLocalStorage, dispatch } from './clientharness.js';
import { fitRectTransform, clampWindowToRect, zoomAt } from '../web/boardview.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// The declaration proposed for Splendor (gallery draft, 18 Dec
// 2026): rects derived from setups/splendor.json's own geometry —
// the main view is the shared strip between the player frames
// (y 8.95 → 21.5), each player view is its frame's rect.
const SP_VIEWS = [
  { id: 'main', name: 'Main board', rect: { x: 0, y: 8.95, w: 19, h: 12.55 } },
  { id: 'p1', name: 'Player 1', seat: 'P1', rect: { x: 0, y: 21.5, w: 18.7, h: 8.65 } },
  { id: 'p2', name: 'Player 2', seat: 'P2', rect: { x: 0, y: 0.3, w: 18.7, h: 8.65 } },
];
const SP_SPLIT = { clip: 'hard', panes: [{ views: ['main'] }, { views: ['p1', 'p2'] }] };

// The canvas colour (Tyler, 18 Dec 2026): Splendor's board declares
// no `color`, so every surface behind the canvas reads CREAM
// (#f3eddc — render.js's CANVAS_DEFAULT, pinned in render.test.js). A
// style value may come back as the hex or its rgb() form depending
// on the DOM, so accept either.
const isCream = (v) => v === '#f3eddc' || v === 'rgb(243, 237, 220)';

async function plainScenario() {
  // No declaration → the single canvas, exactly as before. The live
  // setup declares split views now, so strip the declaration out of
  // the posted setup object to exercise the no-declaration path.
  const { base, child } = await bootServer();
  try {
    const splendor = JSON.parse(readFileSync(new URL('../setups/splendor.json', import.meta.url), 'utf8'));
    delete splendor.views;
    delete splendor.split;
    const created = await apiRaw(base, 'POST', '/api/tables', { setup: splendor });
    const h = await bootClient({ base, tableId: created.tableId, username: 'Tyler' });
    await h.until(
      () => h.findAll((n) => n.classList && n.classList.contains('board-viewport'))[0],
      'the single canvas to render');
    assert(h.findAll((n) => n.classList && n.classList.contains('split-panes')).length === 0,
      'plain table: no split panes are rendered');
    assert(h.findAll((n) => n.classList && n.classList.contains('board-viewport')).length === 1,
      'plain table: exactly one board viewport (the single canvas)');
    // Single-canvas mode: the page area around the board — the
    // #components column — and the viewport itself paint in the
    // canvas colour, so the screen reads as one table surface.
    const plainVp = h.findAll((n) => n.classList && n.classList.contains('board-viewport'))[0];
    const compCol = h.findAll((n) => n.id === 'components')[0];
    assert(plainVp && isCream(plainVp.style.background),
      'plain table: the single canvas viewport background is the canvas colour (cream, undeclared)');
    assert(compCol && isCream(compCol.style.background),
      'plain table: the page area around the board (#components) matches the canvas colour');
    const s = await apiRaw(base, 'GET', `/api/tables/${created.tableId}?as=Tyler`);
    assert(!('views' in s) && !('split' in s),
      'plain table: the state read carries no views/split keys at all');
    h.restore();
  } finally {
    child.kill();
  }
}

if (process.argv[2] === 'plain') {
  await plainScenario();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS (plain)');
  process.exit(failures ? 1 : 0);
}

async function freeScenario() {
  // FREE clip: the rect is a home framing, not a cage — zooming out
  // past the fit scale stays allowed (still bounded by the global
  // scale clamps), and the sub-1 multiplier persists as-is.
  const { base, child } = await bootServer();
  try {
    const splendor = JSON.parse(readFileSync(new URL('../setups/splendor.json', import.meta.url), 'utf8'));
    const created = await apiRaw(base, 'POST', '/api/tables', {
      setup: { ...splendor, views: SP_VIEWS, split: { clip: 'free', panes: SP_SPLIT.panes } },
    });
    const tableId = created.tableId;
    await apiRaw(base, 'POST', `/api/tables/${tableId}/events`, {
      actor: 'Tyler', type: 'seat_claimed', payload: { seat: 'P1', username: 'Tyler' },
    });
    const h = await bootClient({ base, tableId, username: 'Tyler' });
    const panesOf = () => h.findAll((n) => n.classList && n.classList.contains('split-pane'));
    const inPane = (pane, pred) => {
      const out = [];
      const walk = (n) => { if (pred(n)) out.push(n); for (const c of n.children || []) walk(c); };
      walk(pane);
      return out;
    };
    const hasClass = (cls) => (n) => n.classList && n.classList.contains(cls);
    const level = () => parseFloat((inPane(panesOf()[1], hasClass('board-zoom-level'))[0] || {}).textContent);
    await h.until(() => panesOf()[1], 'the free-clip split panes to render');
    const fitLevel = level();
    for (let i = 0; i < 3; i++) {
      h.click(inPane(panesOf()[1], hasClass('board-zoom-out'))[0]);
      await h.settle(40);
    }
    assert(level() < fitLevel,
      `free clip: zooming out drops below the fit framing (${fitLevel}% → ${level()}%)`);
    const stored = parseFloat(h.localStorage.getItem('bgs-view-zoom:splendor:p1'));
    assert(Number.isFinite(stored) && stored < 1,
      `free clip: the persisted zoom multiplier goes below 1 (found ${stored})`);
    h.restore();
  } finally {
    child.kill();
  }
}

if (process.argv[2] === 'free') {
  await freeScenario();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS (free)');
  process.exit(failures ? 1 : 0);
}

async function resizeScenario() {
  // Drive web/splitview.js directly on the harness's fake DOM:
  // compose a pane at one viewport size, change the size, re-mount
  // (mountAll is the hosts' resize path) and check the camera.
  globalThis.document = makeDocument();
  globalThis.localStorage = makeLocalStorage();
  const { createSplitPanes } = await import('../web/splitview.js');
  const { BOARD_UNIT } = await import('../web/render.js');

  const rect = { x: 0, y: 0, w: 10, h: 10 };
  const rectPx = { x: 0, y: 0, w: rect.w * BOARD_UNIT, h: rect.h * BOARD_UNIT };
  const panes = createSplitPanes({
    views: [{ id: 'main', name: 'Main board', rect }],
    split: { clip: 'hard', panes: [{ views: ['main'] }] },
    getSeats: () => [], username: 'Tyler',
    storage: makeLocalStorage(), setupId: 'resize-test',
  });
  let vpEl = null;
  let surfaceEl = null;
  const el = panes.build(() => {
    const vp = document.createElement('div');
    vp.className = 'board-viewport';
    const surface = document.createElement('div');
    surface.className = 'board-surface';
    vp.appendChild(surface);
    vpEl = vp;
    surfaceEl = surface;
    return vp;
  });
  document.body.appendChild(el);
  panes.mountAll();

  const transformOf = () => {
    const m = /translate\(([^,]+)px, ([^)]+)px\) scale\(([^)]+)\)/.exec(surfaceEl.style.transform || '');
    return m ? { tx: parseFloat(m[1]), ty: parseFloat(m[2]), scale: parseFloat(m[3]) } : null;
  };
  const fitAt = (w, h) => fitRectTransform(w, h, rectPx).scale;
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const pane = panes.panes[0];

  const fit0 = fitAt(800, 600);
  const t0 = transformOf();
  assert(t0 && near(t0.scale, fit0, 1e-9),
    `resize: the pane composes at the fit scale (${t0 && t0.scale} vs ${fit0})`);

  pane.env.zoomIn();
  pane.env.zoomIn();
  const mult = transformOf().scale / fit0;
  assert(mult > 1.2, `resize: zoomed in first (multiplier ${mult.toFixed(3)})`);

  // Shrink 800x600 -> 400x300: multiplier preserved against the new
  // fit, transform exactly fit x multiplier with the clip re-applied.
  vpEl.clientWidth = 400;
  vpEl.clientHeight = 300;
  panes.mountAll();
  const fit1 = fitAt(400, 300);
  const t1 = transformOf();
  assert(near(t1.scale / fit1, mult, 0.01),
    `resize: the multiplier is preserved across the shrink (${(t1.scale / fit1).toFixed(3)} vs ${mult.toFixed(3)})`);
  const expected1 = clampWindowToRect(
    zoomAt(fitRectTransform(400, 300, rectPx), mult, 200, 150), 400, 300, rectPx);
  assert(near(t1.scale, expected1.scale, 1e-6) && near(t1.tx, expected1.tx, 0.5) && near(t1.ty, expected1.ty, 0.5),
    'resize: the shrunk transform is fit x multiplier, hard-clipped at the new size');
  assert(t1.scale >= fit1 - 1e-9, 'resize: the hard-clip floor holds at the new size');

  // Back to fit, then grow: a pane at fit stays exactly at fit.
  pane.env.zoomFit();
  assert(near(transformOf().scale, fit1, 1e-9),
    'resize: Fit returns the pane to the fit scale at the current size');
  vpEl.clientWidth = 1000;
  vpEl.clientHeight = 500;
  panes.mountAll();
  const fit2 = fitAt(1000, 500);
  assert(near(transformOf().scale, fit2, 1e-9),
    `resize: a pane at fit stays exactly at fit after a grow (${transformOf().scale} vs ${fit2})`);

  // Zoom in once and shrink hard: multiplier and floor both hold.
  pane.env.zoomIn();
  const mult2 = transformOf().scale / fit2;
  vpEl.clientWidth = 200;
  vpEl.clientHeight = 150;
  panes.mountAll();
  const fit3 = fitAt(200, 150);
  const t3 = transformOf();
  assert(near(t3.scale / fit3, mult2, 0.01) && t3.scale >= fit3 - 1e-9,
    `resize: a hard shrink keeps the multiplier (${(t3.scale / fit3).toFixed(3)}) and the floor`);
}

if (process.argv[2] === 'resize') {
  await resizeScenario();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS (resize)');
  process.exit(failures ? 1 : 0);
}

async function layoutScenario() {
  // Drive web/splitview.js directly on the harness's fake DOM, as
  // the resize scenario does: the arrangement is arithmetic on the
  // container's pixel size, which the fake DOM lets a test set
  // directly. The browser half of the loop — a viewport element
  // taking the size its pane's box gives it — is simulated by
  // copying each wrap's laid-out size into its viewport before
  // re-mounting (headers measure 0 in the fake DOM, so a viewport
  // is exactly its wrap's size there).
  globalThis.document = makeDocument();
  globalThis.localStorage = makeLocalStorage();
  const { createSplitPanes } = await import('../web/splitview.js');
  const { BOARD_UNIT } = await import('../web/render.js');

  const SEATS = [
    { id: 'P1', username: 'Tyler', label: 'Player 1' },
    { id: 'P2', username: 'Janelle', label: 'Player 2' },
  ];
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const makeVp = (sink) => () => {
    const vp = document.createElement('div');
    vp.className = 'board-viewport';
    const surface = document.createElement('div');
    surface.className = 'board-surface';
    vp.appendChild(surface);
    sink.push({ vp, surface });
    return vp;
  };
  const transformOf = (surface) => {
    const m = /translate\(([^,]+)px, ([^)]+)px\) scale\(([^)]+)\)/.exec(surface.style.transform || '');
    return m ? { tx: parseFloat(m[1]), ty: parseFloat(m[2]), scale: parseFloat(m[3]) } : null;
  };

  // The real Splendor declaration: pane 1 = Main board, pane 2 =
  // the player views, opening on Tyler's (P1).
  const panes = createSplitPanes({
    views: SP_VIEWS, split: SP_SPLIT,
    getSeats: () => SEATS, username: 'Tyler',
    storage: makeLocalStorage(), setupId: 'layout-test',
  });
  const boxes = [];
  const el = panes.build(makeVp(boxes));
  document.body.appendChild(el);
  const wraps = [...el.children];
  const paneViewsInOrder = [SP_VIEWS[0], SP_VIEWS[1]];
  const layoutAt = (w, h) => {
    el.clientWidth = w;
    el.clientHeight = h;
    panes.mountAll();
    wraps.forEach((wrap, i) => {
      boxes[i].vp.clientWidth = parseFloat(wrap.style.width);
      boxes[i].vp.clientHeight = parseFloat(wrap.style.height);
    });
    panes.mountAll();
  };

  for (const [W, H] of [[375, 700], [390, 844], [768, 1024], [1200, 800], [1440, 900]]) {
    layoutAt(W, H);
    const column = H > W;
    let sumStack = 0;
    let maxCross = 0;
    paneViewsInOrder.forEach((view, i) => {
      const wrapW = parseFloat(wraps[i].style.width);
      const wrapH = parseFloat(wraps[i].style.height);
      sumStack += column ? wrapH : wrapW;
      maxCross = Math.max(maxCross, column ? wrapW : wrapH);
      assert(near(wrapW / wrapH, view.rect.w / view.rect.h, 0.01),
        `layout ${W}x${H}: pane ${i + 1}'s box takes the ${view.id} view's aspect (${(wrapW / wrapH).toFixed(3)} vs ${(view.rect.w / view.rect.h).toFixed(3)})`);
      const t = transformOf(boxes[i].surface);
      const rect = {
        x: view.rect.x * BOARD_UNIT, y: view.rect.y * BOARD_UNIT,
        w: view.rect.w * BOARD_UNIT, h: view.rect.h * BOARD_UNIT,
      };
      const win = {
        x: -t.tx / t.scale, y: -t.ty / t.scale,
        w: boxes[i].vp.clientWidth / t.scale, h: boxes[i].vp.clientHeight / t.scale,
      };
      assert(near(win.x, rect.x, 0.75) && near(win.y, rect.y, 0.75) &&
        near(win.w, rect.w, 0.75) && near(win.h, rect.h, 0.75),
        `layout ${W}x${H}: at fit, pane ${i + 1}'s window is exactly the ${view.id} rect (win ${win.w.toFixed(1)}x${win.h.toFixed(1)} @ ${win.x.toFixed(1)},${win.y.toFixed(1)} vs rect ${rect.w}x${rect.h} @ ${rect.x},${rect.y})`);
    });
    assert(sumStack <= (column ? H : W) + 0.75,
      `layout ${W}x${H}: the panes fit inside the window along the stacking axis`);
    assert(maxCross >= (column ? W : H) - 0.75 || sumStack >= (column ? H : W) - 0.75,
      `layout ${W}x${H}: the arrangement is as large as the aspects allow (a cap is met, nothing is under-sized)`);
  }

  // No shares declared: the historical defaults weight the first
  // pane over the second, 55:45 stacked — that weights the SOLVE.
  // At 375x700 the player view (the wider aspect) is what caps the
  // unit, so the main pane comes out of the solve a sliver under
  // the width (~321 of 375) with stacking room below; the enlarge
  // pass stretches it to exactly the width bound, and the stack
  // still ends short of the height — the leftover below is forced
  // by the aspects, and both panes keep their rects at fit (the
  // loop above pinned that at this very size).
  layoutAt(375, 700);
  const wMain = parseFloat(wraps[0].style.width);
  const wPlayer = parseFloat(wraps[1].style.width);
  assert(near(wPlayer, 375, 0.75) && near(wMain, 375, 0.75),
    `layout: at 375 wide both panes sit on the width bound — the player pane from the solve, the main pane enlarged to it (got ${wMain.toFixed(1)} and ${wPlayer.toFixed(1)})`);

  // Declared shares bias the SOLVE: two square views at 3:1 solve
  // 3:1 (400 tall, 133 tall). Then the enlarge pass stretches the
  // smaller pane until bounds stop it — here it reaches the width
  // bound at the same moment the stack fills the container, so
  // both panes end 400 tall and the column is exactly full.
  const shared = createSplitPanes({
    views: [
      { id: 'a', name: 'A', rect: { x: 0, y: 0, w: 5, h: 5 } },
      { id: 'b', name: 'B', rect: { x: 5, y: 0, w: 5, h: 5 } },
    ],
    split: { clip: 'hard', panes: [{ views: ['a'], share: 3 }, { views: ['b'], share: 1 }] },
    getSeats: () => [], username: 'Tyler',
    storage: makeLocalStorage(), setupId: 'layout-shares-test',
  });
  const sharedBoxes = [];
  const elShared = shared.build(makeVp(sharedBoxes));
  document.body.appendChild(elShared);
  elShared.clientWidth = 400;
  elShared.clientHeight = 800;
  shared.mountAll();
  const s0 = parseFloat(elShared.children[0].style.height);
  const s1 = parseFloat(elShared.children[1].style.height);
  assert(near(s1, 400, 0.75) && near(s0 + s1, 800, 0.75),
    `layout: after the enlarge pass the smaller shared pane fills to the bounds — both panes 400 tall, the column exactly full (got ${s0.toFixed(1)}:${s1.toFixed(1)})`);

  // A pane bound to a list re-shapes when its view switches.
  const switchable = createSplitPanes({
    views: [
      { id: 'wide', name: 'Wide', rect: { x: 0, y: 0, w: 10, h: 5 } },
      { id: 'tall', name: 'Tall', rect: { x: 0, y: 0, w: 5, h: 10 } },
    ],
    split: { clip: 'hard', panes: [{ views: ['wide', 'tall'] }] },
    getSeats: () => [], username: 'Tyler',
    storage: makeLocalStorage(), setupId: 'layout-switch-test',
  });
  const switchBoxes = [];
  const elSwitch = switchable.build(makeVp(switchBoxes));
  document.body.appendChild(elSwitch);
  elSwitch.clientWidth = 800;
  elSwitch.clientHeight = 600;
  switchable.mountAll();
  const wrapSwitch = elSwitch.children[0];
  const aspectOfWrap = () => parseFloat(wrapSwitch.style.width) / parseFloat(wrapSwitch.style.height);
  assert(near(aspectOfWrap(), 2, 0.01),
    `layout: the switchable pane opens at the wide view's aspect (got ${aspectOfWrap().toFixed(3)})`);
  const nextBtn = [...wrapSwitch.children[0].children]
    .find((n) => n.classList && n.classList.contains('split-switch-next'));
  dispatch(nextBtn, { type: 'click' });
  assert(near(aspectOfWrap(), 0.5, 0.01),
    `layout: switching the pane's view re-aspects its box (got ${aspectOfWrap().toFixed(3)})`);
}

async function aspectScenario() {
  // The arrangement by SHAPE, driven at module level like the
  // layout scenario (the fake DOM lets a container's pixel size
  // be set directly). Three pins: Tyler's iPad case stacks and
  // fills; a resize across square flips the arrangement with the
  // panes' zooms and view selections intact; the Layout override
  // forces either arrangement and persists per setup + player.
  globalThis.document = makeDocument();
  globalThis.localStorage = makeLocalStorage();
  const { createSplitPanes } = await import('../web/splitview.js');
  const { BOARD_UNIT } = await import('../web/render.js');

  const SEATS = [
    { id: 'P1', username: 'Tyler', label: 'Player 1' },
    { id: 'P2', username: 'Janelle', label: 'Player 2' },
  ];
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const makeVp = (sink) => () => {
    const vp = document.createElement('div');
    vp.className = 'board-viewport';
    const surface = document.createElement('div');
    surface.className = 'board-surface';
    vp.appendChild(surface);
    sink.push({ vp, surface });
    return vp;
  };
  const transformOf = (surface) => {
    const m = /translate\(([^,]+)px, ([^)]+)px\) scale\(([^)]+)\)/.exec(surface.style.transform || '');
    return m ? { tx: parseFloat(m[1]), ty: parseFloat(m[2]), scale: parseFloat(m[3]) } : null;
  };
  // Size the container, let relayout size the wraps, then give
  // each viewport its wrap's size and mount again — the layout
  // scenario's simulation of the browser half of the loop.
  const layoutAt = (panes, panesEl, boxes, w, h) => {
    panesEl.clientWidth = w;
    panesEl.clientHeight = h;
    panes.mountAll();
    [...panesEl.children].forEach((wrap, i) => {
      boxes[i].vp.clientWidth = parseFloat(wrap.style.width);
      boxes[i].vp.clientHeight = parseFloat(wrap.style.height);
    });
    panes.mountAll();
  };
  const rectPxOf = (view) => ({
    x: view.rect.x * BOARD_UNIT, y: view.rect.y * BOARD_UNIT,
    w: view.rect.w * BOARD_UNIT, h: view.rect.h * BOARD_UNIT,
  });

  // --- The iPad case: 1032x1376 (portrait) stacks and fills ------
  const panes = createSplitPanes({
    views: SP_VIEWS, split: SP_SPLIT,
    getSeats: () => SEATS, username: 'Tyler',
    storage: makeLocalStorage(), setupId: 'aspect-test',
  });
  const boxes = [];
  const el = panes.build(makeVp(boxes));
  document.body.appendChild(el);
  const wraps = [...el.children];
  layoutAt(panes, el, boxes, 1032, 1376);
  assert(!el.classList.contains('split-side'),
    'aspect: at 1032x1376 (iPad portrait) the panes STACK — the shape rule, not the width rule');
  const w0 = parseFloat(wraps[0].style.width);
  const h0 = parseFloat(wraps[0].style.height);
  const w1 = parseFloat(wraps[1].style.width);
  const h1 = parseFloat(wraps[1].style.height);
  assert(near(w0, 1032, 0.75) && near(w1, 1032, 0.75),
    `aspect: both panes stretch to the container's width (got ${w0.toFixed(1)} and ${w1.toFixed(1)})`);
  assert(near(w0 / h0, SP_VIEWS[0].rect.w / SP_VIEWS[0].rect.h, 0.01) &&
    near(w1 / h1, SP_VIEWS[1].rect.w / SP_VIEWS[1].rect.h, 0.01),
    'aspect: the panes keep their views\' aspects at the iPad size');
  assert((h0 + h1) / 1376 > 0.8,
    `aspect: the stack fills the height (${(((h0 + h1) / 1376) * 100).toFixed(0)}% — the width rule's row stopped at about half)`);

  // --- A resize across square flips, carrying zoom + view --------
  layoutAt(panes, el, boxes, 1200, 800);
  assert(el.classList.contains('split-side'),
    'aspect: at 1200x800 (landscape) the panes sit side by side');
  const nextBtn = [...wraps[1].children[0].children]
    .find((n) => n.classList && n.classList.contains('split-switch-next'));
  dispatch(nextBtn, { type: 'click' });
  assert(panes.panes[1].nameEl.textContent === 'Janelle',
    'aspect: the player pane is switched to Janelle before the flip');
  panes.panes[1].env.zoomIn();
  panes.panes[1].env.zoomIn();
  const fitBefore = fitRectTransform(boxes[1].vp.clientWidth, boxes[1].vp.clientHeight, rectPxOf(SP_VIEWS[2])).scale;
  const multBefore = transformOf(boxes[1].surface).scale / fitBefore;
  assert(multBefore > 1.2, `aspect: the player pane is zoomed in before the flip (multiplier ${multBefore.toFixed(3)})`);
  layoutAt(panes, el, boxes, 700, 1100);
  assert(!el.classList.contains('split-side'),
    'aspect: resizing across square flips the arrangement to stacked');
  assert(panes.panes[1].nameEl.textContent === 'Janelle',
    'aspect: the pane\'s current view survives the flip');
  const fitAfter = fitRectTransform(boxes[1].vp.clientWidth, boxes[1].vp.clientHeight, rectPxOf(SP_VIEWS[2])).scale;
  const multAfter = transformOf(boxes[1].surface).scale / fitAfter;
  assert(near(multAfter, multBefore, 0.02),
    `aspect: the zoom multiplier survives the flip (${multBefore.toFixed(3)} → ${multAfter.toFixed(3)})`);
  layoutAt(panes, el, boxes, 1200, 800);
  assert(el.classList.contains('split-side') && panes.panes[1].nameEl.textContent === 'Janelle',
    'aspect: resizing back across square restores side by side, view still Janelle');

  // --- The Layout override ----------------------------------------
  const oStorage = makeLocalStorage();
  const oPanes = createSplitPanes({
    views: SP_VIEWS, split: SP_SPLIT,
    getSeats: () => SEATS, username: 'Tyler',
    storage: oStorage, setupId: 'aspect-override', arrangementControl: true,
  });
  const oBoxes = [];
  const oWrap = oPanes.build(makeVp(oBoxes));
  document.body.appendChild(oWrap);
  const oEl = oWrap.querySelector('.split-panes');
  assert(!!oEl && oWrap.classList.contains('split-wrap'),
    'override: the table pane set builds its panes inside the arrangement wrap');
  const bar = oWrap.querySelector('.split-arrange');
  const btns = bar ? [...bar.children].filter((n) => n.classList && n.classList.contains('split-arrange-btn')) : [];
  assert(btns.length === 3 && btns.map((b) => b.textContent).join('|') === 'Auto|Stacked|Side by side',
    'override: the bar carries three labelled buttons — Auto, Stacked, Side by side');
  assert(oPanes.arrangement() === 'auto' && btns[0].classList.contains('on'),
    'override: Auto is the default and shows as the choice in force');
  layoutAt(oPanes, oEl, oBoxes, 1200, 800);
  assert(oEl.classList.contains('split-side'),
    'override: Auto at a landscape shape sits side by side');
  dispatch(btns[1], { type: 'click' });
  assert(oPanes.arrangement() === 'stacked' && !oEl.classList.contains('split-side'),
    'override: Stacked forces the stack at a landscape shape');
  assert(oStorage.getItem('bgs-split-arrangement:aspect-override:Tyler') === 'stacked',
    'override: the choice is remembered per setup + player');
  layoutAt(oPanes, oEl, oBoxes, 700, 1100);
  dispatch(btns[2], { type: 'click' });
  assert(oPanes.arrangement() === 'side' && oEl.classList.contains('split-side'),
    'override: Side by side forces the row at a portrait shape');
  dispatch(btns[0], { type: 'click' });
  assert(oPanes.arrangement() === 'auto' && !oEl.classList.contains('split-side'),
    'override: Auto restores the shape rule (the portrait container stacks)');
  // Persistence across a remount: a fresh pane set over the same
  // storage opens on the remembered choice.
  dispatch(btns[1], { type: 'click' });
  const o2 = createSplitPanes({
    views: SP_VIEWS, split: SP_SPLIT,
    getSeats: () => SEATS, username: 'Tyler',
    storage: oStorage, setupId: 'aspect-override', arrangementControl: true,
  });
  assert(o2.arrangement() === 'stacked',
    'override: a remounted pane set opens on the remembered choice');
  const o2Boxes = [];
  const o2Wrap = o2.build(makeVp(o2Boxes));
  document.body.appendChild(o2Wrap);
  const o2El = o2Wrap.querySelector('.split-panes');
  layoutAt(o2, o2El, o2Boxes, 1200, 800);
  assert(!o2El.classList.contains('split-side'),
    'override: the remembered Stacked rules the first layout, even at a landscape shape');
  // A control-less pane set (the editor preview, the gallery)
  // ignores the stored choice entirely — the shape rules alone.
  const o3 = createSplitPanes({
    views: SP_VIEWS, split: SP_SPLIT,
    getSeats: () => SEATS, username: 'Tyler',
    storage: oStorage, setupId: 'aspect-override',
  });
  const o3Boxes = [];
  const o3El = o3.build(makeVp(o3Boxes));
  document.body.appendChild(o3El);
  layoutAt(o3, o3El, o3Boxes, 1200, 800);
  assert(o3El.classList.contains('split-side'),
    'override: without the table control, the stored choice is ignored — shape rules');
}

if (process.argv[2] === 'aspect') {
  await aspectScenario();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS (aspect)');
  process.exit(failures ? 1 : 0);
}

if (process.argv[2] === 'layout') {
  await layoutScenario();
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS (layout)');
  process.exit(failures ? 1 : 0);
}

// --- Pure camera math (web/boardview.js) --------------------------------------
{
  const t = fitRectTransform(800, 600, { x: 0, y: 0, w: 400, h: 300 });
  assert(t.scale === 2 && t.tx === 0 && t.ty === 0,
    'fitRectTransform upscales a small rect to fill the pane (panes fill their window)');
  const t2 = fitRectTransform(800, 600, { x: 100, y: 50, w: 400, h: 300 });
  assert(t2.scale === 2 && t2.tx === -200 && t2.ty === -100,
    'fitRectTransform frames the rect, not the board origin');
  const clamped = clampWindowToRect({ tx: 500, ty: 0, scale: 2 }, 800, 600, { x: 0, y: 0, w: 400, h: 300 });
  assert(clamped.tx === 0 && clamped.ty === 0,
    'clampWindowToRect pulls a window that escaped the rect back inside it');
  const centred = clampWindowToRect({ tx: 33, ty: -20, scale: 1 }, 800, 600, { x: 0, y: 0, w: 400, h: 300 });
  assert(centred.tx === 200 && centred.ty === 150,
    'clampWindowToRect centres the rect when the window is larger than it');
}

const { base, child } = await bootServer();
try {
  const splendor = JSON.parse(readFileSync(new URL('../setups/splendor.json', import.meta.url), 'utf8'));

  // A malformed declaration is refused at creation.
  let refused = false;
  try {
    await apiRaw(base, 'POST', '/api/tables', {
      setup: { ...splendor, views: SP_VIEWS, split: { panes: [{ views: ['nope'] }] } },
    });
  } catch { refused = true; }
  assert(refused, 'a split binding an undeclared view is refused at creation');

  const created = await apiRaw(base, 'POST', '/api/tables', {
    setup: { ...splendor, views: SP_VIEWS, split: SP_SPLIT },
  });
  const tableId = created.tableId;
  const ev = (actor, type, payload) =>
    apiRaw(base, 'POST', `/api/tables/${tableId}/events`, { actor, type, payload });
  const state = () => apiRaw(base, 'GET', `/api/tables/${tableId}?as=Tyler`);

  const s0 = await state();
  assert(Array.isArray(s0.views) && s0.views.length === 3 && s0.split && s0.split.clip === 'hard' &&
    s0.split.panes.length === 2,
    'the state read carries the snapshotted views + split declaration');

  await ev('Tyler', 'seat_claimed', { seat: 'P1', username: 'Tyler' });

  const h = await bootClient({ base, tableId, username: 'Tyler' });
  const panesOf = () => h.findAll((n) => n.classList && n.classList.contains('split-pane'));
  const inPane = (pane, pred) => {
    const out = [];
    const walk = (n) => { if (pred(n)) out.push(n); for (const c of n.children || []) walk(c); };
    walk(pane);
    return out;
  };
  const hasClass = (cls) => (n) => n.classList && n.classList.contains(cls);
  const paneName = (pane) => (inPane(pane, hasClass('split-pane-name'))[0] || {}).textContent;
  const zoomInBtn = () => inPane(panesOf()[1], hasClass('board-zoom-in'))[0];
  const zoomOutBtn = () => inPane(panesOf()[1], hasClass('board-zoom-out'))[0];
  const zoomLevel = () => (inPane(panesOf()[1], hasClass('board-zoom-level'))[0] || {}).textContent;

  await h.until(() => panesOf()[1], 'the split panes to render');
  assert(panesOf().length === 2, 'split renders: two panes instead of the single canvas');
  // The canvas colour behind the panes: the container (whose
  // centred leftover shows around the panes) and every pane's
  // viewport paint in the board's colour — cream here, since
  // Splendor's board declares none.
  const splitRoot = h.findAll(hasClass('split-panes'))[0];
  assert(splitRoot && isCream(splitRoot.style.backgroundColor),
    'split table: the panes container background is the canvas colour (cream, undeclared)');
  const splitVps = h.findAll(hasClass('board-viewport'));
  assert(splitVps.length === 2 && splitVps.every((vp) => isCream(vp.style.background)),
    'split table: each pane viewport background matches the canvas colour');
  assert(h.findAll(hasClass('split-panes')).length === 1 &&
    h.findAll(hasClass('split-panes'))[0].classList.contains('split-side'),
    'at desktop width the panes sit side by side');
  // --- The Layout override (the live table's own control) ---------
  const arrangeBar = h.findAll(hasClass('split-arrange'))[0];
  const arrangeBtns = arrangeBar
    ? inPane(arrangeBar, hasClass('split-arrange-btn')) : [];
  assert(!!arrangeBar && arrangeBtns.length === 3 &&
    arrangeBtns.map((b) => b.textContent).join('|') === 'Auto|Stacked|Side by side',
    'the table carries the Layout override — Auto / Stacked / Side by side — over the panes');
  assert(arrangeBtns[0].classList.contains('on'),
    'the Layout override defaults to Auto (the shape rule)');
  h.click(arrangeBtns[1]); // Stacked
  await h.settle(60);
  assert(!h.findAll(hasClass('split-panes'))[0].classList.contains('split-side'),
    'Layout → Stacked stacks the panes even at a landscape shape');
  assert(h.localStorage.getItem('bgs-split-arrangement:splendor:Tyler') === 'stacked',
    'the Layout choice is remembered per setup + player');
  h.click(arrangeBtns[0]); // Auto
  await h.settle(60);
  assert(h.findAll(hasClass('split-panes'))[0].classList.contains('split-side'),
    'Layout → Auto restores the shape rule (side by side again)');
  h.localStorage.removeItem('bgs-split-arrangement:splendor:Tyler');
  assert(paneName(panesOf()[0]) === 'Main board', 'pane 1 shows the Main board view');
  assert(paneName(panesOf()[1]) === 'Tyler — your area',
    'the player pane opens on the viewer\'s own area');
  const fitLevel = zoomLevel();
  assert(inPane(panesOf()[1], hasClass('split-switch')).length === 0,
    'with only one seat claimed, the player pane has no switcher (seated players only)');

  // Claim the second seat: the switcher appears, offering Janelle.
  await ev('Janelle', 'seat_claimed', { seat: 'P2', username: 'Janelle' });
  await h.until(() => inPane(panesOf()[1], hasClass('split-switch-next'))[0],
    'the switcher to appear once Janelle is seated');
  // A persisted zoom below the home framing (multiplier 0.5) must
  // load as the fit framing under hard clip, never below it.
  h.localStorage.setItem('bgs-view-zoom:splendor:p2', '0.5');
  h.click(inPane(panesOf()[1], hasClass('split-switch-next'))[0]);
  await h.settle(80);
  assert(paneName(panesOf()[1]) === 'Janelle',
    'the switcher cycles to the other seated player\'s view');
  assert(zoomLevel() === fitLevel,
    'hard clip: a stored zoom of 0.5 loads as the fit framing, not below it');
  h.localStorage.removeItem('bgs-view-zoom:splendor:p2');
  h.click(inPane(panesOf()[1], hasClass('split-switch-next'))[0]);
  await h.settle(80);
  assert(paneName(panesOf()[1]) === 'Tyler — your area',
    'the switcher wraps back to Tyler — no unseated views in between');

  // --- Per-view zoom: persisted, and per view --------------------------------
  const levelBefore = zoomLevel();
  h.click(zoomInBtn());
  await h.settle(80);
  const storedP1 = parseFloat(h.localStorage.getItem('bgs-view-zoom:splendor:p1'));
  assert(Number.isFinite(storedP1) && storedP1 > 1,
    `zooming the p1 view persists its zoom multiplier (found ${storedP1})`);
  const levelZoomed = zoomLevel();
  assert(levelZoomed !== levelBefore,
    `the pane's zoom level moves with the zoom (${levelBefore} → ${levelZoomed})`);
  h.click(inPane(panesOf()[1], hasClass('split-switch-next'))[0]); // → Janelle
  await h.settle(80);
  assert(zoomLevel() === levelBefore && !h.localStorage.getItem('bgs-view-zoom:splendor:p2'),
    'Janelle\'s view keeps its own (default) zoom — Tyler\'s zoom did not leak across views');
  h.click(inPane(panesOf()[1], hasClass('split-mine'))[0]);
  await h.settle(80);
  assert(paneName(panesOf()[1]) === 'Tyler — your area',
    'Mine jumps the pane back to the viewer\'s own player view');
  assert(zoomLevel() === levelZoomed,
    'returning to Tyler\'s view restores his remembered zoom');

  // --- Hard clip: zooming out stops AT the home framing -----------------------
  h.click(zoomOutBtn());
  await h.settle(40);
  h.click(zoomOutBtn());
  await h.settle(40);
  assert(zoomLevel() === levelBefore,
    'hard clip: zooming out reaches the fit framing and stops there (does not pass through it)');
  for (let i = 0; i < 6; i++) {
    h.click(zoomOutBtn());
    await h.settle(40);
  }
  assert(zoomLevel() === levelBefore,
    'hard clip: repeated zoom-out never drops below the home framing');
  assert(parseFloat(h.localStorage.getItem('bgs-view-zoom:splendor:p1')) === 1,
    'hard clip: the persisted zoom multiplier bottoms out at exactly 1');

  // --- Cross-pane tap move -----------------------------------------------------
  const supplyRowIn = (pane, supplyId) =>
    inPane(pane, (n) => n.dataset && n.dataset.supplyId === supplyId)[0];
  const templateIn = (pane, supplyId) => {
    const row = supplyRowIn(pane, supplyId);
    return row ? inPane(row, hasClass('piece'))[0] : null;
  };
  const remainingOf = async (supplyId) => {
    const s = await state();
    const c = s.components.find((x) => x.id === supplyId);
    return c ? c.remaining : null;
  };
  const bankBefore = await remainingOf('gem-emerald');
  const poolBefore = await remainingOf('p1-gems-emerald');
  await h.until(() => templateIn(panesOf()[0], 'gem-emerald'), 'the bank template in pane 1');
  h.click(templateIn(panesOf()[0], 'gem-emerald')); // pick up in the MAIN pane
  await h.settle(80);
  h.click(supplyRowIn(panesOf()[1], 'p1-gems-emerald')); // drop target in the PLAYER pane
  await h.until(async () => (await remainingOf('p1-gems-emerald')) === poolBefore + 1,
    'the gem to land in Tyler\'s emerald pool');
  assert((await remainingOf('gem-emerald')) === bankBefore - 1,
    'cross-pane tap move: the bank lost the gem the player pane gained');

  h.restore();
} finally {
  child.kill();
}

// The no-declaration boot (separate process: one page boot each).
{
  const res = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'plain'], {
    encoding: 'utf8',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.status !== 0 && res.stderr) process.stderr.write(res.stderr);
  assert(res.status === 0, 'plain (no declaration) scenario: single canvas, no views on the read');
}

// The free-clip boot (separate process, same reason).
{
  const res = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'free'], {
    encoding: 'utf8',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.status !== 0 && res.stderr) process.stderr.write(res.stderr);
  assert(res.status === 0, 'free clip scenario: zoom-out past the home framing stays allowed');
}

// The resize scenario (separate process, same reason).
{
  const res = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'resize'], {
    encoding: 'utf8',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.status !== 0 && res.stderr) process.stderr.write(res.stderr);
  assert(res.status === 0, 'resize scenario: multiplier preserved, clip re-applied at the new size');
}

// The aspect-true layout scenario (separate process, same reason).
{
  const res = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'layout'], {
    encoding: 'utf8',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.status !== 0 && res.stderr) process.stderr.write(res.stderr);
  assert(res.status === 0, 'layout scenario: pane boxes take their views\' aspects, windows equal rects at fit');
}

// The shape-arrangement scenario (separate process, same reason).
{
  const res = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'aspect'], {
    encoding: 'utf8',
  });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.status !== 0 && res.stderr) process.stderr.write(res.stderr);
  assert(res.status === 0, 'aspect scenario: shape rules the arrangement, the flip carries zoom + view, the override persists');
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nPASS');
process.exit(failures ? 1 : 0);
