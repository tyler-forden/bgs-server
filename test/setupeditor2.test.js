// Board Game Sandbox — setup editor tests, chunk 2 (item 3c):
// canvas views + panes editing.
//
// Four layers:
//   1. The diff guard, extended: anything inside a draft's views /
//      split blocks is presentation editing now (create, rename,
//      move, regroup, delete, shares, clip) — while the component
//      lock still refuses ids, kinds and counts with their paths.
//      Plus validateViewsSplit (shared/setup-diff.js), the plain-
//      language consistency gate for the two blocks.
//   2. The draft endpoints over HTTP: a views/split draft saves and
//      round-trips; each inconsistency is refused by name (dangling
//      pane reference, duplicate view ids, a view bound to an
//      undeclared seat, a split with no panes, an empty pane, a bad
//      share); a table created afterwards still matches the BASE
//      setup (drafts stay inert); and a pane SHARE rides the table's
//      state read only when declared — the live Splendor snapshot
//      (no shares) is pinned unchanged.
//   3. splitview share rendering (jsdom, the real module): declared
//      shares weight the panes' laid-out sizes (the stacking-axis
//      division in splitPaneLayout); no shares anywhere → the
//      historical 55:45 stacked weighting; a lone share makes
//      undeclared panes count as 1.
//   4. The editor page (jsdom): create a view, rename it, set its
//      rect numerically, bind it to a seat, group it into a pane,
//      set the pane's share and the clip, save, reload — it's all
//      there; delete the view and it leaves the pane in the same
//      pass; the split preview renders the draft's panes.
//
// Run:  node test/setupeditor2.test.js

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bootServer } from './clientharness.js';
import { checkDraftDiff, validateViewsSplit } from '../shared/setup-diff.js';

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

// ===========================================================================
// 1. The diff guard + validateViewsSplit
// ===========================================================================
console.log('setup-diff — views/split are editable, the lock holds');
{
  const base = loadSetup('splendor');

  const moved = clone(base);
  moved.views[0].rect.x = 1.5;
  assert(checkDraftDiff(base, moved).ok, 'a view rect move is allowed');

  const renamed = clone(base);
  renamed.views[0].name = 'The Shop';
  assert(checkDraftDiff(base, renamed).ok, 'a view rename is allowed');

  const created = clone(base);
  created.views.push({ id: 'extra', name: 'Extra', rect: { x: 0, y: 0, w: 4, h: 4 } });
  created.split.panes[0].views.push('extra');
  assert(checkDraftDiff(base, created).ok, 'a created view, grouped into a pane, is allowed');

  const deleted = clone(base);
  deleted.views = deleted.views.filter((v) => v.id !== 'p2');
  deleted.split.panes[1].views = ['p1'];
  assert(checkDraftDiff(base, deleted).ok, 'a deleted view, stripped from its pane, is allowed');

  const regrouped = clone(base);
  regrouped.split.panes = [{ views: ['p1', 'p2'] }, { views: ['main'] }];
  assert(checkDraftDiff(base, regrouped).ok, 'reordering panes and regrouping views is allowed');

  const shared = clone(base);
  shared.split.panes[0].share = 3;
  shared.split.clip = 'free';
  assert(checkDraftDiff(base, shared).ok, 'a pane share and a clip change are allowed');

  const fromScratch = loadSetup('tic-tac-toe');
  const withViews = clone(fromScratch);
  withViews.views = [{ id: 'all', name: 'Whole board', rect: { x: 0, y: 0, w: 9, h: 9 } }];
  withViews.split = { clip: 'hard', panes: [{ views: ['all'] }] };
  assert(checkDraftDiff(fromScratch, withViews).ok,
    'views/split added to a setup that declares none are allowed');

  const countChange = clone(base);
  compEntry(countChange, 'gem-emerald').comp.count = 7;
  const countCheck = checkDraftDiff(base, countChange);
  assert(!countCheck.ok && countCheck.violations.some((v) => v.path.endsWith('.payload.component.count')),
    'a count change is still refused, naming the count path');

  const idChange = clone(base);
  compEntry(idChange, 'gem-emerald').comp.id = 'gem-emerald-2';
  const idCheck = checkDraftDiff(base, idChange);
  assert(!idCheck.ok && idCheck.violations.some((v) => v.path.endsWith('.payload.component.id')),
    'an id change is still refused, naming the id path');

  const kindChange = clone(base);
  compEntry(kindChange, 'gem-emerald').comp.kind = 'zone';
  assert(!checkDraftDiff(base, kindChange).ok, 'a kind (type) change is still refused');
}

console.log('validateViewsSplit — the consistency gate');
{
  const base = loadSetup('splendor');
  assert(validateViewsSplit(base).length === 0, 'the bundled Splendor declaration is consistent');
  assert(validateViewsSplit(loadSetup('tic-tac-toe')).length === 0,
    'a setup with no views/split has nothing to check');

  const dangling = clone(base);
  dangling.split.panes[0].views = ['nope'];
  assert(validateViewsSplit(dangling).some((p) => p.includes('"nope"')),
    'a pane binding an undeclared view is named');

  const dup = clone(base);
  dup.views.push(clone(dup.views[0]));
  assert(validateViewsSplit(dup).some((p) => p.includes('share the id "main"')),
    'duplicate view ids are named');

  const seat = clone(base);
  seat.views[0].seat = 'P9';
  assert(validateViewsSplit(seat).some((p) => p.includes('"P9"')),
    'a view bound to an undeclared seat is named');

  const noPanes = clone(base);
  noPanes.split = { panes: [] };
  assert(validateViewsSplit(noPanes).some((p) => p.includes('no panes')),
    'a split with zero panes is named');

  const emptyPane = clone(base);
  emptyPane.split.panes.push({ views: [] });
  assert(validateViewsSplit(emptyPane).some((p) => p.includes('pane 3 binds no views')),
    'a pane with zero views is named');

  const badShare = clone(base);
  badShare.split.panes[0].share = -2;
  assert(validateViewsSplit(badShare).some((p) => p.includes("pane 1's share")),
    'a negative share is named');
  const stringShare = clone(base);
  stringShare.split.panes[0].share = 'wide';
  assert(validateViewsSplit(stringShare).some((p) => p.includes("pane 1's share")),
    'a non-numeric share is named');
}

// ===========================================================================
// 2. The draft endpoints (HTTP, the real local server)
// ===========================================================================
console.log('setup-drafts — views/split saves and refusals');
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
    const baseSetup = full.data.setup;

    const draft = clone(baseSetup);
    draft.views[0].rect.x = 0.5;
    draft.split.panes[0].share = 3;
    draft.split.panes[1].share = 2;
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft });
    assert(saved.status === 200 && saved.data.ok === true, 'a views/split draft (moved rect, shares) saves');
    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded.status === 200 && loaded.data.draft.split.panes[0].share === 3 &&
      loaded.data.draft.views[0].rect.x === 0.5,
      'the saved draft loads back with its share and moved rect');

    const refuse = async (mutate, needle, label) => {
      const d = clone(baseSetup);
      mutate(d);
      const res = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft: d });
      assert(res.status === 400 && String(res.data.error || '').includes(needle),
        `${label} is refused, naming it (${res.status}: ${res.data.error || ''})`);
    };
    await refuse((d) => { d.split.panes[0].views = ['nope']; }, '"nope"',
      'a pane binding an undeclared view');
    await refuse((d) => { d.views.push(clone(d.views[0])); }, 'share the id "main"',
      'duplicate view ids');
    await refuse((d) => { d.views[0].seat = 'P9'; }, '"P9"',
      'a view bound to an undeclared seat');
    await refuse((d) => { d.split = { panes: [] }; }, 'no panes',
      'a split with zero panes');
    await refuse((d) => { d.split.panes.push({ views: [] }); }, 'binds no views',
      'a pane with zero views');
    await refuse((d) => { d.split.panes[0].share = -2; }, "pane 1's share",
      'a negative pane share');

    // Inertness: a table created now matches the BASE setup, not the draft.
    const created = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    assert(created.status === 201, 'a table creates from the setup as usual');
    const state = await apiSoft(base, 'GET', `/api/tables/${created.data.tableId}`);
    assert(state.data.views[0].rect.x === baseSetup.views[0].rect.x &&
      !('share' in state.data.split.panes[0]),
      'the new table carries the BASE views — the saved draft changed nothing');

    // Shares ride the state read only when declared.
    const withShares = clone(baseSetup);
    withShares.split.panes[0].share = 3;
    withShares.split.panes[1].share = 2;
    const sharedTable = await apiSoft(base, 'POST', '/api/tables', { setup: withShares });
    assert(sharedTable.status === 201, 'a table creates from a setup declaring shares');
    const sharedState = await apiSoft(base, 'GET', `/api/tables/${sharedTable.data.tableId}`);
    assert(sharedState.data.split.panes[0].share === 3 && sharedState.data.split.panes[1].share === 2,
      'declared shares ride the table state read');
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 3. splitview share rendering (jsdom, the real module)
// ===========================================================================
console.log('splitview — declared shares rule the layout');
{
  const dom = new JSDOM('<!DOCTYPE html><body></body>', { url: 'http://localhost/' });
  global.window = dom.window;
  global.document = dom.window.document;
  const { createSplitPanes } = await import('../web/splitview.js');
  const VIEWS = [
    { id: 'a', name: 'A', rect: { x: 0, y: 0, w: 5, h: 5 } },
    { id: 'b', name: 'B', rect: { x: 5, y: 0, w: 5, h: 5 } },
  ];
  const makeViewport = () => {
    const vp = document.createElement('div');
    vp.className = 'board-viewport';
    const surface = document.createElement('div');
    surface.className = 'board-surface';
    vp.appendChild(surface);
    return vp;
  };
  // Lay a built pane set out in a 400x450 (stacked) container:
  // jsdom measures nothing, so the container's size is defined
  // directly and relayout run — the panes' inline heights are the
  // layout's output. The container is short enough that the
  // stacking axis binds at the solve in all three cases below
  // (the panes together fill it), so the layout's enlarge pass
  // has no room to run and the heights keep the shares' exact
  // ratio — which is what this layer pins.
  const layout = (split) => {
    const api = createSplitPanes({
      views: VIEWS, split, getSeats: () => [], username: null, storage: null, setupId: 'test',
    });
    const el = api.build(makeViewport);
    Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: 450, configurable: true });
    api.relayout();
    return [...el.querySelectorAll('.split-pane')].map((p) => parseFloat(p.style.height));
  };
  const ratio = ([a, b]) => a / b;

  const shared = layout({ clip: 'hard', panes: [{ views: ['a'], share: 3 }, { views: ['b'], share: 2 }] });
  assert(Math.abs(ratio(shared) - 3 / 2) < 0.01,
    `declared shares weight the panes' laid-out sizes 3:2 (got ${shared.map((h) => h.toFixed(1)).join(':')})`);

  const plain = layout({ clip: 'hard', panes: [{ views: ['a'] }, { views: ['b'] }] });
  assert(Math.abs(ratio(plain) - 55 / 45) < 0.01,
    `no shares declared → the historical 55:45 stacked weighting (got ${plain.map((h) => h.toFixed(1)).join(':')})`);

  const mixed = layout({ clip: 'hard', panes: [{ views: ['a'], share: 4 }, { views: ['b'] }] });
  assert(Math.abs(ratio(mixed) - 4) < 0.01,
    `once any pane declares a share, an undeclared pane counts as 1 (got ${mixed.map((h) => h.toFixed(1)).join(':')})`);
}

// ===========================================================================
// 4. The editor page (jsdom, the real page + renderer + server)
// ===========================================================================
console.log('editor page — views/panes flow');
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
    global.localStorage.setItem('bgs-username', 'Editor2');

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
    const fire = (el, type) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true }));

    await waitFor(() => doc.querySelectorAll('#editor-setups [data-setup-id]').length >= 6,
      'the setup list');
    [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'splendor').click();
    await waitFor(() => doc.querySelector('#editor-preview .board-viewport'),
      'the splendor preview board');
    assert(doc.querySelectorAll('#editor-views [data-view-id]').length === 3,
      'the Views panel lists Splendor\'s three declared views');
    assert(!!doc.querySelector('#editor-preview .editor-view-rect[data-view-id="main"]'),
      'the board preview outlines the declared views');

    // Create a view (this also enters draw mode; cancel out of it —
    // jsdom has no geometry to draw with, the numeric path is below).
    [...doc.querySelectorAll('#editor-views button')]
      .find((b) => b.textContent.includes('New view')).click();
    await waitFor(() => doc.querySelector('#editor-views [data-view-id="view-1"]'),
      'the created view in the list');
    assert(true, 'a new view is created and listed');
    assert(doc.querySelector('#editor-draw-note').hidden === false, 'creating a view enters draw mode');
    doc.querySelector('#editor-draw-cancel').click();
    assert(doc.querySelector('#editor-draw-note').hidden === true, 'draw mode cancels cleanly');

    // Rename it, set its rect numerically, bind it to seat P1.
    const fields = doc.querySelector('#editor-view-fields');
    const nameInput = fields.querySelector('input[type="text"]');
    nameInput.value = 'Overlook';
    fire(nameInput, 'input');
    const rectX = fields.querySelector('[data-rect-key="x"]');
    rectX.value = '1';
    fire(rectX, 'input');
    const seatSelect = fields.querySelector('select');
    seatSelect.value = 'P1';
    fire(seatSelect, 'change');
    assert(doc.querySelector('#editor-status').textContent.includes('presentation changes only') ||
      doc.querySelector('#editor-status').textContent.includes('Draft is valid'),
      'the edited draft still reads valid');

    // Group it into pane 1.
    const pane1 = doc.querySelector('#editor-panes [data-pane-index="0"]');
    const addSelect = pane1.querySelector('.editor-pane-add select');
    assert([...addSelect.options].some((o) => o.value === 'view-1'),
      'pane 1 offers the new view for grouping');
    addSelect.value = 'view-1';
    [...pane1.querySelectorAll('.editor-pane-add button')]
      .find((b) => b.textContent.includes('Add view')).click();
    assert(!!doc.querySelector('#editor-panes [data-pane-index="0"] .editor-pane-view[data-view-id="view-1"]'),
      'the view is grouped into pane 1');

    // Pane 2's share, and the clip.
    const pane2 = doc.querySelector('#editor-panes [data-pane-index="1"]');
    const shareInput = pane2.querySelector('.editor-pane-share input');
    shareInput.value = '5';
    fire(shareInput, 'input');
    const clipSelect = doc.querySelector('#editor-panes select');
    clipSelect.value = 'free';
    fire(clipSelect, 'change');

    // Save, and read the draft back off the server.
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the save confirmation');
    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor2');
    const savedView = (loaded.data.draft.views || []).find((v) => v.id === 'view-1');
    assert(loaded.status === 200 && !!savedView, 'the saved draft carries the created view');
    assert(savedView.name === 'Overlook' && savedView.rect.x === 1 && savedView.seat === 'P1',
      'the saved view carries its rename, rect and seat binding');
    assert(loaded.data.draft.split.panes[0].views.includes('view-1'),
      'the saved draft groups the view into pane 1');
    assert(loaded.data.draft.split.panes[1].share === 5 && loaded.data.draft.split.clip === 'free',
      'the saved draft carries pane 2\'s share and the free clip');

    // The split preview renders the draft's panes.
    doc.querySelector('#editor-mode-split').click();
    await waitFor(() => doc.querySelectorAll('#editor-preview .split-pane').length === 2,
      'the split preview panes');
    assert(true, 'the split preview renders the draft through the real split renderer');
    doc.querySelector('#editor-mode-board').click();
    await waitFor(() => doc.querySelector('#editor-preview .board-viewport'),
      'back to the board preview');

    // Delete the view: it leaves pane 1 in the same pass.
    doc.querySelector('#editor-views [data-view-id="view-1"]').click();
    [...doc.querySelectorAll('#editor-view-fields button')]
      .find((b) => b.textContent.includes('Delete view')).click();
    assert(!doc.querySelector('#editor-panes [data-pane-index="0"] .editor-pane-view[data-view-id="view-1"]'),
      'deleting the view strips it from pane 1 at once');
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the second save confirmation');
    const reloaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor2');
    assert(!(reloaded.data.draft.views || []).some((v) => v.id === 'view-1') &&
      !reloaded.data.draft.split.panes.some((p) => p.views.includes('view-1')),
      'the re-saved draft has the view gone from the views and the panes alike');
  } finally {
    child.kill();
  }
}

console.log(failures === 0 ? '\nsetupeditor2: PASS' : `\nsetupeditor2: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
