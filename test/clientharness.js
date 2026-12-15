// Board Game Sandbox — client harness for tests that drive the REAL
// table page (web/app.js + web/render.js) the way a browser does:
// a DOM shim rich enough for the page to boot and render, a fetch
// wrapper that points the page's relative API calls at a real local
// server (booted on a scratch port) and counts requests, and helpers
// to dispatch click events WITH bubbling/capture through the actual
// handlers the page wires.
//
// This exists because the sealed-roll bugs of 15 Dec 2026 lived in the
// wired path — the engine and HTTP layers were fully tested while the
// page's own roll/move gestures were only string-matched. Suites that
// use this harness click the real buttons and pieces.
//
// Usage:
//   const h = await bootClient({ setupId: 'yahtzee', gm: true, ... });
//   // h.tableId, h.click(el), h.findAll(pred), h.rollRequests, ...
//   await h.close();

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// DOM shim
// ---------------------------------------------------------------------------

function matchesSimple(el, sel) {
  if (!el || !el.tagName) return false;
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  if (sel.startsWith('[')) {
    const m = sel.match(/^\[([a-zA-Z-]+)(?:="([^"]*)")?\]$/);
    if (!m) return false;
    const [, attr, val] = m;
    const key = attr.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const actual = attr.startsWith('data-') ? el.dataset[key] : el[attr];
    return val === undefined ? actual !== undefined && actual !== '' : String(actual) === val;
  }
  return el.tagName === sel.toUpperCase();
}

function walk(el, fn) {
  fn(el);
  for (const child of [...el.children]) walk(child, fn);
}

export function makeElement(tag, doc) {
  const classes = new Set();
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    parentElement: null,
    dataset: {},
    style: {
      setProperty(k, v) { this[k] = v; },
      getPropertyValue(k) { return this[k] || ''; },
    },
    listeners: {},
    id: '',
    title: '',
    value: '',
    hidden: false,
    disabled: false,
    draggable: false,
    clientWidth: 800,
    clientHeight: 600,
    _text: '',
    _html: '',
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        const on = force == null ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    },
    appendChild(child) {
      if (child && typeof child === 'object' && child.parentElement) {
        const siblings = child.parentElement.children;
        const at = siblings.indexOf(child);
        if (at >= 0) siblings.splice(at, 1);
      }
      this.children.push(child);
      if (child && typeof child === 'object') child.parentElement = this;
      return child;
    },
    append(...kids) { for (const kid of kids) this.appendChild(kid); },
    remove() {
      if (this.parentElement) {
        const siblings = this.parentElement.children;
        const at = siblings.indexOf(this);
        if (at >= 0) siblings.splice(at, 1);
        this.parentElement = null;
      }
    },
    addEventListener(type, fn, opts) {
      (this.listeners[type] = this.listeners[type] || []).push({ fn, capture: !!(opts && opts.capture) });
    },
    removeEventListener(type, fn) {
      const list = this.listeners[type] || [];
      const at = list.findIndex((l) => l.fn === fn);
      if (at >= 0) list.splice(at, 1);
    },
    dispatchEvent(ev) { return dispatch(this, ev); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      walk(this, (n) => { if (n !== this && matchesSimple(n, sel)) out.push(n); });
      return out;
    },
    closest(sel) {
      for (let n = this; n; n = n.parentElement) if (matchesSimple(n, sel)) return n;
      return null;
    },
    contains(other) {
      for (let n = other; n; n = n.parentElement) if (n === this) return true;
      return false;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0 };
    },
    focus() { if (doc) doc.activeElement = this; },
    setSelectionRange() {},
    cloneNode(deep) {
      const copy = makeElement(el.tagName, doc);
      copy.className = el.className;
      copy.dataset = { ...el.dataset };
      copy._text = el._text;
      copy.id = el.id;
      if (deep) for (const child of el.children) copy.appendChild(child.cloneNode(true));
      return copy;
    },
    setAttribute(name, value) {
      if (name === 'id') this.id = value;
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[key] = value;
      }
    },
    getAttribute(name) {
      if (name === 'id') return this.id;
      return null;
    },
  };
  Object.defineProperty(el, 'className', {
    get: () => [...classes].join(' '),
    set: (v) => { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
  });
  Object.defineProperty(el, 'textContent', {
    get: () => {
      let out = el._text;
      for (const child of el.children) out += child.textContent || '';
      return out;
    },
    set: (v) => {
      el._text = String(v == null ? '' : v);
      for (const child of el.children) child.parentElement = null;
      el.children = [];
    },
  });
  Object.defineProperty(el, 'innerHTML', {
    get: () => el._html,
    set: (v) => {
      el._html = String(v == null ? '' : v);
      if (el._html === '') {
        for (const child of el.children) child.parentElement = null;
        el.children = [];
        el._text = '';
      }
    },
  });
  return el;
}

// Dispatch an event with capture (root → target) and bubble (target →
// root) phases, honouring stopPropagation / stopImmediatePropagation —
// the semantics the page's handlers rely on (piece taps stop their
// click bubbling to the zone's drop handler; the board viewport's
// capture click handler can suppress clicks after a pan).
export function dispatch(target, ev) {
  ev.target = ev.target || target;
  let stopped = false;
  let immediate = false;
  ev.stopPropagation = () => { stopped = true; };
  ev.stopImmediatePropagation = () => { stopped = true; immediate = true; };
  ev.preventDefault = ev.preventDefault || (() => {});
  const chain = [];
  for (let n = target; n; n = n.parentElement) chain.unshift(n);
  const fire = (el, phase) => {
    const list = (el.listeners[ev.type] || []).filter((l) => (phase === 'capture') === l.capture);
    for (const { fn } of list) {
      fn(ev);
      if (immediate) return true;
    }
    return false;
  };
  for (const el of chain.slice(0, -1)) {
    if (fire(el, 'capture') || stopped) return !stopped;
  }
  if (fire(target, 'capture') || stopped) return !stopped;
  if (fire(target, 'bubble') || stopped) return !stopped;
  for (const el of chain.slice(0, -1).reverse()) {
    if (fire(el, 'bubble') || stopped) return !stopped;
  }
  return true;
}

export function makeDocument() {
  const doc = {
    activeElement: null,
    listeners: {},
    addEventListener(type, fn, opts) {
      (this.listeners[type] = this.listeners[type] || []).push({ fn, capture: !!(opts && opts.capture) });
    },
    removeEventListener() {},
    createElement(tag) { return makeElement(tag, doc); },
    createTextNode(text) {
      const node = makeElement('#text', doc);
      node._text = String(text);
      return node;
    },
  };
  doc.root = makeElement('html', doc);
  doc.body = makeElement('body', doc);
  doc.root.appendChild(doc.body);
  const stubs = new Map();
  doc.querySelector = (sel) => {
    if (sel.startsWith('#')) {
      if (!stubs.has(sel)) {
        const el = makeElement('div', doc);
        el.id = sel.slice(1);
        doc.body.appendChild(el);
        stubs.set(sel, el);
      }
      return stubs.get(sel);
    }
    return doc.root.querySelector(sel);
  };
  doc.querySelectorAll = (sel) => {
    const out = [];
    walk(doc.root, (n) => { if (matchesSimple(n, sel)) out.push(n); });
    return out;
  };
  doc.contains = (el) => {
    for (let n = el; n; n = n.parentElement) if (n === doc.root) return true;
    return false;
  };
  return doc;
}

export function makeLocalStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

// ---------------------------------------------------------------------------
// Server + client boot
// ---------------------------------------------------------------------------

export async function bootServer() {
  const port = 18800 + Math.floor(Math.random() * 400);
  const base = `http://127.0.0.1:${port}`;
  const child = spawn('node', [path.join(appRoot, 'local', 'server.js')], {
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/setups`);
      if (res.ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) throw new Error('local server did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  return { base, child };
}

export async function apiRaw(base, method, p, body) {
  const res = await fetch(base + p, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status} for ${method} ${p}`);
  return data;
}

// Boot the real page (web/app.js) as `username` looking at `tableId`,
// with its API calls served by the real local server at `base`.
// `fetchHook(url, opts)` may return a Response to serve INSTEAD of the
// real one (fault injection — e.g. a one-off 500 on a ledger read), or
// null/undefined to let the request through.
export async function bootClient({ base, tableId, username, fetchHook }) {
  const document = makeDocument();
  const localStorage = makeLocalStorage();
  const requests = [];
  const realFetch = fetch;
  const fetchWrapper = async (url, opts = {}) => {
    const full = typeof url === 'string' && url.startsWith('/') ? base + url : url;
    requests.push({ method: (opts && opts.method) || 'GET', url: String(full) });
    if (fetchHook) {
      const hooked = await fetchHook(String(full), opts);
      if (hooked) return hooked;
    }
    return realFetch(full, opts);
  };
  const saved = {
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    location: globalThis.location,
    history: globalThis.history,
    fetch: globalThis.fetch,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  globalThis.document = document;
  globalThis.localStorage = localStorage;
  globalThis.location = { search: `?table=${tableId}&user=${encodeURIComponent(username)}`, replace() {} };
  globalThis.history = { replaceState() {} };
  globalThis.fetch = fetchWrapper;
  globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);

  await import('../web/app.js');

  const click = (el) => {
    if (!el) throw new Error('click: no element');
    dispatch(el, { type: 'click' });
  };
  const findAll = (pred) => {
    const out = [];
    walk(document.root, (n) => { if (n.tagName && pred(n)) out.push(n); });
    return out;
  };
  const until = async (fn, what, timeoutMs = 10000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      let value;
      try { value = await fn(); } catch { value = null; }
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const settle = (ms = 120) => new Promise((r) => setTimeout(r, ms));
  return {
    document,
    localStorage,
    requests,
    click,
    findAll,
    until,
    settle,
    rollRequests: () => requests.filter((r) => r.method === 'POST' && r.url.includes('/roll')).length,
    restore() {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    },
  };
}
