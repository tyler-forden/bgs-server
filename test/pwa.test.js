// Board Game Sandbox — the installable app (PWA phase 1, Tyler,
// 16 Dec 2026): the web app manifest and its icons, the manifest
// linkage on every page, the service worker's cache rules (shell
// only — /api/ is NEVER intercepted), the build's inlining of the
// binary icons and the worker's build stamp, and the Install entry's
// show/hide rule.
//
// Run:  node test/pwa.test.js

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootServer } from './clientharness.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const webDir = path.join(appRoot, 'web');
const read = (rel) => readFileSync(path.join(webDir, rel), 'utf8');

// --- The manifest -------------------------------------------------------
const manifest = JSON.parse(read('manifest.webmanifest'));
assert(manifest.name === 'Board Game Sandbox' && manifest.short_name === 'Sandbox',
  'the manifest names the app (full name + short name)');
assert(manifest.display === 'standalone' && manifest.start_url === '/games.html' && manifest.scope === '/',
  'standalone display, starting at the games list');
assert(manifest.background_color === '#f6f4ef' && manifest.theme_color === '#f6f4ef',
  'the colours match the app chrome');

function pngSize(rel) {
  const buf = readFileSync(path.join(webDir, rel));
  const magic = buf.subarray(0, 4).toString('hex') === '89504e47';
  return { magic, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
const bySize = Object.fromEntries(manifest.icons.map((i) => [i.sizes, i]));
for (const size of ['192x192', '512x512']) {
  const icon = bySize[size];
  assert(!!icon && icon.type === 'image/png' && existsSync(path.join(webDir, icon.src)),
    `the manifest declares a ${size} PNG icon and the file exists`);
  const { magic, w, h } = pngSize(icon.src.replace(/^\//, ''));
  const [want] = size.split('x').map(Number);
  assert(magic && w === want && h === want, `${icon.src} is a real ${size} PNG`);
}
const maskable = manifest.icons.find((i) => i.purpose === 'maskable');
assert(!!maskable && maskable.sizes === '512x512' && existsSync(path.join(webDir, maskable.src)),
  'a maskable 512 icon is declared and present');

// --- Linkage on every page ----------------------------------------------
const pages = ['index.html', 'join.html', 'games.html', 'gallery.html',
  'lab.html', 'create.html', 'name.html', 'token.html'];
for (const page of pages) {
  const src = read(page);
  assert(src.includes('<link rel="manifest" href="/manifest.webmanifest">') &&
    src.includes('<meta name="theme-color" content="#f6f4ef">'),
    `${page} links the manifest and the theme colour`);
  assert(src.includes('id="menu-install"'),
    `${page} carries the (hidden) Install app menu entry`);
}

// --- The Install entry's rules -------------------------------------------
// Two routes (Bug 4, Tyler, 17 Dec 2026): the browser prompt where
// beforeinstallprompt exists, and the manual Share-sheet route on
// iOS, where NO browser ever fires that event — the entry must show
// there too, and a tap must show instructions instead of nothing.
const { installItemVisible, installClickRoute } = await import('../web/menu.js');
assert(installItemVisible({ hasPrompt: true, standalone: false }) === true,
  'the Install entry shows while the browser offers an install');
assert(installItemVisible({ hasPrompt: false, standalone: false }) === false,
  'no offer and no manual route (non-iOS), no Install entry');
assert(installItemVisible({ hasPrompt: true, standalone: true }) === false,
  'already installed (standalone), no Install entry');
assert(installItemVisible({ hasPrompt: false, standalone: false, ios: true }) === true,
  'iOS never offers a prompt, but the Share route exists — the entry shows');
assert(installItemVisible({ hasPrompt: false, standalone: true, ios: true }) === false,
  'already installed on iOS — no Install entry');
assert(installClickRoute({ hasPrompt: true, standalone: false, ios: false }) === 'prompt',
  'with a live prompt in hand, a tap fires the prompt');
assert(installClickRoute({ hasPrompt: false, standalone: false, ios: true }) === 'instructions',
  'on iOS, a tap shows the Share → Add to Home Screen instructions');
assert(installClickRoute({ hasPrompt: false, standalone: false, ios: false }) === 'hidden',
  'no route at all — the entry is hidden');
assert(installClickRoute({ hasPrompt: true, standalone: true, ios: true }) === 'hidden',
  'installed — hidden whatever the platform');
assert(read('menu.js').includes('Add to Home Screen') && read('menu.js').includes('install-help'),
  'the menu module carries the manual-route instructions panel');

// --- The service worker, driven with fakes --------------------------------
{
  const listeners = {};
  const store = new Map(); // url -> response-ish
  const cacheNames = new Set(['bgs-shell-older', 'unrelated-cache']);
  let skipWaitingCalled = false;
  let claimCalled = false;
  const fakeCache = {
    async add(url) { store.set(String(url), { ok: true, url: String(url) }); },
    async match(req) { return store.get(new URL(req.url).pathname); },
    async put(req, res) { store.set(new URL(req.url).pathname, res); },
  };
  const shown = [];
  const openedUrls = [];
  let fakeWindows = [];
  const fakeWindow = (url) => ({
    url,
    focusCalls: 0,
    navigateCalls: [],
    async focus() { this.focusCalls++; return this; },
    async navigate(u) { this.navigateCalls.push(u); this.url = u; return this; },
  });
  globalThis.self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => { skipWaitingCalled = true; },
    clients: {
      claim: async () => { claimCalled = true; },
      matchAll: async () => fakeWindows,
      openWindow: async (u) => { openedUrls.push(u); return null; },
    },
    registration: {
      scope: 'https://x.test/',
      showNotification: async (title, options) => { shown.push({ title, options }); },
    },
    location: { origin: 'https://x.test' },
  };
  globalThis.caches = {
    async open(name) { cacheNames.add(name); return fakeCache; },
    async keys() { return [...cacheNames]; },
    async delete(name) { return cacheNames.delete(name); },
  };
  let fetches = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (req) => {
    fetches++;
    return { ok: true, url: typeof req === 'string' ? req : req.url, clone() { return this; } };
  };
  await import('../web/sw.js');

  const waitable = () => {
    const ev = { p: null, waitUntil(p) { ev.p = p; } };
    return ev;
  };
  const installEv = waitable();
  listeners.install(installEv);
  await installEv.p;
  assert(skipWaitingCalled, 'install: the new worker skips waiting (background takeover)');
  assert(store.has('/index.html') && store.has('/games.html') && store.has('/app.js') &&
    store.has('/manifest.webmanifest') && store.has('/icons/icon-512.png'),
    'install: the app shell is precached');

  const activateEv = waitable();
  listeners.activate(activateEv);
  await activateEv.p;
  assert(!cacheNames.has('bgs-shell-older') && cacheNames.has('unrelated-cache'),
    'activate: old shell caches are deleted, other caches untouched');
  assert(claimCalled, 'activate: clients are claimed without a reload');

  const fireFetch = (method, url) => {
    const ev = { request: { method, url }, responded: null, respondWith(p) { ev.responded = p; } };
    listeners.fetch(ev);
    return ev;
  };
  const apiEv = fireFetch('GET', 'https://x.test/api/tables/t-1/state?as=Tyler');
  assert(apiEv.responded === null, 'fetch: /api/ traffic is NEVER intercepted');
  const postEv = fireFetch('POST', 'https://x.test/style.css');
  assert(postEv.responded === null, 'fetch: non-GET requests are never intercepted');
  const before = fetches;
  const shellEv = fireFetch('GET', 'https://x.test/style.css');
  const shellRes = await shellEv.responded;
  assert(!!shellRes && fetches === before, 'fetch: a shell file is served from cache, no network');
  const missEv = fireFetch('GET', 'https://x.test/assets/splendor/gems/ruby.svg');
  const missRes = await missEv.responded;
  assert(!!missRes && fetches === before + 1 && store.has('/assets/splendor/gems/ruby.svg'),
    'fetch: an uncached asset goes to the network once and is cached');
  globalThis.fetch = realFetch;

  // Push + notification tap (Bug 3, Tyler, 17 Dec 2026): the payload's
  // relative table path must be stored on the notification as an
  // ABSOLUTE, same-origin URL, and the tap must prefer an app window
  // already on the table, navigate another app window, and only then
  // openWindow — so Android routes the tap into the installed app.
  const pushEv = waitable();
  pushEv.data = { json: () => ({ title: 'Splendor', body: 'Your move', url: '/?table=t-9&user=Janelle' }) };
  listeners.push(pushEv);
  await pushEv.p;
  const targetUrl = 'https://x.test/?table=t-9&user=Janelle';
  assert(shown.length === 1 && shown[0].options.data.url === targetUrl,
    'push: the notification stores the table URL resolved to an absolute, same-origin URL');

  const clickOn = async (url) => {
    const ev = { notification: { close() {}, data: { url } }, p: null, waitUntil(p) { ev.p = p; } };
    listeners.notificationclick(ev);
    await ev.p;
  };
  fakeWindows = [fakeWindow(targetUrl)];
  openedUrls.length = 0;
  await clickOn(targetUrl);
  assert(fakeWindows[0].focusCalls === 1 && fakeWindows[0].navigateCalls.length === 0 && openedUrls.length === 0,
    'notificationclick: a window already on the table is only focused');
  fakeWindows = [fakeWindow('https://x.test/games.html')];
  await clickOn(targetUrl);
  assert(fakeWindows[0].navigateCalls[0] === targetUrl && fakeWindows[0].focusCalls === 1 && openedUrls.length === 0,
    'notificationclick: another app window is navigated to the table (absolute URL) and focused');
  fakeWindows = [fakeWindow('https://other.test/games.html')];
  await clickOn(targetUrl);
  assert(openedUrls[openedUrls.length - 1] === targetUrl && fakeWindows[0].focusCalls === 0,
    'notificationclick: a cross-origin window is ignored — a fresh in-scope window opens');
  fakeWindows = [];
  openedUrls.length = 0;
  await clickOn(targetUrl);
  assert(openedUrls.length === 1 && openedUrls[0] === targetUrl,
    'notificationclick: with nothing open, openWindow gets the absolute table URL');
  fakeWindows = [];
  openedUrls.length = 0;
  await clickOn('/?table=t-9&user=Janelle');
  assert(openedUrls[0] === targetUrl,
    'notificationclick: a relative stored URL is still resolved against the scope');
}

// --- The build inlines it all correctly ------------------------------------
{
  execFileSync('node', [path.join(appRoot, 'worker', 'build-web-assets.mjs')], { stdio: 'ignore' });
  const { default: ASSETS } = await import('../worker/web-assets.js?built=1');
  const served = JSON.parse(ASSETS['/manifest.webmanifest']);
  assert(served && served.name === 'Board Game Sandbox', 'the built manifest serves the web app manifest');
  const icon = ASSETS['/icons/icon-192.png'];
  assert(typeof icon === 'string' && icon.startsWith('base64:') &&
    Buffer.from(icon.slice(7), 'base64').subarray(0, 4).toString('hex') === '89504e47',
    'the built assets carry the PNG icons as base64 (decoded back to real PNG bytes at serve time)');
  assert(ASSETS['/sw.js'] && !ASSETS['/sw.js'].includes('__BGS_BUILD__') &&
    /bgs-shell-[0-9a-f]{12}/.test(ASSETS['/sw.js']),
    'the built service worker carries a per-build cache stamp');
}

// --- Served live by the local server ---------------------------------------
const { base, child } = await bootServer();
try {
  const get = async (p) => {
    const res = await fetch(base + p);
    return { status: res.status, type: res.headers.get('content-type') || '', body: await res.arrayBuffer() };
  };
  const m = await get('/manifest.webmanifest');
  assert(m.status === 200 && m.type.includes('application/manifest+json') &&
    JSON.parse(new TextDecoder().decode(m.body)).short_name === 'Sandbox',
    'the manifest route serves with the manifest content type');
  const sw = await get('/sw.js');
  assert(sw.status === 200 && new TextDecoder().decode(sw.body).includes('bgs-shell-'),
    'the service worker serves');
  const icon = await get('/icons/icon-512.png');
  assert(icon.status === 200 && icon.type.includes('image/png') &&
    Buffer.from(icon.body).subarray(0, 4).toString('hex') === '89504e47',
    'the 512 icon serves as a real PNG');
  const games = await get('/games.html');
  assert(new TextDecoder().decode(games.body).includes('rel="manifest"'),
    'the games list (the start_url) links the manifest');
} finally {
  child.kill();
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
