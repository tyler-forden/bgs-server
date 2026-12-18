// Board Game Sandbox — setup editor tests (item 3c, round 2).
//
// Four capabilities, three layers:
//   1. The diff guard (shared/setup-diff.js) as a pure unit: the
//      guarded deletion path (a frame, readout or board may be
//      REMOVED from a draft — the board joined the set at Tyler's
//      direction after round 2; removing any other kind is refused
//      at the `events` path naming the component and kind; additions
//      and reorders are refused; edits to components AFTER a
//      deletion still pair by id and are judged at their base-index
//      paths), and the zone `title` allowlist (the field the
//      renderer paints on the zone: set/change/clear on zones,
//      judged values, zones only).
//   2. The draft endpoints over HTTP: a frame-deleted draft saves
//      and loads back without the frame; a BOARD-deleted draft
//      saves, loads back board-less, and plays into a preview
//      table; a zone-deleted draft is refused naming the zone; a
//      frame deletion PLUS a count change is refused for the count.
//   3. The editor page under jsdom: delete a divider (two-click) →
//      save → reload: gone; bulk delete of two frames; a mixed
//      selection names its blocker; a zone shows no delete action;
//      renaming a zone's on-zone title updates the preview text and
//      the saved draft; switching a hidden title to on-the-zone
//      seeds it; Shift+drag draws a marquee whose INTERSECTED
//      components join the selection; the nudge arrows move a
//      two-component selection by exactly 0.05 per click; deleting
//      the BOARD (two-click) drops the preview's canvas — the
//      components render stacked — and the saved draft is
//      board-less, with the setup-level surface declaration (a
//      colour set in the header before the deletion) surviving it
//      untouched.
//
// Run:  node test/setupeditor4.test.js

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bootServer } from './clientharness.js';
import { checkDraftDiff, DELETABLE_COMPONENT_KINDS } from '../shared/setup-diff.js';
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
  return { index: i, comp: i === -1 ? null : setup.events[i].payload.component };
}

function withoutComp(setup, compId) {
  const out = clone(setup);
  out.events = out.events.filter(
    (ev) => !(ev.type === 'component_added' && ev.payload.component.id === compId));
  return out;
}

// ===========================================================================
// 1. The diff guard — guarded deletion + the zone title
// ===========================================================================
console.log('setup-diff — guarded deletion and zone titles');
{
  const base = loadSetup('splendor');

  assert(DELETABLE_COMPONENT_KINDS.has('frame') && DELETABLE_COMPONENT_KINDS.has('readout') &&
    DELETABLE_COMPONENT_KINDS.has('board') && DELETABLE_COMPONENT_KINDS.size === 3,
    'the deletable kinds are exactly frame, readout and board');

  // Frames (Splendor's dividers ARE frames) may be removed.
  const noDivider = withoutComp(base, 'p1-divider');
  assert(checkDraftDiff(base, noDivider).ok, 'removing a frame (a Splendor divider) is allowed');
  assert(validateSetup(noDivider).length === 0,
    'the draft still passes validateSetup with the frame removed');

  const noFrames = ['p1-frame', 'p1-divider', 'p2-frame', 'p2-divider']
    .reduce((s, id) => withoutComp(s, id), base);
  assert(checkDraftDiff(base, noFrames).ok, 'removing every frame is allowed');

  // Readouts may be removed (Ninety-nine's trump/lead readouts).
  const nn = loadSetup('ninety-nine');
  const noReadout = withoutComp(nn, 'trump-readout');
  assert(checkDraftDiff(nn, noReadout).ok, 'removing a readout is allowed');
  assert(validateSetup(noReadout).length === 0,
    'the readout-less draft still passes validateSetup');

  // Every other kind is refused, naming the component and the kind,
  // at the `events` path.
  const refusalFor = (setup, id, kind) => {
    const check = checkDraftDiff(setup, withoutComp(setup, id));
    return !check.ok && check.violations.some((v) =>
      v.path === 'events' && v.reason.includes(`"${id}"`) && v.reason.includes(`a ${kind}`));
  };
  assert(refusalFor(base, 'nobles', 'zone'), 'removing a zone is refused, naming the zone and its kind');
  assert(refusalFor(base, 'gem-emerald', 'supply'), 'removing a supply is refused, naming it');
  assert(refusalFor(base, 'p1-prestige', 'counter'), 'removing a counter is refused, naming it');

  // The board may be removed too (Tyler, after round 2: it isn't
  // functional — no movement targets it, pieces cannot be placed in
  // it, and tic-tac-toe runs without one). The board-less draft is
  // a valid setup: everything the board placed simply renders
  // unplaced, in the stacked list.
  const noBoard = withoutComp(base, 'table-board');
  assert(checkDraftDiff(base, noBoard).ok, 'removing the board is allowed');
  assert(validateSetup(noBoard).length === 0,
    'the board-less draft still passes validateSetup');

  // A board deletion PLUS a locked change is refused for the locked
  // change alone, exactly like the frame case.
  const boardDelAndCount = withoutComp(base, 'table-board');
  compEntry(boardDelAndCount, 'gem-emerald').comp.count = 99;
  const boardCountCheck = checkDraftDiff(base, boardDelAndCount);
  assert(!boardCountCheck.ok &&
    boardCountCheck.violations.some((v) => v.path.endsWith('.payload.component.count')) &&
    !boardCountCheck.violations.some((v) => v.reason.includes('table-board')),
    'a board deletion plus a count change is refused for the count alone');

  // Several boards: each is deletable, whichever position it sits
  // in (the renderer treats the first surviving board as the
  // canvas). The fixture is a synthetic two-board base — no bundled
  // setup declares two.
  const twoBoards = clone(base);
  const secondBoard = clone(twoBoards.events[compEntry(twoBoards, 'table-board').index]);
  secondBoard.payload.component = { ...secondBoard.payload.component, id: 'second-board' };
  twoBoards.events.push(secondBoard);
  assert(validateSetup(twoBoards).length === 0, 'the two-board fixture passes validateSetup');
  assert(checkDraftDiff(twoBoards, withoutComp(twoBoards, 'table-board')).ok,
    'removing the FIRST of two boards is allowed');
  assert(checkDraftDiff(twoBoards, withoutComp(twoBoards, 'second-board')).ok,
    'removing the SECOND of two boards is allowed');
  assert(validateSetup(withoutComp(twoBoards, 'table-board')).length === 0,
    'the one-board remainder still passes validateSetup');
  const yz = loadSetup('yahtzee');
  assert(refusalFor(yz, 'scorecard', 'scorecard'), 'removing a scorecard is refused, naming it');
  const grid99 = loadSetup('ninety-nine');
  assert(!checkDraftDiff(grid99, withoutComp(grid99, 'trick')).ok,
    'removing a zone from Ninety-nine is refused too');

  // A deletion PLUS a locked change is refused for the locked change
  // — and only for it: the deletion itself raises no violation.
  const delAndCount = withoutComp(base, 'p1-divider');
  compEntry(delAndCount, 'gem-emerald').comp.count = 99;
  const countCheck = checkDraftDiff(base, delAndCount);
  assert(!countCheck.ok &&
    countCheck.violations.some((v) => v.path.endsWith('.payload.component.count')) &&
    !countCheck.violations.some((v) => v.reason.includes('p1-divider')),
    'a frame deletion plus a count change is refused for the count alone');

  // Edits to components AFTER a deletion still pair by id: a
  // presentation edit passes, and a locked edit is refused at its
  // BASE-index path (the draft's indices have shifted).
  const delAndMove = withoutComp(base, 'p1-divider');
  compEntry(delAndMove, 'gem-emerald').comp.at.x += 0.5;
  assert(checkDraftDiff(base, delAndMove).ok,
    'a geometry edit on a component after a deleted frame is allowed');
  const gemBaseIndex = compEntry(base, 'gem-emerald').index;
  const delAndLock = withoutComp(base, 'p1-divider');
  compEntry(delAndLock, 'gem-emerald').comp.count = 99;
  const lockCheck = checkDraftDiff(base, delAndLock);
  assert(!lockCheck.ok && lockCheck.violations.some((v) =>
    v.path === `events[${gemBaseIndex}].payload.component.count`),
    'a locked edit after a deletion is refused at its base-index path');

  // Additions and reorders are structural, deletion or not.
  const added = clone(base);
  const extra = clone(added.events[compEntry(added, 'p1-divider').index]);
  extra.payload.component.id = 'p3-divider';
  added.events.push(extra);
  assert(!checkDraftDiff(base, added).ok, 'adding a component event is refused');
  const reordered = clone(base);
  const i1 = compEntry(reordered, 'p1-frame').index;
  const i2 = compEntry(reordered, 'p2-frame').index;
  [reordered.events[i1], reordered.events[i2]] = [reordered.events[i2], reordered.events[i1]];
  assert(!checkDraftDiff(base, reordered).ok, 'reordering component events is refused');

  // --- The zone `title`: the text the renderer paints ON the zone.
  const retitle = clone(base);
  compEntry(retitle, 'p1-reserved').comp.title = 'Spare cards';
  assert(checkDraftDiff(base, retitle).ok, 'changing a zone\'s on-zone title string is allowed');

  const titleGained = clone(base);
  compEntry(titleGained, 'tier-3-slot-1').comp.title = 'Top shelf';
  assert(checkDraftDiff(base, titleGained).ok,
    'a zone whose title was hidden (false) may gain an on-zone title');

  const titleHidden = clone(base);
  compEntry(titleHidden, 'p1-reserved').comp.title = false;
  assert(checkDraftDiff(base, titleHidden).ok, 'hiding a zone title (false) is allowed');

  const titleCleared = clone(base);
  delete compEntry(titleCleared, 'p1-reserved').comp.title;
  assert(checkDraftDiff(base, titleCleared).ok,
    'clearing a zone title (back to the header title) is allowed');

  const titleEmpty = clone(base);
  compEntry(titleEmpty, 'p1-reserved').comp.title = '';
  const emptyCheck = checkDraftDiff(base, titleEmpty);
  assert(!emptyCheck.ok && emptyCheck.violations.some((v) => v.path.endsWith('.payload.component.title')),
    'an empty-string zone title is refused, naming the title path');

  const titleNumber = clone(base);
  compEntry(titleNumber, 'p1-reserved').comp.title = 42;
  assert(!checkDraftDiff(base, titleNumber).ok, 'a numeric zone title is refused');

  const titleOnSupply = clone(base);
  compEntry(titleOnSupply, 'gem-emerald').comp.title = 'Gems';
  const supplyCheck = checkDraftDiff(base, titleOnSupply);
  assert(!supplyCheck.ok && supplyCheck.violations.some((v) => v.path.endsWith('.payload.component.title')),
    'a title on a supply is refused (zones only), naming the title path');
}

// ===========================================================================
// 2. The draft endpoints (HTTP, the real local server)
// ===========================================================================
console.log('setup-drafts — deletion over HTTP');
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
    const splendor = loadSetup('splendor');

    const frameGone = withoutComp(splendor, 'p1-divider');
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor',
      { username: 'Editor4', draft: frameGone });
    assert(saved.status === 200, `a frame-deleted draft saves (got ${saved.status})`);
    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor4');
    assert(loaded.status === 200 &&
      compEntry(loaded.data.draft, 'p1-divider').index === -1 &&
      loaded.data.draft.events.length === splendor.events.length - 1,
      'the loaded draft has the divider gone and every other event intact');

    // A BOARD-deleted draft saves and loads back board-less.
    const boardGone = withoutComp(splendor, 'table-board');
    const savedBoard = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor',
      { username: 'Editor4', draft: boardGone });
    assert(savedBoard.status === 200, `a board-deleted draft saves (got ${savedBoard.status})`);
    const loadedBoard = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor4');
    assert(loadedBoard.status === 200 &&
      compEntry(loadedBoard.data.draft, 'table-board').index === -1 &&
      loadedBoard.data.draft.events.length === splendor.events.length - 1,
      'the loaded draft has the board gone and every other event intact');

    // The surface declaration is the SETUP's, not the board's: a
    // board-less draft carrying canvasColor + canvasImage saves,
    // and a play table created from it carries the whole surface
    // declaration with no board at all.
    const surfaced = withoutComp(splendor, 'table-board');
    surfaced.canvasColor = '#7a2233';
    surfaced.canvasImage = 'data:image/png;base64,xx';
    const savedSurface = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor',
      { username: 'Editor4', draft: surfaced });
    assert(savedSurface.status === 200, `a board-less surfaced draft saves (got ${savedSurface.status})`);
    const played = await apiSoft(base, 'POST', '/api/setup-drafts/splendor/play',
      { username: 'Editor4' });
    assert(played.status === 201 && played.data.preview === true && !!played.data.tableId,
      `play creates a preview table from the board-less draft (${played.status})`);
    const tid = played.data.tableId;
    const pstate = await apiSoft(base, 'GET', `/api/tables/${tid}`);
    assert(pstate.status === 200 &&
      !pstate.data.components.some((c) => c.kind === 'board'),
      'the preview table has no board component');
    assert(pstate.data.canvasColor === '#7a2233' &&
      pstate.data.canvasImage === 'data:image/png;base64,xx',
      'the preview table carries the setup surface declaration (colour + image) untouched');
    assert(pstate.data.seats[0].username === 'Editor4',
      'the editor sits at the first seat of the board-less preview');
    const pdel = await apiSoft(base, 'DELETE', `/api/tables/${tid}`);
    assert(pdel.status === 200, 'the board-less preview table deletes like any table');

    // The nobles zone is refused twice over: validateSetup names the
    // piece_spawned events left dangling by its removal…
    const zoneGone = withoutComp(splendor, 'nobles');
    const refused = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor',
      { username: 'Editor4', draft: zoneGone });
    assert(refused.status === 400 &&
      JSON.stringify(refused.data).includes('nobles'),
      'a zone-deleted draft is refused, naming the zone');
    // …and a removal validateSetup cannot see (a counter spawns
    // nothing) reaches the diff gate, which refuses it by name+kind.
    const counterGone = withoutComp(splendor, 'p1-prestige');
    const refusedCounter = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor',
      { username: 'Editor4', draft: counterGone });
    assert(refusedCounter.status === 400 &&
      String(refusedCounter.data.error || '').includes('p1-prestige') &&
      String(refusedCounter.data.error || '').includes('counter'),
      'a counter-deleted draft is refused by the diff gate, naming the component and kind');

    const delAndCount = withoutComp(splendor, 'p1-divider');
    compEntry(delAndCount, 'gem-emerald').comp.count = 99;
    const refused2 = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor',
      { username: 'Editor4', draft: delAndCount });
    assert(refused2.status === 400 &&
      String(refused2.data.error || '').includes('.payload.component.count'),
      'a frame deletion plus a count change is refused for the count');
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 3. The editor page (jsdom, the real page + renderer + server)
// ===========================================================================
console.log('editor page — round 2 flows');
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
    global.localStorage.setItem('bgs-username', 'Editor4');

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
    const splendor = loadSetup('splendor');
    const saveAndLoad = async () => {
      doc.querySelector('#editor-save').click();
      await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
        'the save confirmation');
      const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor4');
      assert(loaded.status === 200, 'the saved draft loads back from the server');
      return loaded.data.draft;
    };
    const clickId = (id, mods = {}) => {
      const btn = doc.querySelector(`#editor-components [data-component-id="${id}"]`);
      assert(!!btn, `the component list names ${id}`);
      btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, ...mods }));
    };

    await waitFor(() => doc.querySelectorAll('#editor-setups [data-setup-id]').length >= 6,
      'the setup list');
    [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'splendor').click();
    await waitFor(() => doc.querySelector('#editor-preview .board-viewport'),
      'the splendor preview board');
    assert(true, 'opening Splendor renders the real board in the preview');

    // --- Zone titles: the on-zone string is the editable driver.
    clickId('p1-reserved');
    let fields = doc.querySelector('#editor-fields');
    const modeSelect = fields.querySelector('select[data-field="title-mode"]');
    const titleInput = fields.querySelector('input[data-field="title"]');
    assert(!!modeSelect && modeSelect.value === 'zone',
      'the reserved zone\'s title mode starts at "on the zone"');
    assert(!!titleInput && titleInput.value === 'Reserved',
      'the title text input carries the on-zone title the renderer paints');
    titleInput.value = 'Spare cards';
    titleInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await waitFor(() => {
      const lab = doc.querySelector('#editor-preview [data-component-id="p1-reserved"] .zone-inlabel');
      return lab && lab.textContent === 'Spare cards';
    }, 'the preview in-zone label');
    assert(true, 'the preview paints the renamed title on the zone');
    let savedDraft = await saveAndLoad();
    assert(compEntry(savedDraft, 'p1-reserved').comp.title === 'Spare cards',
      'the saved draft carries the renamed on-zone title');

    // A hidden title (title: false) switches to on-the-zone, seeded
    // from the label, and the typed text is what saves.
    clickId('tier-3-slot-1');
    fields = doc.querySelector('#editor-fields');
    const mode3 = fields.querySelector('select[data-field="title-mode"]');
    assert(!!mode3 && mode3.value === 'none', 'a title:false zone\'s mode starts at "none"');
    mode3.value = 'zone';
    mode3.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    const title3 = doc.querySelector('#editor-fields input[data-field="title"]');
    assert(!!title3 && title3.value === 'Tier III — slot 1',
      'switching to on-the-zone seeds the title from the zone\'s label');
    title3.value = 'Top shelf';
    title3.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    savedDraft = await saveAndLoad();
    assert(compEntry(savedDraft, 'tier-3-slot-1').comp.title === 'Top shelf',
      'the saved draft carries the new on-zone title for the shop slot');

    // --- Nudge: a two-component selection moves by exactly the step.
    const s1 = compEntry(splendor, 'tier-1-slot-1').comp.at;
    const s2 = compEntry(splendor, 'tier-1-slot-2').comp.at;
    const step = (v, d) => Math.round((v + d) * 100) / 100;
    clickId('tier-1-slot-1');
    clickId('tier-1-slot-2', { metaKey: true });
    assert(doc.querySelector('#editor-fields').textContent.includes('2 selected'),
      'cmd+click builds the two-component selection');
    const nudgeBtn = (dir) => doc.querySelector(`#editor-fields [data-nudge="${dir}"]`);
    assert(!!nudgeBtn('x+') && !!nudgeBtn('x-') && !!nudgeBtn('y+') && !!nudgeBtn('y-'),
      'the bulk panel offers the four nudge arrows');
    nudgeBtn('x+').click();
    nudgeBtn('x+').click(); // (the panel re-renders per click; nudgeBtn re-queries each time)
    nudgeBtn('y-').click();
    savedDraft = await saveAndLoad();
    const n1 = compEntry(savedDraft, 'tier-1-slot-1').comp.at;
    const n2 = compEntry(savedDraft, 'tier-1-slot-2').comp.at;
    assert(n1.x === step(s1.x, 0.1) && n2.x === step(s2.x, 0.1),
      'two x+ nudges move both components by exactly 0.05 each');
    assert(n1.y === step(s1.y, -0.05) && n2.y === step(s2.y, -0.05),
      'one y− nudge moves both components by exactly −0.05');
    // A board carries no `at` — it is skipped, and offers no cluster.
    clickId('table-board');
    assert(!doc.querySelector('#editor-fields [data-nudge]'),
      'the board (no at position) offers no nudge cluster');

    // --- Marquee: Shift+drag adds the INTERSECTED components.
    clickId('gem-emerald'); // a pre-existing selection the marquee must keep
    const slot1El = doc.querySelector('#editor-preview [data-component-id="tier-1-slot-1"]');
    const slot2El = doc.querySelector('#editor-preview [data-component-id="tier-1-slot-2"]');
    const noblesEl = doc.querySelector('#editor-preview [data-component-id="nobles"]');
    assert(!!slot1El && !!slot2El && !!noblesEl, 'the preview carries the marquee test components');
    const rect = (left, top, right, bottom) => () =>
      ({ left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top });
    slot1El.getBoundingClientRect = rect(100, 100, 200, 200);
    slot2El.getBoundingClientRect = rect(300, 100, 400, 200); // only its left edge enters the marquee
    noblesEl.getBoundingClientRect = rect(600, 600, 700, 700); // far outside
    const viewport = doc.querySelector('#editor-preview .board-viewport');
    viewport.dispatchEvent(new dom.window.MouseEvent('pointerdown',
      { bubbles: true, shiftKey: true, clientX: 90, clientY: 90 }));
    assert(!!doc.querySelector('.editor-marquee'), 'Shift+drag draws the marquee');
    dom.window.dispatchEvent(new dom.window.MouseEvent('pointermove',
      { bubbles: true, clientX: 320, clientY: 210 }));
    dom.window.dispatchEvent(new dom.window.MouseEvent('pointerup',
      { bubbles: true, clientX: 320, clientY: 210 }));
    assert(!doc.querySelector('.editor-marquee'), 'the marquee clears on release');
    fields = doc.querySelector('#editor-fields');
    assert(fields.textContent.includes('3 selected'),
      'the marquee joins the selection to the pre-existing one (3 selected)');
    assert(fields.textContent.includes('tier-1-slot-2'),
      'a component only partly inside the marquee is selected (intersect rule)');
    assert(!fields.textContent.includes('nobles'),
      'a component outside the marquee stays unselected');

    // --- Delete: single (two-click), the zone refusal, bulk, blocked.
    clickId('p1-divider');
    fields = doc.querySelector('#editor-fields');
    const delBtn = fields.querySelector('[data-action="delete-component"]');
    assert(!!delBtn, 'a selected frame offers Delete');
    delBtn.click();
    const armedBtn = doc.querySelector('#editor-fields [data-action="delete-component"]');
    assert(armedBtn && armedBtn.textContent.includes('Confirm delete'),
      'the first Delete click arms the confirmation');
    armedBtn.click();
    assert(!doc.querySelector('#editor-components [data-component-id="p1-divider"]'),
      'the confirmed delete removes the divider from the component list');
    assert(doc.querySelector('#editor-status').textContent.includes('Deleted p1-divider'),
      'the status line reports the deletion');

    clickId('nobles');
    assert(!doc.querySelector('#editor-fields [data-action="delete-component"]'),
      'a selected zone offers no Delete action');

    clickId('p1-frame');
    clickId('p2-frame', { ctrlKey: true });
    const bulkDel = doc.querySelector('#editor-fields [data-action="delete-selection"]');
    assert(!!bulkDel, 'an all-frame selection offers bulk Delete');
    bulkDel.click();
    doc.querySelector('#editor-fields [data-action="delete-selection"]').click();
    assert(!doc.querySelector('#editor-components [data-component-id="p1-frame"]') &&
      !doc.querySelector('#editor-components [data-component-id="p2-frame"]'),
      'the confirmed bulk delete removes both frames from the list');

    clickId('p2-divider');
    clickId('nobles', { metaKey: true });
    const blocked = doc.querySelector('#editor-fields [data-role="delete-blocked"]');
    assert(!!blocked && blocked.textContent.includes('nobles') &&
      blocked.textContent.includes('zone') &&
      !doc.querySelector('#editor-fields [data-action="delete-selection"]'),
      'a mixed selection names the zone as the delete blocker and offers no bulk Delete');

    savedDraft = await saveAndLoad();
    assert(compEntry(savedDraft, 'p1-divider').index === -1 &&
      compEntry(savedDraft, 'p1-frame').index === -1 &&
      compEntry(savedDraft, 'p2-frame').index === -1 &&
      compEntry(savedDraft, 'p2-divider').index !== -1 &&
      compEntry(savedDraft, 'nobles').index !== -1,
      'the saved draft keeps exactly the deletions made (and nothing else)');

    // Reload: reopening the setup loads the saved draft — the
    // deleted components stay gone. (Wait for a FRESH preview render
    // so the assertions read the reloaded draft, not the old DOM.)
    const oldViewport = doc.querySelector('#editor-preview .board-viewport');
    await waitFor(() => [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .some((b) => b.dataset.setupId === 'splendor'), 'the setups list to settle');
    [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'splendor').click();
    await waitFor(() => !oldViewport.isConnected &&
      doc.querySelector('#editor-preview .board-viewport'),
      'the reloaded editor');
    assert(!doc.querySelector('#editor-components [data-component-id="p1-frame"]') &&
      !!doc.querySelector('#editor-components [data-component-id="p2-divider"]'),
      'after reload the deleted frames are gone and the kept divider remains');

    // --- Delete the board: the surface declaration survives it.
    // The colour resolution order, pinned at the unit level:
    // setup colour → board legacy colour → cream.
    const { canvasColorOf, boardColorOf, CANVAS_DEFAULT } = await import('../web/render.js');
    assert(CANVAS_DEFAULT === '#f3eddc' && boardColorOf(undefined) === CANVAS_DEFAULT,
      'boardColorOf of no board at all is the cream default');
    assert(canvasColorOf('#123456', { color: '#7a2233' }) === '#123456' &&
      canvasColorOf(undefined, { color: '#7a2233' }) === '#7a2233' &&
      canvasColorOf(undefined, undefined) === CANVAS_DEFAULT,
      'the canvas colour resolves setup colour → legacy board colour → cream');

    const canvasInput = doc.querySelector('#editor-canvas-color');
    assert(!!canvasInput && canvasInput.value === '',
      'the header canvas colour starts unset for Splendor');
    canvasInput.value = '#123456';
    canvasInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));

    clickId('table-board');
    const boardDel = doc.querySelector('#editor-fields [data-action="delete-component"]');
    assert(!!boardDel, 'a selected board offers Delete');
    boardDel.click();
    const boardArmed = doc.querySelector('#editor-fields [data-action="delete-component"]');
    assert(boardArmed && boardArmed.textContent.includes('Confirm delete'),
      'the first board Delete click arms the confirmation');
    boardArmed.click();
    assert(!doc.querySelector('#editor-components [data-component-id="table-board"]'),
      'the confirmed delete removes the board from the component list');
    assert(doc.querySelector('#editor-status').textContent.includes('Deleted table-board'),
      'the status line reports the board deletion');
    assert(!doc.querySelector('#editor-preview .board-viewport'),
      'with no board the preview has no canvas viewport');
    assert(!!doc.querySelector('#editor-preview .editor-unplaced'),
      'with no board the components render in the stacked list');
    assert(doc.querySelector('#editor-canvas-color').value === '#123456',
      'the header canvas colour is untouched by the board deletion');
    savedDraft = await saveAndLoad();
    assert(compEntry(savedDraft, 'table-board').index === -1 &&
      savedDraft.canvasColor === '#123456',
      'the saved draft is board-less and keeps the setup canvas colour');
  } finally {
    child.kill();
  }
}

console.log(failures === 0 ? '\nsetupeditor4: PASS' : `\nsetupeditor4: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
