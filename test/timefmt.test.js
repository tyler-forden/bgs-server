// Unit checks for the ledger entry timestamp label (web/timefmt.js) —
// pure function, no server needed. Run: node test/timefmt.test.js
//
// Tyler's rule: under 18 hours old an entry shows just its local time
// of day ("9:24 am"); at 18 hours or older it shows whole days elapsed
// ("1 day ago", "2 days ago"), never less than 1 in that branch.
// Expected time strings are built from local Date anchors so they hold
// in whatever timezone the suite runs in.
import { entryTimestamp, formatEntryTime, entryTimeLabel, RECENT_WINDOW_MS } from '../web/timefmt.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

const H = 60 * 60 * 1000;
const M = 60 * 1000;
// Local noon on Wed 16 Dec 2026 — the fixed "now" for the age cases.
const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime();

// --- the recent branch: just the time of day ---
assert(formatEntryTime(NOW - 1 * H, NOW) === '11:00 am',
  'an hour old shows its time of day');
assert(formatEntryTime(NOW - 5 * M, NOW) === '11:55 am',
  'minutes are zero-padded');
assert(formatEntryTime(NOW - 17 * H - 59 * M, NOW) === '6:01 pm',
  'just under 18 hours old still shows the time of day');
assert(formatEntryTime(new Date(2026, 11, 16, 0, 5).getTime(), NOW) === '12:05 am',
  'just after midnight reads 12:05 am, not 0:05');
assert(formatEntryTime(new Date(2026, 11, 15, 12, 5).getTime(), new Date(2026, 11, 16, 6, 0).getTime()) === '12:05 pm',
  'just after noon reads 12:05 pm, not 12:05 am');
assert(formatEntryTime(new Date(2026, 11, 15, 13, 5).getTime(), new Date(2026, 11, 16, 6, 0).getTime()) === '1:05 pm',
  'afternoon hours fold to 12-hour form');
assert(formatEntryTime(NOW + 1 * H, NOW) === '1:00 pm',
  'a future timestamp (clock skew) still shows its time of day');

// --- the boundary: exactly 18 hours flips to days ---
assert(RECENT_WINDOW_MS === 18 * H, 'the recent window is 18 hours');
assert(formatEntryTime(NOW - 18 * H, NOW) === '1 day ago',
  'exactly 18 hours old reads "1 day ago"');

// --- the days branch: whole days, minimum 1 ---
assert(formatEntryTime(NOW - 24 * H, NOW) === '1 day ago',
  'a full day old reads "1 day ago"');
assert(formatEntryTime(NOW - 36 * H, NOW) === '1 day ago',
  '36 hours old still reads "1 day ago" (whole days only)');
assert(formatEntryTime(NOW - 47 * H - 59 * M, NOW) === '1 day ago',
  'just under two days reads "1 day ago"');
assert(formatEntryTime(NOW - 48 * H, NOW) === '2 days ago',
  'two full days reads "2 days ago"');
assert(formatEntryTime(NOW - 60 * H, NOW) === '2 days ago',
  '60 hours old reads "2 days ago"');
assert(formatEntryTime(NOW - 10 * 24 * H, NOW) === '10 days ago',
  'ten days reads "10 days ago" (plural)');

// --- unusable timestamps label as nothing ---
assert(formatEntryTime(null, NOW) === '' && formatEntryTime(undefined, NOW) === '' &&
  formatEntryTime(0, NOW) === '' && formatEntryTime(NaN, NOW) === '',
  'missing or invalid timestamps produce no label');

// --- which timestamp an entry is labelled by ---
assert(entryTimestamp({ closedAt: 5000, openedAt: 4000 }) === 5000,
  'a closed entry is labelled by when it closed');
assert(entryTimestamp({ closedAt: null, openedAt: 4000 }) === 4000,
  'the still-open entry is labelled by when it opened');
assert(entryTimestamp({}) === null && entryTimestamp(null) === null,
  'an entry with neither timestamp has none');
assert(entryTimeLabel({ seq: 0, actor: 'Tyler', actions: [] }, NOW) === '',
  'a fixture-shaped entry without timestamps renders no label');
assert(entryTimeLabel({ closedAt: NOW - 2 * H, openedAt: NOW - 3 * H }, NOW) === '10:00 am',
  'an entry two hours closed labels by its closing time');

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
