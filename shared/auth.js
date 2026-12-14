// Board Game Sandbox — API token helpers (shared by both servers).
//
// A token is a per-username bearer credential issued by POST /api/tokens.
// Only its SHA-256 hash is ever stored (D1 `api_tokens` on the Worker,
// an in-memory map on the local server); the plaintext token is returned
// exactly once, at issuance, and is never logged or persisted anywhere.
//
// Presenting a token authenticates the request AS that username: the
// servers pin `actor` (writes) and `?as=` (reads) to the token's username
// and reject a request whose body/query names someone else. Requests with
// no token keep the original username-trusting behaviour, so the web UI
// and existing tests are unchanged.

export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return 'bgs_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function bearerToken(requestHeaders) {
  // Works for a Node `req.headers` object and a Fetch `Headers` instance.
  let value = null;
  if (typeof requestHeaders.get === 'function') value = requestHeaders.get('authorization');
  else value = requestHeaders.authorization || requestHeaders.Authorization || null;
  if (!value || typeof value !== 'string') return null;
  const m = /^Bearer\s+(.+)$/i.exec(value.trim());
  return m ? m[1].trim() : null;
}

// Given the authenticated username (or null), decide the effective actor/as
// for a request. Returns { ok, username } or { ok:false, error }.
export function pinActor(authUser, named) {
  if (!authUser) return { ok: true, username: named || null };
  if (named && named !== authUser) {
    return { ok: false, error: `token is for "${authUser}" — it cannot act as "${named}"` };
  }
  return { ok: true, username: authUser };
}
