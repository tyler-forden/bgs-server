// Board Game Sandbox — board environment tests.
//
// web/boardenv.js is the shared board environment: the live zoom/pan
// state and gesture wiring BOTH the live table (web/app.js) and the
// component gallery (web/gallery.js) render boards through, so a
// board fits, zooms and pans identically wherever it is drawn. These
// tests pin the state behaviour with fake viewport/surface elements:
// fit on mount, no fit while unmeasurable (a hidden gallery tab),
// zoom, refit, reset, and idempotent wiring.
//
// Run:  node test/boardenv.test.js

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

const { createBoardEnv } = await import('../web/boardenv.js');

function fakeVp(w, h) {
  return {
    clientWidth: w, clientHeight: h, style: {},
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    querySelector: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: () => {},
  };
}
const fakeSurface = () => ({ style: {} });
const board = { kind: 'board', id: 'b1', label: 'B', width: 10, height: 8 }; // 480×384 px

{
  const env = createBoardEnv();
  const vp = fakeVp(400, 300);
  const surface = fakeSurface();
  env.mount(vp, surface, board);
  const t = env.boardTransform('b1');
  assert(Math.abs(t.scale - 0.78125) < 1e-9 && Math.abs(t.tx - 12.5) < 1e-9 && Math.abs(t.ty - 0) < 1e-9,
    'mount fits the board into the viewport (centred, never upscaled past 1)');
  assert(surface.style.transform === 'translate(12.5px, 0px) scale(0.78125)',
    'mount applies the fitted transform to the surface');
  env.zoomIn('b1');
  assert(Math.abs(env.boardTransform('b1').scale - 0.78125 * 1.25) < 1e-9,
    'zoomIn scales around the viewport centre by 1.25');
  env.zoomFit('b1');
  assert(Math.abs(env.boardTransform('b1').scale - 0.78125) < 1e-9,
    'zoomFit refits the board in place');
  env.mount(vp, surface, board);
  assert((vp.listeners.wheel || []).length === 1 && (vp.listeners.pointerdown || []).length === 1,
    'mounting the same viewport twice wires its gestures only once');
  env.reset();
  const t2 = env.boardTransform('b1');
  assert(t2.scale === 1 && t2.tx === 0 && t2.ty === 0,
    'reset clears the per-board state (a fresh table starts unfitted)');
}

{
  // A hidden gallery tab: the viewport cannot be measured, so the fit
  // is deferred — the transform stays at the default — and a later
  // mount, once visible, fits it.
  const env = createBoardEnv();
  const vp = fakeVp(0, 0);
  const surface = fakeSurface();
  env.mount(vp, surface, board);
  const t = env.boardTransform('b1');
  assert(t.scale === 1 && t.tx === 0 && t.ty === 0,
    'an unmeasurable viewport is NOT fitted (and not marked fitted)');
  vp.clientWidth = 960;
  vp.clientHeight = 800;
  env.mount(vp, surface, board);
  assert(env.boardTransform('b1').scale === 1,
    'once measurable, the deferred mount fits — here the board fits at 100%, so scale stays 1 but centred');
  assert(Math.abs(env.boardTransform('b1').tx - (960 - 480) / 2) < 1e-9,
    'the deferred fit centres the board in the now-visible viewport');
}

{
  // mountAll resolves viewports under a root through the caller's
  // board registry — the gallery's mount pass.
  const env = createBoardEnv();
  const vp = fakeVp(400, 300);
  const surface = fakeSurface();
  vp.dataset = { boardId: 'b1' };
  vp.querySelector = (sel) => (sel === '.board-surface' ? surface : null);
  const root = { querySelectorAll: (sel) => (sel === '.board-viewport' ? [vp] : []) };
  env.mountAll(root, new Map([['b1', board]]));
  assert(Math.abs(env.boardTransform('b1').scale - 0.78125) < 1e-9,
    'mountAll mounts each viewport with its registered board');
  env.mountAll(null, null);
  assert(true, 'mountAll tolerates a missing root (the DOM-shim tests have no querySelectorAll)');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:\n - ' + failures.join('\n - '));
  process.exitCode = 1;
}
