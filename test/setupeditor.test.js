// Board Game Sandbox — setup editor tests (item 3c, chunk 1).
//
// Three layers:
//   1. The locked-field guard (shared/setup-diff.js) as a pure unit:
//      presentation edits pass (component geometry, board size,
//      displayName set/change/clear, a declared colour, a zone's pad
//      and border); everything
//      gameplay-shaped is refused WITH ITS PATH — id, kind, count, a
//      nested piece prototype's field, added keys, removed events,
//      views (a later chunk), geometry added where the base has none.
//   2. The draft endpoints over HTTP against the real local server:
//      save → load round-trip, per-username isolation, refusals, and
//      the inertness pin — a table created after a draft is saved
//      matches the BASE setup, never the draft.
//   3. The editor page itself under jsdom: it lists the setups, opens
//      Splendor through the real renderer, selects a component from
//      the list, shows its editable fields as inputs and its locked
//      fields read-only, and a Save from the page lands on the server.
//
// Run:  node test/setupeditor.test.js

import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bootServer } from './clientharness.js';
import { checkDraftDiff, diffSetup } from '../shared/setup-diff.js';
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

// ===========================================================================
// 1. The diff guard
// ===========================================================================
console.log('setup-diff — the presentation allowlist');
{
  const base = loadSetup('splendor');

  assert(checkDraftDiff(base, clone(base)).ok, 'an identical draft passes');

  const geo = clone(base);
  compEntry(geo, 'gem-emerald').comp.at.x += 0.5;
  assert(checkDraftDiff(base, geo).ok, 'a component at.x move is allowed');

  const name = clone(base);
  compEntry(name, 'gem-emerald').comp.displayName = 'Shiny Emeralds';
  assert(checkDraftDiff(base, name).ok, 'a displayName change is allowed');

  const nameAdded = clone(base);
  delete compEntry(nameAdded, 'nobles').comp.displayName; // (nobles declares none to start with)
  compEntry(nameAdded, 'nobles').comp.displayName = 'The Nobles';
  assert(checkDraftDiff(base, nameAdded).ok, 'a displayName added where none was declared is allowed');

  const nameCleared = clone(base);
  delete compEntry(nameCleared, 'gem-emerald').comp.displayName;
  assert(checkDraftDiff(base, nameCleared).ok, 'clearing a displayName is allowed');

  const colour = clone(base);
  compEntry(colour, 'gem-emerald').comp.color = '#00aa55';
  assert(checkDraftDiff(base, colour).ok, 'a declared colour change is allowed');

  const board = clone(base);
  compEntry(board, 'table-board').comp.width = 20;
  assert(checkDraftDiff(base, board).ok, 'the board width change is allowed');

  // A zone's internal padding (`pad`) and border placement
  // (`border`) — presentation the renderer alone reads, so a zone may
  // gain either declaration in the editor, change it or clear it.
  // The values are judged, and both fields stay locked on other kinds.
  const padAdded = clone(base);
  compEntry(padAdded, 'nobles').comp.pad = 0.5;
  assert(checkDraftDiff(base, padAdded).ok, 'a pad added to a zone (undeclared in the base) is allowed');

  const padBase = clone(base);
  compEntry(padBase, 'nobles').comp.pad = 0.25;
  const padChanged = clone(padBase);
  compEntry(padChanged, 'nobles').comp.pad = 0.5;
  assert(checkDraftDiff(padBase, padChanged).ok, 'a pad change on a zone is allowed');
  const padCleared = clone(padBase);
  delete compEntry(padCleared, 'nobles').comp.pad;
  assert(checkDraftDiff(padBase, padCleared).ok, 'clearing a zone pad is allowed');

  const padNegative = clone(base);
  compEntry(padNegative, 'nobles').comp.pad = -1;
  const padNegCheck = checkDraftDiff(base, padNegative);
  assert(!padNegCheck.ok && padNegCheck.violations.some((v) => v.path.endsWith('.payload.component.pad')),
    'a negative pad is refused, naming the pad path');

  const padString = clone(base);
  compEntry(padString, 'nobles').comp.pad = 'wide';
  assert(!checkDraftDiff(base, padString).ok, 'a non-numeric pad is refused');

  const padOnSupply = clone(base);
  compEntry(padOnSupply, 'gem-emerald').comp.pad = 0.5;
  const padSupplyCheck = checkDraftDiff(base, padOnSupply);
  assert(!padSupplyCheck.ok && padSupplyCheck.violations.some((v) => v.path.endsWith('.payload.component.pad')),
    'a pad on a supply is refused (zones only), naming the pad path');

  const borderAdded = clone(base);
  compEntry(borderAdded, 'nobles').comp.border = 'front';
  assert(checkDraftDiff(base, borderAdded).ok, 'a border: "front" added to a zone is allowed');

  const borderBad = clone(base);
  compEntry(borderBad, 'nobles').comp.border = 'sideways';
  const borderBadCheck = checkDraftDiff(base, borderBad);
  assert(!borderBadCheck.ok && borderBadCheck.violations.some((v) => v.path.endsWith('.payload.component.border')),
    'a border outside "front"/"behind" is refused, naming the border path');

  const borderOnSupply = clone(base);
  compEntry(borderOnSupply, 'gem-emerald').comp.border = 'front';
  assert(!checkDraftDiff(base, borderOnSupply).ok, 'a border on a supply is refused (zones only)');

  // The rendering mode (`contains`) and the chrome (`bare`): the
  // same presentation family — a zone may gain, change or clear
  // either in the editor; both must stay booleans; zones only.
  const containsAdded = clone(base);
  compEntry(containsAdded, 'nobles').comp.contains = true;
  assert(checkDraftDiff(base, containsAdded).ok, 'a contains: true added to a zone is allowed');

  const containsCleared = clone(containsAdded);
  delete compEntry(containsCleared, 'nobles').comp.contains;
  assert(checkDraftDiff(containsAdded, containsCleared).ok, 'clearing a zone\'s contains is allowed');

  const containsBad = clone(base);
  compEntry(containsBad, 'nobles').comp.contains = 'yes';
  const containsBadCheck = checkDraftDiff(base, containsBad);
  assert(!containsBadCheck.ok && containsBadCheck.violations.some((v) => v.path.endsWith('.payload.component.contains')),
    'a non-boolean contains is refused, naming the contains path');

  const containsOnSupply = clone(base);
  compEntry(containsOnSupply, 'gem-emerald').comp.contains = true;
  assert(!checkDraftDiff(base, containsOnSupply).ok, 'a contains on a supply is refused (zones only)');

  const bareAdded = clone(base);
  compEntry(bareAdded, 'nobles').comp.bare = true;
  assert(checkDraftDiff(base, bareAdded).ok, 'a bare: true added to a zone is allowed');

  const bareBad = clone(base);
  compEntry(bareBad, 'nobles').comp.bare = 1;
  const bareBadCheck = checkDraftDiff(base, bareBad);
  assert(!bareBadCheck.ok && bareBadCheck.violations.some((v) => v.path.endsWith('.payload.component.bare')),
    'a non-boolean bare is refused, naming the bare path');

  const bareOnSupply = clone(base);
  compEntry(bareOnSupply, 'gem-emerald').comp.bare = true;
  assert(!checkDraftDiff(base, bareOnSupply).ok, 'a bare on a supply is refused (zones only)');

  // The allowlist is per-field: a pad edit on a zone does not unlock
  // that zone's other declarations.
  const fanSwap = clone(base);
  compEntry(fanSwap, 'p1-cards-diamond').comp.pad = 0.5;
  compEntry(fanSwap, 'p1-cards-diamond').comp.fan = 'horizontal';
  const fanCheck = checkDraftDiff(base, fanSwap);
  assert(!fanCheck.ok && fanCheck.violations.some((v) => v.path.endsWith('.payload.component.fan')) &&
    !fanCheck.violations.some((v) => v.path.endsWith('.payload.component.pad')),
    'a fan change on the same zone is still refused while its pad edit passes');

  // validateSetup judges the two declarations themselves.
  assert(validateSetup(base).length === 0, 'the bundled Splendor setup validates clean');
  const declOk = clone(base);
  compEntry(declOk, 'nobles').comp.pad = 0.5;
  compEntry(declOk, 'nobles').comp.border = 'front';
  assert(validateSetup(declOk).length === 0, 'a zone declaring pad and border: "front" validates clean');
  const padBadSetup = clone(base);
  compEntry(padBadSetup, 'nobles').comp.pad = -0.5;
  assert(validateSetup(padBadSetup).some((e) => e.includes('declares pad')),
    'validateSetup refuses a negative pad');
  const borderBadSetup = clone(base);
  compEntry(borderBadSetup, 'nobles').comp.border = 'sideways';
  assert(validateSetup(borderBadSetup).some((e) => e.includes('declares border')),
    'validateSetup refuses a border outside "front"/"behind"');
  const padSupplySetup = clone(base);
  compEntry(padSupplySetup, 'gem-emerald').comp.pad = 0.5;
  assert(validateSetup(padSupplySetup).some((e) => e.includes('only a zone can declare internal padding')),
    'validateSetup refuses a pad on a supply');
  const containsOkSetup = clone(base);
  compEntry(containsOkSetup, 'nobles').comp.contains = true;
  assert(validateSetup(containsOkSetup).length === 0, 'a zone declaring contains: true validates clean');
  const containsBadSetup = clone(base);
  compEntry(containsBadSetup, 'nobles').comp.contains = 'yes';
  assert(validateSetup(containsBadSetup).some((e) => e.includes('declares contains')),
    'validateSetup refuses a non-boolean contains');
  const containsSupplySetup = clone(base);
  compEntry(containsSupplySetup, 'gem-emerald').comp.contains = true;
  assert(validateSetup(containsSupplySetup).some((e) => e.includes('only a zone can contain its items')),
    'validateSetup refuses a contains on a supply');

  const idChange = clone(base);
  compEntry(idChange, 'gem-emerald').comp.id = 'gem-emerald-2';
  const idCheck = checkDraftDiff(base, idChange);
  const idPath = `events[${compEntry(base, 'gem-emerald').index}].payload.component.id`;
  assert(!idCheck.ok && idCheck.violations.some((v) => v.path === idPath),
    `an id change is refused, naming ${idPath}`);

  const kindChange = clone(base);
  compEntry(kindChange, 'gem-emerald').comp.kind = 'zone';
  const kindCheck = checkDraftDiff(base, kindChange);
  assert(!kindCheck.ok && kindCheck.violations.some((v) => v.path.endsWith('.payload.component.kind')),
    'a kind (type) change is refused, naming the kind path');

  const countChange = clone(base);
  compEntry(countChange, 'gem-emerald').comp.count = 7;
  const countCheck = checkDraftDiff(base, countChange);
  assert(!countCheck.ok && countCheck.violations.some((v) => v.path.endsWith('.payload.component.count')),
    'a count change is refused, naming the count path');

  // A nested path: a card prototype inside a deck supply's pieces.
  const deckEntry = base.events
    .map((ev, i) => ({ ev, i }))
    .find(({ ev }) => ev.type === 'component_added' &&
      Array.isArray(ev.payload.component.pieces) && ev.payload.component.pieces.length > 0);
  assert(!!deckEntry, 'splendor has a deck supply with nested piece prototypes to test against');
  const nested = clone(base);
  nested.events[deckEntry.i].payload.component.pieces[0].points = 99;
  const nestedCheck = checkDraftDiff(base, nested);
  const nestedPath = `events[${deckEntry.i}].payload.component.pieces[0].points`;
  assert(!nestedCheck.ok && nestedCheck.violations.some((v) => v.path === nestedPath),
    `a nested prototype change is refused, naming ${nestedPath}`);

  const addedKey = clone(base);
  compEntry(addedKey, 'gem-emerald').comp.brandNew = 1;
  const addedCheck = checkDraftDiff(base, addedKey);
  assert(!addedCheck.ok && addedCheck.violations.some((v) => v.path.endsWith('.payload.component.brandNew')),
    'an added component key is refused, naming its path');

  // Removing an event the guard does not cover refuses at the
  // events path. (The splice target matters: events[0] is the
  // board, whose removal IS a guarded deletion since round 2's
  // follow-up — so this pin removes the nobles zone's event, a
  // load-bearing kind. Guarded removals are pinned in
  // setupeditor4.test.js.)
  const fewerEvents = clone(base);
  fewerEvents.events.splice(compEntry(fewerEvents, 'nobles').index, 1);
  const fewerCheck = checkDraftDiff(base, fewerEvents);
  assert(!fewerCheck.ok && fewerCheck.violations.some((v) => v.path === 'events'),
    'removing an unguarded event is refused at the events path');

  const viewMove = clone(base);
  viewMove.views[0].rect.x = 1;
  assert(checkDraftDiff(base, viewMove).ok,
    'a view rect change is allowed (chunk 2: views/split are presentation data)');

  const stringGeo = clone(base);
  compEntry(stringGeo, 'gem-emerald').comp.at.x = 'leftish';
  assert(!checkDraftDiff(base, stringGeo).ok, 'geometry changed to a string is refused');

  const ttt = loadSetup('tic-tac-toe');
  const atAdded = clone(ttt);
  compEntry(atAdded, 'x-supply').comp.at = { x: 0, y: 0, w: 1, h: 1 };
  const atCheck = checkDraftDiff(ttt, atAdded);
  assert(!atCheck.ok && atCheck.violations.some((v) => v.path.endsWith('.payload.component.at')),
    'adding geometry to a component that has none is refused');

  const diffs = diffSetup(base, geo);
  assert(diffs.length === 1 && diffs[0].path.endsWith('.payload.component.at.x'),
    'diffSetup reports the single moved leaf');

  // The surface declaration (Tyler's "mat", 18 Dec 2026): the
  // canvas colour and image live at the SETUP level (canvasColor /
  // canvasImage), so they survive the board's deletion. Either may
  // be gained, changed or cleared in the editor, judged with
  // validateSetup's values. A board's `color` — the declaration's
  // home for a few hours — is legacy now: gaining, changing or
  // clearing it in a draft is refused (the renderer still reads it
  // as a fallback; nothing already set is lost). Every other kind
  // keeps the declared-only rule: a component declaring no colour
  // (the nobles zone) may not gain one.
  const surfaceGains = clone(base);
  surfaceGains.canvasColor = '#7a2233';
  assert(checkDraftDiff(base, surfaceGains).ok,
    'a setup gaining a canvas colour in the editor is allowed');
  assert(validateSetup(surfaceGains).length === 0,
    'a setup-level canvas colour passes validateSetup');
  const surfaceColoured = clone(base);
  surfaceColoured.canvasColor = '#7a2233';
  assert(checkDraftDiff(surfaceColoured, base).ok,
    'clearing the canvas colour back to the default is allowed');
  const surfaceBad = clone(base);
  surfaceBad.canvasColor = 42;
  const surfaceBadCheck = checkDraftDiff(base, surfaceBad);
  assert(!surfaceBadCheck.ok &&
    surfaceBadCheck.violations.some((v) => v.path === 'canvasColor'),
    'a non-string canvas colour is refused, naming the path');
  const imageGains = clone(base);
  imageGains.canvasImage = 'data:image/png;base64,xx';
  assert(checkDraftDiff(base, imageGains).ok,
    'a setup gaining a canvas image in the editor is allowed');
  const imageHuge = clone(base);
  imageHuge.canvasImage = 'x'.repeat(700001);
  const imageHugeCheck = checkDraftDiff(base, imageHuge);
  assert(!imageHugeCheck.ok &&
    imageHugeCheck.violations.some((v) => v.path === 'canvasImage'),
    'a canvas image over the storage cap is refused, naming the path');
  const imageBad = clone(base);
  imageBad.canvasImage = 42;
  assert(validateSetup(imageBad).length > 0,
    'validateSetup refuses a non-string canvas image');
  const boardGains = clone(base);
  compEntry(boardGains, 'table-board').comp.color = '#7a2233';
  const boardGainCheck = checkDraftDiff(base, boardGains);
  assert(!boardGainCheck.ok &&
    boardGainCheck.violations.some((v) => v.path.endsWith('.payload.component.color')),
    'a board gaining a colour is refused — board color is legacy, the canvas colour is setup-level');
  const boardLegacy = clone(base);
  compEntry(boardLegacy, 'table-board').comp.color = '#7a2233';
  const boardChanged = clone(boardLegacy);
  compEntry(boardChanged, 'table-board').comp.color = '#123456';
  assert(!checkDraftDiff(boardLegacy, boardChanged).ok,
    'changing a board\'s legacy colour is refused too');
  assert(!checkDraftDiff(boardLegacy, base).ok,
    'clearing a board\'s legacy colour is refused too');
  const zoneGains = clone(base);
  compEntry(zoneGains, 'nobles').comp.color = '#123456';
  const zoneGainCheck = checkDraftDiff(base, zoneGains);
  assert(!zoneGainCheck.ok &&
    zoneGainCheck.violations.some((v) => v.path.endsWith('.payload.component.color')),
    'a zone gaining an undeclared colour is still refused');
}

// ===========================================================================
// 2. The draft endpoints (HTTP, the real local server)
// ===========================================================================
console.log('setup-drafts — HTTP round-trip');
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
    assert(full.status === 200 && Array.isArray(full.data.setup.events),
      'GET /api/setups/:id returns the full bundled setup');
    assert((await apiSoft(base, 'GET', '/api/setups/nope')).status === 404,
      'GET /api/setups/:id 404s for an unknown setup');

    const draft = clone(full.data.setup);
    compEntry(draft, 'gem-emerald').comp.at.x += 0.5;
    compEntry(draft, 'gem-emerald').comp.displayName = 'Shiny Emeralds';
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft });
    assert(saved.status === 200 && saved.data.ok === true, 'a presentation-only draft saves');

    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded.status === 200 &&
      compEntry(loaded.data.draft, 'gem-emerald').comp.displayName === 'Shiny Emeralds',
      'the saved draft loads back with its edits');

    assert((await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=SomeoneElse')).status === 404,
      'another username has no draft (drafts are per editor)');

    const locked = clone(full.data.setup);
    compEntry(locked, 'gem-emerald').comp.count = 7;
    const refused = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft: locked });
    assert(refused.status === 400 && refused.data.error.includes('.payload.component.count'),
      'a draft changing a locked field is refused, naming the path');

    const invalid = clone(full.data.setup);
    invalid.split = { panes: [] };
    const invalidRes = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Editor', draft: invalid });
    assert(invalidRes.status === 400, 'a draft failing validateSetup is refused');

    // Inertness: a table created now matches the BASE setup, not the draft.
    const created = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    assert(created.status === 201, 'a table creates from the setup as usual');
    const state = await apiSoft(base, 'GET', `/api/tables/${created.data.tableId}`);
    const onTable = state.data.components.find((c) => c.id === 'gem-emerald');
    const baseAt = compEntry(full.data.setup, 'gem-emerald').comp.at;
    assert(onTable && onTable.at.x === baseAt.x && onTable.displayName !== 'Shiny Emeralds',
      'the new table carries the BASE geometry — the saved draft changed nothing');

    const del = await apiSoft(base, 'DELETE', '/api/setup-drafts/splendor', { username: 'Editor' });
    assert(del.status === 200, 'the draft deletes');
    assert((await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor')).status === 404,
      'the deleted draft no longer loads');
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 3. The editor page (jsdom, the real page + renderer + server)
// ===========================================================================
console.log('editor page — jsdom');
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
    global.FileReader = dom.window.FileReader; // the canvas-image upload reads through it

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
    assert(true, 'the editor lists the bundled setups');

    const openBtn = [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'splendor');
    openBtn.click();
    await waitFor(() => doc.querySelector('#editor-preview .board-viewport'),
      'the splendor preview board');
    assert(true, 'opening Splendor renders the real board in the preview');
    assert(!!doc.querySelector('#editor-preview [data-component-id="gem-emerald"]'),
      'the preview carries the gem-emerald slot');

    const listBtn = doc.querySelector('#editor-components [data-component-id="gem-emerald"]');
    assert(!!listBtn, 'the component list names gem-emerald');
    listBtn.click();
    const fields = doc.querySelector('#editor-fields');
    assert(fields.textContent.includes('gem-emerald'), 'the fields panel heads the selected component');
    assert(fields.textContent.includes('count'), 'locked fields (count) are shown');
    const inputs = [...fields.querySelectorAll('input')];
    assert(inputs.length === 7,
      `only the presentation fields are inputs (at ×4, displayName, colour ×2) — got ${inputs.length}`);
    const nameInput = inputs.find((i) => i.type === 'text' && i.value === 'Emeralds');
    assert(!!nameInput, 'the displayName input carries the current friendly name');

    nameInput.value = 'Shiny Emeralds';
    nameInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the save confirmation');
    const loaded = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded.status === 200 &&
      compEntry(loaded.data.draft, 'gem-emerald').comp.displayName === 'Shiny Emeralds',
      'the page-saved draft is on the server with the new display name');

    // A zone's pad and border: the fields panel offers both on a
    // zone (empty = undeclared), edits land in the saved draft, and
    // the preview — the real renderer — shows the front border.
    const zoneBtn = doc.querySelector('#editor-components [data-component-id="nobles"]');
    assert(!!zoneBtn, 'the component list names the nobles zone');
    zoneBtn.click();
    const zFields = doc.querySelector('#editor-fields');
    const padInput = zFields.querySelector('input[data-field="pad"]');
    const borderSelect = zFields.querySelector('select[data-field="border"]');
    assert(!!padInput && !!borderSelect, 'a selected zone offers the pad input and the border select');
    assert(padInput.value === '' && borderSelect.value === '',
      'pad and border both start undeclared for the nobles zone');
    const containsBox = zFields.querySelector('input[data-field="contains"]');
    const bareBox = zFields.querySelector('input[data-field="bare"]');
    assert(!!containsBox && !!bareBox && !containsBox.checked && !bareBox.checked,
      'a selected zone also offers the contains and bare checkboxes, both unticked while undeclared');
    padInput.value = '0.5';
    padInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    borderSelect.value = 'front';
    borderSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    containsBox.checked = true;
    containsBox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the pad/border save confirmation');
    const loaded2 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded2.status === 200 &&
      compEntry(loaded2.data.draft, 'nobles').comp.pad === 0.5 &&
      compEntry(loaded2.data.draft, 'nobles').comp.border === 'front' &&
      compEntry(loaded2.data.draft, 'nobles').comp.contains === true,
      'the saved draft carries the zone pad, border and contains');
    await waitFor(() => doc.querySelector('#editor-preview [data-component-id="nobles"] .zone-border-overlay'),
      'the preview border overlay');
    assert(true, 'the preview re-renders the nobles zone with its border in front');

    // Multi-select (18 Dec 2026): cmd+click / ctrl+click toggles
    // items in the selection; the bulk panel edits every selected
    // item that supports a field at once; a field whose values
    // differ shows blank/"mixed" and setting it unifies them.
    const clickId = (id, mods = {}) => {
      const btn = doc.querySelector(`#editor-components [data-component-id="${id}"]`);
      assert(!!btn, `the component list names ${id}`);
      btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, ...mods }));
    };
    const headText = () => doc.querySelector('#editor-fields .editor-fields-head').textContent;
    clickId('tier-1-slot-1');
    clickId('tier-1-slot-2', { metaKey: true });
    assert(headText() === '2 selected', 'cmd+click a second zone and the panel header counts the selection');
    const bulkPad = doc.querySelector('#editor-fields input[data-field="pad"]');
    assert(!!bulkPad && bulkPad.value === '', 'the bulk pad starts blank (both slots undeclared)');
    bulkPad.value = '0.75';
    bulkPad.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the bulk pad save confirmation');
    const loaded3 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded3.status === 200 &&
      compEntry(loaded3.data.draft, 'tier-1-slot-1').comp.pad === 0.75 &&
      compEntry(loaded3.data.draft, 'tier-1-slot-2').comp.pad === 0.75,
      'one bulk pad edit lands on both selected zones in the saved draft');
    assert(headText() === '2 selected', 'the selection persists across the field edit and the save');
    clickId('nobles', { ctrlKey: true });
    assert(headText() === '3 selected', 'ctrl+click adds a third zone to the selection');
    const mixedPad = doc.querySelector('#editor-fields input[data-field="pad"]');
    assert(!!mixedPad && mixedPad.value === '' && mixedPad.placeholder === 'mixed',
      'pad now differs across the selection (0.75, 0.75, 0.5) — the field shows blank with a "mixed" placeholder');
    mixedPad.value = '1';
    mixedPad.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the unify save confirmation');
    const loaded4 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded4.status === 200 &&
      ['tier-1-slot-1', 'tier-1-slot-2', 'nobles']
        .every((id) => compEntry(loaded4.data.draft, id).comp.pad === 1),
      'setting the mixed field unifies pad on every selected zone');
    clickId('tier-1-slot-1');
    assert(headText().includes('tier-1-slot-1'), 'a plain click returns to a single selection');

    // The surface control (Tyler's "mat", 18 Dec 2026): the canvas
    // colour lives in the editor HEADER, at the setup level — not
    // on the board. Setting it writes canvasColor on the draft;
    // the board itself gains nothing; the preview surface paints
    // it live.
    clickId('table-board');
    assert(!doc.querySelector('#editor-fields input[data-field="color"]'),
      'a selected board offers no colour field — the canvas colour is not the board\'s to edit');
    const canvasInput = doc.querySelector('#editor-canvas-color');
    assert(!!canvasInput && canvasInput.value === '' &&
      canvasInput.placeholder.includes('#f3eddc'),
      'the header canvas colour field starts empty, naming the cream default');
    canvasInput.value = '#7a2233';
    canvasInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the canvas colour save confirmation');
    const loaded5 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded5.status === 200 &&
      loaded5.data.draft.canvasColor === '#7a2233' &&
      !('color' in compEntry(loaded5.data.draft, 'table-board').comp),
      'the saved draft carries the canvas colour at the setup level, not on the board');
    await waitFor(() => {
      const surf = doc.querySelector('#editor-preview .board-surface');
      return surf && (surf.style.backgroundColor === '#7a2233' ||
        surf.style.backgroundColor === 'rgb(122, 34, 51)');
    }, 'the preview surface in the new canvas colour');
    assert(true, 'the preview re-renders the board surface in the setup canvas colour');

    // The canvas image: an upload stores a data URI on the draft
    // and paints the preview surface over the colour; removing it
    // returns the surface to the colour alone.
    const fileInput = doc.querySelector('#editor-canvas-image');
    const pngFile = new dom.window.File(['fakepng'], 'mat.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [pngFile], configurable: true });
    fileInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await waitFor(() => {
      const surf = doc.querySelector('#editor-preview .board-surface');
      return surf && surf.style.backgroundImage.includes('data:image/png');
    }, 'the preview surface with the uploaded image');
    assert(true, 'the uploaded image paints the preview surface');
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the canvas image save confirmation');
    const loaded6 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded6.status === 200 &&
      typeof loaded6.data.draft.canvasImage === 'string' &&
      loaded6.data.draft.canvasImage.startsWith('data:image/png'),
      'the saved draft carries the canvas image as a data URI');
    doc.querySelector('#editor-canvas-image-clear').click();
    await waitFor(() => {
      const surf = doc.querySelector('#editor-preview .board-surface');
      return surf && !surf.style.backgroundImage;
    }, 'the preview surface back to the colour alone');
    assert(true, 'removing the image returns the surface to the colour');
    canvasInput.value = '';
    canvasInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    doc.querySelector('#editor-save').click();
    await waitFor(() => doc.querySelector('#editor-status').textContent.includes('Draft saved'),
      'the canvas colour clear confirmation');
    const loaded7 = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Editor');
    assert(loaded7.status === 200 && !('canvasColor' in loaded7.data.draft),
      'clearing the header field clears the setup canvas colour in the saved draft');

    // Railroad Ink: 200+ bare cell zones, a frame with background art,
    // and a scorecard with NO `at` (it renders in the unplaced stack).
    // (The save above re-renders the setup list — wait for its button.)
    await waitFor(() =>
      [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
        .some((b) => b.dataset.setupId === 'railroad-ink'),
      'the rebuilt setup list');
    const riBtn = [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'railroad-ink');
    riBtn.click();
    await waitFor(() =>
      doc.querySelector('#editor-preview [data-component-id="dice-tray"]'),
      'the railroad ink preview');
    assert(true, 'opening Railroad Ink renders its board through the same path');
    assert(!!doc.querySelector('#editor-preview .editor-unplaced[data-component-id="scores"]'),
      'the scorecard (no geometry of its own) renders in the unplaced stack');
    const trayBtn = doc.querySelector('#editor-components [data-component-id="dice-tray"]');
    trayBtn.click();
    assert(doc.querySelector('#editor-fields').textContent.includes('dice-tray'),
      'a Railroad Ink zone selects and shows its fields');
  } finally {
    child.kill();
  }
}

console.log(failures === 0 ? '\nsetupeditor: PASS' : `\nsetupeditor: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
