// Unit checks for the accordion state (web/accordion.js) — pure state +
// DOM application against fakes, no server needed.
// Run: node test/accordion.test.js
import { createAccordion, applyAccordion, GM_ACCORDION_KEY } from '../web/accordion.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    map,
  };
}

function fakeEl() {
  const classes = new Set();
  return {
    hidden: false,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    classList: {
      toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
      contains: (name) => classes.has(name),
    },
  };
}

// --- the default: shrunk -------------------------------------------------
{
  const acc = createAccordion(fakeStorage());
  assert(acc.isOpen() === false, 'a first visit (empty storage) starts collapsed');
}
{
  const acc = createAccordion(fakeStorage({ [GM_ACCORDION_KEY]: 'closed' }));
  assert(acc.isOpen() === false, "a stored 'closed' starts collapsed");
}
{
  const acc = createAccordion(fakeStorage({ [GM_ACCORDION_KEY]: 'banana' }));
  assert(acc.isOpen() === false, 'an unrecognised stored value starts collapsed');
}
{
  // The ONLY way a section starts open: this browser stored the viewer's
  // own earlier choice to expand it.
  const acc = createAccordion(fakeStorage({ [GM_ACCORDION_KEY]: 'open' }));
  assert(acc.isOpen() === true, "a stored 'open' (the viewer's own earlier choice) starts expanded");
}

// --- toggling persists ----------------------------------------------------
{
  const storage = fakeStorage();
  const acc = createAccordion(storage);
  assert(acc.toggle() === true && acc.isOpen() === true, 'toggle expands a collapsed section');
  assert(storage.map.get(GM_ACCORDION_KEY) === 'open', "expanding persists 'open'");
  assert(acc.toggle() === false && acc.isOpen() === false, 'toggle collapses an expanded section');
  assert(storage.map.get(GM_ACCORDION_KEY) === 'closed', "collapsing persists 'closed'");
  const acc2 = createAccordion(storage);
  assert(acc2.isOpen() === false, 'a later visit reads back the persisted choice');
}

// --- storage trouble never breaks the section ------------------------------
{
  const acc = createAccordion(null);
  assert(acc.isOpen() === false && acc.toggle() === true && acc.isOpen() === true,
    'no storage at all: in-memory state still works, default closed');
}
{
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  };
  const acc = createAccordion(throwing);
  assert(acc.isOpen() === false, 'unreadable storage defaults to collapsed, no throw');
  acc.toggle();
  assert(acc.isOpen() === true, 'unwritable storage: the toggle still works in memory');
}

// --- application: collapsed by default, toggle expands, survives renders ---
{
  const acc = createAccordion(fakeStorage());
  const button = fakeEl();
  const body = fakeEl();
  applyAccordion(acc, { button, body });
  assert(body.hidden === true, 'initial apply hides the body (collapsed by default)');
  assert(button.attrs['aria-expanded'] === 'false', 'initial apply sets aria-expanded=false');
  assert(!button.classList.contains('open'), 'initial apply leaves the chevron unrotated');

  acc.toggle();
  applyAccordion(acc, { button, body });
  assert(body.hidden === false, 'after toggling, apply shows the body');
  assert(button.attrs['aria-expanded'] === 'true', 'after toggling, aria-expanded=true');
  assert(button.classList.contains('open'), 'after toggling, the header carries the open class');

  // Simulate a poll re-render stomping the DOM back to the static
  // markup's collapsed shape, then the render's re-apply: the viewer's
  // choice must win, not the markup default.
  body.hidden = true;
  button.attrs['aria-expanded'] = 'false';
  applyAccordion(acc, { button, body });
  assert(body.hidden === false && button.attrs['aria-expanded'] === 'true',
    'a re-render re-apply restores the expanded state (choice survives re-renders)');

  applyAccordion(acc, { button, body });
  applyAccordion(acc, { button, body });
  assert(body.hidden === false, 'repeated applies are idempotent');

  acc.toggle();
  applyAccordion(acc, { button, body });
  assert(body.hidden === true && button.attrs['aria-expanded'] === 'false',
    'collapsing again re-hides the body');
}

// --- application tolerates a missing section --------------------------------
{
  const acc = createAccordion(fakeStorage());
  applyAccordion(acc, { button: null, body: null });
  applyAccordion(acc, {});
  assert(true, 'apply with no elements is a no-op, not a throw');
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
