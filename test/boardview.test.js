// Board Game Sandbox — board viewport transform tests.
//
// The zoom/pan behaviour of the board canvas lives in web/boardview.js as
// pure arithmetic on a { tx, ty, scale } transform; web/app.js applies
// the results to the surface element. These tests pin what the controls
// do: Fit frames the whole board, zooming keeps the board point under
// the cursor fixed, the scale is clamped, and panning is a pure offset.
//
// Run:  node test/boardview.test.js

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
const near = (a, b) => Math.abs(a - b) < 1e-9;

const { fitTransform, zoomAt, panBy, clampScale, transformCss, MIN_SCALE, MAX_SCALE, splitPaneLayout } =
  await import('../web/boardview.js');

// --- Fit ----------------------------------------------------------------------
const fit = fitTransform(600, 400, 1200, 800);
assert(near(fit.scale, 0.5) && near(fit.tx, 0) && near(fit.ty, 0),
  'fit scales a board down to the viewport and centres it');
const tallFit = fitTransform(300, 400, 1200, 800);
assert(near(tallFit.scale, 0.25) && near(tallFit.tx, 0) && near(tallFit.ty, 100),
  'fit is limited by the tighter dimension and centres on the other');
const noUpscale = fitTransform(2400, 1600, 1200, 800);
assert(near(noUpscale.scale, 1) && near(noUpscale.tx, 600) && near(noUpscale.ty, 400),
  'fit never upscales past 100%');

// --- Zoom (what the + / − buttons and the wheel do) -----------------------------
const start = { tx: 10, ty: 20, scale: 1 };
const zoomed = zoomAt(start, 2, 100, 50);
assert(near(zoomed.scale, 2), 'zooming in multiplies the scale');
const boardPtBefore = { x: (100 - start.tx) / start.scale, y: (50 - start.ty) / start.scale };
const boardPtAfter = { x: (100 - zoomed.tx) / zoomed.scale, y: (50 - zoomed.ty) / zoomed.scale };
assert(near(boardPtBefore.x, boardPtAfter.x) && near(boardPtBefore.y, boardPtAfter.y),
  'zooming keeps the board point under the cursor fixed');
const zoomedOut = zoomAt(zoomed, 0.5, 100, 50);
assert(near(zoomedOut.scale, start.scale) && near(zoomedOut.tx, start.tx) && near(zoomedOut.ty, start.ty),
  'zooming back out by the inverse factor restores the transform');
assert(near(zoomAt(start, 100, 0, 0).scale, MAX_SCALE), 'zoom is clamped at the maximum scale');
assert(near(zoomAt(start, 0.0001, 0, 0).scale, MIN_SCALE), 'zoom is clamped at the minimum scale');
assert(near(clampScale(2), 2) && near(clampScale(-3), 1), 'clampScale passes sane scales, repairs broken ones');

// The button sequence app.js performs: + then + then Fit.
let t = fitTransform(600, 400, 1200, 800);
t = zoomAt(t, 1.25, 300, 200);
t = zoomAt(t, 1.25, 300, 200);
assert(t.scale > 0.5, 'two zoom-in steps raise the scale above the fitted one');
t = fitTransform(600, 400, 1200, 800);
assert(near(t.scale, 0.5), 'Fit returns the view to the fitted transform');

// --- Pan ------------------------------------------------------------------------
const panned = panBy(start, 15, -5);
assert(near(panned.tx, 25) && near(panned.ty, 15) && near(panned.scale, 1),
  'panning offsets the transform without touching the scale');

// --- CSS ------------------------------------------------------------------------
assert(transformCss({ tx: 1, ty: 2, scale: 0.5 }) === 'translate(1px, 2px) scale(0.5)',
  'the transform renders as the CSS the surface element carries');

// --- Split-pane layout ------------------------------------------------------------
// Each pane's viewport takes its view's aspect; shares weight the
// stacking axis; the cross axis caps the whole arrangement uniformly.
{
  // Column: heights follow the shares, widths follow the aspects,
  // and the wider pane (aspect 2 at share 1) is what caps the unit.
  // The solve leaves the square pane at 200x200 — under the width
  // with stacking room to spare — so the enlarge pass stretches it
  // to the width bound (400x400); the wide pane, already at the
  // width, does not move.
  const col = splitPaneLayout({
    width: 400, height: 800, orientation: 'column',
    panes: [{ aspect: 2, share: 1 }, { aspect: 1, share: 1 }],
  });
  assert(col && near(col[0].w, 400) && near(col[0].h, 200) && near(col[1].w, 400) && near(col[1].h, 400),
    'split layout (column): the widest pane caps the unit, and the pane under the width enlarges to it');
  assert(near(col[0].w / col[0].h, 2) && near(col[1].w / col[1].h, 1),
    'split layout (column): every pane keeps its view\'s aspect exactly, enlarged or not');

  // Row: widths follow the shares, heights follow the aspects.
  const row = splitPaneLayout({
    width: 800, height: 400, orientation: 'row',
    panes: [{ aspect: 2, share: 1 }, { aspect: 1, share: 1 }],
  });
  assert(row && near(row[0].w, 400) && near(row[0].h, 200) && near(row[1].w, 400) && near(row[1].h, 400),
    'split layout (row): stacking size follows the shares, cross size the aspects');

  // Shares bias the stacking division (same aspect: heights 3:1).
  // The container is wide enough that the stacking axis binds at
  // the solve — the panes together fill it, so the enlarge pass
  // has no room and the shares' division is what shows.
  const biased = splitPaneLayout({
    width: 1000, height: 800, orientation: 'column',
    panes: [{ aspect: 1, share: 3 }, { aspect: 1, share: 1 }],
  });
  assert(biased && near(biased[0].h / biased[1].h, 3) && near(biased[0].h + biased[1].h, 800),
    'split layout: declared shares weight the stacking-axis division');

  // Cross-axis overflow scales EVERY pane down uniformly: two
  // aspect-4 panes in a 200-wide column end up 200 wide and short,
  // leaving the rest of the stacking axis unused.
  const shrunk = splitPaneLayout({
    width: 200, height: 1000, orientation: 'column',
    panes: [{ aspect: 4, share: 1 }, { aspect: 4, share: 1 }],
  });
  assert(shrunk && near(shrunk[0].w, 200) && near(shrunk[1].w, 200) &&
    near(shrunk[0].h, 50) && shrunk[0].h + shrunk[1].h < 1000,
    'split layout: cross-axis overflow scales all panes down uniformly, leftover stays unused');

  // Headers ride on top of the viewports inside the stacking axis:
  // two square panes + two 30px headers exactly fill 630px.
  const headed = splitPaneLayout({
    width: 300, height: 630, header: 30, orientation: 'column',
    panes: [{ aspect: 1, share: 1 }, { aspect: 1, share: 1 }],
  });
  assert(headed && near(headed[0].h, 285) && near(headed[0].h * 2 + 60, 630),
    'split layout: pane headers are accounted inside the stacking axis');

  // The enlarge pass (Tyler, 18 Dec 2026): "enlarge it until a
  // bound is met" — one rule for both orientations. Desktop row
  // (the Splendor declaration at a short, wide window): the main
  // pane is height-bound at the solve and does not move; the
  // player pane beside it grows until the pair fills the width —
  // the stacking bound, not its own height (which stays under).
  const desk = splitPaneLayout({
    width: 1440, height: 500, header: 28, orientation: 'row',
    panes: [{ aspect: 19 / 12.55, share: 3 }, { aspect: 18.7 / 8.65, share: 2 }],
  });
  assert(desk && near(desk[0].h, 472) && near(desk[0].w + desk[1].w, 1440) &&
    desk[1].h < 472 && desk[1].w > 476,
    'split layout (row): the pane beside a height-bound pane enlarges until the pair fills the width');
  assert(near(desk[0].w / desk[0].h, 19 / 12.55, 1e-6) && near(desk[1].w / desk[1].h, 18.7 / 8.65, 1e-6),
    'split layout (row): enlarged panes keep their views\' aspects');

  // The mobile sliver: in a column, the solve can leave one pane a
  // sliver under the width the other pane sets, with stacking room
  // remaining below. The narrow pane (aspect 1.9) starts at 380 of
  // 400 wide; the enlarge pass puts it exactly on the width bound,
  // aspect exact, and the stack still ends short of the height —
  // the leftover below is geometrically forced, not a failure to
  // stretch.
  const sliver = splitPaneLayout({
    width: 400, height: 800, orientation: 'column',
    panes: [{ aspect: 2, share: 1 }, { aspect: 1.9, share: 1 }],
  });
  assert(sliver && near(sliver[0].w, 400) && near(sliver[0].h, 200) &&
    near(sliver[1].w, 400) && near(sliver[1].w / sliver[1].h, 1.9) &&
    sliver[0].h + sliver[1].h < 800,
    'split layout (column): a pane a sliver under the width enlarges to exactly the width, aspect exact');

  // No pane is privileged: two identical panes under their bounds
  // enlarge together at one rate and meet the stacking bound at
  // the same size — the first-listed pane does not get the room
  // first. (Row: a square pane height-bound at the solve, two
  // aspect-2 panes beside it share the leftover width evenly.)
  const together = splitPaneLayout({
    width: 1200, height: 300, orientation: 'row',
    panes: [{ aspect: 1, share: 1 }, { aspect: 2, share: 1 }, { aspect: 2, share: 1 }],
  });
  assert(together && near(together[0].w, 300) && near(together[1].w, 450) && near(together[2].w, 450) &&
    near(together[0].w + together[1].w + together[2].w, 1200) &&
    near(together[1].w / together[1].h, 2) && near(together[2].w / together[2].h, 2),
    'split layout: panes under their bounds enlarge together — equal panes end equal, the axis filled');

  // Nothing sensible to lay out: no panes, no room, headers eating
  // the whole stacking axis.
  assert(splitPaneLayout({ width: 0, height: 100, orientation: 'column', panes: [{ aspect: 1, share: 1 }] }) === null &&
    splitPaneLayout({ width: 100, height: 100, orientation: 'column', panes: [] }) === null &&
    splitPaneLayout({ width: 100, height: 50, header: 30, orientation: 'column', panes: [{ aspect: 1, share: 1 }, { aspect: 1, share: 1 }] }) === null,
    'split layout: impossible arrangements return null instead of nonsense');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
