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

const { fitTransform, zoomAt, panBy, clampScale, transformCss, MIN_SCALE, MAX_SCALE } =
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

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
