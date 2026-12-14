// Unit checks for the shared-link username resolver (web/url-params.js) —
// pure function, no server needed. Run: node test/url-params.test.js
import { usernameFromSearch } from '../web/url-params.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}

assert(usernameFromSearch('?table=t-1&user=janelle') === 'janelle',
  'the username comes from ?user= alongside a table id');
assert(usernameFromSearch('?user=janelle') === 'janelle', '?user= alone resolves');
assert(usernameFromSearch('?table=t-1&as=janelle') === 'janelle',
  '?as= is accepted as an alias (the API reads name the reader that way)');
assert(usernameFromSearch('?user=tyler&as=janelle') === 'tyler',
  '?user= wins over the ?as= alias when both are present');
assert(usernameFromSearch('?user=%20janelle%20') === 'janelle',
  'the name is trimmed, like a committed field entry');
assert(usernameFromSearch('?user=janelle%20serrano') === 'janelle serrano',
  'the name is URL-decoded, inner spaces kept');
assert(usernameFromSearch('?table=t-1') === null, 'no username parameter resolves to null');
assert(usernameFromSearch('') === null, 'an empty search string resolves to null');
assert(usernameFromSearch('?user=') === null, 'an empty ?user= resolves to null');
assert(usernameFromSearch('?user=%20%20') === null, 'a whitespace-only ?user= resolves to null');
assert(usernameFromSearch(null) === null && usernameFromSearch(undefined) === null,
  'missing input resolves to null rather than throwing');

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
