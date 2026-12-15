// Unit checks for the Games list helpers (web/gameslist.js) — pure
// functions, no server needed. Run: node test/gameslist.test.js
import { sortTables, relativeTime } from '../web/gameslist.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

// --- the sort: most recently active first -----------------------------------
{
  const rows = [
    { tableId: 'old', lastActivityAt: 1000 },
    { tableId: 'newest', lastActivityAt: 9000 },
    { tableId: 'middle', lastActivityAt: 5000 },
  ];
  const sorted = sortTables(rows);
  assert(sorted.map((t) => t.tableId).join() === 'newest,middle,old',
    'tables sort by lastActivityAt descending (recent at the top)');
  assert(rows.map((t) => t.tableId).join() === 'old,newest,middle',
    'the input array is not mutated');
}
{
  const sorted = sortTables([
    { tableId: 'none', lastActivityAt: null },
    { tableId: 'some', lastActivityAt: 10 },
    { tableId: 'missing' },
  ]);
  assert(sorted[0].tableId === 'some' && sorted.length === 3,
    'tables without a recorded activity sort after active ones');
}
assert(sortTables([]).length === 0 && sortTables(null).length === 0,
  'an empty or missing directory sorts to an empty list');

// --- relative time ------------------------------------------------------------
{
  const now = 1_700_000_000_000;
  assert(relativeTime(now - 10_000, now) === 'just now', 'seconds ago reads "just now"');
  assert(relativeTime(now + 60_000, now) === 'just now', 'a future timestamp reads "just now"');
  assert(relativeTime(now - 5 * 60_000, now) === '5m ago', 'minutes read as Nm ago');
  assert(relativeTime(now - 3 * 3_600_000, now) === '3h ago', 'hours read as Nh ago');
  assert(relativeTime(now - 2 * 86_400_000, now) === '2d ago', 'days read as Nd ago');
  assert(relativeTime(now - 75 * 86_400_000, now) === '2mo ago', 'months read as Nmo ago');
  assert(relativeTime(null, now) === 'unknown' && relativeTime(undefined, now) === 'unknown',
    'a missing timestamp reads "unknown"');
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
