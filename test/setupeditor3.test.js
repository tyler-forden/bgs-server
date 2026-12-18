// Board Game Sandbox — setup editor tests, chunk 3 (item 3c):
// play mode + publish.
//
//   1. Play mode (HTTP, the real local server): a saved draft plays
//      as a disposable preview table — config-marked preview, titled
//      "Preview — <Setup name>", GM off, the editor auto-seated at
//      the first seat, the draft's geometry and views/split in the
//      table's state; the draft itself is not consumed; the preview
//      deletes like any table. Play with no saved draft 404s.
//   2. The gate re-runs at play/publish time: when the BUNDLED setup
//      moves under a saved draft (the local server reads setup files
//      per request, so the test rewrites tic-tac-toe.json, then
//      restores it byte-for-byte), play and publish both refuse,
//      naming the locked path the base moved on.
//   3. Publish resolution: a table created before publish keeps the
//      base (and reads byte-identical after publish); publish makes
//      the draft the resolved base — GET /api/setups/:id serves it
//      with its publisher marker, new tables snapshot it, the editor
//      edits against it; drafts survive publish and revert; revert
//      restores the bundled setup for new tables.
//   4. Refusals: publish/play with no saved draft 404; the views/
//      panes gate (validateViewsSplit — the first check both
//      endpoints run) names a dangling pane reference. (A dangling
//      draft cannot be SAVED through the API — the save gate refuses
//      it first — so the endpoint-level refusal of a corrupt stored
//      draft is proven against the live Worker's D1 at deploy time.)
//   5. The editor page (jsdom): Play opens the player link; Publish
//      arms, confirms, and the published banner appears naming the
//      publisher; Unpublish takes it away again.
//
// Run:  node test/setupeditor3.test.js

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { bootServer } from './clientharness.js';
import { validateViewsSplit } from '../shared/setup-diff.js';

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

async function apiSoft(base, method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// ===========================================================================
// 1. Play mode
// ===========================================================================
console.log('play mode — a saved draft becomes a preview table');
{
  const { base, child } = await bootServer();
  try {
    const full = await apiSoft(base, 'GET', '/api/setups/splendor');
    const baseSetup = full.data.setup;
    assert(full.data.published === null, 'no override published yet — the base reads unpublished');

    const draft = clone(baseSetup);
    compEntry(draft, 'gem-emerald').comp.at.x += 0.5;
    draft.views.find((v) => v.id === 'main').rect.x = 0.5;
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Player3', draft });
    assert(saved.status === 200, 'the draft saves');

    const noDraft = await apiSoft(base, 'POST', '/api/setup-drafts/splendor/play', { username: 'Ghost' });
    assert(noDraft.status === 404, 'play with no saved draft 404s');

    const played = await apiSoft(base, 'POST', '/api/setup-drafts/splendor/play', { username: 'Player3' });
    assert(played.status === 201 && played.data.preview === true && !!played.data.tableId,
      `play creates the preview table (${played.status})`);
    assert(played.data.seat === baseSetup.seats[0].id,
      'play reports the auto-seated first seat');

    const tid = played.data.tableId;
    const state = await apiSoft(base, 'GET', `/api/tables/${tid}`);
    assert(state.data.preview === true, 'the table state carries the preview mark');
    assert(state.data.setupName === 'Preview — Splendor' && state.data.setupId === 'splendor',
      'the table is titled as a preview of the setup');
    assert(state.data.gmMode === false, 'the preview table has GM mode off');
    const gem = state.data.components.find((c) => c.id === 'gem-emerald');
    const baseAt = compEntry(baseSetup, 'gem-emerald').comp.at;
    assert(gem && gem.at.x === baseAt.x + 0.5, 'the preview table carries the DRAFT geometry');
    assert(state.data.views.find((v) => v.id === 'main').rect.x === 0.5 &&
      Array.isArray(state.data.split.panes),
      'the preview table carries the draft views/split');
    assert(state.data.seats[0].username === 'Player3' && !state.data.seats[1].username,
      'the editor sits at the first seat; the other seat is open');

    const dir = await apiSoft(base, 'GET', '/api/tables');
    const row = (dir.data.tables || []).find((t) => t.tableId === tid);
    assert(row && row.setupName === 'Preview — Splendor',
      'the games-list directory titles the preview table as a preview');

    const draftAfter = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Player3');
    assert(draftAfter.status === 200, 'playing does not consume the saved draft');

    const del = await apiSoft(base, 'DELETE', `/api/tables/${tid}`);
    assert(del.status === 200, 'the preview table deletes like any table');
    const gone = await apiSoft(base, 'GET', `/api/tables/${tid}`);
    assert(gone.status === 404, 'the deleted preview table is gone');
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 2. The gate re-runs: the base moves under a saved draft
// ===========================================================================
console.log('play/publish gate — a base that moved under the draft refuses');
{
  const { base, child } = await bootServer();
  const tttPath = fileURLToPath(new URL('../setups/tic-tac-toe.json', import.meta.url));
  const original = readFileSync(tttPath, 'utf8');
  try {
    const bundled = JSON.parse(original);
    const draft = clone(bundled);
    compEntry(draft, 'x-supply').comp.displayName = 'Crosses Jar';
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/tic-tac-toe', { username: 'Locky', draft });
    assert(saved.status === 200, 'the tic-tac-toe draft saves against the bundled base');

    // The bundled setup "ships a new version" under the saved draft:
    // a LOCKED field (a supply count) changes on disk.
    const moved = clone(bundled);
    compEntry(moved, 'x-supply').comp.count = 6;
    writeFileSync(tttPath, JSON.stringify(moved, null, 2) + '\n');
    try {
      const play = await apiSoft(base, 'POST', '/api/setup-drafts/tic-tac-toe/play', { username: 'Locky' });
      assert(play.status === 400 && String(play.data.error || '').includes('payload.component.count'),
        `play refuses against the moved base, naming the locked path (${play.status}: ${play.data.error || ''})`);
      const pub = await apiSoft(base, 'POST', '/api/setup-overrides/tic-tac-toe', { username: 'Locky' });
      assert(pub.status === 400 && String(pub.data.error || '').includes('payload.component.count'),
        `publish refuses against the moved base, naming the locked path (${pub.status}: ${pub.data.error || ''})`);
    } finally {
      writeFileSync(tttPath, original);
    }
    assert(readFileSync(tttPath, 'utf8') === original, 'the bundled setup file is restored byte-for-byte');

    const played = await apiSoft(base, 'POST', '/api/setup-drafts/tic-tac-toe/play', { username: 'Locky' });
    assert(played.status === 201, 'the same draft plays once the base is back');
    if (played.data.tableId) {
      await apiSoft(base, 'DELETE', `/api/tables/${played.data.tableId}`);
    }
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 3. Publish resolution
// ===========================================================================
console.log('publish — the draft becomes the live setup for new tables only');
{
  const { base, child } = await bootServer();
  try {
    const full = await apiSoft(base, 'GET', '/api/setups/splendor');
    const baseSetup = full.data.setup;
    const baseAt = compEntry(baseSetup, 'gem-emerald').comp.at;

    const t1 = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    assert(t1.status === 201, 'a table creates before publish');
    const s1 = await apiSoft(base, 'GET', `/api/tables/${t1.data.tableId}`);
    const s1Text = JSON.stringify(s1.data);

    const draft = clone(baseSetup);
    compEntry(draft, 'gem-emerald').comp.at.x = baseAt.x + 0.75;
    draft.views.find((v) => v.id === 'main').rect.x = 0.25;
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Pub', draft });
    assert(saved.status === 200, 'the publish candidate draft saves');

    const tMid = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    const sMid = await apiSoft(base, 'GET', `/api/tables/${tMid.data.tableId}`);
    assert(sMid.data.components.find((c) => c.id === 'gem-emerald').at.x === baseAt.x,
      'a table created after saving but before publish still uses the base (drafts stay inert)');

    const noDraft = await apiSoft(base, 'POST', '/api/setup-overrides/splendor', { username: 'Nobody' });
    assert(noDraft.status === 404, 'publish with no saved draft 404s');

    const pub = await apiSoft(base, 'POST', '/api/setup-overrides/splendor', { username: 'Pub' });
    assert(pub.status === 200 && pub.data.byUser === 'Pub', 'publish succeeds and names the publisher');

    const after = await apiSoft(base, 'GET', '/api/setups/splendor');
    assert(compEntry(after.data.setup, 'gem-emerald').comp.at.x === baseAt.x + 0.75 &&
      after.data.setup.views.find((v) => v.id === 'main').rect.x === 0.25,
      'the editor base IS the published version now (geometry + views)');
    assert(after.data.published && after.data.published.byUser === 'Pub' &&
      typeof after.data.published.updatedAt === 'number',
      'the base reads as published, by whom and when');

    const t2 = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    const s2 = await apiSoft(base, 'GET', `/api/tables/${t2.data.tableId}`);
    assert(s2.data.components.find((c) => c.id === 'gem-emerald').at.x === baseAt.x + 0.75 &&
      s2.data.views.find((v) => v.id === 'main').rect.x === 0.25,
      'a table created after publish snapshots the published version');

    const s1Again = await apiSoft(base, 'GET', `/api/tables/${t1.data.tableId}`);
    assert(JSON.stringify(s1Again.data) === s1Text,
      'the table created BEFORE publish reads byte-identical after it');

    const draftKept = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Pub');
    assert(draftKept.status === 200 &&
      compEntry(draftKept.data.draft, 'gem-emerald').comp.at.x === baseAt.x + 0.75,
      'the saved draft is untouched by publishing it');

    const rev = await apiSoft(base, 'DELETE', '/api/setup-overrides/splendor', { username: 'Pub' });
    assert(rev.status === 200 && rev.data.reverted === true, 'revert removes the override');
    const back = await apiSoft(base, 'GET', '/api/setups/splendor');
    assert(back.data.published === null &&
      compEntry(back.data.setup, 'gem-emerald').comp.at.x === baseAt.x,
      'after revert the base is the bundled setup again');
    const t3 = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    const s3 = await apiSoft(base, 'GET', `/api/tables/${t3.data.tableId}`);
    assert(s3.data.components.find((c) => c.id === 'gem-emerald').at.x === baseAt.x,
      'a table created after revert uses the bundled setup');
    const draftStill = await apiSoft(base, 'GET', '/api/setup-drafts/splendor?username=Pub');
    assert(draftStill.status === 200, 'the saved draft is untouched by reverting');
    const revAgain = await apiSoft(base, 'DELETE', '/api/setup-overrides/splendor', { username: 'Pub' });
    assert(revAgain.status === 200 && revAgain.data.reverted === false,
      'a second revert is a no-op success');
  } finally {
    child.kill();
  }
}

// ===========================================================================
// 4. The views/panes gate names a dangling pane reference
// ===========================================================================
console.log('publish gate — dangling pane reference is named by the gate both endpoints run');
{
  const dangling = loadSetup('splendor');
  dangling.split.panes[0].views = ['ghost-view'];
  const problems = validateViewsSplit(dangling);
  assert(problems.some((p) => p.includes('"ghost-view"')),
    'validateViewsSplit names the dangling view a pane binds');
}

// ===========================================================================
// 5. The editor page (jsdom): play, publish, unpublish
// ===========================================================================
console.log('editor page — play mode, publish, unpublish');
{
  const { base, child } = await bootServer();
  try {
    // A saved draft for the page to work with.
    const full = await apiSoft(base, 'GET', '/api/setups/splendor');
    const draft = clone(full.data.setup);
    compEntry(draft, 'gem-emerald').comp.displayName = 'Shiny Emeralds';
    const saved = await apiSoft(base, 'PUT', '/api/setup-drafts/splendor', { username: 'Ed3', draft });
    assert(saved.status === 200, 'the page test draft saves');

    const html = readFileSync(new URL('../web/editor.html', import.meta.url), 'utf8');
    const dom = new JSDOM(html, { url: `${base}/editor.html` });
    dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    global.window = dom.window;
    global.document = dom.window.document;
    global.localStorage = dom.window.localStorage;
    const realFetch = fetch;
    global.fetch = (p, opts) => realFetch(new URL(p, base).href, opts);
    global.localStorage.setItem('bgs-username', 'Ed3');
    const opened = [];
    dom.window.open = (url) => { opened.push(url); return null; };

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
    [...doc.querySelectorAll('#editor-setups [data-setup-id]')]
      .find((b) => b.dataset.setupId === 'splendor').click();
    await waitFor(() => doc.querySelector('#editor-preview .board-viewport'),
      'the splendor preview board');
    assert(doc.querySelector('#editor-published').hidden === true,
      'no published banner before any publish');

    // Play: the page opens the player link for the preview table.
    doc.querySelector('#editor-play').click();
    await waitFor(() => opened.length === 1, 'play mode to open the table link');
    const link = opened[0];
    const tid = new URLSearchParams(link.split('?')[1] || '').get('table');
    assert(!!tid && link.includes('user=Ed3'), 'the opened link is the editor\u2019s player link');
    const pState = await apiSoft(base, 'GET', `/api/tables/${tid}`);
    assert(pState.data.preview === true && pState.data.setupName === 'Preview — Splendor' &&
      pState.data.seats[0].username === 'Ed3',
      'the played table is the marked preview, with the editor seated');

    // Publish: first click arms, second confirms.
    doc.querySelector('#editor-publish').click();
    assert(doc.querySelector('#editor-publish').textContent.includes('Confirm publish'),
      'the first publish click arms the confirmation');
    doc.querySelector('#editor-publish').click();
    await waitFor(() => !doc.querySelector('#editor-published').hidden, 'the published banner');
    assert(doc.querySelector('#editor-published').textContent.includes('Ed3'),
      'the banner names the publisher');
    const afterPub = await apiSoft(base, 'GET', '/api/setups/splendor');
    assert(afterPub.data.published && afterPub.data.published.byUser === 'Ed3',
      'the server agrees the setup is published by Ed3');
    const tNew = await apiSoft(base, 'POST', '/api/tables', { setupId: 'splendor' });
    const sNew = await apiSoft(base, 'GET', `/api/tables/${tNew.data.tableId}`);
    assert(sNew.data.components.find((c) => c.id === 'gem-emerald').displayName === 'Shiny Emeralds',
      'a new table carries the published presentation');

    // Unpublish: banner goes, bundled base returns.
    doc.querySelector('#editor-unpublish').click();
    await waitFor(() => doc.querySelector('#editor-published').hidden === true, 'the banner to clear');
    const afterRev = await apiSoft(base, 'GET', '/api/setups/splendor');
    assert(afterRev.data.published === null, 'after unpublish the base is bundled again');
  } finally {
    child.kill();
  }
}

console.log(failures === 0 ? '\nsetupeditor3: PASS' : `\nsetupeditor3: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
