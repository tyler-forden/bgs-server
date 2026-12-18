// Board Game Sandbox — setup editor: frame background art (18 Dec 2026).
//
// The engine has always validated and rendered a frame's
// `background: { image, x, y, w, h }` (Railroad Ink's printed
// boards), but the editor locked it in chunk 1. This suite pins its
// opening, in the same three layers as setupeditor.test.js:
//   1. The locked-field guard (shared/setup-diff.js) as a pure unit:
//      a frame may gain the whole declaration, change the image or
//      any rect number, or clear it; `background` on any other kind
//      is refused WITH ITS PATH; malformed values are refused.
//      validateSetup keeps judging the ranges and the fit inside
//      the frame (a spilling rect is refused there).
//   2. The draft endpoints over HTTP: a frame-background draft saves
//      and loads back; a background on a zone is refused by name.
//   3. The editor page under jsdom: select a frame, upload an image
//      (the preview — the real renderer — stamps the art, with the
//      rect defaulted to the frame's own `at`), save, reload the
//      setup and find the art still there; edit a rect number and
//      see it persist; remove the image and see it gone everywhere.
//
// Run:  node test/setupeditor5.test.js

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bootServer } from './clientharness.js';
import { checkDraftDiff } from '../shared/setup-diff.js';
import { validateSetup } from '../shared/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const loadSetup = (id) =>
  JSON.parse(readFileSync(new URL(`../setups/${id}.json`, import.meta.url), 'utf8'));

function compEntry(setup, compId) {
  const i = setup.events.findIndex(
    (ev) => ev.type === 'component_added' && ev.payload.component.id === compId
  );
  return { index: i, comp: setup.events[i].payload.component };
}

const ART = 'data:image/png;base64,fakeart';

// ===========================================================================
// 1. The diff guard
// ===========================================================================
console.log('setup-diff — frame background art');
{
  const base = loadSetup('splendor');
  const frameAt = compEntry(base, 'p1-frame').comp.at;

  const gained = clone(base);
  compEntry(gained, 'p1-frame').comp.background = { image: ART, x: 0, y: 0, w: frameAt.w, h: frameAt.h };
  assert(checkDraftDiff(base, gained).ok,
    'a frame gaining a whole background declaration is allowed');
  assert(validateSetup(gained).length === 0,
    'the gained declaration (rect = the frame\'s own at) passes validateSetup');

  const artBase = clone(base);
  compEntry(artBase, 'p1-frame').comp.background = { image: ART, x: 0, y: 0, w: frameAt.w, h: frameAt.h };

  const imageChanged = clone(artBase);
  compEntry(imageChanged, 'p1-frame').comp.background.image = 'data:image/png;base64,other';
  assert(checkDraftDiff(artBase, imageChanged).ok, 'changing the background image is allowed');

  const rectChanged = clone(artBase);
  compEntry(rectChanged, 'p1-frame').comp.background.x = 0.5;
  compEntry(rectChanged, 'p1-frame').comp.background.w = frameAt.w - 0.5;
  assert(checkDraftDiff(artBase, rectChanged).ok, 'changing background rect numbers is allowed');

  const cleared = clone(artBase);
  delete compEntry(cleared, 'p1-frame').comp.background;
  assert(checkDraftDiff(artBase, cleared).ok, 'clearing a frame background is allowed');

  // Railroad Ink's frames arrive WITH art in the base: editing the
  // bundled declaration itself is ordinary presentation editing.
  const ri = loadSetup('railroad-ink');
  const riEdited = clone(ri);
  compEntry(riEdited, 'p1-frame').comp.background.y = 1.5;
  compEntry(riEdited, 'p1-frame').comp.background.h = 7.85;
  assert(checkDraftDiff(ri, riEdited).ok && validateSetup(riEdited).length === 0,
    'editing a bundled frame background rect (Railroad Ink) is allowed and stays valid');

  const onZone = clone(base);
  compEntry(onZone, 'nobles').comp.background = { image: ART, x: 0, y: 0, w: 1, h: 1 };
  const onZoneCheck = checkDraftDiff(base, onZone);
  assert(!onZoneCheck.ok &&
    onZoneCheck.violations.some((v) => v.path.endsWith('.payload.component.background')),
    'a background on a zone is refused (frames only), naming the background path');

  const onSupply = clone(base);
  compEntry(onSupply, 'gem-emerald').comp.background = { image: ART, x: 0, y: 0, w: 1, h: 1 };
  assert(!checkDraftDiff(base, onSupply).ok,
    'a background on a supply is refused too');

  const emptyImage = clone(base);
  compEntry(emptyImage, 'p1-frame').comp.background = { image: '', x: 0, y: 0, w: 1, h: 1 };
  const emptyCheck = checkDraftDiff(base, emptyImage);
  assert(!emptyCheck.ok &&
    emptyCheck.violations.some((v) => v.path.endsWith('.payload.component.background')),
    'a background with an empty image is refused, naming the background path');

  const hugeImage = clone(base);
  compEntry(hugeImage, 'p1-frame').comp.background = { image: 'x'.repeat(700001), x: 0, y: 0, w: 1, h: 1 };
  const hugeCheck = checkDraftDiff(base, hugeImage);
  assert(!hugeCheck.ok &&
    hugeCheck.violations.some((v) => v.path.endsWith('.payload.component.background')),
    'a background image over the storage cap is refused, naming the background path');

  const badRect = clone(artBase);
  compEntry(badRect, 'p1-frame').comp.background.w = 'wide';
  const badRectCheck = checkDraftDiff(artBase, badRect);
  assert(!badRectCheck.ok &&
    badRectCheck.violations.some((v) => v.path.endsWith('.payload.component.background.w')),
    'a non-numeric background rect number is refused, naming the rect path');

  // The fit inside the frame is validateSetup's judgement, as for a
  // bundled declaration: a rect spilling past the frame is invalid
  // even though the diff guard's shape checks pass it.
  const spilling = clone(base);
  compEntry(spilling, 'p1-frame').comp.background = { image: ART, x: 1, y: 0, w: frameAt.w, h: frameAt.h };
  assert(checkDraftDiff(base, spilling).ok &&
    validateSetup(spilling).some((e) => e.includes('spills outside')),
    'a background rect spilling outside the frame is refused by validateSetup');
}

// ===========================================================================
// 2. The draft endpoints (HTTP, the real local server)
// ===========================================================================
console.log('setup-drafts — frame background over HTTP');
async function apiSoft(base, method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

{
  const { base, child } = await bootServer();
  try {
    const full = await apiSoft(base, 'GET', '/api/setups/splendor');
    const frameAt = compEntry(full.data.setup, 'p1-frame').comp.at;
    const draft = clone(full.data.setup);
    compEntry(draft, 'p1-frame').comp.background = { image: ART, x: 0, y: 0, w: frameAt.w, h: frameAt.h };
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft });
    assert(saved.status === 200 && saved.data.ok === true, 'a frame-background draft saves');
    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    const bg = compEntry(loaded.data.draft, 'p1-frame').comp.background;
    assert(loaded.status === 200 && bg && bg.image === ART && bg.w === frameAt.w && bg.h === frameAt.h,
      'the saved draft loads back with the frame background intact');

    const zoned = clone(full.data.setup);
    compEntry(zoned, 'nobles').comp.background = { image: ART, x: 0, y: 0, w: 1, h: 1 };
    const refused = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft: zoned });
    assert(refused.status === 400 &&
      JSON.stringify(refused.data).includes('background') &&
      JSON.stringify(refused.data).includes('zone'),
      'a draft putting a background on a zone is refused, naming the declaration (validateSetup fires first over HTTP; the diff gate refuses it by path too — layer 1)');

    await apiSoft(base, 'DELETE', '/api/setup-drafts/splendor', { username: 'Editor' });
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 3. The editor page (jsdom, the real page + renderer + server)
// ===========================================================================
console.log('editor page — frame background flow');
{
  const { base, child } = await bootServer();
  try {
    const html = readFileSync(new URL('../web/editor.html', import.meta.url), 'utf8');
    const dom = new JSDOM(html, { url: `${base}/editor.html` });
    dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    global.window = dom.window;
    global.document = dom.window.document;
    global.localStorage = dom.window.localStorage;
    const realFetch = fetch;
    global.fetch = (p, opts) => realFetch(new URL(p, base).href, opts);
    global.localStorage.setItem('bgs-username', 'Editor');
    global.FileReader = dom.window.FileReader; // the background upload reads through it

    await import('../web/editor.js');

    const waitFor = async (fn, what) => {
      const deadline = Date.now() + 10000;
      for (;;) {
        if (fn()) return;
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    const doc = global.document;

    await waitFor(() => doc.querySelectorAll('#editor-setups [data-setup-id]').length >= 6,
      'the setup list');
    const openSplendor = () => [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'splendor').click();
    openSplendor();
    await waitFor(() => doc.querySelector('#editor-preview .board-viewport'),
      'the splendor preview board');

    const frameBtn = doc.querySelector('#editor-components [data-component-id="p1-frame"]');
    assert(!!frameBtn, 'the component list names the p1 frame');
    frameBtn.click();
    const fields = doc.querySelector('#editor-fields');
    const upload = fields.querySelector('input[data-field="background-image"]');
    assert(!!upload && upload.type === 'file',
      'a selected frame offers the background image upload');
    assert(!fields.querySelector('[data-action="background-remove"]'),
      'with no art declared there is no Remove button yet');
    assert(!doc.querySelector('#editor-preview .board-frame-bg[data-frame-id="p1-frame"]'),
      'the preview shows no art for the frame yet');

    // Upload: the art appears in the preview (the real renderer's
    // surface-level art element), with the rect defaulted to the
    // frame's own at.
    const pngFile = new dom.window.File(['fakepng'], 'player-board.png', { type: 'image/png' });
    Object.defineProperty(upload, 'files', { value: [pngFile], configurable: true });
    upload.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await waitFor(() => doc.querySelector('#editor-preview .board-frame-bg[data-frame-id="p1-frame"]'),
      'the preview background art');
    const artEl = doc.querySelector('#editor-preview .board-frame-bg[data-frame-id="p1-frame"]');
    assert(artEl.style.backgroundImage.includes('data:image/png'),
      'the preview stamps the uploaded art as the frame background');
    const frameAt = { w: 18.7, h: 8.65 };
    // (jsdom's CSSOM rounds percentage strings, so compare parsed
    // values, as the gallery's fake-DOM pins do in reverse.)
    assert(Math.abs(parseFloat(artEl.style.width) - (frameAt.w / 19) * 100) < 0.001 &&
      Math.abs(parseFloat(artEl.style.height) - (frameAt.h / 30.25) * 100) < 0.001,
      'the defaulted rect is the frame\'s own at — the art fills the frame');

    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the background save confirmation');
    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    const savedBg = compEntry(loaded.data.draft, 'p1-frame').comp.background;
    assert(loaded.status === 200 && savedBg &&
      savedBg.image.startsWith('data:image/png') &&
      savedBg.x === 0 && savedBg.y === 0 && savedBg.w === frameAt.w && savedBg.h === frameAt.h,
      'the saved draft carries the background with the frame-sized rect');

    // Rect edit: shrink the art's width; the preview and the saved
    // draft follow.
    const wInput = doc.querySelector('#editor-fields input[data-field="background-w"]');
    assert(!!wInput && wInput.value === String(frameAt.w),
      'the rect fields show the current rect');
    wInput.value = '9';
    wInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await waitFor(() => {
      const el = doc.querySelector('#editor-preview .board-frame-bg[data-frame-id="p1-frame"]');
      return el && Math.abs(parseFloat(el.style.width) - (9 / 19) * 100) < 0.001;
    }, 'the preview art at the edited width');
    assert(true, 'editing the rect width re-renders the preview art');
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the rect save confirmation');
    const loaded2 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(compEntry(loaded2.data.draft, 'p1-frame').comp.background.w === 9,
      'the saved draft carries the edited rect');

    // Reload the setup: the saved draft (and its art) is what opens.
    // (Wait for openSetup to actually land — the status line names
    // the loaded draft — or the clicks below can race the reload
    // and land on the pre-reload render's closures.)
    openSplendor();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Loaded your saved draft'),
      'the saved draft to load on reopening');
    await waitFor(() => doc.querySelector('#editor-preview .board-frame-bg[data-frame-id="p1-frame"]'),
      'the preview art after reopening');
    assert(true, 'reopening the setup renders the saved draft\'s art');
    doc.querySelector('#editor-components [data-component-id="p1-frame"]').click();
    assert(!!doc.querySelector('#editor-fields [data-action="background-remove"]'),
      'the reopened frame offers Remove (its art persisted)');

    // Remove: gone from the preview and from the saved draft.
    doc.querySelector('#editor-fields [data-action="background-remove"]').click();
    await waitFor(() => !doc.querySelector('#editor-preview .board-frame-bg[data-frame-id="p1-frame"]'),
      'the preview without the art');
    assert(true, 'removing the image takes the art out of the preview');
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the removal save confirmation');
    const loaded3 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(!('background' in compEntry(loaded3.data.draft, 'p1-frame').comp),
      'the saved draft carries no background after the removal');

    await apiSoft(base, 'DELETE', '/api/setup-drafts/splendor', { username: 'Editor' });
  } finally {
    child.kill();
  }
}

console.log(failures === 0 ? '\nsetupeditor5: PASS' : `\nsetupeditor5: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
