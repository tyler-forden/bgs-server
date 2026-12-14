# Deploying Board Game Sandbox to Cloudflare

## Deployed ✅

- **Live:** https://board-game-sandbox.tylerforden.workers.dev
- **D1 database:** `bgs` — `0b68c5ef-abd3-49a1-b768-f5c98ac4b49f` (schema applied)
- **Deployed:** 14 Dec 2026, via the Cloudflare REST API through Muse's
  Cloudflare connector (`custom.cloudflare`): D1 created and schema applied
  through the API, the Worker uploaded as a single bundled module
  (`worker/deploy-entry.js` inlines `web/` in place of Static Assets), and
  the workers.dev route enabled. The Wrangler steps below remain the manual
  alternative and produce the same deployment.
- One adaptation from the Wrangler path: the account had no workers.dev
  subdomain yet, so one was created via the API — `tylerforden` — as the
  equivalent of opening the Workers dashboard once.
- Note: the deployment was verified from the API side (script, bindings,
  Durable Object migration and subdomain all confirmed in place), but page
  fetches from Muse's sandbox couldn't reach workers.dev to do the final
  in-browser check — open the URL above to see it live.
- **Redeployed 14 Dec 2026** (script-only update, same API route): optional
  GM-run tables — seat claims as admin entries, seating + turn-marker
  gates, pending turns with GM approve/reject, pass-play, and the game
  brief. No new migration (the update names the existing `v1` tag as
  `old_tag` in the upload metadata — re-sending it as `new_tag` is refused
  with error 10079). Durable Object storage gained `config` / `pending`
  keys with backward-compatible defaults, so the existing live table
  restored as an open table untouched. The e2e suite passed against both
  the Node server and `wrangler dev` before the upload (109 assertions);
  bindings and the workers.dev subdomain were read back after it.
- **Redeployed 14 Dec 2026** (script-only update, same API route): the
  Muse GM connector's server half is now live — `POST /api/tokens`
  (per-username token issuance, SHA-256 hash only; the `api_tokens` table
  was added to the remote D1 first, existing `setups`/`tables` data
  untouched), `GET /api/tables` directory, bearer-token pinning of
  `actor`/`?as=`, and idempotency keys on approve/reject — plus a token
  issuance page at `/token.html` (a plain form over the same endpoint).
  The e2e suite passed against both the Node server and `wrangler dev`
  before the upload (129 assertions); bindings (DB → `bgs`, TABLE →
  TableObject) and the workers.dev subdomain were read back after it.
  Still pending, and deliberately Tyler's step: issuing a token for the
  GM username from the live site and registering it through the secure
  credential flow — see
  `~/workspace/custom-connectors/custom.boardgamesandbox/CONNECTOR.md`.
- **Redeployed 14 Dec 2026** (script-only update, same API route): the
  ghost fix — on a GM-run table, a player now sees their own pending
  pieces rendered as translucent ghosts (and the GM sees pending pieces
  in a different tint) instead of an unchanged board while a turn waits
  for approval; other players still see nothing until approval. New
  front-end module `web/ghost.js` (folded into the bundle and served as
  an asset like the other `web/` files). No D1/schema change. Tests
  before the upload: 129 e2e assertions against the Node server plus 15
  ghost assertions (`test/ghost.test.js`), all passing; bindings
  (DB → `bgs`, TABLE → TableObject) and the workers.dev subdomain were
  read back after it.
- **Redeployed 14 Dec 2026** (script-only update, same API route):
  shared-link usernames — opening the page with `?table=<id>&user=<name>`
  (`?as=` accepted as an alias) now commits that name exactly as if it
  had been typed into the username field and confirmed: it goes through
  the one `commitUsername` path in `web/app.js`, so it is persisted in
  localStorage and survives reloads. The resolver is a pure module,
  `web/url-params.js`; the address bar (the shareable link the app
  maintains via `history.replaceState`) now also carries the current
  user's `user` parameter once a table is open. Convenience only, not
  authentication — Tyler asked for it that way. No server, D1 or schema
  change. Tests before the upload: 134 e2e assertions (129 existing + 5
  new link-username checks) against the Node server, 15 ghost
  assertions, and 11 new resolver unit assertions
  (`test/url-params.test.js`), all passing; bindings (DB → `bgs`,
  TABLE → TableObject) and the workers.dev subdomain were read back
  after it.
- **Redeployed 14 Dec 2026** (script-only update, same API route;
  deployment `476ea03e777b49f9b715b53752bcd3a3`): GM-ruling durability
  fix, after the live incident on table t-771d4bc8 where a player's
  Undo silently reverted the GM's approval + pass-play entry (state,
  ledger and turn marker all restored from that entry's prevState) and
  the other player then submitted a turn while a turn still awaited
  approval. Root cause: the undo endpoint took no actor at all — on a
  GM table anyone could revert any latest entry, GM rulings included.
  Fixes (engine + both servers): undo on a GM-run table is the GM's
  alone (actor now required, token-pinnable, and wired through both
  `/undo` routes; the front end also hides the Undo button from
  non-GMs on GM tables); and while a submitted turn awaits approval,
  no other player may append movements or submit a draft, whatever the
  turn marker says. Open tables keep free undo and free play exactly.
  No D1/schema change. Tests before the upload: 166 e2e assertions
  (134 existing + 32 new regression assertions replaying the incident
  sequence) against BOTH the Node server and `wrangler dev`, plus 15
  ghost and 11 url-params assertions, all passing; bindings (DB →
  `bgs`, TABLE → TableObject) and the workers.dev subdomain were read
  back after it, and a fresh scratch GM table (t-0080107d) verified
  the fixed behaviour live: A submits → marker stays A and B cannot
  move → player undo refused → GM approves and passes → marker B.

- **Redeployed 14 Dec 2026** (script-only update, same API route;
  deployment `38e250589a1f4626bf04ac4751a37c1b`): the component
  gallery — a page at `/gallery.html` showing every piece of the table
  UI in its named states (board, pieces, ghost pieces in both tints,
  supplies, counter, turn marker, seats, pending turns in player and
  GM view, rejected turn, ledger entries, annotations), so Tyler can
  point at a named component/state instead of describing screens. To
  build it without copies, the element builders were extracted from
  `web/app.js` into a new shared module `web/render.js` (pieces,
  supplies, grid/zone components, status line, seats, markers,
  counters, GM pending entries, ledger entries), parameterized by an
  `env` of interaction callbacks: app.js passes the real handlers,
  the gallery (`web/gallery.js`) passes none and feeds the same
  builders fixture state through the real ghost fold. No behaviour
  change to the table; a link to the gallery was added to the main
  page's header hint. No D1/schema change. Tests before the upload:
  172 e2e assertions (166 existing + 6 new gallery smoke checks)
  against BOTH the Node server and `wrangler dev`, plus 15 ghost and
  11 url-params assertions, all passing; a jsdom run of the real
  gallery.js and the refactored app.js against fixture data verified
  the rendered DOM (25 gallery sections; board, ghosts, GM panel and
  ledger on the live page). Bindings (DB → `bgs`, TABLE →
  TableObject) and the workers.dev subdomain were read back after
  the upload, and the live `/gallery.html`, `/gallery.js`,
  `/render.js` and refactored `/app.js` were fetched and confirmed.
- **Splendor + game configs as data (14 Dec 2026)** — script-only
  redeploy via `deploy-bgs.py`, deployment
  `81286e7ae3de49a481de45c12822dc65`. What changed: (1) generic asset
  support — piece prototypes may declare an `image` (a path served
  from the app's static assets) and/or a `color`; spawned pieces now
  carry their prototype's fields (engine-opaque), the renderer draws
  the image when present (glyph fallback) and uses the declared
  colour per prototype instead of hashing the kind, and card-shaped
  data (bonus/points/cost pips) renders as a card face. (2) A new
  generic component shape: a supply may carry a `pieces` stack of
  distinct prototypes (a deck) — spawns pop the top, returns push
  back; the supply template renders as the deck's back. (3) Setup
  registry: `GET /api/setups` lists bundled configs (worker: imported
  JSON files; local server: the `setups/` directory); the create UI
  has a setup picker and pre-fills the GM brief from the config's
  bundled default; a GM table created without an explicit brief
  inherits the config's. (4) Splendor bundled as
  `setups/splendor.json` (generated by `setups/build-splendor.mjs`
  from the seal256/splendor card CSV, cross-validated against
  andrzejchmura/splendor — full 90 cards + 10 nobles) with 10 hosted
  SVG assets under `web/assets/splendor/` (6 gems, 3 tier backs, 1
  noble back; `.svg` added to the deploy entry's content types). The
  gallery gained 5 sections (image piece, per-prototype colours,
  development card, noble tile, deck supply) — 30 total. Tests: 219
  e2e assertions PASS on both the local Node server and `wrangler
  dev` (including the new Splendor section: registry, bank counts
  4 per colour + 5 gold, decks 36/26/16 after the deal, stack
  draw/return order, GM brief default), 15 ghost PASS, 11 url-params
  PASS, 13 new renderer assertions PASS (`test/render.test.js`, DOM
  shim). Settings read back after deploy: DB binding → D1 `bgs`,
  TABLE → TableObject, account subdomain `tylerforden` enabled.
  Proof table (open, nobody seated):
  https://board-game-sandbox.tylerforden.workers.dev/?table=t-30229f23
  — bank 4 per colour + 5 gold, decks 36/26/16, 3 nobles face up,
  SVGs served live as `image/svg+xml`. No existing table's state was
  touched (the live tic-tac-toe game t-771d4bc8 read back unchanged,
  eventCount 17).
- **Redeployed 14 Dec 2026** (script-only update, same API route;
  deployment `bfb70618eb2340e9b631c52e1a41dc52`): the zoomable board
  view. Splendor's 41 stacked components were unplayable as a page;
  a setup can now declare a **board surface** and place components on
  it. What changed: (1) Engine: a new generic component kind `board`
  ({ width, height } in board units — the engine stores the size,
  rejects pieces placed into the surface itself, and nothing more);
  placement is a component's own `at: { x, y, w, h }` field, copied
  verbatim like every other config field and never interpreted, so
  movement payloads are unchanged and tables without a board render
  exactly as before. (2) Front end: `boardComponentEl` in
  `web/render.js` draws placed zones/supplies/grids (the same builders,
  ghosts included) into positioned slots inside a viewport; the pure
  transform math lives in new `web/boardview.js` — zoom in/out and
  Fit buttons, wheel zoom around the cursor, pan by dragging empty
  board background (a pointer starting on a piece never pans, so
  drags and tap-to-place are untouched), and two-finger pinch zoom;
  the board fits-to-view on load and the transform survives the 3s
  re-render. The gallery gained 2 board sections (32 total).
  (3) Splendor: `setups/build-splendor.mjs` now emits the board
  (26 × 24 units) and placements — nobles + Player 2's areas along
  the top, the three tier rows (deck left, four slots beside it)
  down the middle, Player 1's areas along the bottom, the gem bank
  down the right edge; the dealt nobles/cards carry in-zone spread
  positions. Card/gem data is byte-identical; the 14 counters carry
  no placement and stay in the side panel. Tests before the upload:
  237 e2e assertions (219 existing + 9 Splendor-layout + 9 board
  section) PASS on BOTH the Node server and `wrangler dev`, 27
  renderer assertions (13 existing + 14 board), 13 new boardview
  assertions, 15 ghost, 11 url-params, plus a DOM-shim run of the
  real gallery (32 sections, ghosts on the board). Bindings (DB →
  `bgs`, TABLE → TableObject) and the workers.dev subdomain were
  read back after it. New proof table (open, nobody seated):
  https://board-game-sandbox.tylerforden.workers.dev/?table=t-a3e1ceba
  — board 26×24, 27 placed components, bank 4 per colour + 5 gold,
  decks 36/26/16, 12 face-up cards, 3 nobles spread in their zone.
  No existing table was altered: t-771d4bc8 (eventCount 17) and
  t-30229f23 (eventCount 56) were read back byte-identical in state,
  pieces, markers, seats and components after the deploy.

- **Redeployed 14 Dec 2026** (script-only update, same API route;
  deployment `cd06b2b724474a8898ab6bc5353d349b`): tight card zones.
  Tyler's verdict on the first board table was that the card drop zones
  sprawled far beyond the cards in them. What changed: (1) Renderer —
  on a board, a zone that holds cards now frames itself tight around
  them: a zone qualifies generically, from data alone, when the setup
  designates it (`holds: 'card'` in the config — how an empty slot
  still knows what it is for) or when everything in it is card-shaped
  data. The frame is one card high (86×116 px + padding, mirroring
  `.piece.card`): an empty/single-card zone is exactly one card; an
  accumulating zone lays its cards in a row that fans (shrinking step,
  floored at 14 px, then clipping) so it never exceeds its declared
  `at` rect, which remains the maximum. Removed ghosts overlay their
  piece; other ghosts extend the row. Non-card zones and all off-board
  rendering are unchanged. (2) Splendor re-fit in
  `setups/build-splendor.mjs`: the board shrank 26×24 → 16×23 units;
  face-up slots and decks at card proportions (slots w2.5 h3.5, decks
  w2 h3.5), nobles tight (w6 h3.5), bought/reserved zones sized for a
  neat row of cards, bank column w2.5; all 17 card zones carry
  `holds: 'card'`. Card/gem data byte-identical (fingerprint-checked
  across regeneration); geometry machine-checked — 27 placed
  components, zero overlaps, nothing out of bounds. Tests before the
  upload: 239 e2e assertions (237 existing + 2 new Splendor data
  checks) PASS on BOTH the Node server and `wrangler dev`, 39
  renderer assertions (27 existing + 12 new tight-zone), 13 boardview,
  15 ghost, 11 url-params, plus a DOM-shim run of the real gallery
  (33 sections, incl. the new "Board canvas — tight card zones").
  Bindings (DB → `bgs`, TABLE → TableObject) and the workers.dev
  subdomain were read back after it, and the live `/render.js`,
  `/style.css` and `/gallery.js` were fetched and confirmed carrying
  the tight code. New proof table (open, nobody seated):
  https://board-game-sandbox.tylerforden.workers.dev/?table=t-d6830283
  — board 16×23, 27 placed components, bank 4 per colour + 5 gold,
  decks 36/26/16, 12 face-up cards, 3 nobles. No existing table was
  altered: t-771d4bc8, t-30229f23 and t-a3e1ceba were snapshotted
  before the work and read back byte-identical in components, pieces,
  markers, seats and eventCount after the deploy.

- **REGRESSION + FIX, 14 Dec 2026** (script-only redeploy via
  `deploy-bgs.py`, deployment `8445e91d083549f6872e0d37ab89c696`):
  the tight-card-zones deploy above took the whole app down — every
  page request (`/`, `/?table=…`) returned the Worker's JSON
  `{"error":"no such route"}` while the API kept working. Root cause,
  two layers: (1) that deploy's ad-hoc regeneration of
  `worker/web-assets.js` dropped the `/index.html` entry entirely
  (19 assets instead of 20), so the inlined manifest had no root
  document; and (2) `worker/deploy-entry.js` only translated `/` →
  `/index.html` when picking the content type, not for the manifest
  lookup, so `/` could never match any key and always fell through
  to `worker.js`'s 404. Fixes: the manifest is now regenerated by a
  checked-in script, `worker/build-web-assets.mjs`, which walks
  `web/` and refuses to write a manifest without `/index.html`;
  and `deploy-entry.js` now normalises `/` → `/index.html` for the
  lookup itself. No engine, schema or table-state change. Tests
  before the upload: e2e PASS on the Node server, render 39,
  boardview 13, ghost and url-params PASS. Verified live after the
  upload (browser-UA fetches): `/`, `/?table=t-d6830283` and
  `/index.html` all return the app HTML (200, text/html), `/app.js`,
  `/render.js` (tight-zone code present), `/style.css`,
  `/gallery.html`, `/boardview.js` and a Splendor SVG all serve
  200 with correct content types, and table t-d6830283 read back
  unchanged (board 16×23, 15 pieces).

Everything runs from the `app/` directory. One `wrangler deploy` ships the
whole thing: the API Worker, the per-table Durable Objects, and the front
end (served from `web/` by Workers Static Assets — same origin, no separate
Pages project).

**Free tier:** this design fits the Workers free plan. Two things keep it
there: the Durable Object class is **SQLite-backed** (`new_sqlite_classes`
in `wrangler.toml` — the free plan has no KV-backed Durable Objects, so
don't change that form), and D1/DO usage at friends-and-family scale is far
under the free allowances. Sync is polling, so there are no WebSocket
charges or connection limits to think about.

## One-time setup (your Cloudflare account)

You need Node.js installed. Then, from `app/`:

```sh
npm install        # installs wrangler (devDependency) and nothing else
```

### 1. Log in — the one step only you can do

```sh
npx wrangler login
```

This opens a browser and asks you to authorise Wrangler against your
Cloudflare account. Nothing else in this guide needs credentials beyond
that session.

### 2. Create the D1 database

```sh
npx wrangler d1 create bgs
```

It prints something like:

```
✅ Successfully created DB 'bgs' ...
[[d1_databases]]
binding = "DB"
database_name = "bgs"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

Copy that `database_id` into `wrangler.toml`, replacing the all-zeros
placeholder in the `[[d1_databases]]` block.

### 3. Apply the schema to the remote database

```sh
npx wrangler d1 execute bgs --remote --file=worker/schema.sql
# (or: npm run db:remote)
```

This creates the `setups` and `tables` directory tables. A table's actual
game data never touches D1 — it lives in that table's Durable Object.

### 4. Deploy

```sh
npx wrangler deploy
# (or: npm run deploy)
```

Wrangler bundles the Worker + engine, uploads the `web/` assets, creates
the Durable Object class/migration, and prints the URL:

```
https://board-game-sandbox.<your-subdomain>.workers.dev
```

That URL is the app: open it in two browser windows and play, exactly as
with the local server. (A custom domain can be attached later in the
Cloudflare dashboard under the Worker's settings — optional.)

## Running it locally in the Cloudflare shape

No account or login needed — Miniflare emulates Workers, D1 and Durable
Objects on your machine:

```sh
npx wrangler d1 execute bgs --local --file=worker/schema.sql   # once, creates the local D1
npx wrangler dev            # http://localhost:8787  (or: npm run dev)
```

Local state (D1 + Durable Object storage) persists between runs in
`.wrangler/state/` in this directory. Delete that folder to start from a
clean slate.

The plain Node server remains available and identical in behaviour:

```sh
node local/server.js        # also http://localhost:8787
```

## Verifying a deployment shape before you deploy

The e2e suite can run against the Wrangler-served app, not just the Node
server:

```sh
npx wrangler dev --port 18799 &                       # in one terminal
BGS_BASE_URL=http://127.0.0.1:18799 node test/e2e.js  # in another — expect PASS
node test/e2e.js                                      # same suite, Node server — expect PASS
```

## Updating later

Change code → `npx wrangler deploy` again. If a future change ever adds a
new Durable Object class, Wrangler will ask for a new migration entry in
`wrangler.toml`; ordinary code changes need nothing extra.
