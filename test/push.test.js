// Board Game Sandbox — push notifications (Phase 2, Tyler, 16 Dec
// 2026): USER-level subscriptions, the send triggers and nothing
// else (ruling pass, open-table end turn, game start — 17 Dec —,
// phase openings pinging each newly-awaiting player, and rejection
// pings — both 17 Dec), dead-subscription pruning, the RFC 8291
// encryption round-trip, and the menu toggle's state rule.
// Headline wording is Tyler's format (17 Dec 2026): "<Game> -
// Your turn" for every turn ping, "<Game> - Rejected Turn" for a
// rejection.
//
// The live part runs the real local server with a throwaway VAPID
// keypair in its environment, and registers subscriptions whose
// endpoints point at a local capture server — so "a push was sent
// to Janelle" is observed as an encrypted POST landing on her
// endpoint, and nobody else's.
//
// Run:  node test/push.test.js

import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootServer, apiRaw } from './clientharness.js';
import {
  rulingPushTarget,
  endTurnPushTarget,
  gameStartPushTarget,
  phasePushTargets,
  newlyAwaitingPlayers,
  turnPassPayload,
  rejectionPayload,
  encryptPayload,
} from '../shared/push.js';
import { notifyUiState } from '../web/menu.js';

let failures = 0;
function assert(cond, msg) {
  if (cond) console.log(`  ok — ${msg}`);
  else { failures++; console.log(`  FAIL — ${msg}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64url = (bytes) =>
  Buffer.from(bytes).toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const fromB64url = (s) =>
  new Uint8Array(Buffer.from(s.replaceAll('-', '+').replaceAll('_', '/'), 'base64'));

// --- The trigger decision rules ---------------------------------------------
assert(rulingPushTarget({ before: 'Tyler', after: 'Janelle', gmUsername: 'Muse' }) === 'Janelle',
  'a ruling that passes play notifies the player it passes to');
assert(rulingPushTarget({ before: 'Tyler', after: 'Tyler', gmUsername: 'Muse' }) === null,
  'a ruling that keeps play where it was notifies nobody');
assert(rulingPushTarget({ before: 'Tyler', after: 'Muse', gmUsername: 'Muse' }) === null,
  'play passing to the GM notifies nobody');
assert(rulingPushTarget({ before: 'Tyler', after: null, gmUsername: 'Muse' }) === null,
  'play passing nowhere notifies nobody');
assert(endTurnPushTarget({ gmMode: false, actor: 'Tyler', currentTurn: 'Janelle' }) === 'Janelle',
  'an open-table end turn notifies the player play sits with');
assert(endTurnPushTarget({ gmMode: false, actor: 'Tyler', currentTurn: 'Tyler' }) === null,
  'ending your turn while play sits with you notifies nobody');
assert(endTurnPushTarget({ gmMode: true, actor: 'Tyler', currentTurn: 'Janelle' }) === null,
  'a GM-table end turn (a submission) never notifies');
{
  const p = turnPassPayload({ kind: 'ruling', setupName: 'Splendor', tableId: 't-abc', username: 'Janelle' });
  assert(p.title === 'Splendor - Your turn' && p.url === '/?table=t-abc&user=Janelle',
    'the ruling headline is "<Game> - Your turn" and the payload links the table as that user');
  const t = turnPassPayload({ kind: 'turn', setupName: 'Splendor', tableId: 't-abc', username: 'Janelle', actor: 'Tyler' });
  assert(t.title === 'Splendor - Your turn' && t.body === 'Tyler ended their turn',
    'the open-table end-turn headline is the same "<Game> - Your turn"');
}
// Game start (17 Dec 2026): the GM's first current_turn marker on
// a fresh GM table pings the player who moves first — once. The
// "first" is read off the ledger the caller passes (as it stands
// BEFORE the action lands).
{
  const fresh = [
    { actions: [{ type: 'component_added', payload: {} }] },
    { actions: [{ type: 'seat_claimed', payload: { seat: 'X', username: 'Tyler' } }] },
  ];
  const start = { gmMode: true, gmUsername: 'Muse', type: 'marker_set', payload: { key: 'current_turn', value: 'Janelle' }, turnBefore: null, entries: fresh };
  assert(gameStartPushTarget(start) === 'Janelle',
    'a game start notifies the player who moves first');
  assert(gameStartPushTarget({ ...start, gmMode: false }) === null,
    'an open table\'s first turn marker is not a game start (no GM)');
  assert(gameStartPushTarget({ ...start, type: 'annotation' }) === null,
    'a non-marker action at a fresh table notifies nobody');
  assert(gameStartPushTarget({ ...start, payload: { key: 'awaiting', value: ['Janelle'] } }) === null,
    'declaring a simultaneous phase is not the game start');
  assert(gameStartPushTarget({ ...start, payload: { key: 'current_turn', value: null } }) === null,
    'clearing the turn marker starts nothing');
  assert(gameStartPushTarget({ ...start, payload: { key: 'current_turn', value: 'Muse' } }) === null,
    'a first turn set to the GM notifies nobody');
  assert(gameStartPushTarget({ ...start, turnBefore: 'Tyler' }) === null,
    'a marker change while play sits with someone is not a start');
  const started = [...fresh, { actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'Tyler' } }] }];
  assert(gameStartPushTarget({ ...start, entries: started }) === null,
    'a ledger that already holds a start never starts twice (mid-game re-set, re-marked finish)');
  const onlyCleared = [...fresh, { actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: null } }] }];
  assert(gameStartPushTarget({ ...start, entries: onlyCleared }) === 'Janelle',
    'a marker only ever cleared still leaves the game unstarted');
  const sp = turnPassPayload({ kind: 'start', setupName: 'Splendor', tableId: 't-abc', username: 'Janelle' });
  assert(sp.title === 'Splendor - Your turn' && sp.body === 'New game — you move first' && sp.url === '/?table=t-abc&user=Janelle',
    'the start payload uses the Your turn headline, keeps "you move first" in the body, and links the table as that user');
}
// Phase openings + rejections (17 Dec 2026): a phase declaration
// pings each player it NEWLY awaits — carry-overs never re-ping,
// a player who left and returns in a new phase does — and a
// rejected turn pings its owner with the GM's reason.
{
  const decl = { gmMode: true, gmUsername: 'Muse', type: 'marker_set', payload: { key: 'awaiting', value: ['Tyler', 'Matt'] }, awaitingBefore: null };
  assert(JSON.stringify(phasePushTargets(decl)) === JSON.stringify(['Tyler', 'Matt']),
    'a phase opening pings every player it names');
  assert(JSON.stringify(phasePushTargets({ ...decl, awaitingBefore: ['Tyler', 'Matt'] })) === JSON.stringify([]),
    're-declaring the same set pings nobody — everyone is a carry-over');
  assert(JSON.stringify(phasePushTargets({ ...decl, payload: { key: 'awaiting', value: ['Matt'] }, awaitingBefore: ['Tyler', 'Matt'] })) === JSON.stringify([]),
    'narrowing the set pings nobody — the survivor is a carry-over, the dropped player is just out');
  assert(JSON.stringify(phasePushTargets({ ...decl, awaitingBefore: ['Matt'] })) === JSON.stringify(['Tyler']),
    'a player added to an open phase is pinged, the carry-over is not');
  assert(JSON.stringify(phasePushTargets({ ...decl, payload: { key: 'awaiting', value: ['Matt'] }, awaitingBefore: null })) === JSON.stringify(['Matt']),
    'a player removed, the phase cleared, then re-declared in a new phase is pinged again');
  assert(JSON.stringify(phasePushTargets({ ...decl, payload: { key: 'awaiting', value: null } })) === JSON.stringify([]),
    'clearing the phase pings nobody');
  assert(JSON.stringify(phasePushTargets({ ...decl, gmMode: false })) === JSON.stringify([]),
    'an open table\'s awaiting marker pings nobody (phases ping on GM tables)');
  assert(JSON.stringify(phasePushTargets({ ...decl, type: 'annotation' })) === JSON.stringify([]),
    'a non-marker action opens no phase');
  assert(JSON.stringify(phasePushTargets({ ...decl, payload: { key: 'current_turn', value: 'Tyler' } })) === JSON.stringify([]),
    'setting the turn marker is not a phase declaration');
  assert(JSON.stringify(phasePushTargets({ ...decl, payload: { key: 'awaiting', value: ['Muse', 'Tyler'] } })) === JSON.stringify(['Tyler']),
    'the GM named in a phase is never pinged for it');
  assert(JSON.stringify(newlyAwaitingPlayers({ gmUsername: 'Muse', before: ['Tyler'], after: ['Tyler', 'Matt'] })) === JSON.stringify(['Matt']),
    'the plan-level diff (ruling bookkeeping) follows the same membership rule');

  const pp = turnPassPayload({ kind: 'phase', setupName: 'Splendor', tableId: 't-abc', username: 'Matt' });
  assert(pp.title === 'Splendor - Your turn' && pp.body === "A new phase has opened — you're being waited on" && pp.url === '/?table=t-abc&user=Matt',
    'the phase headline is "<Game> - Your turn" with the phase detail in the body');

  const rp = rejectionPayload({ setupName: 'Splendor', tableId: 't-abc', username: 'Tyler', reason: 'That square is already filled' });
  assert(rp.title === 'Splendor - Rejected Turn' && rp.body === 'That square is already filled' && rp.url === '/?table=t-abc&user=Tyler',
    'the rejection headline is "<Game> - Rejected Turn" and the body is the GM\'s reason');
  const long = rejectionPayload({ setupName: 'Splendor', tableId: 't-abc', username: 'Tyler', reason: 'x'.repeat(300) });
  assert(long.body.length <= 200 && long.body.endsWith('…'),
    'a long reason is truncated to a sensible notification size');
  const none = rejectionPayload({ setupName: 'Splendor', tableId: 't-abc', username: 'Tyler', reason: '' });
  assert(none.body.length > 0 && none.title === 'Splendor - Rejected Turn',
    'a rejection with no reason still carries a body');
}

// --- The toggle's state rule ---------------------------------------------------
assert(notifyUiState({ username: null, supported: true, ios: false, standalone: false, subscribed: false }) === 'hidden',
  'no saved username — no Notifications entry');
assert(notifyUiState({ username: 'Tyler', supported: false, ios: true, standalone: false, subscribed: false }) === 'explain-install',
  'iOS without the installed app — the entry explains push needs the home-screen app');
assert(notifyUiState({ username: 'Tyler', supported: false, ios: true, standalone: true, subscribed: false }) === 'hidden',
  'iOS standalone but still no push support — hidden rather than a dead toggle');
assert(notifyUiState({ username: 'Tyler', supported: false, ios: false, standalone: false, subscribed: false }) === 'hidden',
  'no push support anywhere else — hidden');
assert(notifyUiState({ username: 'Tyler', supported: true, ios: false, standalone: false, subscribed: false }) === 'off',
  'supported and unsubscribed — the entry reads off');
assert(notifyUiState({ username: 'Tyler', supported: true, ios: false, standalone: false, subscribed: true }) === 'on',
  'supported and subscribed — the entry reads on');

// --- Static pins ------------------------------------------------------------------
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const read = (rel) => readFileSync(path.join(here, '..', rel), 'utf8');
  for (const page of ['index.html', 'join.html', 'games.html', 'gallery.html', 'lab.html', 'create.html', 'name.html', 'token.html']) {
    assert(read(`web/${page}`).includes('id="menu-notify"'), `${page} carries the Notifications menu entry`);
  }
  assert(read('worker/schema.sql').includes('push_subscriptions'),
    'the D1 schema carries the push_subscriptions table');
  const sw = read('web/sw.js');
  assert(sw.includes("addEventListener('push'") && sw.includes("addEventListener('notificationclick'"),
    'the service worker shows pushes and opens the table on tap');
}

// --- The encryption round-trip ------------------------------------------------------
{
  const receiver = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const receiverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', receiver.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const sub = { keys: { p256dh: b64url(receiverPublic), auth: b64url(auth) } };
  const body = await encryptPayload(sub, JSON.stringify({ title: 'T', body: 'B', url: '/?table=t-1&user=Tyler' }));

  // Decrypt from the RFC 8291 recipe, written independently here.
  const salt = body.subarray(0, 16);
  const idLen = body[20];
  const ephemeralPublic = body.subarray(21, 21 + idLen);
  const ciphertext = body.subarray(21 + idLen);
  assert(body.length > 21 + idLen && new DataView(body.buffer, body.byteOffset).getUint32(16) === 4096,
    'the encrypted body carries the aes128gcm header (salt, record size, sender key)');
  const ephKey = await crypto.subtle.importKey('raw', ephemeralPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: ephKey }, receiver.privateKey, 256));
  const hmac = async (key, data) => {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
  };
  const cat = (...ps) => { const o = new Uint8Array(ps.reduce((n, p) => n + p.length, 0)); let f = 0; for (const p of ps) { o.set(p, f); f += p.length; } return o; };
  const prkKey = await hmac(auth, shared);
  const ikm = await hmac(prkKey, cat(new TextEncoder().encode('WebPush: info\0'), receiverPublic, ephemeralPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(new TextEncoder().encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(new TextEncoder().encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, ciphertext));
  assert(plain[plain.length - 1] === 2, 'the record ends with the aes128gcm final-record delimiter');
  const decoded = JSON.parse(new TextDecoder().decode(plain.subarray(0, plain.length - 1)));
  assert(decoded.url === '/?table=t-1&user=Tyler' && decoded.body === 'B',
    'the payload decrypts back to the exact notification JSON');
}

// --- Live: store, identity, triggers, pruning -----------------------------------------
{
  // A throwaway VAPID keypair for the server under test.
  const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', vapid.privateKey);
  const vapidPublic = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', vapid.publicKey)));
  process.env.BGS_VAPID_PRIVATE_KEY = JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d });
  process.env.BGS_VAPID_PUBLIC_KEY = vapidPublic;

  // The capture server stands in for the push services.
  const hits = [];
  const capture = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      hits.push({ path: req.url, auth: req.headers.authorization || '', enc: req.headers['content-encoding'] || '', bytes: Buffer.concat(chunks).length });
      res.writeHead(req.url === '/gone' ? 410 : 201);
      res.end();
    });
  });
  await new Promise((r) => capture.listen(0, '127.0.0.1', r));
  const capBase = `http://127.0.0.1:${capture.address().port}`;
  const hitsOn = (p) => hits.filter((h) => h.path === p).length;
  const waitHits = async (p, n) => {
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      if (hitsOn(p) >= n) return true;
      await sleep(100);
    }
    return hitsOn(p) >= n;
  };

  const { base, child } = await bootServer();
  try {
    const key = await apiRaw(base, 'GET', '/api/push/vapid-public-key');
    assert(key.publicKey === vapidPublic, 'the server serves the VAPID public key for subscribe');

    const newSubKeys = async () => {
      const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      return {
        p256dh: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))),
        auth: b64url(crypto.getRandomValues(new Uint8Array(16))),
      };
    };
    const subscribe = async (username, pathName) => {
      const keys = await newSubKeys();
      const endpoint = capBase + pathName;
      await apiRaw(base, 'POST', '/api/push/subscribe', { username, subscription: { endpoint, keys } });
      return endpoint;
    };
    // USER-level: no table exists yet, and none is named — the
    // registration is just the username.
    const janelleEp = await subscribe('Janelle', '/janelle');
    await subscribe('Tyler', '/tyler');
    const bad = await fetch(base + '/api/push/subscribe', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'Tyler', subscription: { endpoint: capBase + '/x' } }),
    });
    assert(bad.status === 400, 'a subscription without keys is refused');

    // -- A GM ruling passes play → only the recipient is pinged.
    const created = await apiRaw(base, 'POST', '/api/tables', {
      setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'push test',
    });
    const tid = created.tableId;
    const ev = (actor, type, payload) => apiRaw(base, 'POST', `/api/tables/${tid}/events`, { actor, type, payload });
    await ev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
    await ev('Janelle', 'seat_claimed', { seat: 'O', username: 'Janelle' });
    await ev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
    assert(await waitHits('/tyler', 1),
      'the game start (the GM\'s first turn marker) pings the player who moves first');
    await apiRaw(base, 'POST', `/api/tables/${tid}/end-turn`, { actor: 'Muse' });
    const sub1 = await apiRaw(base, 'POST', `/api/tables/${tid}/submit-turn`, {
      actor: 'Tyler',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } }],
      idempotencyKey: 'push-sub-1',
    });
    await sleep(400);
    assert(hitsOn('/janelle') === 0 && hitsOn('/tyler') === 1,
      'a submission on its own pings nobody new (the 1 is the game-start ping)');
    await apiRaw(base, 'POST', `/api/tables/${tid}/chat`, { actor: 'Tyler', text: 'your move soon' });
    await sleep(400);
    assert(hitsOn('/janelle') === 0 && hitsOn('/tyler') === 1, 'chat pings nobody');
    const ctx = await apiRaw(base, 'GET', `/api/tables/${tid}/gm-context?as=Muse`);
    await apiRaw(base, 'POST', `/api/tables/${tid}/gm-rule`, {
      actor: 'Muse', pendingId: sub1.pendingId, baseEventCount: ctx.baseEventCount,
      verdict: 'approve',
      actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'Janelle' } }],
      say: 'GM: fine.', idempotencyKey: 'push-rule-1',
    });
    assert(await waitHits('/janelle', 1), 'the ruling passing play to Janelle pings Janelle');
    await sleep(300);
    assert(hitsOn('/tyler') === 1, '…and nobody else (his 1 is still just the game-start ping — no double-ping)');
    const janelleHit = hits.find((h) => h.path === '/janelle');
    assert(janelleHit.auth.startsWith('vapid t=') && janelleHit.enc === 'aes128gcm' && janelleHit.bytes > 100,
      'the ping is a real Web Push request (VAPID auth, aes128gcm body)');

    // -- A second game start: Janelle moves first this time, and a
    // mid-game clear-and-reset is NOT a new start.
    const started = await apiRaw(base, 'POST', '/api/tables', {
      setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'push test — start',
    });
    const sid = started.tableId;
    const sev = (actor, type, payload) => apiRaw(base, 'POST', `/api/tables/${sid}/events`, { actor, type, payload });
    await sev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
    await sev('Janelle', 'seat_claimed', { seat: 'O', username: 'Janelle' });
    await sev('Muse', 'marker_set', { key: 'current_turn', value: 'Janelle' });
    assert(await waitHits('/janelle', 2), 'a game start pings the player who moves first');
    await sleep(300);
    assert(hitsOn('/tyler') === 1, '…and not the other player');
    await sev('Muse', 'marker_set', { key: 'current_turn', value: null });
    await sev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
    await sev('Muse', 'marker_set', { key: 'winner', value: null });
    await sleep(500);
    assert(hitsOn('/janelle') === 2 && hitsOn('/tyler') === 1,
      'clearing and re-setting the turn mid-game pings nobody — a game starts once');

    // -- An open-table end turn → the next player only.
    const open = await apiRaw(base, 'POST', '/api/tables', { setupId: 'tic-tac-toe' });
    const oid = open.tableId;
    const oev = (actor, type, payload) => apiRaw(base, 'POST', `/api/tables/${oid}/events`, { actor, type, payload });
    await oev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
    await oev('Janelle', 'seat_claimed', { seat: 'O', username: 'Janelle' });
    await oev('Tyler', 'marker_set', { key: 'current_turn', value: 'Janelle' });
    await oev('Tyler', 'piece_spawned', { fromSupply: 'x-supply', to: { component: 'board', cell: 0 } });
    await apiRaw(base, 'POST', `/api/tables/${oid}/end-turn`, { actor: 'Tyler' });
    assert(await waitHits('/janelle', 3), 'an open-table end turn pings the player play passed to');
    await oev('Janelle', 'piece_spawned', { fromSupply: 'o-supply', to: { component: 'board', cell: 1 } });
    await apiRaw(base, 'POST', `/api/tables/${oid}/end-turn`, { actor: 'Janelle' });
    await sleep(400);
    assert(hitsOn('/tyler') === 1, 'ending a turn while play still sits with you pings nobody (his 1 is the game-start ping)');

    // -- Identity: unsubscribing is scoped to the username.
    const wrongDelete = await fetch(base + '/api/push/subscribe', {
      method: 'DELETE', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'Tyler', endpoint: janelleEp }),
    });
    assert(wrongDelete.ok, 'a delete call is accepted…');
    await oev('Tyler', 'marker_set', { key: 'current_turn', value: 'Janelle' });
    await oev('Tyler', 'piece_spawned', { fromSupply: 'x-supply', to: { component: 'board', cell: 2 } });
    await apiRaw(base, 'POST', `/api/tables/${oid}/end-turn`, { actor: 'Tyler' });
    assert(await waitHits('/janelle', 4), '…but it cannot remove another user\'s subscription');
    await apiRaw(base, 'DELETE', '/api/push/subscribe', { username: 'Janelle', endpoint: janelleEp });
    await oev('Tyler', 'piece_spawned', { fromSupply: 'x-supply', to: { component: 'board', cell: 3 } });
    await apiRaw(base, 'POST', `/api/tables/${oid}/end-turn`, { actor: 'Tyler' });
    await sleep(500);
    assert(hitsOn('/janelle') === 4, 'after the user\'s own unsubscribe, no more pings reach that device');

    // -- Pruning: a dead endpoint is dropped after a 410.
    await subscribe('Tyler', '/gone');
    const passToTyler = async (cell, keySuffix) => {
      const ctxNow = await apiRaw(base, 'GET', `/api/tables/${tid}/gm-context?as=Muse`);
      const pending = ctxNow.pendingTurn;
      await apiRaw(base, 'POST', `/api/tables/${tid}/gm-rule`, {
        actor: 'Muse', pendingId: pending.id, baseEventCount: ctxNow.baseEventCount,
        verdict: 'approve',
        actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'Tyler' } }],
        say: 'GM: fine.', idempotencyKey: `push-rule-${keySuffix}`,
      });
    };
    // Janelle plays (she is to move on the GM table), then the ruling
    // passes to Tyler — whose /gone endpoint answers 410.
    const sub2 = await apiRaw(base, 'POST', `/api/tables/${tid}/submit-turn`, {
      actor: 'Janelle',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 0 } } }],
      idempotencyKey: 'push-sub-2',
    });
    assert(!!sub2.pendingId, 'fixture: Janelle\'s turn is waiting on the GM table');
    await passToTyler(0, 'gone-1');
    assert(await waitHits('/gone', 1), 'a pass to Tyler attempts his registered endpoint');
    // Cycle play back to Janelle and to Tyler again: the pruned
    // endpoint must not be tried a second time.
    const sub3 = await apiRaw(base, 'POST', `/api/tables/${tid}/submit-turn`, {
      actor: 'Tyler',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 8 } } }],
      idempotencyKey: 'push-sub-3',
    });
    const ctx3 = await apiRaw(base, 'GET', `/api/tables/${tid}/gm-context?as=Muse`);
    await apiRaw(base, 'POST', `/api/tables/${tid}/gm-rule`, {
      actor: 'Muse', pendingId: sub3.pendingId, baseEventCount: ctx3.baseEventCount,
      verdict: 'approve',
      actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'Janelle' } }],
      say: 'GM: fine.', idempotencyKey: 'push-rule-back',
    });
    const sub4 = await apiRaw(base, 'POST', `/api/tables/${tid}/submit-turn`, {
      actor: 'Janelle',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 2 } } }],
      idempotencyKey: 'push-sub-4',
    });
    assert(!!sub4.pendingId, 'fixture: the cycle back is set up');
    await passToTyler(2, 'gone-2');
    await sleep(600);
    assert(hitsOn('/gone') === 1, 'the 410 endpoint was pruned — never tried again');

    // -- Phase openings (17 Dec): each newly-awaiting player is
    // pinged once; carry-overs never re-ping; a player who left
    // and returns in a new phase is pinged again. (Counts so far:
    // /tyler 3 — his start ping plus the pruning section's two
    // ruling pings, which went to every Tyler subscription;
    // /janelle is unsubscribed by now and takes no further part.)
    await subscribe('Matt', '/matt');
    const phased = await apiRaw(base, 'POST', '/api/tables', {
      setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'push test — phases',
    });
    const pid = phased.tableId;
    const pev = (actor, type, payload) => apiRaw(base, 'POST', `/api/tables/${pid}/events`, { actor, type, payload });
    await pev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
    await pev('Matt', 'seat_claimed', { seat: 'O', username: 'Matt' });
    // The game STARTS in a phase: the declaration is the start,
    // and it pings everyone it names.
    await pev('Muse', 'marker_set', { key: 'awaiting', value: ['Tyler', 'Matt'] });
    assert(await waitHits('/matt', 1) && await waitHits('/tyler', 4),
      'a game starting in a phase pings every phase player');
    await pev('Muse', 'marker_set', { key: 'awaiting', value: ['Tyler', 'Matt'] });
    await sleep(400);
    assert(hitsOn('/matt') === 1 && hitsOn('/tyler') === 4,
      're-declaring the same phase pings nobody again (all carry-overs)');
    const psub = await apiRaw(base, 'POST', `/api/tables/${pid}/submit-turn`, {
      actor: 'Tyler',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 4 } } }],
      idempotencyKey: 'push-phase-sub-1',
    });
    assert(!!psub.pendingId, 'fixture: Tyler\'s phase turn is in');
    await pev('Muse', 'marker_set', { key: 'awaiting', value: ['Matt'] });
    await sleep(400);
    assert(hitsOn('/matt') === 1 && hitsOn('/tyler') === 4,
      'narrowing the phase to its carry-over pings nobody (and the submission pinged nobody)');
    await pev('Muse', 'marker_set', { key: 'awaiting', value: ['Matt', 'Tyler'] });
    assert(await waitHits('/tyler', 5), 'a player declared again after dropping out is pinged again');
    await sleep(300);
    assert(hitsOn('/matt') === 1, '…while the carry-over alongside still is not');
    await pev('Muse', 'marker_set', { key: 'awaiting', value: null });
    await pev('Muse', 'marker_set', { key: 'awaiting', value: ['Matt'] });
    assert(await waitHits('/matt', 2), 'after a clear, a genuinely new phase pings its players afresh');

    // -- Rejections (17 Dec): the submitter is pinged with the
    // reason, exactly once; an approval pings only the player
    // play passes to and never produces a rejection ping.
    const ruled = await apiRaw(base, 'POST', '/api/tables', {
      setupId: 'tic-tac-toe', gm: true, gmUsername: 'Muse', brief: 'push test — rejection',
    });
    const rid = ruled.tableId;
    const rev = (actor, type, payload) => apiRaw(base, 'POST', `/api/tables/${rid}/events`, { actor, type, payload });
    await rev('Tyler', 'seat_claimed', { seat: 'X', username: 'Tyler' });
    await rev('Matt', 'seat_claimed', { seat: 'O', username: 'Matt' });
    await rev('Muse', 'marker_set', { key: 'current_turn', value: 'Tyler' });
    assert(await waitHits('/tyler', 6), 'fixture: the rejection table starts with Tyler (his start ping)');
    const rsub1 = await apiRaw(base, 'POST', `/api/tables/${rid}/submit-turn`, {
      actor: 'Tyler',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 5 } } }],
      idempotencyKey: 'push-rej-sub-1',
    });
    const rctx1 = await apiRaw(base, 'GET', `/api/tables/${rid}/gm-context?as=Muse`);
    const rejectPlan = {
      actor: 'Muse', pendingId: rsub1.pendingId, baseEventCount: rctx1.baseEventCount,
      verdict: 'reject', reason: 'That square is already spoken for',
      idempotencyKey: 'push-reject-1',
    };
    await apiRaw(base, 'POST', `/api/tables/${rid}/gm-rule`, rejectPlan);
    assert(await waitHits('/tyler', 7), 'a rejected turn pings the player who submitted it');
    await sleep(300);
    assert(hitsOn('/matt') === 2, '…and nobody else (his 2 are the phase pings)');
    await apiRaw(base, 'POST', `/api/tables/${rid}/gm-rule`, rejectPlan);
    await sleep(400);
    assert(hitsOn('/tyler') === 7, 'the same ruling retried (idempotency key) does not re-ping the rejection');
    const rsub2 = await apiRaw(base, 'POST', `/api/tables/${rid}/submit-turn`, {
      actor: 'Tyler',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'x-supply', to: { component: 'board', cell: 6 } } }],
      idempotencyKey: 'push-rej-sub-2',
    });
    const rctx2 = await apiRaw(base, 'GET', `/api/tables/${rid}/gm-context?as=Muse`);
    await apiRaw(base, 'POST', `/api/tables/${rid}/gm-rule`, {
      actor: 'Muse', pendingId: rsub2.pendingId, baseEventCount: rctx2.baseEventCount,
      verdict: 'approve',
      actions: [{ type: 'marker_set', payload: { key: 'current_turn', value: 'Matt' } }],
      say: 'GM: fine.', idempotencyKey: 'push-rej-rule-2',
    });
    assert(await waitHits('/matt', 3), 'the resubmission approved — play passes to Matt and pings him');
    await sleep(300);
    assert(hitsOn('/tyler') === 7, 'an approval produces no rejection ping for the submitter');
    const rsub3 = await apiRaw(base, 'POST', `/api/tables/${rid}/submit-turn`, {
      actor: 'Matt',
      actions: [{ type: 'piece_spawned', payload: { fromSupply: 'o-supply', to: { component: 'board', cell: 7 } } }],
      idempotencyKey: 'push-rej-sub-3',
    });
    await apiRaw(base, 'POST', `/api/tables/${rid}/reject-turn`, {
      actor: 'Muse', pendingId: rsub3.pendingId, text: 'Not on that square', idempotencyKey: 'push-reject-2',
    });
    assert(await waitHits('/matt', 4), 'the standalone reject-turn route pings the submitter too');
  } finally {
    child.kill();
    capture.close();
  }
}

console.log(failures === 0 ? '\nPASS' : `\nFAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
