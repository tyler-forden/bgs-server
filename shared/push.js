// Board Game Sandbox — Web Push, server side (Phase 2, Tyler,
// 16 Dec 2026).
//
// Subscriptions are USER-level: a browser's push subscription is
// anonymous (an endpoint plus encryption keys), so the client
// registers it under the username it plays as, and the server keeps
// {endpoint, p256dh, auth, username, createdAt} rows (D1 in
// production, an in-memory mirror in the local server). One username
// can hold several subscriptions (phone, tablet) — all receive the
// ping. Which username gets pinged is decided by the TABLE EVENT
// (the seated player whose turn it becomes), never by the
// subscription.
//
// Sends happen for exactly five events, decided by the pure
// helpers below: (a) a GM ruling lands and play passes to a player,
// (b) on an open (non-GM) table a player ends their turn and play
// sits with someone else, (c) a game starts — the GM's first
// current_turn marker on a fresh GM table (the auto-start) — which
// pings the player who moves first, (d) a simultaneous phase opens
// on a GM table — every player NEWLY named in the `awaiting` marker
// is pinged once (17 Dec 2026), and (e) a GM ruling REJECTS a
// player's turn — that player is pinged with the reason (17 Dec
// 2026). Nothing else sends — no chat pings, no submission pings.
//
// The protocol is implemented here with WebCrypto only — no
// third-party push service: a VAPID JWT (ES256) for sender
// authentication and RFC 8291 aes128gcm payload encryption (ECDH
// against the subscription's key). The VAPID PRIVATE key lives only
// in the Worker's secret store (env.VAPID_PRIVATE_KEY, a JWK); the
// public key below is public by design and is what clients hand to
// pushManager.subscribe.

// The VAPID public key (uncompressed P-256 point, base64url). The
// matching private key is a Worker secret — never in the repo.
export const VAPID_PUBLIC_KEY =
  'BHO4FXGGkUEUs49aSf9Eaqky7BDGouVhO_fK_BUW2NAp9jc4AHgrRzQ1eD7UR3g2QWsB2vlny_vGOOYjvQmw6OM';

// Who a ruling notifies: play passed (the current_turn marker moved)
// to a seated player who is not the GM.
export function rulingPushTarget({ before, after, gmUsername }) {
  if (!after || after === before) return null;
  if (gmUsername && after === gmUsername) return null;
  return after;
}

// Who an open-table end-turn notifies: play now sits with a player
// other than the one who ended their turn. GM tables never notify
// here — their passes come from rulings (above).
export function endTurnPushTarget({ gmMode, actor, currentTurn }) {
  if (gmMode) return null;
  if (!currentTurn || currentTurn === actor) return null;
  return currentTurn;
}

// Who a game start notifies: the player the GM's FIRST
// current_turn marker names, on a GM table. "First" is read off
// the ledger, the same bookkeeping the GM's auto-start rule
// itself uses (a fresh table has no current_turn marker and
// nothing in its ledger beyond setup and seat claims): the caller
// passes
// the marker's value before this action (turnBefore) and the
// ledger as it stands BEFORE the action lands (entries). The start
// has happened already if any earlier ledger action set the turn
// marker to a player — so a mid-game clear-and-reset, a re-marked
// finished table, and a repeated start never re-fire. (An undone
// start is out of the ledger entirely, so starting again after an
// undo pings again — the ledger is the record.) The marker_set
// that opens a simultaneous phase sets `awaiting`, not
// current_turn, so a phase game's first current_turn typically
// lands inside a ruling plan and is covered by the ruling rule
// above, with the ruling wording.
export function gameStartPushTarget({ gmMode, gmUsername, type, payload, turnBefore, entries }) {
  if (!gmMode) return null;
  if (type !== 'marker_set' || !payload || payload.key !== 'current_turn') return null;
  const first = payload.value ?? null;
  if (!first || (gmUsername && first === gmUsername)) return null;
  if (turnBefore != null) return null;
  for (const entry of entries || []) {
    for (const a of entry.actions || []) {
      if (a.type === 'marker_set' && a.payload && a.payload.key === 'current_turn' && a.payload.value != null) {
        return null; // a start already happened in this ledger
      }
    }
  }
  return first;
}

// The names in an `awaiting` marker value, cleaned the way the
// engine reads them (declaredAwaiting): a non-array is no phase,
// duplicates collapse, order is the declaration's.
function awaitingNames(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const name of value) {
    if (typeof name === 'string' && name && !out.includes(name)) out.push(name);
  }
  return out;
}

// Who a phase opening notifies, given the awaiting set before and
// after a change: the players in the AFTER set who were not in the
// BEFORE set (the GM never counts). Membership is the whole rule —
// a player who stays in the set across a re-declaration is a
// carry-over and is NOT pinged again, while a player who left the
// set and comes back in a later declaration is newly awaiting and
// IS pinged. Pure set difference over the marker's two values —
// no stored "already pinged" flag anywhere.
export function newlyAwaitingPlayers({ gmUsername, before, after }) {
  const was = new Set(awaitingNames(before));
  const out = [];
  for (const name of awaitingNames(after)) {
    if (gmUsername && name === gmUsername) continue;
    if (was.has(name) || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

// Who a single action notifies for opening a phase: on a GM table,
// a marker_set of `awaiting` pings every player the declaration
// newly names (awaitingBefore is the marker's value as it stands
// BEFORE the action lands). This is how a game that STARTS in a
// phase pings everyone in it (the declaration is the start), and
// how the /events route sees a standalone declaration; a phase
// declared inside a ruling plan's bookkeeping is diffed by the
// gm-rule route with newlyAwaitingPlayers over the plan's
// before/after markers — the same rule at plan granularity.
// Clearing the phase (value null) names nobody and pings nobody.
export function phasePushTargets({ gmMode, gmUsername, type, payload, awaitingBefore }) {
  if (!gmMode) return [];
  if (type !== 'marker_set' || !payload || payload.key !== 'awaiting') return [];
  return newlyAwaitingPlayers({ gmUsername, before: awaitingBefore, after: payload.value });
}

// The notification payload for a turn pass. The headline is
// Tyler's format (17 Dec 2026): "<Game> - Your turn" for every
// kind — ruling, game start, phase opening, open-table end turn —
// with the kind's detail carried in the body. The URL is a path —
// the service worker resolves it against its own origin on tap.
export function turnPassPayload({ kind, setupName, tableId, username, actor }) {
  const game = setupName || 'your game';
  const body =
    kind === 'ruling'
      ? 'The GM ruled — play passes to you'
      : kind === 'start'
        ? 'New game — you move first'
        : kind === 'phase'
          ? "A new phase has opened — you're being waited on"
          : `${actor || 'Another player'} ended their turn`;
  return {
    title: `${game} - Your turn`,
    body,
    url: `/?table=${encodeURIComponent(tableId)}&user=${encodeURIComponent(username)}`,
  };
}

// The notification payload for a REJECTED turn (17 Dec 2026):
// headline "<Game> - Rejected Turn", and the body is the GM's
// reason — the player needs to know what to fix. Reasons are
// GM-written prose with no engine length limit, so the body is
// capped at 200 characters (cut on a word-ish boundary with an
// ellipsis) to stay a sensible notification size; the full reason
// still sits on the rejected turn in the app, one tap away.
export function rejectionPayload({ setupName, tableId, username, reason }) {
  const game = setupName || 'your game';
  let body = typeof reason === 'string' ? reason.trim() : '';
  if (body.length > 200) {
    body = body.slice(0, 197).trimEnd() + '…';
  }
  if (!body) body = 'The GM rejected your turn — open the table to see why';
  return {
    title: `${game} - Rejected Turn`,
    body,
    url: `/?table=${encodeURIComponent(tableId)}&user=${encodeURIComponent(username)}`,
  };
}

// --- base64url helpers -----------------------------------------------------

function b64urlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replaceAll('-', '+').replaceAll('_', '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

// --- VAPID JWT (ES256) ------------------------------------------------------

async function vapidJwt(env, audience) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_KEY);
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const header = bytesToB64url(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = bytesToB64url(
    new TextEncoder().encode(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: 'mailto:tyler.forden@gmail.com',
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${bytesToB64url(new Uint8Array(sig))}`;
}

// --- RFC 8291 payload encryption (aes128gcm) --------------------------------

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

function concatBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

// Encrypt `plaintext` for one subscription; returns the body bytes in
// the aes128gcm content-coding: salt | record size | key id length |
// ephemeral public key | AES-GCM ciphertext (payload + 0x02 record
// delimiter, tag appended by WebCrypto).
export async function encryptPayload(subscription, plaintext) {
  const receiverPublic = b64urlToBytes(subscription.keys.p256dh);
  const authSecret = b64urlToBytes(subscription.keys.auth);
  const receiverKey = await crypto.subtle.importKey(
    'raw', receiverPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [],
  );
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, ephemeral.privateKey, 256),
  );
  const ephemeralPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  // IKM: HKDF with the auth secret as salt over the ECDH secret, the
  // "WebPush: info" context binding both public keys.
  const keyInfo = concatBytes(
    new TextEncoder().encode('WebPush: info\0'),
    receiverPublic,
    ephemeralPublic,
  );
  const prkKey = await hmac(authSecret, shared);
  const ikm = await hmac(prkKey, concatBytes(keyInfo, new Uint8Array([1])));
  // Content key + nonce: HKDF with the message salt.
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concatBytes(new TextEncoder().encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concatBytes(new TextEncoder().encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const record = concatBytes(new TextEncoder().encode(plaintext), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, record),
  );

  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  header.set(ephemeralPublic, 21);
  return concatBytes(header, ciphertext);
}

// Send one push. Returns the fetch Response (or null when VAPID is
// not configured / the send threw) so the caller can prune dead
// subscriptions on 404/410.
export async function sendPush(env, subscription, payloadObject) {
  if (!env || !env.VAPID_PRIVATE_KEY) return null;
  const publicKey = env.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY;
  const endpoint = subscription.endpoint;
  let jwt;
  try {
    jwt = await vapidJwt(env, new URL(endpoint).origin);
  } catch {
    return null;
  }
  const body = await encryptPayload(
    { keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
    JSON.stringify(payloadObject),
  );
  try {
    return await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${jwt}, k=${publicKey}`,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: '86400',
      },
      body,
    });
  } catch {
    return null;
  }
}

// Deliver a payload to EVERY subscription registered under a
// username; dead subscriptions (404/410 from the push service) are
// pruned through the store. `store` is { listFor(username),
// remove(endpoint) } — D1 in the Worker, a Map mirror locally.
// Without a VAPID private key configured this is a silent no-op, so
// local and test runs never send by accident.
export async function deliverPush({ store, env, username, payload }) {
  if (!env || !env.VAPID_PRIVATE_KEY || !store || !username) {
    return { sent: 0, pruned: 0, skipped: true };
  }
  let sent = 0;
  let pruned = 0;
  const subs = await store.listFor(username);
  for (const sub of subs) {
    const res = await sendPush(env, sub, payload);
    if (res && (res.status === 404 || res.status === 410)) {
      await store.remove(sub.endpoint);
      pruned++;
    } else if (res && res.status >= 200 && res.status < 300) {
      sent++;
    }
  }
  return { sent, pruned, skipped: false };
}

// The D1-backed store (Worker / Durable Object side).
export function pushStoreForDb(db) {
  return {
    async listFor(username) {
      const { results } = await db
        .prepare('SELECT endpoint, p256dh, auth, username FROM push_subscriptions WHERE username = ?')
        .bind(username)
        .all();
      return results || [];
    },
    async remove(endpoint) {
      await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
    },
  };
}
