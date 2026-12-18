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

## Create page, hamburger menu, name gate, desktop layout — 14 Dec 2026

Deployment `97f60e72ead94651bc1b2342ae0d681b` (script-only via
deploy-bgs.py; manifest regenerated — 28 assets, adding `/create.html`,
`/create.js`, `/name.html`, `/name.js`, `/api.js`). Four changes, all
Tyler's, none touching table behaviour:

- **New game moved off the table page.** The setup dropdown, GM
  checkbox + GM fields, brief box and create button are gone from
  index.html's header. A hamburger menu (☰, top-left) holds "New
  game" → **/create.html**, which hosts the full creation form exactly
  as it behaved (setup picker, GM checkbox revealing GM username +
  brief, brief pre-fill from the chosen setup, create → lands on the
  new table, carrying the saved name in the link when there is one).
  The creation logic's ONE home is `web/create.js`; the fetch wrapper
  and idempotency keys moved to `web/api.js`, imported by both pages
  so nothing is forked.
- **The menu also lists tables in progress.** Fetched from
  `GET /api/tables` when the menu opens (never polled), most recent
  activity first; each row shows the setup name, seated players, and
  on GM tables whose turn it is plus anything waiting on the GM, and
  links with the viewer's name carried (`?table=…&user=…`). The
  directory rows gained `currentTurn` and `lastActivityAt` (both
  servers; `lastActivityAt` computed in the engine's summarize). There
  is no reliable "finished" flag in the data, so nothing is hidden as
  finished — recency ordering only, deliberately.
- **Name-picker gate.** Arriving with no name — no `?user=`/`?as=` in
  the link AND nothing in localStorage — redirects to **/name.html**
  before any table loads: one field, one button; submitting saves the
  name through the same localStorage path as today and continues to
  the table named in the link (or home). Links carrying a name skip
  the gate entirely, so shared links (Janelle's) are unaffected.
- **Desktop layout.** Below 1100px nothing changes (phones exactly as
  they were). At ≥1100px the page stops being a centred 980px column:
  the board column takes all remaining width, the side panel sits
  alongside at a fixed 360px, and the board viewport grows to
  `calc(100vh - 210px)` — fit-to-view fits into that larger area.
- **Tests**: e2e 269 assertions PASS on Node AND under wrangler dev
  (263 phase-1 + 6 new: directory row carries currentTurn +
  lastActivityAt; /create.html and /name.html serve their pages;
  create.js carries the picker + create call; name.js uses the shared
  localStorage path; the served table page has the menu button and no
  create form). render 61, ghost 15, polling 20, url-params 11,
  boardview 13, optimistic 44 — all green.
- **Live verification** (browser-UA fetches): GET / → 200 app HTML
  with the menu button and no create form; GET /?table=t-f3f08e80 →
  200; GET /create.html → 200 "New game"; GET /name.html → 200
  "Choose your name"; /app.js carries the menu code; /style.css
  carries the 1100px block; GET /api/tables rows carry currentTurn
  everywhere and lastActivityAt on 14 of 15 tables — one idle Splendor
  table's Durable Object (t-cb60c01b) was still serving the previous
  code version minutes after the deploy (DO code rolls out as
  instances reload; the menu treats a missing value as oldest, so it
  degrades gracefully until that DO picks the code up). No existing
  table's game state changed: t-771d4bc8 and t-f3f08e80 compared
  field-by-field against their pre-deploy snapshots — pieces, seats,
  markers, counters, pending all identical; the summaries only gained
  the new lastActivityAt field.

## Optimistic moves + local draft turns — 14 Dec 2026

Deployment `ce86e780ec1d45a598c2a0b897369b2e` (script-only via
deploy-bgs.py; `worker/web-assets.js` regenerated by
`worker/build-web-assets.mjs` — 23 assets, the new `/optimistic.js` and
`/engine.js` included). Two halves, both from Tyler playing Splendor
and feeling a ~0.5s delay on every move:

- **Optimistic own-actions (open tables + the GM's own moves).** A drop
  used to run POST → events → full state (~47 KB) → full ledger →
  whole-board re-render before the piece moved. Now the movement folds
  into the local state at once with the engine's OWN `applyEvent` —
  `shared/engine.js` is served to the browser at `/engine.js` (a
  byte-identical copy refreshed into `web/` by build-web-assets.mjs,
  so the local fold cannot drift from the server's: piece ids,
  stack-supply pops/restores and counter clamping are identical by
  construction) — and renders immediately. The POST follows on a
  serialized chain; when it settles, a LIGHT check (one events-feed
  read) reconciles: if the feed advanced only by my own actions (keys
  matched, spawn ids matched), the optimistic state stands and NO
  state/ledger is downloaded. Divergence or a failed POST cancels the
  rest of the queue and force-resyncs in full, visibly undoing the
  optimistic change. Turn-boundary controls (end turn, approve/reject,
  undo, pass play) settle the queue first so they can never overtake a
  move in flight. New pure module `web/optimistic.js` (fold, ledger
  synthesis, reconcile decision, draft helpers).
- **GM-table turns are LOCAL DRAFTS now (Tyler's redesign).** A
  non-GM player's movements never leave their client while drafting:
  they fold into a private draft over the public state, render as
  ordinary SOLID pieces (no ghost styling for your own draft — locally
  you HAVE made those moves), persist in localStorage
  (`bgs-draft:<table>:<user>`) across reloads, and walk a local
  undo/redo stack (buttons by the turn controls; Ctrl+Z / Ctrl+Shift+Z
  / Ctrl+Y). The GM sees nothing of a draft in progress. "End turn" is
  now **Submit turn**: the whole draft goes as ONE batch to the new
  `POST /api/tables/:id/submit-turn` (engine `submitTurnBatch`), which
  folds it onto the CURRENT public state and creates the pending entry
  atomically — same shape as before, so approve/reject and the GM
  connector's contract are unchanged — only if every action applies;
  otherwise the batch is rejected whole with the reason and the local
  draft stays intact to fix and resubmit. The old incremental
  server-side pending path is RETIRED: a one-at-a-time movement from a
  player on a GM table is refused with a pointer at submit-turn (the
  GM's own movements and rulings still land immediately, and legacy
  open pending entries on old tables still submit via end-turn).
  Submission gates mirror the old per-movement gates (seat, awaiting
  another's ruling, own turn already waiting, turn marker), and the
  submission is idempotent per key. The ghost machinery is KEPT
  intact — it still renders SUBMITTED turns for the GM (and is
  earmarked for a future history/replay view); only the drafter's
  in-progress view changed.
- **Tests**: e2e 263 assertions PASS on Node AND under wrangler dev
  (GM sections rewritten to the batch flow — clean batch → one closed
  pending entry; illegal action → whole batch rejected, nothing
  created; duplicate submission key; submission refused while another
  turn awaits; GM sees nothing of an unsubmitted draft; the incident
  replay (tg3/tg4) re-expressed with the same invariants); new
  `test/optimistic.test.js` — 44 assertions (local fold == server fold
  incl. stack pop/restore + counter clamp, state changes before the
  POST resolves, snapshot restore on failure, reconcile
  confirm/refusals, ledger synthesis, draft undo/redo, wire-payload
  submission, localStorage round-trip); render 61 (57 + 4: draft piece
  renders solid via the ordinary builder, submitted turns still ghost
  for the GM); ghost 15, polling 20, url-params 11, boardview 13 —
  all green.
- **Live verification** (browser-UA fetches): GET / → 200 app HTML;
  GET /?table=t-f3f08e80 → 200 app HTML; /app.js carries the optimistic
  + submit code; /engine.js serves with submitTurnBatch (one
  /optimistic.js fetch 404'd in the first seconds after the PUT —
  edge propagation lag, 200 on re-check). A live scratch GM table
  (t-381e3d17) proved the flow end to end: one-at-a-time player move
  refused with the retired-path message; batch → closed pending entry
  visible to the GM with public state untouched; approve → the piece
  landed publicly. No existing table was altered: t-771d4bc8 and
  t-f3f08e80 read back byte-identical to their pre-deploy snapshots.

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

## Bigger bought areas + tap-into-filled-zones fix — 14 Dec 2026

Deployment `ecc0b288-57e5-44a0-b3e4-f5a923b4ddf6` (script-only via
deploy-bgs.py; `worker/web-assets.js` regenerated by
`worker/build-web-assets.mjs` — 20 assets). Both changes came from Tyler
playing Splendor on the live board table:

- **Bigger bought-cards areas** (`setups/build-splendor.mjs`, regenerated
  `setups/splendor.json`): the board rebalanced 16×31 → **26×28** so each
  player's bought-cards zone roughly doubled — p2-cards 13 → 23.25 units
  wide (area 45.5 → 81.4), p1-cards 7.75 → 18 (area 27.1 → 63). A dozen
  bought cards now sit at full card spacing before the tight-zone fan
  starts closing up. Player 2's gem pool moved to the top row to make
  room; reserved zones unchanged in size. Card/gem data verified
  byte-identical apart from `at` placements and the board size (strip-diff
  against the pre-change JSON); geometry machine-checked — 29 placed
  components, no overlaps, nothing out of bounds.
- **Tap-to-drop into filled zones** (`web/render.js`, `web/app.js`):
  a drop target's own click handler never saw taps that landed on a piece
  inside it — the piece swallowed the tap and switched the pick-up, so a
  filled zone was nearly impossible to drop into by tapping. The builders
  now register every drop target's handler in a render-layer registry
  (`registerDropTarget` / `dropTargetFor`), and a piece's tap handler
  (shared `wirePieceTap` for table pieces and supply templates) routes:
  while another piece is in hand, a tap on a piece inside a drop target
  completes the drop there — position-less, so the piece arranges in the
  zone grid as usual — via the new env primitives `anyPicked` /
  `completeTapDrop` in app.js. Tapping the in-hand piece itself still
  deselects it; a tap on a piece inside no drop target still switches the
  pick-up. Drag-and-drop, ghost rendering and the zone grid are untouched.
- **Tests**: e2e 242 assertions PASS on Node AND under wrangler dev
  (Miniflare) — geometry assertions updated to the 26×28 layout plus a
  new bought-area size assertion; render 57 (47 + 10 new tap-routing
  assertions, on an upgraded DOM shim with parent pointers and bubbling
  click dispatch); boardview 13, ghost 15, url-params 11 — all green.
  Gallery fixtures are self-contained miniatures — no change needed.
- **Live verification** (browser-UA fetches): GET / → 200 app HTML;
  GET /?table=t-f3f08e80 → 200 app HTML; /render.js carries the
  drop-target registry, /app.js the new env primitives; style, gallery,
  boardview and a gem SVG all 200. (One /app.js fetch seconds after the
  PUT still served the previous copy — edge propagation lag; a re-fetch
  confirmed the new code.) Bindings read back: DB → D1 `bgs`, TABLE →
  TableObject. Fresh open Splendor table created: **t-f3f08e80**
  (board 26×28, enlarged bought areas, 15 pieces dealt, seats unclaimed).
  Existing tables untouched: t-771d4bc8 read back after the deploy with
  latestActionCount 17 and 11 entries, exactly as before.

## Adaptive polling + incremental ledger — 14 Dec 2026

Deployment `4aa46fd26c74488fa20726ca96880000` (script-only via
deploy-bgs.py; `worker/web-assets.js` regenerated by
`worker/build-web-assets.mjs` — 21 assets, the new `/polling.js`
included). Tyler's design point: update frequency should follow what
can actually change for the viewer — on a GM table other players'
turns are invisible until the GM syncs them, so polling every 3s
while it is YOUR turn is waste. What shipped:

- **Adaptive cadence** (`web/polling.js`, pure; wired in `web/app.js`):
  poll() now reschedules itself after every run with the interval the
  viewer's current situation calls for — 30s when, at a GM table, the
  `current_turn` marker names the viewer and they have no submitted
  turn awaiting approval (the public table cannot change under them);
  3s when the viewer is the GM, is anonymous, is waiting on another
  player, or has a submitted turn awaiting the GM's ruling; open
  tables stay 3s (anyone can move anytime). Own actions still refresh
  immediately via act(). A submitted turn is a pending entry with
  `status: 'pending'` and `open: false` (an open one is a draft).
- **No-op polls cost nothing**: when the events check shows no new
  events and `pendingVersion` is unchanged, poll() returns without
  fetching state/ledger and without calling render() (previously
  render() rebuilt the whole board DOM on every 3s poll, changed or
  not).
- **Incremental ledger**: `GET /ledger?since=<actionSeq>` (both
  servers, shared helper `ledgerEntriesSince` in `shared/engine.js`)
  returns only the entries holding an action newer than the watermark,
  plus ALWAYS the final entry — the only one that can change without
  gaining an action (end_turn closes it in place). The pending list is
  returned in full as before; no `since` returns the full ledger
  (the GM connector's contract is unchanged). The client merges pages
  by entry seq (`mergeLedgerEntries`): incoming entries replace held
  ones with the same seq (the open entry growing) and new seqs append.
  Undo is the exception: it rewinds the action counter, so the events
  feed's `latest` REGRESSES below the client's watermark — poll()
  detects that and falls back to a full ledger fetch (and a state
  refetch, as undo restores an earlier snapshot).
- **Tests**: e2e 253 assertions (242 existing + 11 new incremental-
  ledger checks: watermark-at-latest, entries-after-watermark, grown
  open entry re-sent whole, just-closed final entry after a pure
  end_turn, no-since contract unchanged) PASS on Node AND under
  wrangler dev; new `test/polling.test.js` — 20 assertions (cadence
  for every situation, submitted-vs-draft awaiting, merge append /
  replace-grown / last-entry-only / empty page); render 57, boardview
  13, ghost 15, url-params 11 — all green.
- **Live verification** (browser-UA fetches): GET / → 200 app HTML;
  GET /?table=t-f3f08e80 → 200 app HTML; /app.js carries schedulePoll /
  pollIntervalMs / mergeLedgerEntries; /polling.js serves with
  SLOW_POLL_MS = 30000; the live incremental endpoint on t-f3f08e80
  behaves (since=999 and since=50 → final entry only; since=46 → the
  entry holding the newer actions). One wrinkle: the first live
  ledger checks, seconds after the PUT, still ran the previous code
  (edge propagation lag, same as the bought-areas deploy) — a re-check
  ~30s later confirmed the new behaviour. Bindings read back: DB →
  D1 `bgs`, TABLE → TableObject. No table was created and none was
  altered: t-f3f08e80 and t-771d4bc8 read back byte-identical to their
  pre-deploy snapshots (the 4 actions in t-f3f08e80's entry 1 are
  Janelle's own play from before the deploy).

## Splendor tokens-as-pieces deploy — 14 Dec 2026

Deployment `66e72045afd540afb9ff91bf4d7689b0` (script-only via
deploy-bgs.py; `worker/web-assets.js` regenerated by
`worker/build-web-assets.mjs` — 20 assets). What shipped:

- **Splendor setup regenerated** (`node setups/build-splendor.mjs`):
  the six per-player held-gem counters are gone — held gems are now
  token pieces in a new on-board pool zone per player (`p1-gems` at
  {0, 23.75, 7.5, 3.5}, `p2-gems` at {0, 8, 7.5, 3.5}); only the prestige
  counters remain. The board grew 16×23 → 16×31 to make room (tier rows
  and Player 1's areas shifted down; geometry re-verified overlap-free).
  The bundled brief was rewritten in token-movement terms (take = move
  pieces bank → pool; pay = pool → bank; the 10-token limit counts pool
  pieces). Card/gem data fingerprint unchanged
  (sha256 `bbe37bfadc999ecc49eaac5257f88dd2d0a3a0f2bf2a25699ffc95d4fd9e185e`).
- **Generic zone auto-arrangement** (`web/render.js`, `web/style.css`):
  a piece in a zone whose location lacks either in-zone fraction has no
  placed spot (`hasZonePosition`); such pieces — and pending-turn ghosts
  alike — flow into a `.zone-grid` (flex rows wrapping inside the zone)
  instead of the old scatter fallback. Pieces carrying both fractions
  keep their exact spot. Applies on and off the board; tight card zones
  untouched.
- **Gallery**: new section "Board canvas — a player gem pool" (34
  sections total).
- **Tests**: e2e 241 assertions PASS on Node AND under wrangler dev
  (Miniflare); render 47, boardview 13, ghost 15, url-params 11 — all
  green.
- **Live verification**: GET / → 200 app HTML; GET /?table=t-8c1eb236 →
  200 app HTML; /render.js carries the zone-grid code; /style.css the
  grid rules; /gallery.html 200. Fresh open Splendor table created:
  t-8c1eb236 (board 16×31, prestige counters only, pools placed, bank
  4/colour + 5 gold, decks 36/26/16). Existing tables untouched by the
  deploy — t-771d4bc8, t-30229f23 and t-a3e1ceba read back byte-identical;
  t-d6830283 changed only because Tyler and Janelle were mid-game on it
  and kept playing through the deploy (turn passed Tyler → Janelle, 11
  more actions, nothing lost).

## End-turn signal + toast on open tables — 14 Dec 2026

Deployment `c581e907f9d449249e2e79a960507ec3` (script-only via
deploy-bgs.py; `worker/web-assets.js` regenerated by
`worker/build-web-assets.mjs` — 28 assets). Tyler's ask, from the open
Splendor table t-cb60c01b: a freeform table has no turns to end, so
ending one should be a social signal — the ledger logs "Tyler ended
his turn" and the OTHER player's page shows a toast. No gate, no
marker change; anyone can still move anything afterwards.

- **Mechanism — a flagged annotation, not the end-turn endpoint.**
  `POST /end-turn` creates no ledger entry of its own: with no open
  entry it is a no-op, and with one open it silently closes it
  (possibly another player's). So the End turn button on an open
  table now sends, through the ordinary confirmed path, an
  `annotation` action — the existing generic vocabulary — with text
  "<name> ended their turn" and `payload.signal: 'end_turn'`, then
  makes the ordinary end-turn call to close the player's entry, so
  the moves list reads as one finished turn ("…moves…, Tyler ended
  their turn"; with no moves, the signal stands alone as its own
  entry). The annotation's only state effect is the universal action
  counter — no pieces, counters, markers or seats change (asserted
  in e2e). GM tables are untouched: there the button still means
  Submit turn (player drafts) or the GM's entry close.
- **Toast.** The poll already downloads the actions-since-watermark
  feed; after the refresh renders, app.js asks the new pure helper
  `endTurnToasts` (web/polling.js) which of those actions qualify:
  annotations flagged `signal: 'end_turn'`, authored by someone else,
  with seq above the viewer's pre-poll watermark — and never on GM
  tables. The page-load catch-up can never toast (its watermark is
  -1, and the helper refuses since < 0), and my own signals are
  filtered by actor. Qualifying texts appear in a fixed top-right
  stack (`#toasts` in index.html, `.toast` in style.css):
  pointer-transparent, no focus, auto-dismiss after ~4.5s.
- **Tests**: e2e 290 assertions PASS on Node AND under wrangler dev
  (269 existing + 21 new: 5 served-wiring checks; a 16-assertion
  section mirroring the client's exact calls — signal joins the open
  turn entry, stands alone as exactly one entry with no moves, state
  slices canon-identical but for the action counter, the feed carries
  the flag, and moving after "ending" still succeeds); polling 28
  (20 + 8 endTurnToasts cases); render 61, optimistic 44, ghost 15,
  boardview 13, url-params 11 — all green. The button's open-vs-GM
  branch lives in app.js (not importable by the DOM-shim suites), so
  it is covered by the served-source assertions plus the API-level
  behaviour above.
- **Live verification** (browser-UA fetches): GET / → 200 app HTML
  with the toasts container; GET /?table=t-f3f08e80 → 200 app HTML;
  /app.js carries endTurnToasts / notifyEndTurnSignals and the flagged
  send; /style.css carries .toast; /polling.js carried endTurnToasts
  on re-check (the first fetch seconds after the PUT still served
  the previous copy — the usual edge propagation lag). A live
  scratch table (t-838669e9) proved the flow end to end: seat claim,
  signal annotation, end-turn → the signal stands as its own closed
  entry with the flag intact, and the events feed carries it. No
  existing table was altered: t-771d4bc8 and t-f3f08e80 read back
  identical in pieces, markers, seats, components and ledger
  bookkeeping against their pre-deploy snapshots.

## Splendor rearrange, card tint, tabbed gallery — 14 Dec 2026 (Phase 2)

Tyler, from a desktop screenshot of the Splendor board: it sprawled (the
right-hand half mostly empty grid) — rearrange it tighter, less padding,
easier-to-read text; and give the gallery a tab per game with in-progress
board states. Plus his follow-up: Splendor cards should carry a light
background tint matching their border/gem colour, as a generic
asset-definition rule (declared colour now, declared image later).

- **Splendor layout** (`setups/build-splendor.mjs`, regenerated
  `setups/splendor.json`; card/gem data byte-identical — verified by a
  strip-diff ignoring `at`/board size, deck self-check 40/30/20 still
  passes): board 26×28 → **21 × 24.5** (area −29%). Slots sized at true
  card proportions (face-up slots 2.25 × 3.25, decks 2 × 3.25 — the old
  2.5 × 3.5 slots were ~40% oversized for the 98×128px tight frame).
  Player 2's bought band runs full-width along the top; one row beneath
  it carries noble deck + nobles + P2 reserved + P2 pool; the three tier
  rows sit mid-board with the **bank as a compact 2×3 block immediately
  to their right** (was a far-right column); P1's pool + reserved sit
  directly under the tiers and P1's bought band closes the bottom.
  Bought bands stay wide (21 / 18 units — a dozen cards at a readable
  fan step). Geometry machine-checked: 29 placements, no overlaps,
  nothing out of bounds (also asserted in e2e).
- **Card tint (generic asset rule, `web/render.js` + `web/style.css`):**
  new exported helpers `cardColor(x)` (a card-shaped piece's declared
  colour: `bonus.color`, else a top-level `color`) and `lightTint(hex)`
  (the colour mixed toward white at ratio 0.15 → every Splendor gem
  colour tints to all channels ≥ 200, so dark card text stays legible —
  pinned in the render tests). `fillPiece`'s card branch now: (1) a
  declared top-level `image` renders as the face and replaces the
  generated face wholesale (Tyler's precedence — no current prototype is
  both card data and image-bearing, so nothing live changed); otherwise
  (2) the tint is set as the `--card-tint` CSS variable and `.piece.card`
  paints `background: var(--card-tint, #fffef9)`. Ghost cards carry the
  variable too, but `.piece.ghost`'s wash has equal specificity and comes
  later in the cascade, so ghosts still read as ghosts. Nobles declare
  no colour of their own → no tint (no colour was invented for them);
  deck backs are not card data → unaffected.
- **Padding + text (generic CSS):** zone grid padding/gap 6px → 5px;
  off-board supply padding .5rem → .4rem .5rem and margin-top .8rem →
  .6rem; panel-block padding .8rem 1rem → .7rem .9rem; component titles
  .9rem/#555 → .95rem/#444 (on-board .78rem → .86rem + #444); supply
  labels .85rem/#555 → .93rem/600/#444; card names .6rem/#666 →
  .68rem/#555; card points colour #333 → #222; pip counts .6rem →
  .66rem; zoom readout .8rem → .85rem. Drop-target boxes themselves are
  unchanged (`.board-slot` padding and render.js's coupled −6 allowance
  untouched) — only internal whitespace shrank.
- **Gallery tabs (`web/gallery.html` + `web/gallery.js`):** a tab bar
  (built by gallery.js into `#gallery-tabs`) with three panels —
  **Components** (all 34 pre-existing sections, unchanged), **Tic-tac-toe**
  (fresh table / mid-game / finished game with the GM's game-over ledger
  entry), **Splendor** (fresh deal / mid-game / late game, each a full
  board through `boardComponentEl` plus the prestige counters panel).
  Splendor fixtures mirror the real config's components and placements;
  the new `test/gallery.test.js` pins the rendered slot geometry against
  `setups/splendor.json` so the fixtures cannot drift silently. Default
  tab: Components.
- **Tests:** e2e PASS on Node AND under wrangler dev (geometry block
  updated to the new layout; one served assertion added for the tab
  bar); render 71 (61 + 10 tint); gallery 15 (new); optimistic, polling,
  ghost, boardview (13), url-params all PASS.
- **Deploy:** manifest regenerated (28 assets), script-only deploy,
  deployment `c1457aed41d947f587c92e39fda33b89`, migration old_tag v1.
  Live-verified with browser-UA fetches after edge propagation (~35s):
  GET / and GET /?table=t-f3f08e80 return the app HTML; GET /gallery.html
  carries the tabs nav; /render.js carries lightTint; /style.css carries
  the --card-tint background; /gallery.js carries the game states.
  Existing tables untouched: t-771d4bc8 and t-f3f08e80 compared
  field-by-field against pre-deploy snapshots — identical (existing
  Splendor tables keep their snapshotted 26×28 layouts; the new layout
  applies to new tables). One fresh open Splendor table on the new
  layout: **t-9d5469d3** (board 21×24.5, 15 pieces dealt — 12 face-up
  cards + 3 nobles, seats unclaimed).

## Classic deck + Ninety-nine (3-player and 2-player + dummy) — 14 Dec 2026 (Phase 3)

Tyler: add a couple of card games — Ninety-nine (3-player, and 2-player
with dummy) — "gives us reason to add a classic deck of cards".

- **Classic deck asset set** (`setups/deck.mjs`): the standard 52 cards
  defined once as data. Each prototype declares `rank`, `suit`,
  `suitGlyph` (♠♥♦♣) and `color` — red `#c0272d` for hearts/diamonds,
  black `#23232a` for spades/clubs. One generic card-back asset
  (`web/assets/cards/card-back.svg`, a simple lattice design) is the
  deck's display prototype. A deck is a stack supply (the Splendor deck
  mechanism); dealing = spawning from it into hand zones.
- **Playing-card faces (generic renderer support, `web/render.js`):**
  new `isPlayingCardData` (declared rank + suitGlyph). `fillPiece` draws
  such a card at card size: rank + glyph in the top-left and rotated
  bottom-right corners, the glyph large in the centre, in the declared
  colour, over the phase-2 `--card-tint` wash of that colour (pale rose
  / pale grey). A declared `image` still replaces the drawn face
  wholesale, as with every card. No game-specific code — any config may
  deal from the classic deck.
- **Ninety-nine setups** (`setups/build-ninetynine.mjs` →
  `ninety-nine.json`, `ninety-nine-dummy.json`; registered in the worker
  registry; the local server picks them up from the directory). Rules
  researched from pagat.com's Ninety-nine page (David Parlett's own
  description, revised rules) — cited in each config's meta along with
  the deck definition; NO rule details from memory. Both use the
  36-card pack (A K Q J 10 9 8 7 6 per suit): deck as a stack supply,
  a hand zone, bid zone and won-tricks zone per player on a 17.5×15.5
  board (bid | hand | won along each player's edge; deck + centre trick
  zone in the middle row), score counters in the side panel. Seeded
  shuffle, dealt one-at-a-time in rotation.
  - **3-player:** 12 cards each; seats P1–P3. Brief carries the full
    pagat rules: suit-code bidding (club 3, heart 2, spade 1, diamond
    0 — ranks irrelevant, exact tricks to win), premium bids (declare /
    reveal, only one player, priority and overcall rules), trumps
    (first deal no trump; then by the previous deal's successes —
    3 clubs, 2 hearts, 1 spades, 0 diamonds), follow-suit play, claims,
    and scoring (1/trick; contract 30/20/10 by how many made it;
    premium +30 declare / +60 reveal, paid to each opponent on
    failure; game 100 with the +100 premium; rubber of three games).
  - **2-player + dummy:** three hands of 12; the dummy's top three
    cards are dealt straight into the Dummy bid zone (its bid, unseen
    until the end), the dummy plays the other 9 from a public hand
    zone. Two seats only. Brief covers the pagat dummy rules: either or
    both live players may declare, neither may reveal (failed declare →
    the other live player AND the dummy score 30; both fail → dummy
    scores 60 extra); first deal is CLUBS trump (unlike the 3-player
    game), then the usual progression counting the dummy; who plays
    the dummy (non-dealer plays its first card third; thereafter the
    player who played its previous card, leading for it when it wins);
    the dummy scores like a player; dummy winning the game = a tie
    between the live players, and the extra-100 rule.
  - **Known limitation (stated in both briefs as a house note):** the
    engine has no hidden-information model, so hands and bid zones are
    face-up and visible to everyone — good-faith play (don't study
    other hands/bids until the deal ends or a player declares); the
    dummy's hand is face-up by design anyway. (Phase 4 addresses this
    with generic private player areas.)
- **Gallery:** a Ninety-nine tab with a fresh-deal state (all 36 cards
  in the hands) and a mid-game state (bids aside, two tricks won, a
  trick in the centre), rendered through the real board builder;
  gallery placements pinned against the real config.
- **Tests:** e2e PASS on Node AND wrangler (registry carries both
  games with their briefs; both tables deal the right cards to the
  right zones; dealt cards are the 36 unique pack cards with declared
  suit colours; geometry clean); deck 11 (new — 52 unique cards,
  suits/ranks/colours, the 36 pack); render 78 (71 + 7 playing-card);
  gallery 20; optimistic, polling, ghost, boardview (13), url-params
  all PASS.
- **Deploy:** manifest regenerated (29 assets — card-back.svg added),
  script-only deploy, deployment `2cdc7110b50a4475aa37f561ddf332aa`.
  Live-verified: GET / 200 app HTML; GET /api/setups lists all four
  games with the pagat brief; /render.js carries the playing-card face;
  the card-back asset serves 200. Existing tables untouched
  (t-771d4bc8, t-f3f08e80 identical to pre-deploy snapshots). Fresh open
  tables: **t-92d20fa5** (3-player, 12/12/12 dealt) and **t-eaeb901d**
  (dummy, 12/12 + dummy 9 hand / 3 bid).

## Private player areas (hidden hands) — 14 Dec 2026 (Phase 4)

Tyler: give players hidden areas — if cards are in another player's
area, you can only see how many cards are in their hand. This closes
the phase-3 known limitation for hands.

- **Config designation (generic data):** a zone may declare
  `private: '<seatId>'` — the seat that owns the area. The engine
  treats it as data, like `holds`; no game-specific code anywhere.
- **Server-side redaction (`shared/engine.js`, applied on every read
  path in BOTH servers):** `summarize`, the ledger read and the events
  feed now redact per reader (?as=, the identity every client and the
  GM connector already sends). Pieces inside a private area are
  returned IN FULL only to (a) the seat's holder and (b) the table's
  GM. Everyone else, anonymous included, gets a stub: { id, kind,
  label 'Face-down card', hidden: true, fromSupply, location } — the
  count survives, the identity does not (no label/rank/suit/bonus/cost
  anywhere in the payload; e2e asserts no hand label appears anywhere
  in an opponent's state or ledger payload). The stored state is never
  mutated — redaction builds per-reader copies.
  - Ledger/pending entries redact their prevState snapshots the same
    way, and actions that identify a hidden piece (in it, or moving
    into it, or a direct-prototype spawn into it) are scrubbed to
    "… spawned/moved/removed a face-down card". A card moved OUT into
    a public zone is fully visible there (it was played face-up); its
    log line stays scrubbed — conservative by design.
  - One subtler channel found by the tests: a stack supply's setup
    payload carries its whole stack, and with the known deal order
    that reveals every dealt hand. Stack contents in HISTORICAL
    payloads (ledger/pending actions + snapshots) are now stubbed for
    everyone but the GM (count + kinds survive). The LIVE state's
    stack is unchanged — the client's local fold deals from it, and in
    Ninety-nine it is empty once dealt. Pending/ghost folds consume
    the same redacted entries, so a submitted turn's snapshot cannot
    leak another player's hand either. GM connector reads are pinned
    to the GM's token username, so the GM keeps full reads with no
    connector change.
  - An unclaimed seat's area is hidden from everyone but the GM (no
    holder, no view).
- **Renderer:** a `hidden` piece draws the generic card back (CSS
  lattice + frame, `.piece.hidden-card`); a zone holding stubs titles
  itself with the count — "Player 2 — hand (7 cards)". Private hands
  render in the side region, separate from the shared board (the
  Ninety-nine hand zones carry no board placement).
- **Ninety-nine configs regenerated:** each live player's hand zone
  declares `private` for its seat and sits off-board; the dummy's hand
  declares none (face-up by design). Bid zones deliberately NOT
  flipped — Tyler scoped this phase to hands; bids remain public zones
  with the briefs' good-faith house note (a bid zone could take the
  same one-word designation later). The briefs' house notes were
  rewritten to match: hands are hidden now; a reveal is made by the GM
  announcing the hand by annotation. Splendor and tic-tac-toe configs
  unchanged (no private areas declared — redaction is a no-op there,
  all suites green).
- **Gallery:** the Ninety-nine tab gains the same hand from both
  sides, built as a real engine runtime and read back through the
  actual summarize() path: "Private hand — the owner's view" (faces)
  and "Private hand — an opponent's view" (five backs + "(5 cards)").
- **Tests:** e2e PASS on Node AND wrangler — redaction on every read
  path (owner full / opponent stubs with zero label leakage in state
  AND ledger / anonymous stubs / GM full / unclaimed seat hidden),
  movements into, out of and within a private area, the dummy hand
  public, private designations in the configs; render 83 (78 + 5
  hidden-face/title); gallery 22; deck 11; optimistic, polling, ghost,
  boardview (13), url-params all PASS.
- **Deploy:** manifest regenerated (29 assets), script-only deploy,
  deployment `4f3f3464a2764b50a898da9518c51e1d`. Live two-viewer check
  on scratch table t-d89080e1: as Tyler (P1 claimed) his 12 cards read
  in full; as Janelle and as anonymous the same hand is 12 stubs, and
  none of his card labels appear in either payload or in Janelle's
  ledger read. GET / 200. Existing tables untouched (t-771d4bc8,
  t-f3f08e80 identical to pre-deploy snapshots; the phase-3 Ninety-nine
  tables keep their snapshotted public-hand configs). Fresh open
  tables on the private-hands configs: **t-8c959f94** (3-player) and
  **t-994f7653** (2-player + dummy).

## Zone sort order — 15 Dec 2026

Tyler: for game setups, zones for cards can be given a sort order —
Splendor bought cards by colour, Ninety-nine hands by suit then rank.
Manual rearranging is explicitly NOT in scope (parked).

- **Designation (generic config data):** a zone may declare
  `sort: [keySpec, ...]` — an ordered list of keys read from each
  piece's own data. A keySpec is a field path ('points', 'bonus.gem',
  'suitOrder'; dotted paths read nested data) whose values compare
  naturally (numbers numerically, strings lexically), or
  `{ key, order: [...] }` declaring the canonical order of that key's
  values. Where a canonical order is numeric it can ride on the piece
  instead: the classic deck's prototypes (`setups/deck.mjs`) now
  declare `suitOrder` (clubs 0, hearts 1, spades 2, diamonds 3 — the
  Ninety-nine suit code, high first) and `rankOrder` (face value,
  J/Q/K/A = 11/12/13/14) alongside rank/suit/glyph/colour.
- **Application (`web/render.js` only):** `sortedPieces` /
  `compareBySort` are the whole mechanism — no engine, server or state
  change; sorting never rewrites stored state and never generates a
  movement. It applies in the two places a zone arranges pieces: the
  auto-arrangement grid (unpositioned pieces only — a piece with an
  explicit in-zone position is exempt, as it is from auto-arrangement)
  and the tight-card fan (which already re-lays every card by index).
  Pieces missing a key settle after pieces that carry it; a value
  absent from a declared order list settles after listed values; equal
  keys keep arrival order (stable). Ghosts keep their existing
  placement (they extend the fan / follow the grid as before). A piece
  landing in a sorted zone takes its sorted place on the next render,
  because every render sorts from state.
- **Bundled configs (regenerated):** Splendor bought-cards zones
  (`p1-cards`, `p2-cards`) declare
  `[{ key: 'bonus.gem', order: ['emerald','sapphire','ruby','diamond','onyx'] }, 'points', 'tier']`
  — colour in GEMS-table order, then ascending points, then ascending
  tier; a noble tile (no bonus) settles after the cards. Reserved
  zones, pools and the nobles row declare none. Ninety-nine (both
  setups): every hand zone — the dummy's public hand included —
  declares `sort: ['suitOrder', 'rankOrder']`; bid and won-tricks
  zones declare none and keep play order. Splendor card data is
  byte-identical; the Ninety-nine diff is exactly the two new fields
  on the 36 deck prototypes plus the hand declarations and notes.
- **Gallery:** the Splendor fixture zones mirror the declaration and
  the late-game state shows both bought rows grouped by colour (noble
  last); the Ninety-nine fixture cards carry the order indices, its
  hand zones declare the sort, and the mid-game state shows a
  scrambled hand rendered grouped by suit, ascending rank. Section
  notes updated to say so.
- **Tests:** e2e PASS on Node AND wrangler (325 assertions; +4 —
  both configs' declarations, bid/won/trick unsorted, dealt cards
  carrying the order indices); render 96 (83 + 13 sort: comparator,
  dotted paths, order lists, stability, missing-key-last, grid
  application + positioned exemption, fan application + a late-landing
  card taking its sorted place); gallery 25 (22 + 3 rendered-order
  pins); deck 15 (11 + 4 order tables); optimistic, polling, ghost,
  boardview (13), url-params all PASS.
- **Deploy:** manifest regenerated (29 assets), script-only deploy,
  deployment `2786ff0ca2ad4d59a28608c521307ba1`. Live-verified:
  GET / 200, GET /?table=t-771d4bc8 200, GET /gallery.html 200;
  served /render.js carries sortedPieces/compareBySort, /gallery.js
  the declarations. Scratch tables prove the read path: t-6d160425
  (Splendor — bought zones carry the spec, reserved none) and
  t-fe4c0b90 (Ninety-nine — hand sort declared, bid/won none; after
  claiming P1 as Tyler, all 12 dealt cards carry suitOrder/rankOrder
  and sort into suit groups, ascending rank). Existing tables keep
  their snapshotted configs — the declarations arrive with NEW
  tables; t-771d4bc8 and t-a5a8dc9e read back byte-identical to their
  pre-deploy snapshots.

## Seat-name labels — 15 Dec 2026

Board labels read "Player 1 — gem pool" even after Janelle sat down.
Now a claimed seat renames its areas: "Janelle — gem pool".

- **Designation (generic config data):** a component may declare the
  seat it belongs to — `seat: '<seatId>'`. A private player area's
  existing `private: '<seatId>'` names its owning seat in exactly the
  same way, so it implies the same ownership (`seatOfComponent` in
  `shared/engine.js` and `web/render.js` reads `seat` first, then
  `private`). The declaration is data; no game logic reads it.
- **Substitution (display-time, two homes):** while the owning seat
  is claimed, the claiming username stands in for the seat wherever
  the component's label is shown — the seat's label ("Player 1") is
  replaced inside the component label, or, for labels naming the seat
  by id ("P1 Prestige", "P1 Score"), the seat id as a whole word.
  (1) The renderer (`web/render.js`'s `componentDisplayLabel`) applies
  it to zone titles on and off the board and to counter rows, from
  the seats state on every render — a mid-game claim renames on the
  next render; unclaimed seats keep "Player N". (2) The engine
  (`shared/engine.js`'s `displayComponentLabel`) applies it when
  GENERATING action text (spawns, moves, removals, counter changes,
  component adds), so new ledger entries name the player; the stored
  component label never changes and historical entries keep the words
  they were written with.
- **Bundled configs (regenerated):** Splendor — each player's gem
  pool, bought-cards and reserved zones and prestige counter declare
  their seat. Ninety-nine (both setups) — each live player's hand,
  bid zone, won-tricks zone and score counter declare their seat (the
  hands already carried `private`); the dummy's components declare
  none and keep the Dummy name. Regeneration diffs verified: the
  events are identical apart from the new `seat` fields and notes.
- **Existing tables:** benefit only where the table's snapshot
  carries a declaration. The Ninety-nine tables from the
  private-hands deploy (t-8c959f94, t-994f7653) carry `private` on
  their hand zones, so their hand labels substitute as soon as a seat
  is claimed (their bid/won/score components predate the declaration
  and stay generic). Splendor tables (incl. t-a5a8dc9e) and
  tic-tac-toe (t-771d4bc8) carry no declarations — unchanged; the
  full naming arrives with NEW tables.
- **Tests:** e2e 333 assertions (325 + 8: both configs' declarations,
  dummy exclusion, generic text before a claim, named text after,
  counter naming, history not rewritten, stored label unchanged) PASS
  on Node AND wrangler dev; render 108 (96 + 12: seatOfComponent,
  claimed/unclaimed substitution, id-form labels, private-area form,
  map-form seats, rendered zone titles, hidden-count title, counter
  rows); gallery 25 (the private-hand pair now passes its summaries'
  seats, so the owner's section titles itself "Tyler — hand");
  deck 15, optimistic 44, polling 28, ghost 15, boardview 13,
  url-params 11 — all green.
- **Deploy:** manifest regenerated by `worker/build-web-assets.mjs`
  (29 assets), script-only deploy via `deploy-bgs.py`, deployment
  `9dd80e14d91b4887b030829fe72dfa4b`. Live-verified (browser-UA
  fetches): GET / → 200 app HTML; GET /?table=t-771d4bc8 → 200 app
  HTML; served /render.js carries componentDisplayLabel. Scratch
  table t-4ab95602 proves the live read/write path: a spawn into the
  P1 pool before any claim logged "alice spawned Emerald → Player 1
  — gem pool"; after Janelle claimed P1, "Janelle spawned Ruby →
  Janelle — gem pool"; the setup entry still reads "Player 1 — gem
  pool". No existing table's state was touched.

## Turn playback animation — 15 Dec 2026

When someone else's turn lands, the board no longer snaps: it plays
the turn back — pieces travel, spawns fade in, removals fade out,
counters tick.

- **Mechanism (`web/playback.js`, pure; `web/app.js` drives the DOM):**
  when a poll delivers NEW ledger entries, `planPlayback` picks the
  ones that play: completed (closed) entries, not admin, authored by
  someone other than the viewer, with at least one visual action
  (spawn / move / remove / counter change), arriving after page load
  — the client baselines the highest entry seq at first load and
  everything at or below it is history, never played — and not
  already played this session. A runner then folds the entry's
  actions in recorded order from its `prevState` snapshot through
  the shared client engine fold (`applyToSummary` over
  `web/engine.js`), rendering each intermediate summary through the
  ordinary render path (`effectiveSummary` serves the folded summary
  below the draft override). Each plan starts from its own prevState,
  so the viewer's own entry between two played turns is stepped over
  cleanly. A spawn folded from a redacted historical payload can
  carry stub piece data; `overlaySummaryPieces` lends it the adopted
  final state's data for that piece id (piece data never changes
  after spawn — only location moves), while pieces the final state
  itself holds face-down stay stubs.
- **Animation (app.js + render.js hooks + style.css):** moved pieces
  FLIP via screen-space `getBoundingClientRect` deltas converted
  back through the board surface's own scale, so zoom/pan is
  respected by construction; spawns fade/scale in (`.pb-spawn`);
  removals fade out as a fixed-position clone at the piece's last
  rect; counter changes tick the row's value from the engine's
  before-value to its after-value. render.js pieces and counter rows
  carry `data-piece-id` / `data-counter-id` for lookup. Timing:
  ~420ms per visual action, compressed for long turns so a whole
  entry stays under ~4.2s, floor 120ms.
- **Safety:** playback cancels and snaps to the adopted summary if
  the viewer acts (act/routeAction), if a poll delivers a newer
  state mid-playback (the fresh arrivals are marked seen — the snap
  already shows them), if history is rewritten (undo / forced
  resync re-baselines), or if a fold stops applying (runner reports
  `broken`). It never starts while the viewer holds a local draft
  with actions — the poll's render snaps under the draft and the
  turns are marked seen so they never replay stale. The viewer's
  own entries and page-load history never play.
- **Tests:** new `test/playback.test.js` — 25 assertions (step
  timing/compression/floor; visual-action set; planning exclusions:
  no-baseline, pre-load history, own, admin, open, no-visual,
  already-played; plan ordering; counterValue; the stub overlay;
  the runner over REAL engine entries — begin/step order, counter
  from→to, stepping over the viewer's own entry via prevState,
  exhaustion, cancel, broken-fold). Full suites green: e2e 333 PASS
  on Node AND wrangler dev; render 108, gallery 25, deck 15,
  optimistic 44, polling 28, ghost 15, boardview 13, url-params 11.
- **Deploy:** manifest regenerated by `worker/build-web-assets.mjs`
  (30 assets — the new `/playback.js`), script-only deploy via
  `deploy-bgs.py`, deployment `093d76a0ff254ca388066f20f6f8e6c1`.
  Live-verified (browser-UA fetches): GET / → 200 app HTML;
  GET /?table=t-771d4bc8 → 200 app HTML; served /playback.js carries
  planPlayback, /app.js carries maybeStartPlayback, /style.css
  carries the pb-spawn rules. No table state touched (the animation
  is entirely client-side; proofs were the synthetic-arrival tests).

## Directory pendingCount fix — 15 Dec 2026

Bug found live: the tables directory (GET /api/tables) reported
pendingCount 0 for t-e430e4a2 while a submitted turn (pending-5) was
genuinely waiting for the GM — and the hamburger menu's "waiting on
the GM" note read the same count, so players were misled too.

- **Root cause:** both directory handlers (worker + local) derived
  the row's count from `summarize().pending.length` — but the
  summary's pending LIST is filtered per viewer by design
  (`visiblePending`: anonymous readers see none, a player only their
  own, only the GM sees all). An anonymous or player directory read
  therefore counted 0 no matter what was actually waiting.
- **Fix (engine, one home):** `summarize()` now also carries
  `pendingCount` — `pendingTurnCount(runtime)`, a viewer-independent
  count of the entries actually awaiting a ruling (status 'pending'
  and closed, the same predicate the submission gates use; rejected
  turns and still-open drafts do not count). Both directory handlers
  read `s.pendingCount`. The response shape is unchanged, the
  filtered pending LIST is untouched (no leak of other players'
  turns — a bare count only), and every state read gains the same
  field additively.
- **Tests:** e2e +13 assertions (346 total): a GM table's directory
  row reads 0 fresh, 1 after a batch-path submission — anonymously,
  as the GM, and as another player who cannot see the entry itself —
  back to 0 after rejection, 1 again on a fresh submission, 0 after
  approval; the state summary carries the field beside the filtered
  list. PASS on Node AND wrangler dev; render 108, gallery 25,
  deck 15, optimistic 44, polling 28, ghost 15, boardview 13,
  url-params 11, playback 25 — all green.
- **Deploy:** manifest regenerated (30 assets), script-only deploy
  via `deploy-bgs.py`, deployment `2a6d063aefdc4f8d8cbda49cfcf29468`.
  Live-verified (browser-UA fetches): GET / → 200 app HTML;
  GET /?table=t-771d4bc8 → 200 app HTML; scratch GM table
  t-d8dfc946 proves the cycle live — directory 0, submit a turn via
  the batch path → directory pendingCount 1, approve → 0 (the first
  check ran into ~30s of edge propagation serving the previous
  deployment, which omits the key entirely; the re-check was clean).
  t-e430e4a2's row now reads 0 — verified correct at check time via
  the GM connector (no pending turns outstanding; pending-5 had
  been actioned since the bug was filed). No existing table's state
  was altered.

## GM section accordion — 15 Dec 2026 (Phase 1)

Tyler: "The game master section needs to be accordion and shrank by
default." The GM block on the table page (#gm-block: brief, pending
turns with approve/reject, pass-play) is now a collapsible accordion,
collapsed on every first visit.

- **Approach — button + region**, the page's one existing collapsible
  pattern (the hamburger menu is a button toggling a `hidden` region;
  `<details>` appears nowhere in the codebase). The `<h2>` now wraps a
  full-width toggle button (#gm-toggle, chevron + "Game master",
  aria-expanded / aria-controls); the block's existing contents moved
  unchanged into a body region (#gm-body, `hidden` in the static
  markup). Nothing inside changed functionally — pending list, brief,
  pass-play render and behave exactly as before once expanded. Only
  GM tables have the section; open tables are untouched.
- **State (new pure module `web/accordion.js`):** the open/closed
  choice lives in ONE state object created at page load; render()
  re-applies it (`applyGmAccordion`) on every pass, so the 3s/30s
  poll re-renders — which rebuild the body's contents — can never
  reset it, and if anything stomps the DOM the next render restores
  the viewer's choice. Default is CLOSED for every viewer: the state
  starts open only when this browser's localStorage holds the
  viewer's own earlier 'open' choice (key `bgs-gm-accordion`);
  missing/unreadable storage falls back to in-memory, still closed.
- **Tests:** e2e 352 assertions (346 + 6 served-wiring: toggle header
  + aria-expanded="false" + `id="gm-body" hidden` in the served page,
  app.js drives it via the accordion state, module served, styles
  served) PASS on Node AND wrangler dev; new `test/accordion.test.js`
  — 22 assertions (default closed on empty/garbage/unreadable
  storage, stored-'open' only, toggle + persistence, apply paints
  hidden/aria/chevron, re-apply after a simulated re-render stomp
  restores the choice, idempotent, null-element no-op); render 108,
  gallery 25, deck 15, optimistic 44, polling 28, ghost 15,
  boardview 13, url-params 11, playback 25 — all green.
- **Deploy:** manifest regenerated by `worker/build-web-assets.mjs`
  (31 assets — the new `/accordion.js`), script-only deploy via
  `deploy-bgs.py`, deployment `f759858f1d6a4522910602398044265c`.
  Live-verified (browser-UA fetches): GET / → 200 app HTML carrying
  the collapsed accordion markup; GET /?table=t-771d4bc8 → 200;
  /accordion.js serves createAccordion; /app.js carries the wiring;
  /style.css carries .accordion-toggle. No table state altered:
  t-771d4bc8 and t-e430e4a2 read back byte-identical to their
  pre-deploy snapshots.

## Splendor decks shuffle at creation — 15 Dec 2026 (Phase 2)

Tyler: "the decks need to be shuffled at the start of splendor."
Every Splendor game used to deal the identical cards, because the
setup file bakes a deterministic seeded shuffle and every table
snapshotted it. Now the shuffle is real, per game — and generic:

- **Declaration:** a stack supply in a setup config may declare
  `shuffle: true` (config data, documented in the engine header).
  Splendor's three tier decks declare it (generator + regenerated
  `setups/splendor.json`, flag-only diff). The noble deck does NOT —
  Tyler named the card decks, so the same three nobles still show
  every game; flagging that as his call to extend. Ninety-nine's deck
  declares nothing and deals identically every time, as before.
- **Mechanism (one home, `shared/engine.js`):** `createRuntime` —
  the creation path both servers call — first passes the setup
  script through `shuffledSetupEvents`, which Fisher–Yates-randomises
  the contents of each declared stack on a CLONED event (the shared
  setup object is never mutated). The script's own spawns then deal
  from the shuffled stack: slots get random cards, the remaining deck
  order is random, the full set is preserved exactly, and the stored
  state + the ledger's setup entry record the shuffled stack that
  was actually dealt. `validateSetup` still applies the file as-is
  (deterministic), and the generator's baked order is unchanged, so
  fixtures and the gallery are untouched.
- **Tests:** e2e 361 assertions (352 + 9: the declaration on the
  state components; a second Splendor table differing per tier with
  the full deck exactly once on both; two Ninety-nine tables dealing
  identically) PASS on Node AND wrangler dev — one wrangler run
  flaked once on the unrelated directory-pendingCount assertion
  (Miniflare directory fan-out under load); the clean re-run passed
  all 361. New `test/shuffle.test.js` — 28 assertions (two creations
  differ per tier; full-set multisets; the setup entry's recorded
  stack minus the deal IS the stored deck, and its top four are the
  slot cards; the setup object is never mutated; stripping the
  declaration restores the file's exact baked deal; the noble deal
  stays deterministic). All other suites at their counts (accordion
  22, render 108, gallery 25, deck 15, optimistic 44, polling 28,
  ghost 15, boardview 13, url-params 11, playback 25).
- **Deploy:** manifest regenerated (31 assets — web/engine.js
  refreshed from the shared engine; the not-yet-wired Games page
  files were held out of this deploy), script-only via deploy-bgs.py,
  deployment `a090f02810ab4b10926574e957285c9e`. Live-verified:
  GET / → 200; two scratch Splendor tables created via the live API
  (t-97234895, t-6272df78) differ in all three tiers' orderings with
  identical full sets (40/30/20) and identical nobles; existing
  tables t-771d4bc8 and t-e430e4a2 read back byte-identical to their
  pre-deploy snapshots. In-progress games keep their decks — the
  shuffle only ever runs at creation.

## Games list page + table deletion + hamburger link — 15 Dec 2026 (Phase 3)

Tyler: "I need a little admin screen for clearing out any old games.
Order them by last active time (recent at the top). Instead of
putting the whole list in the hamburger, that should be a link in
there." — then clarified: "Not even admin, really, games list, but
make it admin view by default."

- **Games page (`/games.html` + `web/games.js`):** titled "Games",
  linked from the hamburger as "Games". It lists every table from
  GET /api/tables in its management form by default — no mode toggle:
  each row shows the setup name, seated players, GM + current turn +
  waiting count where they exist, the table id, a link into the game
  (carrying ?user= when the viewer is one of its players), the
  last-active time ("3h ago", exact local time on hover), and a
  Delete control. Order is lastActivityAt descending via the pure
  `sortTables` in new `web/gameslist.js` (relative-time wording lives
  there too). Deleting always takes two taps — Delete arms a
  per-row "Confirm?"/Cancel; a select-all + "Delete selected (n)"
  bulk control arms the same way. A successful delete removes the
  row in place; the page never reloads. No login, consistent with
  the rest of the app — the page is reachable by URL like the
  gallery, and the endpoint only acts on an explicit DELETE.
- **Deletion (`DELETE /api/tables/:id`, both servers):** local —
  drops the in-memory table entry (its whole record), so the
  directory row and every read go together; a missing table 404s via
  the existing lookup. Worker — existence is the D1 `tables` row
  (404 when absent); the worker first calls the table's DO on a new
  internal `/delete` route, which `storage.deleteAll()`s every key
  and drops the in-memory runtime, then removes the D1 row — so the
  table leaves the directory and direct reads 404 (the DO can never
  serve it again). No GET-based deletion anywhere.
- **Hamburger:** the inline in-progress tables list (fetched on menu
  open) is REMOVED — `openMenu` and `#menu-tables` are gone; the
  menu is now three links (New game, Component gallery, Games) and
  the button simply toggles it. Outside-click/Escape close as before.
- **Tests:** e2e 373 assertions (361 + 12: scratch table listed →
  DELETE 200 → gone from directory → direct read 404 → re-delete a
  clean 404 → never-existed a clean 404 → other tables untouched;
  Games page served with its script, sorting via the shared helper,
  menu carries the Games link and no menu-tables, served app.js has
  no menu list code) PASS on Node AND wrangler dev. New
  `test/gameslist.test.js` — 11 assertions (sort desc, nulls last,
  input unmutated, relative-time buckets). All other suites at their
  counts (accordion 22, shuffle 28, render 108, gallery 25, deck 15,
  optimistic 44, polling 28, ghost 15, boardview 13, url-params 11,
  playback 25).
- **Deploy:** manifest regenerated by `worker/build-web-assets.mjs`
  (34 assets — /games.html, /games.js, /gameslist.js added),
  script-only via `deploy-bgs.py`, deployment
  `073942a00daf44bbb904ac0c4e5b1a46`. Live-verified (browser-UA):
  GET /, GET /?table=t-771d4bc8 and GET /games.html all 200; the
  index carries the Games link and zero menu-tables; end-to-end on a
  scratch table (t-bf942eb9): created live → sat atop the
  lastActivityAt-desc order (32 rows) → DELETE returned 200 →
  direct read 404 → directory back to 31 rows. No pre-existing table
  was deleted or altered: t-771d4bc8 and t-e430e4a2 read back
  byte-identical to their pre-deploy snapshots.

## Splendor nobles + Ninety-nine pack shuffle at creation — 15 Dec 2026

Tyler: "nobles to be shuffled too of course. That's the game setup" —
and the principle is general: a card game's pack shuffles as part of
setup. Follow-up to the tier-deck shuffle (deployment a090f028); the
mechanism is unchanged (`shuffledSetupEvents` in shared/engine.js).

- **Splendor:** the noble deck now declares `shuffle: true` too
  (generator + regenerated setups/splendor.json; flag + meta-note
  diff only, card/noble data byte-identical). Each new table draws
  its three face-up nobles at random from the ten, in random order.
- **Ninety-nine (both setups):** the classic deck supply declares
  `shuffle: true` (generator + regenerated ninety-nine.json /
  ninety-nine-dummy.json; flag + meta-note diff only, the deck
  definition itself unchanged). Hands are no longer identical every
  game.
- **Gallery/fixtures:** untouched — the shuffle lives at table
  creation, never in the setup files; the gallery renders as before
  (gallery suite green, fixtures self-contained).
- **Tests:** e2e 376 assertions (373 + 3 net: the noble declaration,
  noble draw differing with the full pool of ten on both tables, the
  Ninety-nine identical-deal assertion replaced by different-hands +
  full 36-pack on both, read as the GM since hands are private) PASS
  on Node AND wrangler dev; shuffle 48 (28 + 20: noble declaration,
  full-ordering difference, full-pool permutations, the draw varying
  across six tables, the setup-entry invariant for the noble stack,
  the Ninety-nine declaration + different hands + full pack exactly
  once + 12-per-hand + empty deck, the dummy declaration + full
  pack); render 108, gallery 25, deck 15, accordion 22, gameslist 11,
  optimistic 44, polling 28, ghost 15, boardview 13, url-params 11,
  playback 25 — all green.
- **Deploy:** manifest regenerated (34 assets), script-only via
  deploy-bgs.py, deployment `a8e596c952ec4dfbb4c2bf64ec7af564`.
  Live-verified (browser-UA): GET / → 200; two scratch Splendor
  tables (t-0f1d0f41, t-4b8e4168) dealt different nobles — 9/2/3 vs
  3/10/1 — each holding the full pool of ten exactly once (3 dealt +
  7 stacked, no overlap); two scratch Ninety-nine tables
  (t-b96cc50b, t-601f4b24) dealt different hands, each the full
  36-card pack exactly once. Existing tables untouched: t-771d4bc8
  and t-e430e4a2 read back identical in pieces, markers, seats,
  components and eventCount against their pre-deploy snapshots.

## Turn playback fix — the prevState shape boundary — 15 Dec 2026

Playback never fired in live play (Tyler, on t-0287ee4d: "when a turn
comes through, everything just updates without the fun"). The pure
planner and runner were fine; the break was in the wiring between the
server payload and the runner.

- **Root cause:** a ledger entry's `prevState` is an ENGINE STATE —
  `components` and `seats` as id-keyed maps — because that is what
  the server stores and sends. `maybeStartPlayback` fed it straight
  to the runner, but the fold (`applyToSummary`) and `render()` both
  speak SUMMARY (arrays). `runner.begin()` therefore handed render()
  a "summary" whose `components.filter(...)` threw a TypeError —
  inside poll(), whose call sites swallow errors — AFTER the plans
  had already been marked played and AFTER poll() had rendered the
  adopted state. Every arrival died the same silent death: the board
  snapped to the final state, no animation, nothing in the console
  Tyler would ever see. (Had it survived render, the first fold
  would have thrown the same way in `summaryToState`.)
- **Why the tests missed it:** `test/playback.test.js` built its
  "client-shaped entries" by hand-converting each prevState with
  `stateToSummaryFields(...)` — the fixture performed the conversion
  the real client never did, so the wired path (raw server payloads
  → planner → runner) was never exercised.
- **Fix:** `web/playback.js` exports `planSummary(prevState,
  baseSummary)` — the entry's state fields laid over the viewer's
  adopted summary (which supplies gmMode, brief, pending, etc.) —
  and `maybeStartPlayback` runs every plan's prevState through it
  before creating the runner. Reproduced first against the REAL
  ledger payloads of t-0287ee4d as Tyler: without the conversion the
  pipeline throws `components.filter is not a function`; with it,
  Matt's buy (7 payment removals + the card move) and the GM's
  refill entry (deck spawn + prestige counter 0→1) play all 10
  steps and the runner completes unbroken.
- **Tests:** playback 32 (25 + 7 new "wired path" assertions driving
  RAW runtime entries — map-shaped prevState pinned — through plan →
  planSummary → runner, exactly as app.js wires it); e2e PASS on
  Node (376) and on a clean wrangler-dev re-run (382 — two earlier
  wrangler runs flaked on unrelated directory/end_turn assertions
  under heavy parallel load from a concurrent build's suites; the
  flaked directory cycle was also verified by hand, 0→1→0). All
  unit suites green: render 108, gallery 25, deck 15, optimistic 44,
  polling 28, ghost 15, boardview 13, url-params 11, accordion 22,
  shuffle 48, gameslist 11.
- **Deploy:** manifest regenerated (34 assets), script-only via
  deploy-bgs.py, deployment `cdab071c8f604c80abbd1913b7702f36`.
  Live-verified (browser-UA): GET / → 200, GET /?table=t-771d4bc8 →
  200; served /playback.js carries planSummary and served /app.js
  the conversion call. Live two-viewer proof with the SERVED
  modules: scratch GM table t-6ebe39e9 — vera baselines at load,
  ollie submits a spawn, GM approves, vera's poll (events feed +
  incremental ledger merge) plans ollie's entry and the runner
  plays the spawn step to completion, unbroken. No browser exists
  in this environment, so the FLIP/CSS half was not re-observed
  visually; the break and the fix are entirely in the data path
  upstream of it. t-0287ee4d was only ever read, never altered
  (20 entries, unchanged).

## "Submitted a move" ledger note on GM tables — 15 Dec 2026

Tyler wants immediate feedback in the ledger around GM rulings:
"<name> submitted move. GM thinking. Then the GM's final say." The
thinking/final-say beats are GM behaviour (annotations); this change
is the first beat, which must be immediate, so it lives in the app.

- **What:** on a successful submit-turn (either path — the batch
  endpoint, or end-turn carrying a pending batch), the server
  appends a public ledger note: a standalone entry, opened and
  closed in the same instant (the seat-claim admin-entry mechanics,
  via a new `appendLedgerNote` helper in shared/engine.js), holding
  one annotation action `{text: "<username> submitted a move",
  signal: 'turn_submitted'}` — mirroring the end_turn signal so
  clients can style/filter it later. Both servers share the engine,
  so both paths are covered; the worker persists on non-duplicate
  submissions (a duplicate submit returns earlier and never
  re-announces).
- **Invariants:** the note never opens, closes or merges with any
  turn — the pending entry lives untouched in runtime.pending and
  folds over the pre-note state; approving folds the turn in after
  the note, rejecting leaves the note standing (it records that a
  submission happened); the note carries only the submitter's name
  (no action details), so redaction is a non-issue; undo can revert
  the note entry alone like any closed entry and can never reach
  the pending turn through it. Playback ignores it — an
  annotation-only entry has no visual actions, and the playback
  suite now pins that with a note-shaped entry.
- **Tests:** e2e 382 assertions (376 + 6: the note's presence, exact
  text/signal/closed shape, identical reads for submitter, opponent
  and anonymous, its presence in the events feed, survival across a
  rejection, and a second submission leaving exactly two notes with
  the second ordered before its approved entry) PASS on Node AND
  wrangler dev; playback 26 (25 + 1); shuffle 48, render 108,
  gallery 25, deck 15, boardview 13, accordion 22, gameslist 11,
  optimistic 44, polling 28, ghost 15, url-params 11 — all green.
  One existing assertion (the incident-replay undo check) had its
  ledger counts re-captured after Janelle's submission, since her
  note legitimately adds an entry the undo attempts must preserve.
  Note: the first wrangler run of this phase failed three
  directory-read assertions; the cause was the accumulated local
  Miniflare state (217 MB of test tables slowing the directory
  fan-out), not the change — after the documented clean-slate reset
  (delete .wrangler/state, re-apply the local schema) the full
  suite passed clean.
- **Deploy:** manifest regenerated (34 assets), script-only via
  deploy-bgs.py, deployment `568e901c61da4306b8c7c70181d0e49e`.
  Live-verified (browser-UA): GET / → 200; scratch GM table
  t-88b59f5a — ana's submission immediately appeared in an
  anonymous ledger read as entry seq 4, a closed entry holding
  exactly `{text: 'ana submitted a move', signal: 'turn_submitted'}`;
  after the GM approved (folded in as seq 5), the note still stands.
  Existing tables untouched: t-771d4bc8 and t-e430e4a2 read back
  identical in pieces, markers, seats, components and eventCount
  against their pre-deploy snapshots.

## Dice support + Yahtzee test setup — 15 Dec 2026

- **The die (generic):** a piece is a die when its prototype declares a
  LIST of faces (`faces: [...]`); the piece's state holds the INDEX of
  the face currently up (`face`, normalised at spawn from the
  prototype's declared face or 0). A d6 is the list [1,2,3,4,5,6];
  faces may be primitives or objects ({ label, value?, image? }) — the
  model never hardcodes a side count, so custom dice are a config
  change, not a code change. A prototype whose `faces` is present but
  not a non-empty array fails setup validation. The renderer draws a
  die as a rounded square showing the current face's label centred
  (an image when the face declares one; a supply template, which has
  no current face, shows the die's own label). No pip art. Dice move,
  spawn, sit in private zones (redacted like any piece) and sort like
  any other piece — unsorted unless a setup declares an order.
- **Rolling (server-side, committed, cup-only):** any zone currently
  holding at least one die shows a "Roll N dice" control (render.js,
  via env.rollDice). It POSTs /api/tables/:id/roll { actor, zone,
  idempotencyKey } — the request names only the zone; the engine's
  rollDiceInZone finds the dice in that zone, generates each result
  with server-side randomness, and appends a STANDALONE closed ledger
  entry holding one `dice_rolled` action { zone, rolls: [{ pieceId,
  face }] } with the readable text "Tyler rolled 5 dice in Dice cup:
  3, 5, 2, 6, 4". The entry is not flagged admin (other players watch
  it land; playback presents it as a tumble of exactly the rolled
  dice). A roll is instant on every table — no draft involvement, no
  seat/marker gate, no GM approval — and an idempotent retry returns
  the original roll. Anti-cheat: appendAction and submitTurnBatch both
  REFUSE the dice_rolled type, so the roll operation is the only way
  the action enters a ledger and results can never be client-chosen; a
  zone with no dice is refused cleanly; dice outside the named zone
  are never touched. A roll whose dice sit in a private area is
  scrubbed for readers who may not see it (results stripped; playback
  folds it silently). The rolling client tumbles the dice (faces
  shuffle through each die's own face list) and settles on the
  server's faces via the post-action poll.
- **Undo transparency (Tyler's amendment, replacing an earlier
  no-undo design):** a roll CAN be undone like any other entry — the
  faces revert with the entry's prevState. But undoing an entry that
  contains a dice_rolled action appends a permanent ledger note
  (annotation, signal 'roll_undone'): "Tyler undid their roll in Dice
  cup — the dice had shown 3, 5, 1, 6, 5" — so roll → undo → re-roll
  is obvious in any ledger read, the GM connector's included. Rolls
  are standalone entries, never part of a turn entry, so undoing a
  whole turn can never remove or alter a roll; the trace appears only
  when undo walks back to the roll entry itself. Both properties are
  pinned by tests (engine suite + e2e, the turn-undo pin over HTTP on
  a GM table: roll → submit → approve → GM undoes the turn → the roll
  entry is byte-identical and the die sits back in the cup still
  showing its rolled face, with no trace note anywhere).
- **Gallery:** a "Dice — the cup" section on the Components tab: a
  real engine runtime deals five dice into a cup zone, rendered
  through the real zone builder, and its Roll button calls the
  engine's own rollDiceInZone — the gallery cup genuinely rolls, and
  the line under it shows the ledger entry the roll recorded (the
  gallery header's "fixtures are inert" note now carves out this one
  labelled exception).
- **Yahtzee setup** (setups/yahtzee.json, registered in the worker;
  the local server picks it up from the directory): 2 players, a dice
  supply dealing five d6 into a "Dice cup" zone, per-player held-dice
  zones (holding = moving dice out of the cup; the cup roll only
  rolls what is in it), one score counter per player. Deliberately no
  category scorecard — the GM brief carries the turn structure (up to
  three cup rolls per turn, hold between rolls, announce a category;
  categories/scores tracked by the GM via annotations and the
  counters; an undone roll still counts toward the three).
- **Tests:** e2e 416 assertions (382 + 34: registry/brief, the deal,
  the roll endpoint and its entry shape, second-viewer faces,
  idempotent retry, forged dice_rolled refused, hold-and-roll
  isolation, empty-zone refusal, undo + trace + re-roll sequence, the
  GM-table turn-undo pin, served wiring) PASS on Node AND wrangler
  dev; new test/dice.test.js 37 (the engine-level pin set incl.
  foldLog/replay exactness across rolls and the trace); playback 33
  (26 + 7: visual predicate incl. the redacted-roll case, and the
  wired runner path landing on the recorded faces); render 117
  (108 + 9: die rendering incl. label/image faces, supply template,
  Roll control presence/wiring/absence); gallery 28 (25 + 3: the
  section count 34 → 35 and the gallery cup's real roll); shuffle 48,
  deck 15, boardview 13, accordion 22, gameslist 11, optimistic 44,
  polling 28, ghost 15, url-params 11 — all green.
- **Deploy:** manifest regenerated (34 assets — no new files),
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `5a65b33f3d174b2ea2840cebb60174a2`. Bindings read back (DB → bgs,
  TABLE → TableObject). Live-verified (browser-UA): GET / → 200;
  /api/setups lists Yahtzee with its brief; the served render/app/
  playback/gallery carry the new code. The amended Yahtzee loop ran
  live on scratch table t-d0b53ce0 (deleted afterwards): 5 dice in
  the cup → roll (1, 3, 6, 1, 1; state matched; entry recorded) →
  hold 2 out, end turn, roll (only the 3 in the cup changed: 2, 6,
  3; held dice untouched) → roll a third time (3, 2, 1), undo it
  (faces reverted to roll 2's; ledger gained "Tyler undid their roll
  in Dice cup — the dice had shown 3, 2, 1") → roll again (4, 4, 5)
  with the trace standing immediately before it in the ledger → a
  second viewer (?as=Matt) saw the new faces. A fresh unplayed
  Yahtzee table stands as proof: t-a00e18e7. Existing tables
  untouched: t-771d4bc8 (eventCount 17), t-e430e4a2 and t-0287ee4d
  read back healthy with their games in progress.

## Scorecard component + Yahtzee scoring on the card — 15 Dec 2026

- **The scorecard (generic):** a new component kind, `scorecard`. Its
  prototype declares `rows`: an ordered list of `{id, label}` fillable
  rows and `{id, label, sum: true}` SUM rows. Columns are the table's
  SEATS — one per seat, headers by the seat-name rule (claimed seat →
  username, unclaimed → its "Player N" label). Cell state lives on the
  component: `cells` maps rowId → seatId → free TEXT (a score, "—",
  "0", a note — never validated as a number). A sum row's value is
  DISPLAY-TIME computation over the numeric fillable cells above it in
  the same column (blank/non-numeric count as 0); totals are never
  stored and never move. Setup validation refuses, in the established
  style: no rows, a row without id/label, duplicate row ids, and a sum
  row with no fillable rows above it. Pieces cannot be placed in a
  scorecard.
- **The movement:** `scorecard_cell_set` { scorecardId, row, seat,
  text } — a normal movement in every respect: recorded in the ledger
  with actor and readable text (`Tyler set "Chance" for Tyler on
  Scorecard to "18"`, overwrites note `(was "…")`, empty text clears),
  part of a player's turn draft on GM tables (submitted, checked and
  approved like any other action — NOT an instant action like dice
  rolls), played back for other viewers (the step names the cell; the
  presenter flashes it), and undone like any other movement. No
  per-seat edit permissions — freedom of play, as everywhere.
- **Rendering:** a compact grid (row labels left, seat columns across
  the top), fillable cells as text inputs with the numeric keyboard
  hint, committing on change only when the value actually changed; sum
  rows bold, tinted, not editable. An in-progress cell edit (focus,
  text, caret) survives the board's re-renders, like the optimistic
  machinery's protection of in-flight work. The board page renders
  scorecards stacked with the other board components, so a setup can
  place one with `at` or in the plain component flow.
- **Yahtzee:** the two per-player score counters are replaced by ONE
  scorecard — the 13 categories plus Upper Bonus as fillable rows
  (the 35-point rule stays Yahtzee logic; the engine does not compute
  it) and a Total sum row. The GM brief now has the player fill their
  category cell in their own column as part of the submitted turn,
  the GM verify the figure against the final dice before approving,
  and notes the Total sums itself. Existing Yahtzee tables keep their
  snapshotted counters (verified live: t-a00e18e7 still carries
  p1-score/p2-score and no scorecard).
- **Gallery:** a "Scorecard" section (36 sections now) rendered
  through the real scorecardEl — a small card (Ones/Twos/Chance +
  Total) over fixture seats, one claimed ("Tyler"), one not. Edits
  are local to the fixture and the Total re-sums in place; the
  section note says so honestly (the dice cup remains the one live
  exception).
- **Tests:** e2e 433 assertions (416 + 17: the card's shape in the
  Yahtzee state, an open-table edit seen by a second viewer with its
  ledger text, the full GM flow over HTTP — submit with a cell,
  invisible until approval, pending text for the GM, approval making
  it public for both viewers, a second category, undo reverting the
  cell — and served wiring) PASS on Node AND wrangler dev; new
  test/scorecard.test.js 33 (rows validation, Yahtzee card shape,
  set/overwrite/clear + ledger wording, refusals, pieces refused,
  replay/foldLog exactness, the engine-level GM draft→approve→undo
  flow); playback 39 (33 + 6: the visual predicate and the wired
  runner path landing on the recorded cell text); render 126
  (117 + 9: cell numbers, sum semantics incl. rows below an earlier
  sum row, headers, inputs, commit-on-change-only); gallery 32
  (28 + 4: section count 35 → 36 and the fixture's local re-sum);
  dice 37, shuffle 48, deck 15, boardview 13, accordion 22,
  gameslist 11, optimistic 44, polling 28, ghost 15, url-params 11
  — all green.
- **Deploy:** manifest regenerated (34 assets — no new files),
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `f975d6df6e1e4d74bf33d5e765608b65`. Bindings read back (DB → bgs,
  TABLE → TableObject). Live-verified (browser-UA) on scratch GM
  Yahtzee table t-3cc73969 (deleted afterwards): seated Tyler (P1)
  and Matt (P2), GM passed play; roll 6,2,6,3,1 → Tyler submitted
  Chance "18" as his turn → Matt's view showed no cell while it
  waited → the GM's pending view carried `Tyler set "Chance" for
  Tyler on Scorecard to "18"` → approved → both viewers saw
  Chance 18 and the served renderer's own scorecardSum computed
  Total 18 from the live cells; second roll 5,1,5,5,3 → Twos "0"
  submitted and approved, Total still 18 → GM undo → Twos blank
  again, Total back to 18, Chance standing. Existing tables
  untouched.

## Physical dice-cup flow — dump rolls + instant dice handling — 15 Dec 2026

- **The design (Tyler's, after the Yahtzee playtest):** the approval
  round trips WITHIN a turn were the friction — every hold was a
  submit→approve cycle, and a hold left only in a local draft could
  be silently re-rolled by the next cup roll, because the roll reads
  server state. The fix is physical, not modal: "When the roll
  happens they should already be dumped out into a zone. Put dice in
  cup, shake, dump contents of cup into a zone." The submit→rule flow
  itself is unchanged — a turn still faces the GM exactly once, at
  the end. (A broader "live play mode" was proposed and rejected by
  Tyler the same day; nothing of it shipped.)
- **Dump target (generic):** a zone may declare
  `rollsInto: '<zoneId>'` in its config — where its dice land when
  rolled. Setup validation (a post-pass over the folded setup, so the
  target may be declared after the cup) requires the target to exist
  and be a zone, and rollsInto on a non-zone component is refused.
- **The roll dumps the cup:** the roll operation stamps the cup's
  rollsInto into the recorded `dice_rolled` action; the fold sets
  each die's face AND moves it into the target zone in the same step
  — one standalone, closed, non-admin ledger entry, worded
  "Tyler rolled 5 dice in Dice cup and dumped them into Dice tray:
  5, 2, 3, 1, 3". All prior roll properties stand: server-side
  results only, never part of a draft, idempotent retries return the
  original roll, an empty cup is refused, and undoing a dump-roll
  restores the entry's prevState — dice back in the cup with their
  previous faces — with the `roll_undone` trace note still naming the
  reverted results. A cup without rollsInto is byte-for-byte the old
  behaviour (faces change in place, no target in the record).
  Redaction extends to the dump: a roll whose dice land in a private
  area the reader cannot see is scrubbed like a roll made there.
  Playback: the fold lands the dice in the tray with their new faces,
  and the presenter now FLIPs each die from its captured position (as
  piece_moved steps already did) before the tumble — other viewers
  see the dice travel to the tray; the roller keeps the tumble.
- **Instant dice handling on GM tables:** a player's `piece_moved`
  naming a DIE (by the current state's prototype) is diverted inside
  appendAction to a new appendInstantAction — its own standalone,
  closed, non-admin entry, visible to everyone at once, never held
  in the local turn draft, never pending. The client mirrors it:
  routeAction sends die moves straight to the server (confirmed
  round trip, like the roll — no local ledger synthesis to diverge),
  and a draft open at the time is rebased (re-folded over the new
  public state) on the next poll, so the draft overlay can't paint
  the die back where it was. Moving any NON-die piece keeps the
  draft→submit→approve path exactly (pinned by regression tests at
  engine and HTTP level); the GM's own moves and open tables are
  unchanged. This kills the playtest trap: a hold is on the server
  the moment it happens, so a subsequent cup roll can never re-roll
  it — a roll only ever touches the dice physically in the cup.
- **Yahtzee setup:** a "Dice tray" zone added; the "Dice cup"
  declares `rollsInto: 'tray'`; the per-player held zones stay. The
  GM brief now describes the physical flow (dice to roll go in the
  cup, Roll dumps them into the tray, keepers move tray → held zone,
  the rest go back in the cup, three rolls max, then the scorecard
  cell is filled and the turn submitted — one GM ruling per turn).
  Existing tables keep their snapshots (verified live: the Splendor
  game t-0287ee4d loads intact, prestige 0–1 as it stood).
- **Gallery:** the dice fixture's cup declares rollsInto and a tray
  zone sits beside it; pressing Roll re-faces the dice and moves
  their elements into the tray in place, with each zone's Roll
  control naming the dice it currently holds. (The gallery test's
  DOM shim gained faithful appendChild move semantics — a node has
  one parent — which the dump's element move relies on, as the real
  DOM provides.)
- **Tests:** e2e 444 assertions (433 + 11 net: the Yahtzee section
  now runs the physical flow over HTTP — dump on roll, tray holds,
  returns to the cup, undo restoring cup + faces, the GM pin landing
  back in the tray — plus a new block pinning instant die moves over
  HTTP: one event, standalone entry, second viewer sees the hold,
  nothing pending, non-die post still refused; and served-wiring for
  the client's instant route) PASS on Node AND wrangler dev; new
  test/dicecup.test.js 28 (validation incl. order independence, the
  atomic one-entry dump, replay/foldLog exactness, no-target
  unchanged, dump undo restoring place + faces, instant die moves
  incl. idempotent retry and second-viewer visibility,
  roll-after-hold, the non-die regression, private-tray redaction);
  dice 43 (37 + 6 net, reworked to the tray flow); playback 45
  (39 + 6: the wired dump path — the fold lands every die in the
  tray on its recorded face); gallery 33 (32 + 1: the fixture dump);
  render 126, scorecard 33, shuffle 48, optimistic 44, polling 28,
  ghost 15, deck 15, boardview 13, accordion 22, gameslist 11,
  url-params 11 — all green.
- **Deploy:** manifest regenerated (34 assets — no new files),
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `d6ae016f59414e22a06ec36cdd112508`. Bindings read back (DB → bgs,
  TABLE → TableObject). Live-verified (browser-UA) on scratch GM
  Yahtzee table t-a4b96d88 (deleted afterwards): seated Tyler (P1)
  and Matt (P2), GM passed play; the cup showed rollsInto 'tray'
  with 5 dice in the cup and the tray empty → Roll → one ledger
  entry "Tyler rolled 5 dice in Dice cup and dumped them into Dice
  tray: 5, 2, 3, 1, 3", cup empty, tray holding all five → 2 keepers
  moved tray → held zone as plain events (no submission): Matt's
  state read showed both held at once, nothing pending → 3 returned
  to the cup, Roll → only those 3 moved and re-faced (5, 5, 6),
  keepers untouched → Chance filled with the true total (23) and
  submitted → GM approved via the connector → the cell public in
  Matt's view; one ruling for the whole turn. The full ledger read
  back in the physical order: setup, seats, marker, dump, two hold
  entries, three return entries, dump, submission note, approved
  scoring entry. Existing tables untouched.

## Sealed rolls + private turns on GM tables — 15 Dec 2026

Tyler's correction to the dice-cup build above, the same day: "The
other player shouldn't see everything until the turn submitted. It's
the animations that should do the job of showing what happened." The
instant die-move diversion is GONE; on GM tables a player's whole
turn — dice included — is private until submitted, and rolls seal.

- **Engine (`shared/engine.js`):** new runtime fields `sealedRolls`
  + `nextSealedRollSeq` (createRuntime / restoreRuntime with
  defaults / foldLog). New `sealRoll(runtime, input)`: GM tables
  only, never the GM; the request names the cup zone and the dice in
  it PER THE PLAYER'S LOCAL DRAFT (`pieceIds`; omitted → the dice in
  the zone in current state); the server generates the faces NOW,
  resolves the cup's `rollsInto` from the setup config, and stores
  `{rollId, actor, zone, rollsInto, results, createdAt, consumed,
  consumedBy, key}` — public state and ledger untouched. Idempotent
  per key (a retry returns the original record). New
  `rollIsSealed(runtime, actor)` is the one decision both servers'
  /roll routes ask; `rollDiceInZone` refuses the sealed case
  outright so no caller can make a player's GM-table roll public.
  `submitTurnBatch` accepts a `dice_rolled` ONLY as
  `{ payload: { rollRef } }`: the record must exist, belong to the
  submitter, be unspent, and be referenced once per batch; it is
  EXPANDED at fold time into the full recorded action (recorded
  faces, dump target) at its sequence position, and marked consumed
  only once the whole batch applies — a refused batch spends
  nothing; a GM-REJECTED turn leaves its rolls consumed (the GM saw
  them; resubmission rolls afresh). Inline results, unknown,
  cross-player, consumed or twice-referenced rolls refuse the batch
  whole. `summarize` gains `sealedRolls` ONLY for entitled viewers
  (the GM: all; a named player: their own, possibly empty; anyone
  else: field absent) via `visibleSealedRolls`. Sealed rolls never
  touch `lastActivityAt`, the events feed or the ledger. Undo of an
  approved turn containing a materialised roll reverts it WITH the
  turn and fires the existing `roll_undone` trace; the sealed
  record stays, consumed. Undo's idem rebuild preserves seal keys.
- **Servers:** both /roll routes branch on `rollIsSealed` (response
  gains `sealed` / `rollId`; nulls for public rolls); the Durable
  Object persists the two new runtime keys (tables persisted before
  this deploy restore with none). Open tables are byte-for-byte the
  old behaviour; the GM's own rolls stay public.
- **Client:** `draftApply` honours an explicit `event.wirePayload`
  (defaults to the payload). In draft mode the Roll control runs
  `sealedDraftRoll`: collect cup dice from the DRAFT state, POST
  /roll with their ids, fold the returned faces into the draft as a
  `dice_rolled` whose wire payload is only `{ rollRef }` (so
  localStorage persistence and undo/redo carry the reference), then
  tumble locally. `isInstantDieMove` / `instantDieMove` /
  `rebaseDraft` are deleted; die moves route through the draft like
  every other piece. Playback is unchanged — on approval the other
  viewer's client animates the whole turn (dump FLIP + tumble
  included), which is how they learn what happened.
- **Yahtzee brief** rewritten to the private-turn flow (sealed
  rolls, count every sealed record toward the THREE — including
  discarded drafts — never describe an unsubmitted turn); meta
  notes updated. Existing tables keep their snapshotted brief.
- **GM connector:** no helper change needed — `get_state` passes
  the summary through, so `sealedRolls` surfaces for the GM;
  CONNECTOR.md gained a "Sealed rolls (GM tables)" section.
- **Tests:** e2e 446 assertions PASS on Node AND wrangler dev (the
  GM Yahtzee pin + instant-dice sections rewritten to the sealed
  flow over HTTP; the GM scorecard section's roll now asserts
  `sealed: true`; served-wiring asserts `sealedDraftRoll`/`rollRef`
  present and `instantDieMove` absent); new test/sealedrolls.test.js
  52 (seal returns faces to the roller; second viewer / anonymous /
  GM read visibility; state, ledger and lastActivityAt untouched by
  sealing; idempotent retry; the omitted-pieceIds fallback; seal
  refusals; the full turn — two sealed rolls, holds, score, submit,
  approve — materialising in sequence with faces matching the
  records exactly; playback of the approved turn folding to the
  exact approved state for the second viewer; refused batch spends
  nothing; forged / cross-player / consumed / duplicate references
  refused; GM rejection leaves rolls consumed; discarded draft
  leaves the record standing); dicecup 28 (the GM section reworked:
  die moves refused one at a time and drafted, the GM's own roll
  still dumps publicly); dice 41 (the pin reworked: a roll inside
  an approved turn, its undo + trace, the sealed record surviving);
  scorecard 33, playback 45, render 126, shuffle 48, optimistic 44,
  gallery 33, polling 28, accordion 22, ghost 15, deck 15,
  boardview 13, gameslist 11, url-params 11 — all green.
- **Deploy:** manifest regenerated (34 assets — no new files),
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `85f9fba1-1adc-4159-b21c-7a17093d02bd`. Bindings read back (DB →
  bgs, TABLE → TableObject). Live-verified (browser-UA) on scratch
  GM Yahtzee table t-cb4e6103 (deleted afterwards): seated Tyler
  (P1) and Matt (P2), GM passed play via bgs.py → Tyler rolled:
  sealed (roll-1), faces 2, 4, 1, 6, 4 returned to Tyler only →
  Matt's read showed the pre-turn table (5 dice in the cup, face 0)
  and no record of the roll, while Tyler's read carried his sealed
  roll → second sealed roll of the 3 returned dice (roll-2) →
  Chance filled with the true total (20) and the turn submitted →
  while pending, Matt still saw the pre-turn table and a blank
  card → GM approved via bgs.py approve_turn → Matt's ledger showed
  the full turn with both rolls' faces matching the sealed records
  exactly, keepers held, Chance public → bgs.py get_state showed
  both sealed records, consumed. Splendor t-0287ee4d read back
  intact. Existing tables untouched.

## Sealed-roll client fixes + canvas-first Yahtzee + ghost origins + Replay last turn — 15 Dec 2026

Four reports from Tyler's real play on t-21f221b2 and t-0287ee4d,
fixed in one round. All four lived in the wired client path — the
engine/HTTP suites were green throughout — so this round's headline
is a new harness (test/clientharness.js) that boots the REAL page
(web/app.js + web/render.js) against a real server and clicks the
actual rendered buttons and pieces.

- **Bug 1 — "once rolled, when i go to move a dice, it rolls
  everything again!!"** Tyler's table held the evidence: three sealed
  rolls of the cup inside ~62 seconds (roll-1/2/3, all unconsumed) —
  two of them accidental. In the client the ONLY roll trigger is a
  zone's Roll button, and that button was a floating overlay
  (position:absolute, pinned to the zone wrap's top-right corner,
  z-index above the contents) — sitting in the tap path of the dice
  it armed, on every dice-holding zone. Bug 2 made it worse: with the
  dice stranded in the cup, the cup stayed armed with all five dice
  under the button. Fix: the control now lives in the zone's header
  row, in the layout flow (web/render.js addRollControl appends to
  the title element; web/style.css drops the absolute positioning) —
  it occupies its own space above the play area, so a tap aimed at a
  piece can never land on it. Regression (test/clientroll.test.js,
  driving the real handlers): one press = exactly one roll request;
  moving/tapping dice afterwards fires zero more; a second roll
  covers only the dice returned to the cup.
- **Bug 2 — "when they are rolled, they aren't automatically rolled
  into the dice tray".** Confirmed root cause: the engine's sealRoll
  returns rollsInto, but BOTH servers' /roll JSON responses stripped
  it, so the client's sealedDraftRoll never learned the dump target
  and the draft fold re-faced the dice in the cup. The engine/HTTP
  tests passed because they exercised sealRoll directly or asserted
  `sealed: true`; the client wiring test only string-matched. Fix:
  `rollsInto: result.rollsInto || null` added to the /roll response
  in local/server.js and worker/table-object.js (the client already
  consumed it). Found by the same client test, a third defect in the
  path: animateDiceTumble's last random frame stayed on screen as if
  it were the result — a sealed roll changes no server state, so the
  following poll finds nothing new and skips the re-render that would
  have restored the true faces. The tumble now re-renders when it
  finishes, restoring the recorded faces.
- **Canvas-first (Tyler's rule: everything game-related tries to fit
  on the canvas; scorecards are the sanctioned exception).** Yahtzee
  had NO board at all — cup, tray, held zones and the dice supply
  rendered in the stacked off-canvas list, which is also where the
  dice bugs bit. setups/yahtzee.json gained a board (14×11) and `at`
  placements for dice-supply, cup, tray and both held zones; the
  scorecard deliberately stays unplaced. Existing tables keep their
  snapshots, so t-21f221b2 itself has no board — a new table is the
  canvas one. Standing against the rule elsewhere (surveyed, not
  changed): Splendor is fully on-canvas except its two prestige
  counters (panel, by the counters design); Ninety-nine's three hand
  zones have no `at` and render stacked; tic-tac-toe's grid IS its
  surface (no board component); counters live in the panel generally.
- **Ghost origins (Splendor report): "it adds new ghost instead of
  ghosting the moved piece and putting that cross on it."** For a
  pending turn, a piece taken out of a zone rendered TWICE: the solid
  public piece at its origin plus an extra ghost element (a crossed
  marker beside the still-solid gem for a removal; for a move, solid
  at the origin with a new ghost at the destination). Fix:
  web/ghost.js computeGhosts now also emits a taken-from-here marker
  (the removed list) for a MOVED piece at its public location, and
  web/app.js's render view suppresses the solid copy wherever a
  marker sits — so the piece renders exactly once at its origin,
  ghosted with the cross, plus the translucent destination preview
  for a move. The old ghost.test.js pin ("no ghost at the origin")
  was updated to the corrected behaviour.
- **Replay last turn (new, Tyler's ask).** A button in the table
  controls, visible to any viewer, replays the last completed turn
  cycle through the existing playback runner: the last completed
  player turn entry plus the GM's subsequent entries (refills,
  counter changes, the marker pass), stopping at the next player's
  turn. View-only (nothing posted, server untouched, live-playback
  baseline/played-set undisturbed), never over a local draft (the
  button disables while drafting, and the handler refuses), and
  pressing it mid-playback restarts the unit. app.js: lastTurnRange
  + replayLastTurn, reusing planSummary/playbackFold/createPlayback.
- **Tests:** new client suites — clientroll 30 (canvas placement,
  header control, one-press-one-roll, tray landing with the sealed
  faces, move/tap gestures firing no rolls and changing no faces,
  second roll scoped to returned dice, Chance scored in the same
  draft, submission privacy, approval materialising both rolls and
  the score with faces matching the sealed records exactly);
  clientghost 13 (two-turn Splendor ghost scenario through the real
  render: moved gem = crossed ghost of itself at origin + preview at
  destination, no solid copy; removed gem = exactly one crossed
  element; Replay disabled while drafting / enabled after a completed
  turn); clientreplay 9 (player buy + GM refill replayed in order by
  another viewer, twice, with the server ledger unchanged and the
  watcher posting nothing). Updated pins: ghost 15 → 16 (origin
  markers), dice.test.js now finds the dice-supply event by id (the
  board event took events[0]). All suites green: e2e 446 PASS on
  Node AND wrangler dev (solo run; a first parallel attempt shared
  the dev server with a second run and dropped one directory
  assertion to the cross-talk), sealedrolls 52, shuffle 48, playback
  45, optimistic 44, dice 41, render 126, gallery 33, scorecard 33,
  dicecup 28, polling 28, accordion 22, boardview 13, gameslist 11,
  deck 15, url-params 11.
- **Deploy:** manifest regenerated (34 assets — no new files),
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `31a43220c6404e0ab3633d999c7f601b`. Served /app.js, /render.js,
  /style.css, /ghost.js and /index.html diff-verified byte-identical
  to the fixed sources. Live-verified through the served client on
  scratch GM Yahtzee table t-7e31968a (deleted afterwards): roll
  dumped all five dice into the on-canvas tray with faces matching
  the sealed record; holding a die fired no roll and kept its face;
  the second roll covered only the four returned dice; Chance (17)
  filled in the same draft; while pending, Matt saw the pre-turn
  table; GM approved via bgs.py → Matt's ledger showed both rolls
  and the score, public faces matching the sealed records exactly;
  Replay restarted Tyler's page at the turn's before frame and
  settled back on the approved state. Tyler's real tables read back
  intact and unmodified: t-21f221b2 (5 dice in the cup, his 3 sealed
  rolls standing, Tyler to move — note his local draft on that table
  still references the broken pre-fix rolls; discarding it and
  re-drafting is the clean path) and t-0287ee4d.

## Scorecard row hints — 15 Dec 2026

Tyler, mid-Yahtzee: "the yahtzee needs some hints for filling the
scorecard" — and picked the shape: a short explanation of what each
row scores, shown with the row.

- **The mechanism (generic):** a scorecard row definition gains an
  optional `hint` string — display text only, like every other
  config field: the engine never reads it beyond validation
  (`scorecardRowsError` refuses a present-but-non-string hint, in
  the established error style; absence is fine, and a sum row may
  carry one too). The stored component carries it verbatim, so it
  reaches the renderer with the rows.
- **Rendering (`web/render.js` + `web/style.css`):** in
  `scorecardEl`, a row with a non-empty hint renders its label in a
  `.scorecard-row-name` span with the hint under it in a
  `.scorecard-row-hint` div — small (.72rem), muted (#8a8578),
  normal weight. The hint wraps within an 11rem cap (it overrides
  the label cell's `nowrap`), so a long hint folds onto a second
  line instead of stretching the column on a phone. A row without a
  hint renders byte-for-byte as before — the bare label text, no
  extra elements — and filled/sum behaviour is otherwise unchanged.
- **Yahtzee (`setups/yahtzee.json`):** all 14 fillable rows declare
  their hint (Ones "Add up all your 1s" … Upper Bonus "Top section
  totalling 63 or more scores 35", Full House "Three of one number
  and a pair of another — 25", Small Straight "A run of four (e.g.
  2-3-4-5) — 30", Chance "Any dice — add them all up"); the Total
  sum row declares none. Meta notes record the change.
- **Gallery:** the scorecard fixture's Chance row declares the same
  hint, and the section note says a row may declare one — the
  feature is visible on the Components tab.
- **Tests:** scorecard 38 (33 + 5: the Yahtzee hints survive into
  the table state — 14 hinted rows, Total none; a string hint
  validates clean; number and object hints fail validation; a
  declared hint survives setup into the component state); render
  129 (126 + 3: hints render on fillable AND sum rows, the label
  still shows above the hint, a hint-less row renders exactly as
  before); gallery 34 (33 + 1: the fixture shows its hint); e2e 446
  PASS on Node AND wrangler dev; sealedrolls 52, shuffle 48,
  playback 45, optimistic 44, dice 41, dicecup 28, polling 28,
  accordion 22, ghost 16, deck 15, boardview 13, gameslist 11,
  url-params 11, clientroll 30, clientghost 13, clientreplay 9 —
  all green.
- **Deploy:** manifest regenerated (34 assets — no new files),
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `3591d5c98e5c429896e10622adbebfa1`. Bindings read back (DB → bgs,
  TABLE → TableObject). Live-verified (browser-UA): GET / → 200;
  served /render.js and /style.css diff-verified byte-identical to
  the fixed sources. Scratch Yahtzee table t-b417e306 (deleted
  afterwards): its live scorecard carried all 14 hints; two cells
  filled over the API (Ones 3, Chance 17); the live component
  rendered through the served renderer showed 14 hint elements with
  the declared texts and the Total sum row totalling 20. Existing
  tables keep their snapshotted setups: t-4554bcee's card still
  declares NO hints (its post-deploy deltas are Tyler and Matt's
  own play — the corrected Small Straight landing, more cells,
  the turn passing), t-21f221b2 read back byte-identical, and
  t-0287ee4d's deltas are bank counts, two deck draws and Matt's
  prestige 1 → 5 from the game in progress — no setup field
  changed on any of them.

## Yahtzee dice-zone rework — one held zone, no-roll zones, tray rerolls — 15 Dec 2026

Tyler, mid-game on the new Yahtzee table: "does yahtzee really need
to have 2 different holding areas? Just needs the one. Dice roll out
of cup into the dice tray. dice tray and held dice should not have a
reroll option." — then, minutes later, the amendment: "actually dice
tray can have a reroll option, otherwise it sucks". Final shape,
exactly as amended:

- **One shared held zone (`setups/yahtzee.json`):** the per-player
  `p1-held` / `p2-held` zones are gone; a single `held` zone ("Held
  dice", no seat) serves whoever is drafting — only one player
  drafts at a time and all dice return to the cup at turn end. It
  sits on the canvas where the P2 held zone was; the board shrank
  14×11 → 14×7.5 (the second held row is gone). The scorecard row
  hints from the previous deploy are untouched (14/14 verified live).
- **The generic no-roll declaration — `roll: false`:** a zone may
  declare it (config data, in the rollsInto style; validated in the
  same folded-setup pass — a non-zone declaring `roll`, or a
  non-boolean value, fails setup validation). The client half:
  `addRollControl` renders no control for such a zone, however many
  dice it holds. The server half: BOTH roll operations
  (`rollDiceInZone` and `sealRoll`, so both servers) refuse it with
  "the zone declares roll: false, so it offers no roll". The Yahtzee
  held zone declares it — keepers are never rerolled in place; a held
  die moved back into the tray can be rerolled there. No declaration
  (or `roll: true`) keeps the ordinary behaviour.
- **The tray KEEPS its Roll control (Tyler's amendment):** rolls two
  and three are made from the tray, on the dice remaining in it, in
  place (the tray declares no rollsInto). Nothing new was needed in
  the roll machinery — the sealed path was already zone-generic —
  beyond the client's sealed-roll error losing its cup-specific
  wording. A sealed tray roll records `zone: 'tray'` with
  `rollsInto: null`, materialises in the turn in sequence, and the
  GM counts cup and tray sealed records together toward the three.
- **Brief rewritten to the flow:** dice start in the cup; the first
  roll is the cup's and dumps into the tray; keepers move into the
  single shared Held dice zone (which offers no Roll); further rolls
  use the tray's Roll control on the dice remaining in the tray (a
  held die moved back can be rerolled); at most three rolls counting
  cup and tray sealed records together; at turn end the GM returns
  all dice to the cup. Scoring verification, corrections and the
  undone-turn paragraphs are unchanged.
- **Gallery:** the dice fixture gained the held zone with a keeper
  already in it (dealt to the cup, then moved over at fixture build)
  — it renders its die and NO Roll control; the cup starts with four
  dice, and its roll still dumps them into the tray for real.
- **Tests:** e2e 460 assertions (446 + 14 net: the one-held-zone /
  roll:false setup shape over HTTP, the held refusal in the open
  flow, a sealed GM second turn played the tray way — cup seal, two
  holds, tray seal, submit, approve, ledger carrying both rolls in
  sequence — and a fresh open-table tray-reroll block incl. the
  in-place ledger wording and the held refusal) PASS on Node AND
  wrangler dev; clientroll 37 (30 + 7 net, restructured to the real
  flow: two holds, NO Roll control on the held zone while it holds
  dice, second roll from the tray in place, a held die returned to
  the tray and rerolled in the third roll, three rolls materialising
  on approval with faces matching the records); sealedrolls 55
  (52 + 3: tray seal with no dump target, the GM counting cup+tray
  records together, the held-zone seal refusal); dice 47 (41 + 6:
  setup shape, open-table tray reroll in place + held refusal);
  dicecup 35 (28 + 7: roll validation — non-boolean, non-zone,
  explicit true — plus both operations refusing the fixture's
  roll:false held zone and the tray rolling in place); render 131
  (129 + 2: a roll:false zone renders dice but no control; an
  undeclared zone keeps its control); gallery 36 (34 + 2 net: the
  fixture's held zone, keeper and absent control, the four-dice
  dump); scorecard 38, playback 45, shuffle 48, optimistic 44,
  polling 28, ghost 16, deck 15, boardview 13, accordion 22,
  gameslist 11, url-params 11, clientghost 13, clientreplay 9 —
  all green.
- **Deploy:** manifest regenerated (34 assets — no new files;
  web/engine.js refreshed from the shared engine), script-only via
  deploy-bgs.py (esbuild bundle of worker/deploy-entry.js),
  migration old_tag v1, deployment `8a2f0763407f4f279627c7131c1faf85`.
  Bindings read back (DB → bgs, TABLE → TableObject). Live-verified
  (browser-UA) on scratch GM Yahtzee table t-c7db6386 (deleted
  afterwards): the live setup deals one shared held zone (roll:
  false, on the canvas, board 14×7.5) → Tyler's cup roll sealed
  (dump target tray) → a roll naming the held zone refused live with
  the declaration's wording → the reroll sealed FROM THE TRAY
  (three dice, rollsInto null) → Matt saw none of it → the turn
  submitted (cup roll, two holds, tray roll, Chance 13) and approved
  via bgs.py → Matt's ledger reads "Tyler rolled 5 dice in Dice cup
  and dumped them into Dice tray: 1, 5, 5, 6, 2", two holds into
  Held dice, "Tyler rolled 3 dice in Dice tray: 1, 2, 4", Chance 13
  — faces matching the sealed records exactly, keepers in the held
  zone, the card still carrying all 14 hints. Existing tables keep
  their snapshotted setups: t-4554bcee, t-21f221b2 and t-0287ee4d
  were compared field-by-field across the deploy — no setup or
  config field changed on any of them (their only deltas are live
  play: scorecard cells, deck counts, prestige values).

## 500-but-applied writes (SQLITE_TOOBIG) + poll watermark skip — 15 Dec 2026

Deployment `608333b4dc374557a12024bf7066bd48` (script-only via
deploy-bgs.py; manifest regenerated — 34 assets; migration old_tag v1).
Two linked fixes from the live incident on Splendor table t-0287ee4d,
where the end of a long game degraded: GM writes returned HTTP 500 yet
had applied, one "GM thinking" annotation landed three times from
retries, and one player's page never showed the final turn at all.

- **Root cause 1 — the ledger outgrew its storage value
  (`worker/table-object.js`).** persist() stored the whole `entries`
  array as ONE Durable Object storage value. Every entry carries a
  full prevState snapshot (~43–50 KB on Splendor), so at ~195–200
  entries the value crossed SQLite's max string/blob size and
  storage.put threw `SQLITE_TOOBIG` — AFTER the engine had mutated
  the in-memory runtime, so every write "500'd but applied", and kept
  doing so for the rest of the game. Reproduced exactly under
  wrangler dev (a fresh GM Splendor table driven with
  annotate/end-turn pairs starts 500ing at ~entry 198; the log names
  the error). Worse than the 500s: everything past the last
  successful persist existed only in the DO's memory — an eviction
  would have reverted the table to ~entry 197. **Fix:** the ledger
  is stored ONE KEY PER ENTRY (`entry:<i>`, plus `entriesCount`);
  persist() rewrites only entries whose serialisation changed (in
  practice the tail), deletes keys an undo leaves past the end, and
  a legacy single `entries` value is read once on load and migrated
  on the next persist. Engine, API and ledger semantics unchanged;
  the Node server (in-memory) is untouched. Verified locally: a fresh
  table driven to 215 entries with zero failures (and ~3x faster than
  the old shape), full persistence across two wrangler restarts, an
  undo after reload sticking across another restart, and the
  pre-fix table (legacy format, storage stalled at its cliff)
  loading, accepting writes again, and surviving a restart migrated.
- **Root cause 2 — a failed poll permanently wedged a viewer
  (`web/app.js`).** poll() committed the action watermark
  (`lastSeq`) BEFORE downloading state+ledger. Any failed fetch in
  between — a 500 from the incident window, a connection dropped in
  a backgrounded phone tab — left the watermark past actions that
  never arrived: later polls found no new events and early-returned
  forever, and the incremental ledger (keyed to the same watermark)
  could never re-deliver the skipped entries. Stale board until
  manual refresh — which is why the final turn (entries 203/204)
  never reached Tyler's screen even though the server state was
  complete. **Fix:** the watermarks commit only after
  fetchStateAndLedger lands; a failed poll retries the same changes
  next cycle. Regression coverage: new `test/clientpoll.test.js`
  drives the real page (harness gained an optional fetchHook for
  fault injection), fails ONE ledger read mid-poll, and asserts the
  other player's move still arrives on a later poll — it FAILS on
  the old order (move never arrives within 20s) and passes fixed.
- **The black chip is a separate, cosmetic matter.** A tier slot
  declares `holds: 'card'`, so render.js's tight-card fan lays out
  EVERY piece in it at card offsets — including a round gem token a
  player parked there as payment — which reads as a chip hovering
  on the card frame. Server-side the token-in-slot shape is
  innocent: a fixture table (card + token in one slot, token
  removed, refill, counter/marker/annotation writes) returned 200
  throughout under wrangler dev. No render change shipped; what a
  non-card piece should look like inside a card slot is a design
  call for Tyler.
- **Tests:** e2e 460 assertions PASS on Node AND wrangler dev;
  clientpoll (new) PASS; clientroll 37, clientghost, clientreplay,
  sealedrolls, dice, dicecup, scorecard, playback, polling,
  optimistic, ghost, render 131, gallery 36, boardview 13, deck 15,
  accordion, gameslist, shuffle, url-params — all PASS.
- **Live verification:** bindings read back (DB → D1 `bgs`,
  TABLE → TableObject); GET / → 200; served /app.js carries the
  watermark fix. A scratch production GM Splendor table
  (t-5d9443e8) was driven to 215 entries / eventCount 262 with ZERO
  failed writes, then deleted (post-delete read 404). Protected
  table t-0287ee4d was NOT written to: read back after the deploy
  complete and still advancing (205 entries, counters Tyler 15 /
  Matt 12, eventCount 451 vs 441 at the pre-investigation backup) —
  its DO instance still holds the finished game in memory. NOTE:
  that table's entries past its last successful pre-fix persist
  (~entry 191) still exist only in that instance's memory; when the
  instance eventually reloads it will come back at the last
  persisted state. The finished game's full record is backed up at
  ~/workspace/board-game-sandbox/backups/ (state + ledger, taken
  before this deploy).

## 15 Dec 2026 — Ledger checkpointing: snapshots only every 20 entries (deployment `a3df32fa`)

Tyler's call on the storage shape: a full prevState snapshot is ~45 KB on Splendor, so a 205-entry game was storing ~9 MB of snapshots to preserve ~0.4 MB of moves. Entries now store their snapshot ONLY at a checkpoint — every 20 entries, counting from entry 0 (the setup entry, always a checkpoint). Every other entry stores its actions alone, and its before-state is reconstructed SERVER-SIDE by the engine's new `stateAtEntry(runtime, index)`: clone the nearest checkpoint at or before the point, replay the intervening entries' actions through the ordinary fold. Replay is exact because actions record their outcomes (spawn ids enriched at append time, dice faces in the roll action, stack pops recorded) — proven, not assumed, by the new suite below. Storage shape otherwise unchanged (per-entry DO keys stay).

- Consumers rerouted: undo restores `stateAtEntry` of the undone entry (computed before the splice); ledger reads attach the reconstruction in `redactEntry`, so EVERY served entry still carries its prevState — the wire shape, web playback/Replay, the optimistic fold and the GM connector are all untouched, and clients never reconstruct. `replayEntry(entry, baseState?)` gained an optional base for bare stored entries. PENDING turn entries are the deliberate exception: they keep their stored snapshot (the state a batch folded over is not safely derivable from the ledger once a GM undo has rewritten history beneath it; they are few and transient).
- Migration is derive-then-drop, in `restoreRuntime`: for a pre-checkpoint table, each non-checkpoint snapshot is rebuilt strictly from its checkpoint chain and canonical-JSON-compared; only if EVERY comparison holds are the redundant snapshots dropped (persisted on the next save via the existing per-entry diff). Any mismatch keeps the stored data whole and logs a warning — the table simply stays in the old shape. Gameplay state is never touched.
- Tests: new `test/checkpoints.test.js` — a 208-entry Splendor drive (takes/returns, prestige counters, reserves drawn from the shuffled Tier I deck) and a 52-entry GM Yahtzee drive (sealed rolls, submissions, approvals, a rejection, GM resets), each asserting `stateAtEntry(i)` deep-equals an independently captured live before-state for EVERY entry, plus the stored-shape assertion (snapshot ⟺ index % 20 == 0); an undo sweep from entry 44 down to 20 checking the exact state at every step (covers targets 1, 19, 20, 21 past a checkpoint) and the roll-undo trace on reconstructed state; playback frames for entries 21 (just after a checkpoint) and 27 (mid-interval) folded from SERVED entries; the migration test incl. the tampered-snapshot case. Measured storage on the 208-entry drive: 9,742,104 bytes old format → 830,124 bytes checkpointed (11.7×). The four chain loops in dice/dicecup/scorecard/sealedrolls now fold via `stateAtEntry`, and playback/sealedrolls fixtures read entries through `redactEntries` (the serve path) instead of raw stored entries. Full suite green on Node and e2e green under `wrangler dev`.
- Live verification: a scratch Splendor table created BEFORE the deploy in the old format (26 entries, all carrying snapshots) read back after it with state and every served prevState byte-identical, then took a new turn across the migration boundary with its history still identical; a fresh GM Yahtzee scratch played to 28 entries with an undo of entry 27 restoring exactly its reconstructed before-state; t-4554bcee and t-46e11946 read byte-identical before and after. All scratch tables deleted. (One process note: the first upload attempt in this deploy shipped a stale /tmp bundle built at 08:12 — deployment `8d85059f` — because esbuild was not on PATH; the correct bundle was built and redeployed ~30 seconds later as `a3df32fa`. The stale bundle was today's earlier code, storage-compatible in both directions.)

## Single-trip GM ruling — 15 Dec 2026 (deployment `35d265c2346c4dbdb4d9bc15663d47ac`)

Tyler's design (see `~/workspace/board-game-sandbox/gm-ruling-pipeline-and-speedups.md`): a ruling was a chain of ~10 helper calls with an agent turn between each; it is now four steps — the "GM thinking" annotation, ONE context read, the GM's plan, ONE plan write.

- **Engine (`shared/engine.js`):** two new operations. `gmContext(runtime, asUser)` returns the state summary, the ONE pending turn awaiting a ruling (singled out, through the ordinary per-reader redaction — a non-GM reader's context never names another player's turn), and `baseEventCount` = the state's current eventCount. `gmRule(runtime, input)` applies a plan `{pendingId, baseEventCount, verdict: approve|reject|hold, reason?, say?, actions?, idempotencyKey?}`: shape fully validated first (GM-only; reject needs a reason; hold needs a say; approval needs a say; bookkeeping movements only ride an approval; no plan-carried dice_rolled), then STALE-GUARDED (baseEventCount must equal the table's current eventCount or the plan is refused untouched), then applied over a full runtime snapshot — verdict (the existing approveTurn/rejectTurn), the bookkeeping movements and the final-say annotation (the existing appendAction), and endTurn — with ANY failure restoring the snapshot wholesale, so a part-failed plan leaves the table exactly as it was. Idempotent per key, like every GM control. **No entry consolidation:** the plan runs the same operations in the same order as the step-by-step flow, so the ledger is entry-for-entry identical to a manual ruling (proven in the tests) and playback/clients see no difference. The result carries the post-ruling state summary, so end-of-turn resets (Yahtzee dice back in the cup) are verified from the RESPONSE, no re-read.
- **Servers:** `GET /api/tables/:id/gm-context` and `POST /api/tables/:id/gm-rule` on both the worker (route added to the TableObject) and the local server; actor token-pinned like every GM write. The old verbs are untouched.
- **Helper (`bgs.py`):** new verbs `get_context <table>` and `rule <table> '<plan-json>'` (idempotency key attached, `--idempotency-key` honoured). Connector doc updated with the plan shape and the flow.
- **Watcher hook prompt** (`bgs-gm-turn-watch`) rewritten to the new flow — thinking note, one context read, plan, one plan write, report — with ALL prior ruling guidance preserved in substance (smoothing goal, net-effect rule with the Splendor example, slip correction incl. row-vs-number, final-say formats, game-over say, auto-start section unchanged on the old verbs). The Yahtzee reset verification now reads the plan response's state; the fallback fix (ordinary verbs) is spelled out.
- **One flow bug found and fixed during live verification:** the thinking note is posted BEFORE any read, but bgs.py's client-side stale check would refuse it every time — the submission itself (its "submitted a move" note) always advances the table one action past the helper's cached count, and the old flow never hit this because it read first. The thinking note is therefore posted with `annotate --force` (hook prompt + connector doc + helper docstring): it carries no judgement, so posting it unconditionally is safe, and the plan write behind it keeps its own server-side stale guard. First live attempt without --force stale-refused exactly as predicted; with it, the note lands as the flow intends.
- **Step-1 naming:** the wake payload carries no pending turn, but it does carry the submission's `currentTurn` — under the submission gates the awaiting turn belongs to the marker holder and the marker cannot move while a ruling is outstanding, so the thinking note names that player (generic text if the payload names none). The context read then confirms the actual pendingTurn before any ruling.
- **Tests:** new `test/gmrule.test.js` — 49 assertions: context singling-out + privacy (GM/submitter/other/anonymous), plan-vs-manual ledger equivalence (canonical, entry-for-entry, incl. final state), reject (reason recorded, default final say), hold (turn untouched, approvable afterwards), stale refusal, atomicity (one bad bookkeeping movement → state, ledger, pending and the open thinking entry all exactly as before), idempotent retry, shape validation, and a Yahtzee ruling whose plan resets all five dice — verified from the response state. e2e gained a 16-assertion HTTP section (both endpoints, stale over HTTP, retry, reject visibility, hold-then-approve); e2e PASS on Node AND under `wrangler dev`; all 23 unit suites PASS.
- **Live verification:** bindings read back (DB → D1 `bgs`, TABLE → TableObject); GET / → 200. Scratch GM tic-tac-toe tables ruled using ONLY the thinking annotation + get_context + rule: t-ada0b7ff — approve (marker + say in the plan; approved entry 6, GM entry 7 closed, play passed), hold on Sam's turn (turn stayed pending, board untouched) then approve from a fresh context, and a rejection (reason recorded, default "GM: Rejected — …" say, nothing landed); t-7748a389 — a second clean approve run with the --force thinking note, ledger reading exactly as a manual ruling's (thinking entry closed by the approval, approved entry, GM entry of marker + final say). Both scratch tables deleted (post-delete reads 404). Protected table t-771d4bc8 read back byte-identical in state and ledger (eventCount 17, 11 entries) after the deploy.

## Ninety-nine bid-card fan fix — 15 Dec 2026 (deployment `b273d09b619043878aa9ebc8159d2be1`)

Tyler's screenshot of Sam's bid zone on the playtest table t-3e53505b: the 7♠ sat correctly, the 6♥ had slipped a full card-height down (only its red top edge showing at the zone's bottom border) and the 9♦ was clipped out of frame. Cards were the correct size — a positioning defect. Full diagnosis: `~/workspace/board-game-sandbox/ninetynine-card-render-diagnosis-2026-12-15.md`.

- **Root cause — a CSS specificity tie in `web/style.css`.** The tight-card fan places cards with inline left/top and relies on `.zone .piece { position: absolute }` (0,2,0); `.piece.playing-card { position: relative }` (the card-face corner anchor added earlier today, also 0,2,0) comes later and won the tie, so every face-up playing card in a zone stacked in normal flow on top of the fan offsets. Affected every tight-card zone holding face-up playing cards (both Ninety-nine setups' bid/trick/revealed zones + gallery fixtures), for viewers who can see the faces (owner/GM); hidden stubs, Splendor cards, dice and hand zones were all unaffected.
- **Fix — one added rule, no JS:** `.zone .piece.playing-card { position: absolute; }` (0,3,0) in `web/style.css`, restoring the fan; the flow grid's (0,4,0) `.zone .zone-grid .piece.playing-card` rule still wins inside hand zones, so their corners keep their intended relative anchoring. Line 364's rule deliberately untouched (the grid fix's reasoning depends on it).
- **Regression test — new `test/clientcascade.test.js` (7 assertions).** The gap that let this ship: every DOM suite's shim computes no cascade, so the fan's (correct) inline offsets were all any test ever saw. The new suite loads the REAL stylesheet into jsdom (added as a devDependency — test-only, nothing ships) and builds zones with the REAL render.js: Sam's three bid cards in a tight zone must compute `position: absolute` at lefts 6/98/190, top 6; hidden stubs absolute; the same cards in a hand-zone flow grid must still compute `relative`. Verified it fails without the fix (all three compute `relative` with the rule stripped) and passes with it.
- **Tests:** all 24 unit suites PASS on Node (render 142, gallery 36, gmrule, checkpoints, clientcards, clientroll, clientghost, clientreplay, clientpoll, sealedrolls, dice, dicecup, scorecard, playback, shuffle, optimistic, polling, ghost, deck, boardview, accordion, gameslist, url-params, and the new clientcascade 7); e2e PASS on Node AND under `wrangler dev`.
- **Deploy:** manifest regenerated (34 assets), script-only via deploy-bgs.py (fresh esbuild bundle — verified to carry the new rule before upload), migration old_tag v1, deployment `b273d09b619043878aa9ebc8159d2be1`. Bindings read back (DB → D1 `bgs`, TABLE → TableObject).
- **Live verification:** GET / and GET /?table=t-3e53505b → 200 app HTML; the served /style.css carries the new rule. Sam's bid zone reproduced from the LIVE table state (GM view via bgs.py: p6 7♠, p9 6♥, p21 9♦ in p2-bid) and rendered with the PRODUCTION-served /render.js under the PRODUCTION-served /style.css in jsdom: all three cards compute `position: absolute` at lefts 6/98/190px, top 6px — side by side in the fan, none displaced downward. (jsdom computes the cascade but not layout geometry; the computed position + the renderer's own inline offsets are the evidence — the same level at which the bug was diagnosed.) No table was created or altered.

## Durable-Object request reduction: D1 table stamps + combined sync + client backoff — 15 Dec 2026 (deployment `c8c4ea2438ec41f0bb62082814875b0f`)

Tyler's call after Cloudflare reported 90% of the day's free Durable Objects request allowance used: an open tab's polling was the drain — every poll woke the table's DO, and the poll itself was two DO reads (state + ledger). Three pieces, one build: a per-table version stamp in D1, one combined sync read, and a light client backoff — refined by Tyler the same evening (engagement + return rules below).

- **Table stamps (D1).** New table `table_stamps` (DDL in `worker/schema.sql`, applied to remote + local D1): one row per table carrying ONLY public metadata — `table_id` (PK), `setup_id`, `setup_name`, `gm_mode`, `gm_username`, `players` (JSON array of claimed usernames), `player_count`, `current_turn`, `open_entry` (JSON), `pending_count`, `pending_version`, `event_count`, `last_activity_at`, `updated_at`. NO game state, NO piece data ever — per-viewer redaction stays in the DO. The DO derives its stamp from its own state summary (`stampFromSummary` in `shared/engine.js`) and rewrites it after every successful mutation, at the end of `persist()` in the same request flow, best-effort (a failed stamp write never fails a landed mutation — the stamp is a cache, the DO is truth; a stale stamp only costs a changed sync, never a wrong one). A pre-stamp table gets its stamp on its first wake after the deploy. Two version channels, both essential: `event_count` (== the number of ledger actions, the engine's invariant) and `pending_version` — a turn submission bumps ONLY the pending version (plus its one ledger note), so a sync check must compare both or the GM's page would never see submissions.
- **Combined sync (`GET /api/tables/:id/sync?since=<eventCount>&pv=<pendingVersion>&user=<name>`).** The Worker reads the stamp first: both versions match → `{changed:false, eventCount, pendingVersion}` with NO DO call and no state in the reply. Otherwise ONE DO call (`GET /sync` on the object) returns `{changed:true, state, entries, pending, events, latest, pendingVersion, fullLedger}` — the viewer-redacted state summary, the ledger delta since `since` (the DO derives the action watermark as `since − 1`; full ledger when `since` is missing/negative/ahead-of-current, the undo shape), the visible pending list, and the new-actions feed the end-turn toasts read. The Worker repairs the stamp from every changed response; a DO still running old code is detected (probe `/state`) and the response composed from the long-standing /state + /ledger + /events routes. The client's poll is now this ONE request; the clientpoll invariant is preserved (watermarks commit only after the payload lands — a failed sync moves nothing and retries whole). Own-action paths (`act`, `submitDraft`, `reconcileOptimistic`) keep the events feed and pin `lastEventCount = latest + 1` from the same invariant.
- **Directory from stamps.** `GET /api/tables` serves rows from `table_stamps` joined to the `tables` directory; only stamp-less tables fan out to their DO, backfilling as they answer. Response shape unchanged — bgs.py and the games page consume it as-is (the GM watcher benefits incidentally; the hook is untouched). DELETE removes the stamp row too.
- **Client backoff (web/polling.js + web/app.js).** Over the situation base (3s fast / 30s slow): consecutive no-change polls stretch the wait ×1.5 per quiet poll, capped at 30s (3000 → 4500 → 6750 → 10125 → 15188 → 22782 → 30000). A hidden tab pauses polling entirely (no timer armed). **Tyler's refinements, same evening:** (1) *Engagement holds the backoff down* — pointer activity (pointermove/pointerdown/click, one throttled timestamp write per 250ms, listeners on document + body) within the last 10s means the viewer is engaged: their wait stays at the base interval and the no-change streak does not grow; the stretch proceeds only once the pointer has been quiet past the window. (2) *Immediate poll on return* — tab visible again, window focus, or the pointer returning after a quiet spell: if the last poll is ≥3s old, poll immediately and reset the streak instead of waiting out the armed interval; if a poll just ran, the handler merely re-arms the timer a hidden tab disarmed.
- **Before/after, one idle poll:** before — the timer fired every base interval; each poll was a Worker request + a DO wake + TWO DO reads (state, then ledger), and the answer almost always "nothing new". After — the timer fires on the backed-off wait (drifting to 30s while idle); the poll is ONE Worker request; the Worker answers from one D1 row read (D1's free allowance is 5M rows/day vs the DOs' 100k) and the DO is never woken; nothing is downloaded and nothing re-renders. A genuinely changed poll costs one DO call carrying everything.
- **Local parity:** the Node server mirrors the whole contract (in-memory stamp map, same sync payload, stamp-served directory), so tests and local play behave identically.
- **Tests:** e2e 519 assertions PASS on Node AND under `wrangler dev`, incl. a new sync section (full/no-change/delta/ahead-of-table versions, the pending-version channel for the GM vs the opponent's redacted view, Ninety-nine private-hand redaction through the sync payload state AND ledger, the stamp-served directory row, served wiring). All 25 unit suites PASS on Node: polling 48 assertions (backoff steps, engagement window, streak gating, return rule), new `test/clientreturn.test.js` (6 assertions: quiet page on the slow cadence polls nothing, pointer activity re-polls immediately, hidden polls nothing, visibility return re-polls), clientpoll retargeted to the sync path (fault injection is now all-or-nothing on the single request), checkpoints, gmrule 49, clientcascade 7, render 142, gallery 36, and the rest. **One real defect the build caught:** `test/clientghost.test.js` timed out waiting for a GM approval to reach the submitting player's page — the streak had accumulated across the player's drafting clicks and the situation change (drafting → awaiting approval), stretching the post-submit wait to ~10.1s with the approval landing 30ms after the last no-change poll. Tyler's engagement refinement is the fix (an active player's streak never grows); the suite passes with it.
- **Deploy:** manifest regenerated (34 assets), fresh esbuild bundle (verified to carry `table_stamps`, `pollWaitMs`, `notePointerActivity` before upload), script-only via deploy-bgs.py, migration old_tag v1. Process note: the identical bundle was uploaded twice seconds apart (the first run's output was truncated before the deployment id, and the script was re-run to read it back); the second upload is the live deployment, `c8c4ea2438ec41f0bb62082814875b0f`. No code difference between the two.
- **Live verification:** GET / → 200; served /app.js carries `/sync?since=`, `pollWaitMs`, `notePointerActivity`; served /polling.js carries `pollWaitMs` + `ACTIVE_WINDOW_MS`. Scratch table t-39061a43 (deleted afterwards): full sync (changed, fullLedger, eventCount 3) → no-change sync answered `{changed:false}` with NO state in the reply → seat claim → delta sync (changed, exactly 1 event, eventCount 4) → caught-up sync quiet → directory row correct (Tic-Tac-Toe, players [vera], pendingCount 0) → delete → sync 404. Remote D1 holds 45 stamp rows after the deploy (directory backfill + first-wake stamps), incl. t-0287ee4d at event_count 408. Protected tables t-771d4bc8 (eventCount 17, 11 entries) and t-4554bcee (eventCount 425, 110 entries) read back via bgs.py BYTE-IDENTICAL to their pre-deploy captures. No live game's state was touched beyond reads. NOT pushed to GitHub (not authorised).

## Stacked playing-card fan (mobile hands) — 15 Dec 2026 (deployment `ffc4800a4f7849d0b27bfaccf6d4a327`)

Tyler's phone screenshot of a Ninety-nine table: in the stacked (off-canvas) hand zones the playing cards rendered at full size, so a 12-card hand sprawled down the screen, and zone labels sat across card rows ("Dummy — hand", "Player 2 — hand"). His direction: let PLAYING CARDS overlap a bit too — not Splendor — and the cards are too big on mobile. Client rendering only; no engine, server or setup changes.

- **Root cause of the label overlap:** a stacked `.zone` frame is a fixed 220px tall while its flowing pieces live in a `.zone-grid` inset to the frame — 12 cards at 86×116 are ~4 rows (~479px), so the lower rows painted outside the frame, over the next zone's title. The cards were never misplaced; the frame was too short for the grid.
- **The fan (web/render.js):** in `zoneComponentEl`'s stacked path, when there are NO positioned pieces (real or ghost) and EVERY flowing piece renders with the playing-card look — a face-up playing card (`isPlayingCardData`: declared `rank` + `suitGlyph`) or a face-down stub (`hidden === true`, whose drawn form is a card back at card size) — the flow goes into a new `.card-fan` container and the zone takes a `zone-cardfan` class; anything else (Splendor development cards, tokens, mixed zones, positioned pieces, board slots) keeps the grid rendering exactly as before. New exported predicate `isPlayingCardLook` mirrors the rendered classes exactly. Fan order is the zone's declared sort order, as in the grid.
- **Geometry (web/style.css):** `.card-fan` is a wrapping flex row; each card carries `margin-right: -52px` (an 86px card at a 34px step — the on-board tight fan's spirit), with `padding-right: 58px` reserving the last card's overhang so a row's final card paints in full inside the frame. `.zone.zone-cardfan { height: auto }` — the frame grows with its rows, so a label can never sit across cards again; that, not a label tweak, is the overlap fix. The position pair mirrors the grid's: `.zone .card-fan .piece { position: static }` (0,3,0) and `.zone .card-fan .piece.playing-card { position: relative }` (0,4,0), so the corner anchors survive. The container is pointer-transparent except on the pieces (ghosts none), exactly like the grid; each card's exposed strip is its tap/drag surface, as in the tight fan. Under the existing 640px breakpoint the fanned cards shrink to 62×84 with a 28px step and scaled corner/centre type — fan zones only; cards everywhere else keep their size.
- **Tests:** render suite extended (153 assertions): the hand fans in sort order with every card's own corners, CSS-text pins for the fan rules (relative anchor, −52px step, height:auto frame, 62×84 mobile size), the positioned-card fallback to the grid, and the qualification cases (Splendor cards → grid, 12 hidden stubs → fan, mixed zone → grid). clientcascade extended (10 assertions): fan cards compute `relative` under the REAL stylesheet in jsdom, a fan zone's frame computes `height: auto`, and the grid fallback still computes `relative`. clientcards updated: the real page's 12-card hand now renders through the fan, corner assertions unchanged. All 25 unit suites PASS on Node; e2e PASS on Node.
- **Deploy:** manifest regenerated (34 assets), fresh esbuild bundle of `worker/deploy-entry.js`, script-only via deploy-bgs.py, migration old_tag v1, deployment `ffc4800a4f7849d0b27bfaccf6d4a327`.
- **Live verification:** the served /style.css and /render.js are byte-identical to the local changed files (fan rules, `isPlayingCardLook`, the fan branch all present). Protected tables t-771d4bc8 and t-4554bcee read back via bgs.py BYTE-IDENTICAL (state and ledger) to their pre-deploy captures. No table was created or altered. NOT pushed to GitHub (per the task brief). Tyler's eyes on his phone remain the final check of the fan and labels.

## Zone privacy flips (zone_privacy_set) + Ninety-nine dummy dealt face down — 15 Dec 2026

Deployment `88251dc9-7efb-45f1-ad1c-9f491424bd7b` (script-only via deploy-bgs.py; manifest regenerated — 34 assets, `web/engine.js` refreshed from `shared/engine.js`; fresh esbuild bundle verified to carry `zone_privacy_set` before upload; migration old_tag v1. Process note: the identical bundle was uploaded twice seconds apart — the first run's output was truncated before the deployment id, same as the stamp deploy; the second upload is the live deployment, no code difference.)

Tyler's direction, from his own Ninety-nine playtesting: the dummy's hand was visible during the bidding, but pagat deals every hand face down and turns the dummy up only after the bids and any declarations. His instruction for the fix: "Do it properly. Allow a zone to flip from private to public and vice versa" — a generic capability, not the two-zone workaround that was on the table.

- **The movement (shared/engine.js):** `zone_privacy_set` — payload `{ zone, private }`, where `private` is the new holder (a seat id, or any holder string no seat can claim, e.g. `'dummy'`) or null/absent for public. It sets the same `private` field a setup declares on a zone component, at runtime: only zones can flip (other kinds are refused), the holder must be a non-empty string or null, and the fold enriches the payload with `was` (the designation it replaced), so the ledger is self-describing ("Muse made "Dummy — hand" public (was private to dummy)"). The designation lives in state, so checkpoints, `stateAtEntry` reconstruction, replay and undo carry it like any other state — undoing a flip entry restores the previous designation (proven in tests). It is in `SEAT_GATED_TYPES`: on a GM table a player must hold a seat to include a flip in a submitted turn, exactly like the physical movements; the GM's own flips travel via act/gm-rule bookkeeping as usual. A flip bumps `eventCount` like every movement, so the D1 stamp/sync versions move and polling clients pick the change up on the next sync — the stamp itself carries no privacy data (public metadata only, unchanged).
- **Redaction rule (stated in the engine's redaction section):** redaction follows the zone's CURRENT designation on every read path — live state, sync delta, ledger, pending turns, gm-context — for historical entries exactly as for the live state. The helpers already read designations from the current state (`privateAreas` is never read from a snapshot), so this is the behaviour the code always had, now documented as the rule a runtime flip implies: flipping a zone public makes its recorded past readable too (a reveal means a reveal); flipping it private re-hides that past. Snapshots still carry the designation as it stood when taken — recorded state — but it never governs what a reader may see. The flip action itself is never scrubbed (a zone's designation is public metadata, served in the components list to everyone).
- **Client:** no client code change was needed and none was made. The served summary carries the components with their current designation and the pieces redacted accordingly; the next poll/sync re-renders from it, so a flipped zone's contents change from stubs to faces (or back) with no reload, and the local fold/playback fold the new movement through the same engine (it is a non-visual instant fold in playback, like marker_set). There is no dedicated lock/private chrome on a zone to update — a private zone's affordance is its face-down contents themselves.
- **Ninety-nine dummy setup (setups/build-ninetynine.mjs, regenerated):** the Dummy hand zone now declares `private: 'dummy'` (the only event change in either setup: dummy-hand's component_added gains the field). The dummy brief now states the pagat rule plainly — every hand dealt face down; after the bids and any declarations the GM flips the Dummy hand zone to public (zone_privacy_set) before the first lead, and the zone's declared sort lines the cards up by suit and rank; the old "face-up by design / open dummy" house-note rationalisation is gone, replaced by a house note saying all three hands (hand and bid zones alike) are hidden from both live players until their reveals. In the 3-player brief, a REVEAL is now played by the revealing player flipping their own hand zone to public as part of their submitted turn (with their announcing annotation), replacing the old GM-announces-it workaround; declarations are unchanged (bid cards to the Revealed bids zone). Existing tables keep their snapshotted setups, as always — the change applies to new tables.
- **Tests:** new `test/privacyflip.test.js` — 34 assertions (deal privacy for owner/opponent/GM/anon; flips both ways incl. to a seat holder; the history rule scrubbed → open → scrubbed on the same recorded movement; a flip inside a submitted batch — pending leaves the public table untouched, approval lands it, rejection leaves privacy unchanged, unseated submitter refused; a flip as gm-rule bookkeeping; undo both directions; replay/stateAtEntry around a flip; validation refusals). e2e gained a 14-assertion HTTP section (GM dummy table: stubs → flip → faces, ledger text + `was`, history scrubbing follows the designation both ways, undo restores, three validation refusals) and the two assertions that pinned the old open dummy now pin the dealt-hidden one. All 26 unit suites PASS; e2e PASS on Node AND under wrangler dev (532 assertions).
- **Live verification:** served `/engine.js` byte-identical to the local refreshed copy (one first fetch hit the usual edge-propagation lag; a re-fetch ~35s later matched). Scratch GM table t-ebd5574e (deleted afterwards): seats claimed; GM read via bgs.py showed the dummy's 9 faces with designation 'dummy', a player read showed 9 stubs; `bgs.py act … zone_privacy_set {"zone":"dummy-hand","private":null}` landed (seq 54, eventCount 54 → 55) and the player read then showed the identical 9 faces with the designation gone; the ledger carried the flip text with `was: 'dummy'`. Protected tables t-771d4bc8 and t-4554bcee read back via bgs.py BYTE-IDENTICAL (state and ledger) to their pre-deploy captures. NOT pushed to GitHub (per the task brief).

## Simultaneous phases for GM tables — 15 Dec 2026 (deployment `b9a9f5d07a444bc4ac479429164a73c1`)

Tyler's settled design (see `~/workspace/board-game-sandbox/phases-and-simultaneous-rounds.md`, status updated to built): the turn marker generalises from one player to a SET of players still to act; anyone in the set submits in any order; when every expected submission is in, the table locks and only the GM's ruling plan is accepted; submissions stay pending and sealed until ruled. Built on top of the single-trip ruling (`35d265c2`) and the zone privacy flip (`88251dc9`). The engine learned nothing game-specific.

- **The awaiting set (shared/engine.js):** an ordinary marker, `markers.awaiting`, holding a list of usernames — declared/cleared with `marker_set` (`value: null` clears), so it is settable via `bgs.py act` and as gm-rule bookkeeping, lives in state, and flows through summarize/stamp/sync/gm-context/replay/undo like any marker. The fold validates it (a list of distinct non-empty usernames, or null — a bare string, a duplicate or an empty list is refused). **Remaining and locked are DERIVED, never stored** (`declaredAwaiting` / `awaitingStatus`): declared minus the players holding a closed (submitted, still-pending) turn; `locked` ⇔ a set is declared and remaining is empty. Summaries carry `awaiting: {declared, submitted, remaining, locked}` or null; the D1 stamp carries only the remaining list (`awaiting` TEXT column — `[]` = locked phase, NULL = no phase; remote + local D1 ALTER applied before the code deploy, DDL noted in `worker/schema.sql`); directory rows (both servers) carry the same remaining list.
- **Server enforcement (GM tables, phase active):** submit-turn is accepted ONLY from a declared player who has not yet submitted — fellow members' waiting turns do NOT block, and `current_turn` is not consulted; a non-member is refused naming who the GM is waiting on; a double submission is refused ("you have already submitted this phase…"); a waiting turn from OUTSIDE the set still blocks everyone. When the set empties the phase locks by construction (members have turns in; everyone else was never in the set) and `sealRoll` also refuses while locked (checked after its idempotency block, so a retry of a pre-lock roll still resolves). The legacy `endTurn` pending-submit gate is phase-aware the same way. **While NO set is active, behaviour is byte-for-byte the previous flow** — every existing table and game is unaffected (the whole pre-existing suite staying green is the regression proof, plus a spot check in the new suite).
- **Multi-verdict gm-rule:** `gmContext` now returns `pendingTurn` (earliest submitted, unchanged) PLUS `pendingTurns` (all submitted turns, per-reader redacted) and `awaiting`. `gmRule` accepts a plan with `verdicts: [{pendingId, verdict, reason?}]` as an alternative to `pendingId`+`verdict` (mutually exclusive; duplicate pendingIds refused; each reject needs its reason; bookkeeping `actions` require at least one approve; an all-reject plan's default say names each player and their reason; the single-rejection default is word-for-word the historical one). Verdicts apply in list order, then bookkeeping, the ONE final say, and the end of the GM turn — same atomic snapshot rollback, same baseEventCount stale guard, same idempotency. The result gains a per-turn `verdicts` array; for a single-verdict plan the original top-level fields are unchanged. Both servers' `/gm-rule` responses pass `verdicts` through; `bgs.py` needed no changes (plans and contexts pass through untouched). Connector doc gained a phases section.
- **One real defect the build caught — generated piece-id collisions:** a spawn's id is assigned when a batch is folded, and two phase submissions fold against the SAME base state, so both stored batches claim the same generated id (`p1`); approving the second collided ("piece p1 already exists") and the whole phase plan failed. Fix in `approveTurn`: a spawn whose stored id is already taken on the current table (including by an earlier spawn in the same approval fold) is folded without its stored id — the fold assigns a fresh one from the live sequence — and the batch's own later references (`piece_moved`/`piece_removed`) are rewritten to follow the piece. In the one-at-a-time flow ids never collide, so nothing is ever rewritten there. Verified live: the scratch phase's two spawns landed as p1 (ivan's nought) and p2 (henry's cross).
- **Client (minimal, no redesign):** `statusText` appends " · waiting on: X, Y" while a phase collects and " · phase complete — waiting for the GM" when locked; `draftGateError` gained a phase branch mirroring the server gates (not in the set / already submitted / locked / outside-turn blocks), and the Submit button is disabled for a viewer not in `awaiting.remaining`; the polling view carries `awaiting` — a phase member still to submit polls FAST (fellow submissions are news) even when the turn marker names them.
- **Briefs (setups/build-ninetynine.mjs, regenerated — never hand-edited):** shared rules gained "BIDDING AS A SIMULTANEOUS PHASE" (the GM opens the phase by setting awaiting to every live player when a deal is dealt — first deal and each new deal; bids are not ruled one at a time; the completed phase is ruled in ONE multi-verdict plan whose bookkeeping clears awaiting and sets up the lead). 3-player: premium calls ride inside the phase submission; competing claims are resolved at the phase ruling (a reveal overcalls a declare; otherwise nearest dealer's left; a losing claim is rejected for resubmission as a plain bid, except a declarer overcalled by a revelation, who may resubmit as a revelation and hold the premium if priority is theirs). Dummy game: both may declare (both can stand), neither may reveal; the dummy-hand privacy flip rides in the closing plan's bookkeeping alongside clearing awaiting and setting the non-dealer's first lead. Splendor and Yahtzee briefs unchanged. Existing tables keep their snapshotted setups, as always.
- **Watcher hook (`bgs-gm-turn-watch`, updated in place, still enabled):** the script's waiting rows now carry the directory's `awaiting` list, and a table with a phase still collecting is excluded from the auto-start candidates. The prompt gained a PHASE CHECK branch before step 1, all prior guidance preserved in substance: non-empty awaiting → HOLD (no thinking note, no context read, no ruling, no report); empty list → rule the whole phase in one multi-verdict plan (thinking note names the phase; judge from `pendingTurns`; bookkeeping closes the phase or reopens it for a resubmitting player alone); absent/null → today's flow unchanged. Dry run clean (cadence gate); the new jq projection verified against the live directory.
- **Tests:** new `test/phases.test.js` (64 assertions: declaration validation + summary/stamp visibility; any-order submissions crossing players off; non-member, double-submission and lock refusals incl. a sealRoll refusal under lock on the Yahtzee fixture with the pre-lock retry still resolving; multi-pending gm-context with per-player sealing; multi-verdict plans — approve both, approve+reject with the phase reopened for the rejected player, all-reject default say, atomic failure leaving everything untouched, shape validation, stale guard; a single-shape plan ruling one turn mid-phase; undo of the declaration; the client status line's three shapes) and polling gained 3 phase-cadence assertions. e2e gained a 14-assertion HTTP section (summary/directory/sync phase visibility, reverse-order submissions, double-submission refusal, sealed per-player context, the multi-verdict plan over HTTP). **All 27 unit suites PASS; e2e 544 assertions PASS on Node AND under `wrangler dev`.**
- **Deploy:** remote D1 ALTER (`awaiting` column) applied and verified via pragma BEFORE the code; manifest regenerated (34 assets; `web/engine.js` refreshed from `shared/engine.js`); fresh esbuild bundle verified to carry `awaitingStatus`/`pendingTurns` and the new brief text before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `b9a9f5d07a444bc4ac479429164a73c1`. Served /engine.js, /app.js, /render.js and /polling.js byte-identical to local.
- **Live verification:** scratch GM tic-tac-toe table t-ddd78a59 (deleted afterwards, post-delete read 404): seats claimed; GM declared awaiting [henry, ivan] via `bgs.py act` + end_turn; ivan submitted FIRST (reverse order), the summary crossed him off; henry submitted second; the phase locked; a third submission was refused (400, "already submitted this phase"); `bgs.py get_context` returned both pendingTurns with awaiting locked; ONE multi-verdict `bgs.py rule` plan approved both (verdict "multi", approved entries 6 and 7), its bookkeeping cleared awaiting and set current_turn to henry; the response state showed both pieces on the board (p1 nought cell 0, p2 cross cell 4 — the remap live), pendingCount 0. Protected tables t-771d4bc8 and t-4554bcee read back via bgs.py identical to their pre-deploy captures (states identical apart from the new `awaiting: null` field; ledgers fully identical). NOT pushed to GitHub (per the task brief).

## Ninety-nine end-of-deal flow, marker readout tiles, tricks counters — briefs rewritten wholesale — 16 Dec 2026 (deployment `a28122bf-8d32-45b6-aef7-4d2aa1b8601c`)

Four of Tyler's directions from his own Ninety-nine playtesting on 15 Dec, landed together. Process note: the identical bundle was uploaded twice seconds apart (the first run's output truncated before the result could be read, as twice before); the second upload is the live deployment, no code difference. NOT pushed to GitHub (per the task brief).

- **Readout tiles — a generic marker display (engine + client).** New component kind `readout` (shared/engine.js): a component declares `{ marker: '<name>', label }`; `component_added` validates the marker is a non-empty string, and `checkLocation` refuses pieces in a readout (it holds nothing, like a supply/counter/board/slot for placement). No summary changes were needed — components and markers already flow through summarize on both servers, so tiles work in live state, sync, replay and ghost rendering with no special cases. Client (web/render.js): `readoutEl` renders label + the marker's current value from the view's markers; an unset marker shows "—"; a value naming a seat id shows that seat's claimed username (the existing seat-name substitution); web/app.js now carries `markers` into the render view (which also covers playback, rendering through the same path), and the stacked component loop gained a readout branch. CSS: a simple bordered tile (`.readout`). Gallery fixtures gained the two tiles; the gallery's marker-less views render the "—" placeholder.
- **Ninety-nine setups (setups/build-ninetynine.mjs, regenerated — never hand-edited).** Both setups: the Revealed bids zone is REMOVED (the trick zone widened from w6 to w12 to fill the middle row; the bid zones keep w6), and the per-player won-tricks zones are REMOVED — each hand (live players and the dummy) now has a tricks counter ("Player N — tricks" / "Dummy — tricks", seat-declared like the score counters). Two readout tiles sit at the right end of the middle row (x15, y8 and y9.7, 2.5×1.55): `trump-readout` bound to the `trump` marker (label "Trump") and `lead-readout` bound to the `lead` marker (label "To lead"). Existing tables keep their snapshotted setups, as always.
- **The briefs were REWRITTEN WHOLESALE (Tyler's brief-writing standard, settled 15 Dec late):** each brief is now one self-contained document in a fixed order — (1) what the game is and its rules source; (2) THE TABLE: what every zone, counter, marker and readout is for; (3) FLOW OF PLAY in sequence (deal → bidding phase → premium bids → tricks → deal end); (4) WHAT YOU CHECK on each kind of submission; (5) SCORING AND GAME END; (6) TABLE PROCEDURES as steps (opening/closing a bidding phase, collecting a trick, revealing the bids, running a new deal). No house notes, no patch archaeology, no references to other documents. Everything settled tonight is absorbed as if always written that way: hands dealt face down and the dummy's hand private to the GM until flipped face-up after the bids/declarations; bidding as a simultaneous phase with premium priority resolved at the phase ruling (dummy game: both may declare, neither may reveal); a declaration is the player flipping their own bid zone public in their submitted turn, a revelation (3-player only) likewise flipping their own hand zone public; the deal-end reveal is the GM flipping every bid zone public in place; collecting a trick is +1 on the winner's tricks counter with the three cards returned to the deck; the GM maintains the trump and lead markers so the readout tiles are never stale; and the deal-closing ruling deals the next deal in the SAME plan (reveal → score → set trump → gather all 36 cards into the deck → flip bid zones — and the dummy hand — back to private → reset tricks counters → re-deal → open the next bidding phase), with the dealing mechanics stated honestly (no shuffle/deal movement exists; the GM spawns from the deck and shuffles by returning gathered cards in a random order). The dummy's play order and who-plays-the-dummy rules are carried over unchanged in substance. The forced/no-choice card practice stays out of the briefs (it lives in the precedent library). New brief lengths: 3-player 10,478 characters, dummy 13,056 (the passage-patched drafts they replaced measured 8,767 / 10,409 in the generated JSON; the pre-tonight briefs audited at 5,142 / 6,183 before the phases, privacy-flip and tonight's additions).
- **Tests:** all 27 unit suites PASS on Node; e2e PASS on Node. New/updated: render suite (157 assertions — readout tile rendering: label + value, unset → "—", seat-id value → claimed username, changed marker re-renders); privacyflip suite gained an engine block (both tiles dealt bound to their markers, piece_moved into a readout refused, readout without a marker refused, the bound marker served in summaries); e2e updated (revealed-bids absence pinned, bid/trick widths, brief pins — flip-in-place wording, no "Revealed bids", same-plan re-deal, lead-marker duty in both briefs; readout component assertions for both setups; behavioural reveal sections rewritten to flip bid zones in place; sort/seat assertions moved from won zones to tricks counters; a tricks-counter existence assertion); gallery suite (mid-game fixture now holds 30 cards on the table — the two collected tricks are back in the deck — and its fixtures dropped the won zones and gained the readout tiles).
- **Live verification:** served /api/setups carries both rewritten briefs (10,478 / 13,056 chars, WHAT YOU CHECK and TABLE PROCEDURES present, no "Revealed bids"). Scratch tables created from each served setup and deleted afterwards (t-a440dc39, t-f6c7930d): components show both readout tiles, no revealed-bids, no *-won zones, and tricks counters p1/p2/p3-tricks (3-player) and p1/p2/dummy-tricks (dummy). Protected table t-4554bcee read back via bgs.py BYTE-IDENTICAL (state and ledger) to its pre-task captures.
- **⚠ Protected table t-771d4bc8 — PRE-EXISTING LOSS, not caused by this work:** the tic-tac-toe table returns 404 "table not initialised" on every read path and is absent from the directory listing. This was discovered BEFORE any edit or deploy in this task (the pre-task captures for it are the same 404 body), and it still reads 404 after this deploy, unchanged. It verified byte-identical as recently as the phases deploy (~22:41 on 15 Dec); the loss happened between then and ~23:52 the same night, in a window where this task made no deploy and no table writes. Flagged to Tyler via the parent agent — needs a decision/investigation of its own; nothing in this deploy touched it.

## Game lab — the registry page + framework docs — 16 Dec 2026

Tyler: "make it" — the game-testing framework from
`game-testing-framework.md`, all three build-order steps at once.
The framework documents live in the sandbox folder (not deployed):
`game-registry.md`, `new-game-pipeline.md`, `playtest-protocol.md`,
`issue-log-template.md`. This deploy is the one site change:

- **Game lab page (`/lab.html` + `web/lab.js` + `web/lab-data.js`):**
  the registry rendered read-only — a "Tyler's designs" section
  (empty state: no designs yet, awaiting the first idea) and the five
  reference games (tic-tac-toe, Splendor, Yahtzee, Ninety-nine
  3-player, Ninety-nine + dummy), each with a stage chip, a one-line
  pitch, a four-part summary (Objective / Contents / Setup / Flow)
  and its brief/playtest pointers. The data is baked in
  `web/lab-data.js`, mirroring `game-registry.md` (the registry's
  document home; the file header says to keep the two in step). No
  editing UI, no new API endpoints, no engine changes.
- **Hamburger menu:** one new item, "Game lab" → /lab.html, after
  "Games" (index.html; the app.js menu comment updated to match).
  Styles added to style.css in the games-page conventions (.lab-*).
- **Tests:** all 27 unit suites PASS; e2e 546 assertions PASS on
  Node. Local-server check: /lab.html 200, the index carries the new
  menu item, and a jsdom render of the real lab.js shows the empty
  designs state, all 5 reference games, their stage chips and the
  four-part rows.
- **Deploy:** manifest regenerated by `worker/build-web-assets.mjs`
  (37 assets — /lab.html, /lab.js, /lab-data.js added), script-only
  via deploy-bgs.py (esbuild bundle of worker/deploy-entry.js),
  migration old_tag v1, deployment
  `b694f0b389544e1f8b8fe3a627b8f4e2`. Live-verified (browser-UA):
  GET /lab.html → 200 with both registry sections; /lab.js 200;
  /lab-data.js carries all five games; /style.css carries the lab
  rules; the served index's menu carries the Game lab item (one
  early fetch raced edge propagation and missed it; the re-check
  ~20s later was clean). Protected tables untouched: t-4554bcee and
  t-ec4ac00e read back BYTE-IDENTICAL (state and ledger, via
  bgs.py) across the deploy.

## Ledger entry timestamps — 16 Dec 2026 (deployment `014e4b732c9641a79e38c3c6374d6025`)

Tyler's ask: every ledger entry in the client shows when it happened —
just the time of day while the entry is recent, "x days ago" once it is
older. His threshold, corrected mid-brief: **18 hours**, not 12.

- **Timestamp source (client-only — no engine, server or format
  change).** Every entry the client receives already carries
  `openedAt` and `closedAt` (ms epoch) — set by the engine when the
  entry opens/closes and served untouched on both read paths
  (`/ledger` and the sync delta; verified against the live API).
  The label uses `closedAt` — when the turn landed — falling back to
  `openedAt` for the one entry still open. One wrinkle worth
  recording: `bgs.py get_ledger` trims both fields from its own
  printed output, which briefly made the timestamps look absent; the
  client path was never missing them.
- **The formatter (`web/timefmt.js`, new, pure).** Age under 18h →
  the entry's local time of day in 12-hour form ("9:24 am", "12:05
  pm"); age 18h or more → whole days elapsed with a floor of 1
  (18h → "1 day ago", 36h → "1 day ago", 60h → "2 days ago").
  Computed at render time from the entry timestamp, so the label
  ages correctly across re-renders and polls. A missing/unusable
  timestamp yields no label at all.
- **Rendering (`web/render.js` + `web/style.css`).** `ledgerEntryEl`
  appends a quiet `<span class="entry-time"> · …</span>` to the entry
  header (normal weight, .82rem, #999 against the header's 600/#444).
  Nothing else in the entry changes. The gallery fixtures carry no
  timestamps, so its ledger sections render exactly as before.
- **Tests:** new `test/timefmt.test.js` — 21 assertions (both
  branches, the exact-18h boundary, 36h/60h day rounding, midnight /
  noon 12-hour edges, zero-padded minutes, clock-skew future
  timestamps, missing timestamps, closedAt-over-openedAt choice).
  All 28 unit suites PASS on Node; e2e PASS on Node.
- **Deploy:** manifest regenerated (38 assets — `/timefmt.js`
  added), fresh esbuild bundle verified to carry the formatter
  before upload, script-only via deploy-bgs.py, migration old_tag
  v1, deployment `014e4b732c9641a79e38c3c6374d6025`.
- **Live verification:** GET / → 200; served /render.js, /style.css
  and /timefmt.js carry the feature. Real ledgers fetched over the
  client path and rendered with the PRODUCTION-served render.js
  under jsdom: t-4554bcee — 110/110 entries labelled (yesterday's
  early entries "1 day ago"; the final entry, ~17.5h old, "4:03
  pm"); t-ec4ac00e — 73/73 labelled, all time-of-day, the
  still-open GM entry labelled by its openedAt ("9:24 am").
  Protected tables t-4554bcee and t-ec4ac00e read back via bgs.py
  BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy.
  NOT pushed to GitHub (per the task brief).

## Playback animation slowed — 16 Dec 2026 (deployment `9c17282236e5444184f7899ee2c75f63`)

Tyler's ask: "make the animation steps a little slower."

- **The change (`web/playback.js` only).** `stepDurationMs` is the
  single source of playback timing — app.js derives every step
  timer, FLIP transition, spawn/removal animation and the Replay
  last turn pacing from it — and all three of its constants scaled
  by the same ~1.4x: per-step **420ms → 600ms**, whole-turn cap
  **~4.2s → ~6s** (6000 / visualCount), and the long-turn floor
  **120ms → 170ms**, so short, long and very long turns all step
  slower by the same proportion. Nothing else about playback
  behaviour changed: never the viewer's own actions, never during a
  local draft, still cancels on viewer action, Replay uses the same
  timing by construction.
- **Tests:** `test/playback.test.js` timing assertions updated to
  the new values (600 at 1–10 actions; 300 at 20; the 170 floor at
  40 and 500). All 28 unit suites PASS on Node; e2e PASS on Node.
- **Deploy:** manifest regenerated (38 assets, unchanged count),
  fresh esbuild bundle verified to carry the new timing (and no
  `4200`) before upload, script-only via deploy-bgs.py, migration
  old_tag v1, deployment `9c17282236e5444184f7899ee2c75f63`, live
  16 Dec 2026 09:42 AWST.
- **Live verification:** GET / → 200; served /playback.js
  byte-identical to the local file and carrying
  `Math.max(170, Math.min(600, Math.floor(6000 / visualCount)))`.
  Protected tables: t-4554bcee read back via bgs.py BYTE-IDENTICAL
  (state and ledger, md5-matched) across the deploy. t-ec4ac00e
  differs ONLY by live play that landed during the deploy window —
  entries 81–84 appended (Warmy's submitted gem take, GM-approved,
  turn passed back to Tyler; eventCount 214 → 223) — nothing
  rewritten or lost. NOT pushed to GitHub (per the task brief).

## Playback pool tracking: pieces travel to and from the supplies — 16 Dec 2026 (deployment `cd292026-f248-4463-8046-d0dcf1d89f96`)

Tyler's ask, in two messages: "can you make the animations from pools, have it track the entity from the pool to its new home?" — "and vice versa if going into the pool". Client-only; no engine, server or pacing change (the 600ms steps / ~6s cap / 170ms floor from the previous deploy stand).

- **The step contract (`web/playback.js`).** The runner's step descriptor now carries the pool for the two piece-lifecycle steps. A `piece_spawned` step gains `fromSupply` — the pool the piece was drawn from, read off the recorded action payload (the engine keeps `fromSupply` on the spawn action). A `piece_removed` step gains `toSupply` — the pool the piece returns to, which the engine defines as the removed piece's own origin supply (`piece.fromSupply`), so the runner reads it from the BEFORE summary's copy of the piece. Both are null when the piece has no pool (a spawn from an explicit prototype, or such a piece's removal) — the presenter's signal to keep the old behaviour for that step. Replay last turn runs through the same runner, so it gains the same tracking by construction.
- **Locating the pool (`web/render.js` + `web/app.js`).** `supplyRowEl` now stamps `data-supply-id` on the supply row — the one builder every supply renders through, in the stacked supplies panel and in board slots alike. The presenter's new `findSupplyRect` resolves a pool id to a screen rect: the row's template piece (the visible stack/token) is the precise endpoint; the row itself is the fallback for a pool whose template is not currently drawn (a spawn that just emptied it still shows its "0 left" row). A missing element, or one with a zero-size rect (not rendered / hidden), yields null.
- **The animations (`web/app.js`, `animatePlaybackStep`).** Spawn with a locatable pool: the REAL destination element FLIPs from the pool's rect to the home the render gave it (`flipPiece` with a synthetic from-rect — the same screen-space math as a move, so board zoom/pan is respected, and a pool in the side panel tracks to an on-board home correctly). Removal with a locatable pool: the fixed-position clone that already stood in for the vanished element now travels — an inline `transform` transition over the step duration translates it from its last rect to the pool's rect, and it is removed on arrival (the pool's remaining count in the same render already includes the returned piece, so the clone lands on the stack it rejoins). Fallbacks unchanged in both directions: no pool named, or none locatable → the spawn fade/scale-in (`.pb-spawn`) and the removal clone's in-place fade (`.pb-removal-out`), exactly as before.
- **Tests:** `test/playback.test.js` gained a pool block (6 assertions): a four-step turn (supply spawn, its removal, a pool-less spawn, its removal) pins `fromSupply`/`toSupply` on each step — the supply named on both pool steps, null on both pool-less steps — and a clean exhaust. All 29 unit suites PASS on Node (exit 0); e2e PASS on Node. The DOM half is not separately asserted: the jsdom client suites give every element a zero-size rect, so `findSupplyRect` returns null there and the fallback paths are what they exercise (all green, unchanged behaviour); the travel paths reuse the live-proven `flipPiece` and the removal-clone scaffolding verbatim.
- **Deploy:** manifest regenerated (38 assets, unchanged count), fresh esbuild bundle verified to carry `findSupplyRect` / `dataset.supplyId` / `toSupply` before upload, script-only via deploy-bgs.py, migration old_tag v1. Process note: the identical bundle was uploaded twice seconds apart (the first run's output was truncated before the deployment id, as twice before); the second upload is the live deployment, `cd292026-f248-4463-8046-d0dcf1d89f96`, live 16 Dec 2026 09:49 AWST. No code difference between the two.
- **Live verification:** GET / → 200; served /app.js, /render.js and /playback.js byte-identical to the local changed files (pool rect helper, supply-id stamp and step fields all present). Protected tables: t-4554bcee read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy. t-ec4ac00e differs ONLY by live play that landed during the deploy window — the before-ledger is an exact prefix of the after-ledger, with 8 entries appended (89–96: Warmy's 3-gem take and Tyler's 3-gem take, each GM-approved with the turn passing; eventCount 232 → 246; six new gem pieces in the two pools and the bank supplies' remaining counts down to match) — nothing rewritten or lost. Tyler's eyes on a live playback remain the final check of the tracking itself. NOT pushed to GitHub (per the task brief).

## Splendor six-column layout: per-colour pools, vertical fan, pool tints, no zone titles — 16 Dec 2026 (deployment `980c60c1b0634cbfb0bc23987095d347`)

Tyler's approved design (16 Dec 2026): per player, six columns — five colour columns (that colour's gem pool above its bought-cards zone, the cards fanning downward) plus a sixth column at the band's edge (gold pool above the reserved zone); gem pools shaded + outlined in their colour so an empty pool still reads; zone titles gone; padding tightened. Everything is generic display declarations + generic rendering support — no Splendor-specific code anywhere.

- **Generic features (`shared/engine.js`, `web/render.js`, `web/style.css`).** (1) *Pool colour:* a component may declare `color` (a supply may instead carry it on its piece prototype); `poolColorOf` resolves it (component declaration wins, then the supply prototype's, never the hash fallback) and the rendered supply row / zone gets the `pool-tinted` class + `--pool-color`/`--pool-tint` custom properties — background wash via the existing `lightTint`, outline in the full colour. Works in the supplies panel and in board slots (both render through `supplyRowEl`/`zoneComponentEl`). The CSS tint rules sit BEFORE the drop-target rules so the green drag highlight still wins the specificity tie. (2) *Vertical fan:* a zone may declare `fan: 'vertical'`; on a board it renders through a new branch of `zoneComponentEl` extending the tight-frame machinery — `tightCardColumnLayout(count, maxH)` is the column counterpart of `tightCardLayout`: one card wide, cards cascading downward at a 40px full step (a card's whole top strip — colour + points — stays visible), the step shrinking to a 24px floor as the column outgrows its slot, then clipping; pieces carrying their own in-zone positions are exempt (the generic path keeps their spots); ghosts follow the horizontal fan's rules. (3) *Title suppression:* a zone may declare `title: false`; its header row doesn't render — unless the zone holds dice, when the header survives carrying only its Roll control (the button's home). (4) *Tighter padding (modest, global):* board-slot padding 3px → 2px with the coupled slot allowance in `boardComponentEl` −6 → −4; board grid gap 8px → 6px; zone-grid gap/padding 5px → 4px; card-fan padding 6px → 5px; supply margin-top .6rem → .45rem; component-title top margin .7rem → .5rem. `CARD_PAD` unchanged (clientcascade pins it). Engine: `validateSetup`'s folded pass now also validates `fan` (zones only, must be `"vertical"`) and `title` (zones only, must be boolean), mirroring the `roll` checks.
- **Splendor setup (`setups/build-splendor.mjs` → `setups/splendor.json`).** Board 18.5 × 32.6. Per player p ∈ {1,2}: pools `p{p}-gems-diamond|sapphire|emerald|ruby|onyx` and `p{p}-gems-gold`; bought-cards zones `p{p}-cards-diamond|sapphire|emerald|ruby|onyx` (holds card, `fan: 'vertical'`, the existing bought sort); reserved stays `p{p}-reserved`. Columns in COST_ORDER (diamond → onyx) at x = 2.55…12.75, w 2.4; the gold/reserved column at x=0. P2 band pools y=0 / cards y=3.75; nobles row y=10; tiers y=13.15/16.3/19.45 (h 2.9); bank 2×3 at x=12.75/15.6, y=13.15/15.55/17.95 (w 2.6, h 2.25); P1 band pools y=22.6 / cards y=26.35. Every zone declares `title: false`; every pool (bank supplies included) declares its gem's `color` at the component level. Geometry machine-checked: no overlaps, nothing out of bounds. Existing tables snapshot their setup, so the live game keeps the old layout; the new layout shows on the next Splendor table.
- **Brief rewritten whole** to the brief standard (game + source; the table, zone by zone; flow of play; what the GM checks per submission; scoring and game end; GM table procedures as numbered steps) describing the new layout: six pools per player, bought cards landing in the zone of their bonus colour, the 10-token limit counted across all six pools, payment verified colour by colour across pools, slot refills, nobles (a won noble rests in any bought-cards zone — it has no bonus colour), reserves and the gold pool. 5,821 chars; no reference to the old single gems/cards zones.
- **Tests:** render.test.js gained a pool-colour / vertical-fan / title-suppression block (14 assertions incl. an EMPTY tinted pool, the column layout math, and the suppressed-title-with-dice header) and its seat fixtures renamed to a per-colour pool; dicecup.test.js gained `fan`/`title` validation assertions; e2e.js's Splendor sections updated (geometry, declarations pins — every zone `title: false`, fan on the card zones, colour on all pools — takes landing per-colour, brief pins, seat-label texts); gallery.js fixtures rebuilt to the new layout with the drift pin intact and gallery.test.js's sort block replaced by per-colour column + fan pins; clientghost / clientreplay / checkpoints retargeted to the per-colour pools and bonus-colour card zones. All 28 unit suites PASS on Node; e2e PASS on Node and under `wrangler dev`.
- **Deploy:** manifest regenerated (38 assets, unchanged count), fresh esbuild bundle verified to carry `zone-fan-vertical` and the new setup (`p1-gems-emerald`) before upload, script-only via deploy-bgs.py, migration old_tag v1. The identical bundle was uploaded twice seconds apart (the first run's output was truncated before the deployment id); the second upload is the live deployment, `980c60c1b0634cbfb0bc23987095d347`, live 16 Dec 2026 ~10:14 AWST. No code difference between the two.
- **Live verification:** GET / → 200; served /render.js, /style.css and /gallery.js byte-identical to the local files. A fresh Splendor table created on the live worker from the new setup (t-118b3587): board 18.5×32.6, declarations present, scripted takes landed in the per-colour pools, a scripted purchase landed in the fan zone of the card's bonus colour; the scratch table was then DELETED. A fuller local render check (real page under the client harness) also passed: six columns per player in order, an EMPTY onyx pool rendering tinted with `--pool-color: #2b2b30`, the bank supply tinted, the bought card at the head of its column fan, zero zone-title text on the board. Protected tables: t-4554bcee read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy. t-ec4ac00e differs ONLY by live play — the pre-deploy ledger is an exact prefix of the post-deploy ledger with ONE entry appended during the window (a Tyler annotation, entry 133; the live game keeps its snapshotted old layout, as designed) — nothing rewritten or lost. NOT pushed to GitHub (per the task brief).

## Vertical fan zones fill their slot — 16 Dec 2026 (deployment `bf1e7f46b1664306b43da154717e05da`)

Tyler, looking at the new Bob vs Alice Splendor table: "whats up with that gap?" — each bought-cards zone sat in a 6-unit-tall board slot but rendered only ~one card tall while empty (and shorter than the slot until many cards were bought), leaving a large blank stretch of board under each player's card zones.

- **Diagnosis (confirmed in the code).** `zoneComponentEl`'s vertical-fan branch set the zone's height from `tightCardColumnLayout`'s return value — the cascade's CONTENT height: `CARD_PAD*2 + CARD_H` (128px) for an empty zone, growing only as cards arrived. The layout's step math was always capped at the slot height; only the frame was short.
- **The fix (`web/render.js`, client-only).** In the slotted vertical-fan branch the zone's height is now `opts.slot.h` — the slot's full inner height — at all times: empty, partly filled or full. The cascade lays out inside it exactly as before (same `tightCardColumnLayout` step math, same cap/clipping at the slot height; the function's returned height now documents the cascade's own content height). Width unchanged (one card plus padding). The fan branch only ever runs inside a board slot, so the no-slot path (the generic rendering) is untouched, as are fan direction, step sizes, padding, tints and titles.
- **Tests:** render.test.js gained 2 assertions in the fan block (a partly-filled fan zone fills its slot's full height; an EMPTY fan zone in a slot renders at the slot's full height — 284px for the 6-unit test slot). No existing assertion pinned the zone element's collapsed height (the layout-math pins stand, the function's contract being unchanged). All 29 unit suites PASS on Node (render 175); e2e PASS on Node.
- **Fresh-table verification (local harness, real page):** a new Splendor table rendered all 10 empty fan zones at their slots' full height (284px); after two cards were moved into p1-cards-emerald the zone still measured 284px and the cards cascaded inside it at the 40px step (tops 6px / 46px).
- **Deploy:** manifest regenerated (38 assets, unchanged count), fresh esbuild bundle verified to carry `zone.style.height = ${opts.slot.h}px` in the fan branch before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `bf1e7f46b1664306b43da154717e05da`, live 16 Dec 2026 ~10:25 AWST. (The identical bundle was uploaded more than once to capture the deployment id from the response — no code difference.)
- **Live verification:** GET / → 200; served /render.js byte-identical to the local file and carrying the fix. A fresh live Splendor table (t-9f8cf298) carried the new setup (10 fan zones, card slots h 6) and was then DELETED. Protected tables: t-4554bcee and t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy — no live play landed on t-ec4ac00e during the window. NOT pushed to GitHub (per the task brief).

## Splendor pools as supplies, declared-only colour, player-area frames, reserved divider + on-zone title, reserved fan — 16 Dec 2026 (deployments `a6cf8433b5c74d39bde39b16fba26217`, then `d517417e65ae4957832836b257ab9f9e` with the reserved-fan correction; the second is live, ~11:00 AWST)

Tyler's asks across the morning: (A) "use supplies, and keep it so the items still animate between the two. no counters on the side menu" — player gem holdings become supplies (pools) with drag-and-drop between the two pools preserved; (B) colour is a plain setup declaration with NO inference ("without it trying to be cool with matching contents"); (C) a border around each player's personal play area (titles stayed off); then two corrections from his screenshot check — the reserved column must read as a separated section (it is the divider), and the reserved zone carries its title ON the drop zone; finally, from a second screenshot, EVERY card zone configured with sorting and fanning (the reserved zones had neither, and two reserved Tier II cards piled sideways). Everything generic — no Splendor-specific code.

- **Pool-to-pool mechanism (`shared/engine.js`, `web/ghost.js`, `web/app.js`, `web/playback.js`).** One movement covers both directions: `piece_spawned` whose `to` names a SUPPLY draws from `fromSupply` as usual and is then absorbed into the destination supply's stock (non-stack: `remaining++`; stack: the prototype is pushed on top) — no piece is created and no `pieceId` is recorded; the action text keeps the ordinary spawn shape (`spawned <label> → <dest label>`), so seat-label substitution and the GM's reading are unchanged. Spawning a supply into itself is a recorded no-op. A piece dropped onto a FOREIGN supply rides `piece_removed`'s new optional `toSupply` (absorbed into that supply; the origin keeps its decremented count; naming the origin is exactly the plain return). Supply `count` validation relaxed to non-negative (a player pool starts at 0). Client drops: a spawn drag onto a supply posts the into-supply spawn; a piece drag onto its origin supply is a plain removal, onto a foreign supply a removal with `toSupply`. Ghost fold: into-supply spawns create no ghost piece (pool counts are component state — the GM reads takes from the pending action list, like counter changes); removals fold onto the named destination stack. Playback: steps for into-supply spawns carry `toSupply` + `spawnProto` (the drawn prototype, read from the before summary); the presenter flies a token clone centre-to-centre between the two pool rects over the step duration, falling back silently when a pool isn't rendered. Redaction unaffected (privacy designations are zone-only).
- **Colour is declared, never inferred (`web/render.js`).** `poolColorOf` returns ONLY the component's own declared `color`; the prototype fallback added in the layout build is removed — no declared colour, no tint (the Ninety-nine deck supply loses its side-effect tint). `cardColor`/`pieceColor` deliberately untouched: they read a PIECE's own declared face data (the declared-asset rule), not a component colour inferred from contents.
- **Frames (`shared/engine.js`, `web/render.js`, `web/style.css`).** New generic component kind `frame`: a bordered rectangle at a board `at` rect — visual outline only, no text ever, `pointer-events: none`, rendered FIRST (behind every slot it surrounds); a declared `color` sets only its border colour. Splendor declares one frame per player band plus a thin divider frame in each reserved gap.
- **Reserved divider + on-zone title (`setups/build-splendor.mjs` → `setups/splendor.json`, `web/render.js`).** The colour columns shifted right (Diamond x=3.15, step 2.55) so the reserved column stands apart behind a 0.75-unit gap (0.15 elsewhere) with the divider frame centred in it; board stays 18.5 wide. Generic title extension: a zone's `title` may be a non-empty STRING — that text renders ON the zone itself (`.zone-inlabel`, a small tag inside the zone; the layout reserves its 20px strip in the tight, fan and generic branches) with no header; `title: false` still suppresses, dice zones keep their Roll-only header. Only the reserved zones declare it: `title: 'Reserved'`.
- **Reserved fan + the fan gate (`setups/build-splendor.mjs`, `web/render.js`).** Diagnosis from Tyler's screenshot: the zone was P2's reserved zone on t-21c772b1 — the one card zone declaring neither `fan` nor `sort` (the two Tier II cards were a local draft; no ledger actions ever targeted it). Reserved zones now declare `fan: 'vertical'` and a sort (points, then tier, then bonus colour; the bought columns keep bonus colour, points, tier — points-based within the colour). Audit: the tier slots and nobles zone hold positioned pieces only, where the fan by design keeps their spots; every zone where cards accumulate unpositioned now declares fan + sort. Generic trap removed: the vertical-fan branch previously ALSO required `isCardZone` (holds/contents inference), so a declared fan could be silently dropped — the declaration alone now drives the branch.
- **Splendor setup + brief.** Player pools are supply components (`count: 0`, declared colour, the gem prototype) in the same column slots; bank unchanged. The brief was rewritten WHOLE (final 6,299 chars): holdings are the six pools' stocks, takes/payments are pool-to-pool spawns, the 10-token limit is the sum of pool stocks, payment verified per colour pool, reserves/gold likewise; no `counter_changed`, no reference to the old gem zones.
- **Gallery (`web/gallery.js`).** Fixtures rebuilt onto the final layout (pools as supplies, frames, divider, Reserved titles, reserved fan). The "game in progress" stories (Fresh deal / Mid-game / Late game) carried over, plus a NEW "End game" story: a deliberately over-full board past the winning score — Player 1's emerald fan holds eight cards (the cascade at its tightest step), 19–20 bought cards each, a noble each, reserved zones occupied (3 and 2), some pools stocked and others empty, bank nearly dry, prestige 22/23 — the worst-case clutter, for judging crowding. `game-registry.md` / `web/lab-data.js` contents wording updated in step ("gem pool supplies"); `gm-handbook.md`'s vocabulary rows now describe spawn-into-supply and removal `toSupply`.
- **Tests.** All 28 unit suites PASS on Node (render 181 incl. the declared-only colour pins, the in-zone title strip and the fan-gate trap pin; gallery 47 incl. frame/divider/inlabel pins and the end-game crowding pins — eight-card column at a shrunken step, fanned reserved cards, 22/23 counters; playback incl. pool-to-pool step pins; clientghost rewritten around the real-UI pool take and PASS; checkpoints/clientreplay retargeted to pool stocks and PASS); e2e PASS on Node and under `wrangler dev` (geometry pins incl. the reserved gap/frame rects, declarations pins incl. reserved fan+sort, take/payment as stock movements with no piece created, removal-into-bank absorption).
- **Deploy:** manifest regenerated (38 assets), bundles verified to carry `board-frame` / `spawnDestSupply` / `zone-inlabel` (then `RESERVED_SORT` for the correction) before upload, script-only via deploy-bgs.py, migration old_tag v1. First deployment `a6cf8433b5c74d39bde39b16fba26217` live 16 Dec 2026 ~10:56 AWST; the reserved-fan correction redeployed as `d517417e65ae4957832836b257ab9f9e`, live ~11:00 AWST — the live one.
- **Live verification:** GET / → 200; served /render.js, /app.js, /playback.js, /style.css, /engine.js, /gallery.js, /ghost.js byte-identical to local. Fresh live Splendor scratch table: pools are supplies (emerald pool stock 0, declared colour), frames + divider present, reserved zones declare `title: "Reserved"` and the vertical fan + sort; a scripted take moved bank emerald 4→3 / pool 0→1 and a payment restored 4/0 — scratch table DELETED. Fresh live Ninety-nine table: its deck supply declares no component colour — nothing to tint. Protected tables: t-4554bcee and t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across both deploys — no live play landed during the windows. Existing tables (incl. Bob vs Alice, t-21c772b1) keep their snapshotted setups, as designed — the new layout, pools and reserved fan show on NEW Splendor tables. NOT pushed to GitHub (per the task brief).

## Splendor player-area polish: display names, supply stock format, column widths, bought-zone colours, tighter shop spacing — 16 Dec 2026 (deployment `19be532f-fec3-46a8-9c4b-7872ba1d238e`)

Tyler verified a mock-up of exactly this and said "thats what we want": friendly pool names with an "Empty"/"Nx" stock presentation, columns all one width with pools exactly as wide as the drop zones beneath them, bought-card zones shaded in their colour, and — added while the build ran — the shop items' spacing tightened with the shop-to-bank gap shrunk to match, so the shop and the bank read as one compact area. Everything generic — no Splendor-specific code.

- **Display names (`shared/engine.js`, `web/render.js`).** A component of ANY kind may declare `displayName` — a friendly name shown wherever the component's label is shown, separate from its underlying label, which is unchanged for ids, generated action text and the GM's reading. `componentDisplayLabel` returns the display name verbatim when declared (no seat substitution runs inside it — it is a complete friendly name); otherwise the label with the usual seat substitution. `validateSetup`'s folded pass validates it like the other display declarations (must be a non-empty string when present). Splendor declares it on every gem supply — bank and both players' pools: Diamonds, Sapphires, Emeralds, Rubies, Onyx, Gold.
- **Supply stock format (`web/render.js`, `web/style.css`, `web/app.js`).** `supplyRowEl` now renders the name line (display name or label) and, in the spot where the template piece renders, a `.supply-stock` group: the template piece with a bold "Nx" beside it while any remain, a bold "Empty" alone at zero. The "— N left" presentation is gone. ONE generic path covers every supply — stack/deck supplies take the same format (their label, a bold count, the back as template), so a tier deck reads "Tier I deck · 36x" the same way a pool reads "Diamonds · 2x". The supplies panel passes the view's seats through, so panel rows get display names too.
- **Column width diagnosis + fix (`web/render.js`).** Diagnosis: NOT setup geometry — pools and bought zones both declare w 2.4, and both board slots measure the same inner width (2.4 × 48 − 4 = 111.2px). The supply element filled its slot's full inner width, but the vertical-fan branch of `zoneComponentEl` sized the zone's FRAME to the cascade's content width (`CARD_PAD*2 + CARD_W` = 98px) — the same content-vs-slot slip as the fan-height fix, on the width axis. Fix (generic, renderer-side): a slotted fan zone's frame now fills the slot's width as well as its height, and the one-card cascade centres horizontally inside it (`cardLeft = max(CARD_PAD, round((slot.w − CARD_W)/2))`). Non-fan zones and the no-slot path are untouched.
- **Bought-zone colours (`setups/build-splendor.mjs` → `setups/splendor.json`).** Each bought-cards zone declares its colour (diamond #7d94a8, sapphire #2569c4, emerald #1a9e54, ruby #cf2e35, onyx #2b2b30), so it renders shaded + outlined via the existing declared-colour machinery, empty or not. Reserved zones declare no colour — they hold any colour. The Splendor brief is unchanged (the presentation it describes did not change).
- **Shop spacing (`setups/build-splendor.mjs` → `setups/splendor.json`).** One tight gutter of 0.15 units across the whole shop-and-bank area: between shop items 0.25 → 0.15 (deck → slot 1, slot → slot at a 2.4 pitch, nobles zone likewise), between the rows (tier pitch 3.15 → 3.05 from y=13.05; the nobles row ends 12.9, so its gap to Tier III is 0.15 too), and the shop → bank gap 0.75 → 0.15 (last slot ends x=11.6, bank starts x=11.75, its columns 0.15 apart at x=11.75/14.5, rows at a 2.4 pitch from y=13.05). The bank's right edge lands at x=17.1, so the board width trims 18.5 → 17.4 to keep the bank's 0.3 right margin. Player bands untouched. Geometry machine-checked: no overlaps (frames excepted), nothing out of bounds; a strip-diff against the pre-build setup confirms the card/gem data is identical apart from the new declarations and the shop/bank geometry.
- **Gallery (`web/gallery.js`).** Splendor fixtures mirror the build: display names on the gem supplies, colours on the bought zones, the tightened geometry (board 17.4 wide, bank/tier/nobles positions) — the placement-drift pin against setups/splendor.json holds. The Fresh deal note now describes the friendly names, the Empty/Nx stock and the shaded card zones; the Components tab's supply stories were reworded to the new presentation ("Supply — stock", "Supply — empty", the deck story).
- **Tests.** All 28 unit suites PASS on Node: render gained display-name pins (verbatim preference, empty-string fallback), supply-format pins (Empty at 0 with no template, "2x" beside the template, display-name label, deck format) and fan pins (centred cascade left edge, frame width = slot width); dicecup gained displayName validation assertions; gallery gained a pin that all ten fresh-deal bought zones are pool-tinted with the right `--pool-color` (the tinted count now covers pools AND card zones); e2e gained exact display-name pins on all 18 gem supplies, bought-zone colour pins + no-colour reserved pins, the new geometry pins (board 17.4 wide, 0.15 gutters incl. shop → bank) and the 17.4 bounds check. e2e PASS on Node and under `wrangler dev`.
- **Fresh-table verification (local harness, real page):** 27 checks, all PASS — for every colour column of both players the pool slot and the bought-zone slot render at the same width and the fan zone fills it (111.2px); bank Diamond pool reads "Diamonds · 4x", bank Gold "Gold · 5x", an empty player pool "Diamonds · Empty" with no template drawn; all ten bought zones tinted in their colours while empty; reserved zones untinted.
- **Deploy:** manifest regenerated (38 assets, unchanged count), fresh esbuild bundle verified to carry `supply-count` / `displayName` / `componentDisplayLabel` before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `19be532f-fec3-46a8-9c4b-7872ba1d238e`, live 16 Dec 2026 11:22 AWST.
- **Live verification:** GET / → 200; served /render.js, /app.js, /style.css and /gallery.js byte-identical to the local files (fetched with a cache-buster — the plain URLs first returned a stale edge-cached copy of render.js/app.js, the previous deployment's files; the cache-busted fetch is the new deployment's). Fresh live Splendor scratch table (t-6c8aeaa1): board 17.4 × 32.6, bank display names Diamonds/Sapphires/Emeralds/Rubies/Onyx/Gold, player pool "Diamonds" at 0, bought-zone colours as declared with none on reserved, bank gold at x=14.5; a scripted take moved bank emerald 4→3 / P1 emerald pool 0→1 — scratch table DELETED. Protected tables: t-4554bcee AND t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy — no live play landed on t-ec4ac00e during the window. Existing tables keep their snapshotted setups — the polish shows on NEW Splendor tables. NOT pushed to GitHub (per the task brief).

## Gallery draft: Splendor player area (shorter pools, frame margins, frame titles) + gallery fidelity fixes + Components storybook — 16 Dec 2026 (deployment `88133aa31122420ca2c6a4c49e1947c4`, live ~11:45 AWST)

Tyler's asks: (1) draft the next Splendor player area IN THE GALLERY first for his review — the gem pools are far taller than they need to be, the top player's gold pool clips the player-area frame border, and the player areas still have no title identifying the player; (2) audit the gallery's rendering against the real table page and fix the discrepancies ("I can see some discrepancies between the gallery and the real game... canvas working and everything"); (3) overhaul the Components tab Storybook-style: one group per component kind, named stories per state combination, and a controls panel (attribute dropdowns) that re-renders a featured instance live. DRAFT ONLY: setups/splendor.json and the Splendor brief are UNCHANGED; the live setup still deals the current layout (verified on a fresh live table: board 17.4 × 32.6, frames seat-less).

- **Frame seat titles (`web/render.js`, `web/style.css`).** Generic: a frame may declare a seat (the same `seat`/`private` declaration `seatOfComponent` reads for any component). New exported `frameTitleText(comp, seats)` resolves the title — the claiming player's username, falling back to the seat label, falling back to the seat id — and `frameEl(comp, view)` appends ONE `<span class="board-frame-title">` when a seat is declared: a legend straddling the frame's top border (surface-coloured background knocking the border line out beneath it). No seat declared → no title element at all: existing setups' frames render byte-for-byte as before (pinned in render.test.js). Nothing else about frames changes — still border-only otherwise, pointer-events none, rendered behind the slots. No engine change: the engine already copies component config verbatim and never rejected a `seat` field on a frame.
- **The draft (gallery fixtures only, `web/gallery.js`).** Player pools h 3.5 → 2.0 units (168px → 96px; the content needs ≈63px — a 48px template + label + padding — so ≈22px of headroom remains inside the 92px inner slot). Bands tighten with them: frame height 9.9 (P2) / 10.05 (P1) → 8.65 each; board height 32.6 → 30.25. Frame margins: every band component now sits 0.2 units inside its frame on every side (was 0 top/left — P2's pools touched the top border and both players' gold/reserved columns the left, the gold pool on the frame's corner); the top frame starts 0.3 below the board's top edge so its border-straddling title isn't clipped by the surface edge. Frames declare `seat: 'P1'/'P2'`; the stories' fixture seats are Tyler (P1) and Janelle (P2), so the titles read "Tyler" (bottom) and "Janelle" (top). Columns shift with the inset (gold/reserved x 0.2; Diamond x 3.35, step 2.55; dividers re-centred at x 2.935); the middle tightens preserving every gap (nobles y 9.05; tiers y 12.1/15.15/18.2; bank y 12.1/14.5/16.9) — shop/bank sizes and internal spacing are the live config's, only shifted up. All four stories (Fresh deal / Mid-game / Late game / End game) carry the draft. The Splendor drift pin in gallery.test.js was REPLACED with draft pins (pool height/inset per story, both frame titles per story, a ≥0.15-unit frame-inset invariant for every band component in every story).
- **Fidelity discrepancy 1 — the gallery canvas didn't work (`web/boardenv.js` NEW, `web/app.js`, `web/gallery.js`).** The gallery passed NO env to the board builder, so its boards rendered at scale 1 (the Splendor surface is 835×1565px) inside a ≤760px overflow-hidden viewport: zoom buttons dead, no fit, no pan — the bottom of the board (P1's whole band) unreachable. The real table fits-to-view on mount and wires wheel/pan/pinch. Fix: app.js's board-viewport state + wiring was extracted into a shared module, `web/boardenv.js` (`createBoardEnv()`), used by BOTH pages — one implementation, not a copy. app.js delegates its env fields and mount pass to it (its local boardState/liveBoards/wireBoardViewport are gone; zoomFit now refits in place instead of forcing a full render — same resulting transform). The gallery builds every board through the env and mounts all viewports after building and again on every tab switch (a hidden panel can't be measured, so its fit defers until shown; mount is idempotent — gesture wiring happens once per element). New suite test/boardenv.test.js (11 assertions).
- **Fidelity discrepancy 2 — removed pieces drawn twice (`web/gallery.js` makeView).** app.js's view hides a solid piece wherever a removed-ghost marker sits (the piece renders once, crossed, at its origin); the gallery's makeView returned all pieces, so the removal story drew BOTH the solid nought and its crossed ghost. makeView's piecesAt now mirrors app.js's viewPiecesAt exactly; pinned in gallery.test.js (the p2 element in that story is exactly one, with the ghost-removed class).
- **Fidelity discrepancy 3 — readout tiles always blank in the gallery (`web/gallery.js` makeView).** The gallery's view carried no `markers`, so readoutEl always showed '—'; a real table shows the marker's value. makeView now accepts markers; the Ninety-nine stories pass them (fresh deal {} — no trump, no lead, the dashes are honest; mid-game trump 'Hearts', lead 'P2' → shown as "Janelle", the claiming player's name, per the seat-name rule). Pinned.
- **Fidelity discrepancy 4 — Splendor/Ninety-nine counters ignored seat names (`web/gallery.js`).** The gallery built counter rows with no seats and no `seat` on the fixtures, so they read "P1 Prestige" / "P1 Score"; a real table with Tyler at P1 shows "Tyler Prestige" (the real configs declare `seat` on those counters). The fixtures now declare their seats (as the configs do) and pass the fixture seats: "Tyler Prestige" / "Janelle Prestige"; "Tyler Score" / "Janelle Score" / "Sam Score". Pinned. (Checked and NOT discrepancies: both pages load the same style.css and body rules; viewport heights match at all widths; the off-board builders are shared. Page chrome — status line, seats/ledger panels, playback and draft overlays — is the table page's own, out of scope for a component preview.)
- **Components storybook (`web/gallery.js`, `web/gallery.html`).** Nine new sections lead the Components tab (in a real browser; they are built last and moved to the front of the panel — the DOM shim in the tests has no insertBefore, and there they stand where built): "Stories — Supply / Zone / Grid (board) / Board (canvas) / Counter / Readout / Scorecard / Frame / Dice". Each enumerates its kind's state combinations from the actual declaration vocabulary as named stories — supply: plain/displayName+colour/1x/Empty/seat-owned/stack/on-board; zone: header title empty+occupied, title:false, on-zone title string, declared colour, sorted contents, private owner vs opponent; grid: empty/pieces/ghost/removal-ghost; board: placed/empty/ghost; counter: plain/seat unclaimed/seat claimed/zero+large; readout: unset/text/seat claimed/seat unclaimed; scorecard: blank/filled with hint+sum; frame: no seat/seat claimed/seat unclaimed/colour/seat+colour; dice: faces 1/6/word faces, Roll offered, roll:false. Each group ends with a Playground: labelled dropdowns for the kind's attributes (e.g. supply: displayName, color, stock; zone: fan, title, color, contents — rendered in a board slot so the fan is real; frame: seat, holder, color) re-rendering the featured instance live through the same builders. The pre-existing catalogue sections (pieces, ghosts, pending turns, ledger, the live dice cup, the canvas sections) remain below the groups. gallery.test.js: section count 36 → 45, the scorecard/dice-cup sections now located by heading (the groups also render scorecards and roll buttons), a playground-liveness pin (the Supply stock dropdown re-renders 3x → Empty), and a per-kind group presence pin.
- **Fidelity verification.** A throwaway harness (/tmp/fidelity.mjs) rendered the SAME state both ways — a fresh live Splendor table (seats claimed Tyler/Janelle) through the real page (client harness against the local server) and through the gallery's path (boardComponentEl + shared board env + makeView-shaped view over the server summary): 54 signature lines compared (surface transform and size, every slot's geometry, descendant classes and visible texts, counter labels) — 0 differences. That comparison also proves live tables render unchanged: the current setup's frames declare no seat, and neither render carries a title element.
- **Tests.** All 29 unit suites PASS on Node (gallery 72 incl. the new draft/fidelity/storybook pins; render 192 incl. 5 frame-title assertions; boardenv 11 new); e2e PASS on Node (1,223 assertions).
- **Deploy:** manifest regenerated (39 assets — boardenv.js is new), fresh esbuild bundle verified to carry `board-frame-title` / `createBoardEnv` / the storybook + draft gallery content before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `88133aa31122420ca2c6a4c49e1947c4`, live 16 Dec 2026 ~11:45 AWST. (The identical bundle was uploaded more than once to capture the deployment id — no code difference.)
- **Live verification:** GET / → 200; served /gallery.js, /render.js, /boardenv.js, /app.js, /style.css and /gallery.html byte-identical to the local files (cache-busted fetch). A fresh live Splendor table (t-e4f52f4d) carried the CURRENT setup — board 17.4 × 32.6, four frames declaring no seat — confirming the draft lives only in the gallery; the scratch table was then DELETED. Protected tables: t-4554bcee AND t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy — no live play landed during the window. Tyler's review of the draft is the next step: gallery → Splendor tab → Fresh deal / Mid-game / Late game / End game. NOT pushed to GitHub (per the task brief).

## Gallery canvas dead on the Splendor tab — fixed, 16 Dec 2026 (deployment `c21219dca0da4507970e022e0edeca7b`)

Tyler, reviewing the gallery draft live: the shared board canvas
worked under the Components tab but NOT under Splendor — the four
story boards (Fresh deal / Mid-game / Late game / End game) would not
fit, zoom or pan.

- **Cause (`web/gallery.js` only).** The board environment
  (`web/boardenv.js`) keeps one view state and one LIVE viewport per
  board id — the contract the live table honours by having exactly
  one board on the page. The gallery broke it: all four Splendor
  stories render the same fixture board (id `table-board`), and
  Ninety-nine's board carries the same id, so every mount overwrote
  the single live entry until it pointed at a hidden Ninety-nine
  viewport. Every Splendor zoom/pan/button press then transformed
  that hidden surface and the Splendor canvases sat dead. The
  Components boards mostly carry unique fixture ids (`canvas-tight`,
  `canvas-pool`, `pg-board-*`), which is why that tab worked. The
  unit shim never caught it: it has no layout, so mounting no-ops
  there and the suite pins structure only.
- **Fix.** `boardEl` — the one funnel every gallery board renders
  through — now clones the fixture board with a per-instance id
  (`<fixture id>~<seq>`) and registers/renders that, so each rendered
  board gets its own state, fit and wiring, exactly like a table's.
  Nothing else keys off the board's id (placed components reference
  zones/supplies; no fixture declares `at.board`), and the fixture
  definitions themselves are untouched, so the anti-drift geometry
  pins stand. Same pass, a latent sibling bug: a board playground's
  dropdown re-render built a fresh viewport that was never mounted
  (dead until the next tab switch) — `playground`'s rerender now
  runs the mount pass after appending. No changes to boardenv.js,
  render.js, app.js, the engine, or any setup.
- **Tests:** all 29 unit suites PASS on Node (gallery 74 — two new
  regression assertions pin distinct per-story instance ids on the
  Splendor and Ninety-nine tabs); e2e PASS on Node. A purpose-built
  harness (real gallery.js under a measuring DOM shim, 760×500
  viewports, hidden panels measuring 0) drove the actual gestures:
  17/17 — switching to Splendor fits all four boards (scale 0.3444,
  whole 30.25-high board in view, bottom band reachable); zoom-in,
  wheel and pan each move ONLY the story they're used on (the other
  stories and the Ninety-nine boards byte-untouched); Fit restores;
  Ninety-nine boards fit on their tab (0.6720); a Components board
  still zooms; a Zone-playground control change re-renders a board
  that is mounted and fitted immediately.
- **Deploy:** manifest regenerated (39 assets, unchanged count),
  fresh esbuild bundle verified to carry `boardSeq` before upload,
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `c21219dca0da4507970e022e0edeca7b`, live 16 Dec 2026 ~12:02 AWST.
- **Live verification:** GET / → 200; served /gallery.js
  byte-identical to the local file (the first fetch, seconds after
  the PUT, still served the previous copy — edge propagation lag;
  a re-check ~35s later confirmed the new code). Protected tables:
  t-4554bcee AND t-ec4ac00e both read back via bgs.py
  BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy.
  NOT pushed to GitHub (per the task brief).

## Gallery draft update: shortened reserved zone + per-player nobles zone — 16 Dec 2026 (deployment `eff7ed75cdd048b391ed3cf66f2e2ee3`)

Tyler, reviewing the gallery draft: "looking good. just need to leave that reserve zone shorter so we can fit a zone for the vertically stacked place for nobles." DRAFT ONLY again — `setups/splendor.json` and the Splendor brief are UNCHANGED; only the gallery fixtures (`web/gallery.js`) and their pins (`test/gallery.test.js`) moved.

- **The gold column, re-split (`spComponents`).** The reserved zone shrinks 6 → **3.15 units** (at the cards row's top, y = band.cards, x 0.2, w 2.4 — it keeps its on-zone "Reserved" title, its vertical fan and its sort). Beneath it, after a 0.15 gap, the new per-player **nobles zone** (`p1-nobles` / `p2-nobles`, y = band.cards + 3.3, h **2.7**) fills the rest of the row, its bottom flush with the bought-cards row, so the 0.2 frame inset holds on every side (the per-story inset invariant in the tests covers the new slots automatically). The nobles zone declares `holds: 'card'`, `fan: 'vertical'` and `sort: ['points']` — no renderer change was needed: noble pieces are card-shaped data and the fan branch is driven by the declaration alone, so won nobles cascade through the same `tightCardColumnLayout` as the cards. It declares NO title: at 2.7 units an on-zone title strip (20px) would clip the lone noble tile that usually rests there (tile bottom 142px vs the 125.6px slot); the zone reads by its place in the divider column and by its tiles. Tyler can ask for the label if he prefers it over the fit. Sizing math: reserved at 3.15 (slot ≈147px) fans three reserved cards at the 24px floor step — every top strip visible, the third card's foot clipped, the fan's documented tight behaviour; the nobles slot (≈126px) fits one tile whole (122px) and cascades a second over it at the floor step.
- **Won nobles moved (fixtures).** `spNoble` gained a spotless form (no `x` → location names the component only, like a bought card — a positioned noble would have bypassed the fan). The won nobles now rest in the nobles zones: Mid-game mu2 → p2-nobles; Late game lb7 → p1-nobles, lu6 → p2-nobles; End game ebN → p1-nobles, euN → p2-nobles. The bought-cards columns hold only bought cards again. The End game story also gained a SECOND P1 noble (ebN2, Noble 8) so the review shows the stack actually stacking — P1's prestige 22 → 25 (counter pin updated), the story note and comments updated to match. All four story notes now describe the shortened reserved zone and the nobles zone beneath it.
- **Tests:** gallery 96 (74 existing + 22 new pins: per-story reserved/nobles geometry for both players, noble placement in Mid/Late/End, the two-noble cascade's increasing tops, fresh-deal nobles zones present and empty, diamond column back to its three bought cards). All 29 unit suites PASS on Node; e2e PASS on Node.
- **Deploy:** manifest regenerated (39 assets), fresh esbuild bundle verified to carry the new fixture content (`ebN2`, the nobles-zone text) before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `eff7ed75cdd048b391ed3cf66f2e2ee3`, live 16 Dec 2026 ~12:11 AWST.
- **Live verification:** GET / → 200; served /gallery.js byte-identical to the local file. Protected tables: t-4554bcee AND t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy — no live play landed during the window. For Tyler's review: gallery → Splendor tab → Fresh deal / Mid-game / Late game / End game (the two-noble stack is in End game). NOT pushed to GitHub (per the task brief).

## Gallery draft rework: the left block — gold + nobles over a wide reserved strip — 16 Dec 2026 (deployment `d5557630beb94b7d8d581b6342837c19`)

Tyler, reviewing the previous draft: reserved cards max out at 3, which he hadn't realised — he sketched a horizontal arrangement instead (gold and nobles side by side above a wide reserved strip) and approved a mock of it ("yeah roughly like that"). DRAFT ONLY — `setups/splendor.json` and the Splendor brief are UNCHANGED; the live setup still deals the previous layout. What moved: the gallery fixtures (`web/gallery.js`), one generic renderer branch + one generic validation widening (`web/render.js`, `shared/engine.js`), and their tests.

- **Generic: `fan: 'horizontal'`** — a zone may now declare the row counterpart of the vertical fan. Validation accepts "vertical" or "horizontal" (anything else still fails, naming both). The renderer gained a horizontal-fan branch ahead of the tight frame: the declaration alone drives it (same positioned-pieces exemption as vertical), the frame fills its slot in BOTH dimensions at all times, and the cards cascade sideways from the top of the frame (below the on-zone title strip when one is declared) using the tight frame's step math (`tightCardLayout`: full 92px spread while cards fit, shrinking toward the 14px floor, then clipping). Because a card's points live in its top-left, every tile's score stays visible however far the cascade overlaps. Ghosts follow the tight fan's rule. The storybook's Zone playground now offers `horizontal` in its fan dropdown.
- **The block (`spComponents`).** The gold column becomes a 6.0-wide left block (the shop nobles zone's width; three reserved cards at full spread need 282px of its 284px slot). Top row, on the pool row: the gold supply (x 0.2, w 2.4, h 2.0 — unchanged) beside the **nobles zone** (x 2.75, w 3.45, h 2.75 — exactly one noble tile tall; declares `holds: 'card'`, `fan: 'horizontal'`, `sort: ['points', 'label']` so the cascade order is deterministic, `title: false`, no colour). Beneath, the **reserved strip** (x 0.2, w 6.0, y = pool row + 2.9, h **5.35**) spans the block and keeps `title: 'Reserved'` and the reserved sort, its fan now `'horizontal'`. HEIGHT CHOICE, flagged for Tyler: the strip takes the full remaining band height — the block's two rows fill the band between them (top row 2.75 + 0.15 gap + strip 5.35 = the colour columns' 2.0 + 0.25 + 6.0) — with its ≤3 cards side by side at the top; the strip is deliberately much taller than one card. The previous draft's vertical nobles zone under the reserved zone is gone. Divider moved to x 6.535; colour columns shifted right (x = 6.95 + 2.55i, last ends 19.55); frames widened to w 19.75; board width 17.4 → **21.0** (height 30.25 unchanged). The 0.2 frame insets, seat titles, shortened colour pools and the whole middle (nobles row, tiers, bank) are exactly as drafted/live before.
- **Stories.** All four Splendor stories carry the new block with the same pieces as before: won nobles in the horizontal nobles zone (Mid-game mu2 → p2-nobles; Late lb7/lu6; End ebN + ebN2 → p1-nobles, euN → p2-nobles — at two tiles the cascade step is 63px, both scores showing), reserved strips side by side (End game P1 full at 3: er1, er0, er2 in the reserved sort order). All four story notes rewritten to describe the block.
- **Tests:** all 29 unit suites PASS on Node (gallery 96 — draft pins moved to the block geometry and the horizontal cascades; render 198 — new horizontal-fan pins: fills slot in both dimensions, full-spread row in sort order, crowded overlap with points strips showing, declaration-alone trap, title-strip offset; dicecup — `fan: 'horizontal'` now validates clean, 'diagonal' fails). e2e PASS on Node AND under `wrangler dev`.
- **Deploy:** manifest regenerated (39 assets), fresh esbuild bundle verified to carry the new code (`zone-fan-horizontal`, the widened fan validation) before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `d5557630beb94b7d8d581b6342837c19`, live 16 Dec 2026 ~12:26 AWST.
- **Live verification:** served /gallery.js, /render.js and /engine.js byte-identical to the local files (cache-busted fetch). Protected tables: t-4554bcee AND t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy. For Tyler's review: gallery → Splendor tab → Fresh deal / Mid-game / Late game / End game (the overlapped nobles and the full reserved strip are in End game). NOT pushed to GitHub (per the task brief).

## Gallery draft rework #2: gold column + nobles beneath, reserved column stacked — 16 Dec 2026 (deployment `4e92e341df7d437bbfd2ad4a4da5059e`)

Tyler, reviewing the wide-block draft: "it really shows that gold should stay where it is" — he approved a new mock instead (gold on top, nobles overlapping beneath it, reserved cards stacked fully visible beside them; "show me the mockup first" → "Yeah nice"). DRAFT ONLY again — `setups/splendor.json` and the Splendor brief are UNCHANGED (verified live below); the wide block and its horizontal-fan nobles/reserved are gone from the fixtures. The generic `fan: 'horizontal'` capability stays — it is a storybook option now. What moved: one new generic display mechanism (`shared/engine.js` validation, `web/render.js`), the gallery fixtures + storybook (`web/gallery.js`), and tests.

- **Generic: `stack: 'vertical'` — the no-overlap stack display.** A zone may declare `stack` (zones only; the only value is "vertical" — anything else fails validation naming it, in the same folded pass as `fan`). The renderer gained a stack branch alongside the fans, driven by the declaration alone (same positioned-pieces exemption, same ghost rules: pending pieces extend the stack, removed ghosts overlay): the frame fills its slot in BOTH dimensions, the one-card-wide column centres inside it, and the cards sit one below another at FULL card size in the declared sort order, starting below the on-zone title strip when one is declared. The step is a constant (`cardStackLayout`: `STACK_STEP` = CARD_H + CARD_GAP = 122px) that NEVER shrinks — where a fan trades visibility for fit, a stack refuses the trade, so a stack taller than its frame clips at the frame's bottom edge (the existing `.zone-tight` overflow rule; no new CSS). The storybook's Zone group carries it like the other display options: a named story ("Stacked, no overlap", the reserved pattern — title on the zone, three cards in an 8.25 slot) and a `stack` dropdown in the Zone playground.
- **The two columns (`spComponents`).** The gold column is back to one card wide: the gold supply at the band's top (x 0.2, w 2.4, h 2.0 — where the live layout keeps it) with the **nobles zone beneath it** (x 0.2, y = cards row, w 2.4, h 6.0; `fan: 'vertical'`, sort ['points','label'], no title, no colour) — won nobles cascade downward, overlapping, each tile's score on its top strip. Beside it, the **reserved column**: the reserved zone (x 2.75, w 2.4) now spans the band's FULL height (y = pool row, h 8.25) and declares `stack: 'vertical'`, keeping `title: 'Reserved'` and the reserved sort. GEOMETRY, settled by measurement, no growth needed: the stack's content — title strip 20 + padding 6+6 + three full cards (3×116) + two gaps (2×6) = **392px** — is EXACTLY the 8.25-unit slot's inner height (8.25×48 − 4), so the third card's bottom lands flush at the frame's inner edge (386 ≤ 392 with the bottom padding to spare) and neither the band (8.25 content / 8.65 frame) nor the board height (30.25) moved. The board NARROWED instead: with the wide block gone, the colour columns start at x 5.9 (divider re-centred at 5.485 in the 0.75 gap), the last column ends at 18.5, frames slimmed 19.75 → **18.7**, board width 21.0 → **19.0** (height unchanged). The 0.2 frame insets, seat titles, shortened (2.0) colour pools and the whole middle (nobles row, tiers, bank) are exactly as before.
- **Stories.** All four Splendor stories carry the new arrangement with UNCHANGED piece sets: won nobles under the gold (Mid-game mu2 → p2-nobles; Late lb7/lu6; End ebN + ebN2 → p1-nobles, cascading downward at the column fan's step, euN → p2-nobles), reserved columns stacked (End game P1 full at 3 — er1, er0, er2 in reserved sort order, tops 26/148/270px, the third wholly inside the zone). All four story notes rewritten to describe the two columns.
- **Tests:** all 29 unit suites PASS on Node (render 207 — new stack pins: layout math, full-card step under the title strip, centred column, slot-filling frame, the exact 3-card fit in an 8.25 slot, the over-full stack keeping its step and clipping, the declaration-alone trap; gallery 98 — draft pins moved to the two-column geometry, the end-game stack/noble-cascade rendering pins, and storybook pins for the stack story + playground dropdown; dicecup — `stack` validation: "vertical" clean, "horizontal" fails naming it, non-zone fails). e2e PASS on Node AND under `wrangler dev`.
- **Deploy:** manifest regenerated (39 assets, unchanged count; `web/engine.js` refreshed from `shared/engine.js`), fresh esbuild bundle verified to carry `zone-stack-vertical` / `cardStackLayout` / the stack validation before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `4e92e341df7d437bbfd2ad4a4da5059e`, live 16 Dec 2026 ~12:41 AWST.
- **Live verification:** GET / → 200; served /gallery.js, /render.js and /engine.js byte-identical to the local files (cache-busted fetch). A fresh live Splendor scratch table (t-fe9d9af7, deleted afterwards) carried the CURRENT setup — board 17.4 × 32.6, p1-reserved still `fan: 'vertical'` at its live placement, no player nobles zones, no `stack` declared anywhere — confirming the draft lives only in the gallery. Protected tables: t-4554bcee AND t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy — no live play landed during the window. For Tyler's review: gallery → Splendor tab → Fresh deal / Mid-game / Late game / End game (the downward noble cascade and the full 3-card reserved stack are in End game). NOT pushed to GitHub (per the task brief).

## REAL BUILD: the approved gallery draft saved into the Splendor setup — 16 Dec 2026 (deployment `90c8bc2840db48e7b645ad2d42c27656`)

Tyler reviewed the gallery draft (gold column with the nobles zone beneath, the reserved column stacked beside it) and said: "absolutely perfect. save that now". The draft is now the live setup: `setups/splendor.json` (via its generator `setups/build-splendor.mjs`) deals exactly the geometry the gallery fixtures carried, and the Splendor brief was rewritten whole to match. No engine or renderer changes — the draft used only mechanisms already live (`stack: 'vertical'`, `fan: 'vertical'`, frame seats). Existing tables keep their snapshots; only new tables deal the saved layout.

- **The player bands (as approved).** Board 19.0 × 30.25. Each player's band is framed (frame 18.7 × 8.65, declaring the player's seat, so a claimed seat's name titles the frame on real tables) and holds seven columns with 0.2-unit insets: the **gold column** — the Gold pool (h 2.0) with the player's **nobles zone** beneath it (h 6.0, `fan: 'vertical'`, sort points then label, no title, no colour), won nobles cascading downward; the **reserved column** — the reserved zone spanning the band's full height (h 8.25) declaring `stack: 'vertical'`, keeping its on-zone "Reserved" title and its sort (points, tier, bonus colour), its ≤3 cards stacked at full size, no overlap; a divider frame in the 0.75 gap; then the five colour columns (pools 2.0 high over vertical-fan bought zones with their declared colours, display names and sorts). The middle is the live setup's own, shifted up with the tightened bands: nobles row at y 9.05, tier rows at 12.1 / 15.15 / 18.2, the bank at its 0.15-gutter grid. Setup events 69 → 71 (the two new nobles zones); a fingerprint comparison confirmed the card/gem/deal data — every deck piece, noble piece, spawn payload and seat — is byte-identical to the previous setup: only placements, declarations and the brief moved.
- **The brief, rewritten whole (6,624 chars).** A won noble now goes to the winning player's **nobles zone**: the TABLE section gained its own nobles paragraph (beneath the Gold pool, cascading, points showing), the NOBLES flow step reads "move its tile into your nobles zone", and GM procedure step 2 reads "move that tile into the player's nobles zone" — the old "rests in any of the player's bought-cards zones" wording is gone everywhere. The reserved paragraph now describes the full-height stacked column; holdings, takes and payments are as before (pool-to-pool spawns, the 10-token limit as the sum of the six pool stocks), as are the flow, the GM checks, scoring and game end.
- **Gallery agreement restored.** The fixtures already matched the new setup exactly, so `web/gallery.js` changed only in its comments (the draft history kept in one sentence; the Fresh deal note no longer calls the layout a draft). In `test/gallery.test.js` the per-geometry DRAFT pins are replaced by the whole-placement drift pin against `setups/splendor.json` (the same helper the Ninety-nine tab uses) — fixtures == setup again, player bands included; the frame-title and frame-inset pins stay, now as setup pins.
- **Tests:** all 29 unit suites PASS on Node (gallery 79 — the drift pin plus the retained title/inset/behaviour pins; render 207). e2e PASS on Node AND under `wrangler dev` (its Splendor geometry pins moved to the saved layout: board 19 × 30.25, the gold/nobles/reserved columns, divider and frames with their seat declarations, the reserved `stack` and nobles fan/sort pins). A fresh-table harness on the local server (real page, 14/14): deal correct (decks 36/26/16, twelve face-up cards, three nobles), nobles zones present and empty, reserved zones declare `stack: 'vertical'`, the bundled brief carries the new nobles wording with no stale text, and a noble moved into p1-nobles renders inside the slot through the vertical fan, with the claimed P1 frame titled "Tyler".
- **Deploy:** manifest regenerated (39 assets, unchanged count), fresh esbuild bundle verified to carry the new setup (`p1-nobles`) and the new brief text before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `90c8bc2840db48e7b645ad2d42c27656`, live 16 Dec 2026 ~13:27 AWST.
- **Live verification:** GET / → 200; served /gallery.js and /render.js byte-identical to the local files (cache-busted fetch). A fresh live Splendor scratch table (t-21657686, deleted afterwards, post-delete read 404) dealt the SAVED layout: board 19 × 30.25, decks 36/26/16, 12/12 slots filled, three shop nobles, both player nobles zones present and empty, reserved zones declaring `stack: 'vertical'` with no fan, frames declaring their seats; a noble moved into p1-nobles landed there. Protected tables: t-4554bcee AND t-ec4ac00e both read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the deploy — no live play landed during the window. NOT pushed to GitHub (per the task brief).

## True long polling on the sync read — 16 Dec 2026

Tyler, mid session-GM trial: "make the long poll change so its
instant" — a waiting GM session agent should be woken the moment a
table changes, not on its next 10-second check.

- **The change.** `GET /api/tables/:id/sync` gains `?wait=<seconds>`
  (clamped 1–25; absent or 0 = the old behaviour byte for byte). With
  a version that already differs, the answer is today's immediate
  delta. With a MATCHING version, the Worker hands the request to the
  table's Durable Object (`/sync-wait`), which re-checks the version
  against the runtime (a change can land between the Worker's stamp
  read and the hold) and then HOLDS it: an in-memory waiter set on
  the object, settled by `persist()` the moment a mutation moves the
  table past the held version — the response is the ordinary
  changed-sync payload for that reader, composed by the same
  `syncBody` the `/sync` route now shares — or by the wait's own
  timeout, answering `{changed:false}` at the current version. The
  hold awaits a promise and touches no storage, so the object keeps
  processing other requests during it (the submission that ends the
  hold is one). A 404 from `/sync-wait` (an object still running
  pre-long-poll code during rollout) falls back to the stamp's
  no-change answer; the reader's next poll retries. The local server
  mirrors the hold exactly (a waiter set settled from
  `refreshStamp`), so the behaviour cannot drift between runtimes.
  Redaction is unchanged by construction: a woken waiter receives
  precisely what a plain sync read for the same user would return.
- **Tests:** new `test/longpoll.test.js` (25 assertions: no-wait
  parity, wait + stale version immediate, wait timeout, wake on a
  movement, a state read served promptly during an outstanding hold,
  wake on a GM-table submission carrying the waiting turn, and the
  wait=60 → ~25s clamp) PASS against BOTH the local Node server and
  `wrangler dev`. All 30 unit suites PASS; e2e PASS on Node AND under
  `wrangler dev`.
- **Deploy:** manifest regenerated (39 assets, unchanged count),
  fresh esbuild bundle verified to carry `sync-wait` / `settleWaiters`
  before upload, script-only via deploy-bgs.py, migration old_tag v1,
  deployment `22fa22a7-aeab-45fa-bdf2-532943fb9004`, live 16 Dec 2026
  16:54 AWST.
- **Live verification:** GET / → 200. Scratch GM table t-c51644fe
  (deleted afterwards, post-delete read 404): a `wait=25` hold placed
  as the GM returned **2.53s after it started and ~0.5s after a
  submission landed 2s into the hold**, with `changed:true`, the
  waiting turn in `pending`, and the pending version moved 0 → 1.
  Protected tables: t-4554bcee AND t-ec4ac00e both read back via
  bgs.py BYTE-IDENTICAL (state and ledger, md5-matched) across the
  deploy — no live play landed during the window. NOT pushed to
  GitHub (per the task brief).
- **Redeployed 16 Dec 2026** (script-only update, same API route):
  in-table CHAT, inline with the ledger (Tyler's scope, with his
  amendment: chat lives IN the ledger, not a separate store, and the
  ledger view filters All / Chat only / Ledger only). A message is a
  new movement type `chat_posted` (payload `{text}`, capped at 500
  chars, exported as `CHAT_TEXT_MAX`) appended ONLY by the new engine
  operation `postChat` as a standalone closed entry — the ledger-note
  mechanics: it never folds into an open turn, `appendAction` and
  `submitTurnBatch` both refuse the type, and it changes NO game
  state (the fold is the eventCount bump alone), so it wakes the
  long poll and the directory's activity clock while pendingCount /
  pendingVersion never move. Who may post: any named user on an open
  table; on a GM table, a seated player or the GM. Idempotent per
  key, like every append. Posting has its own route,
  `POST /api/tables/:id/chat` (both servers, both forwarding
  regexes), deliberately not the events route — a post is never
  refused by turn/stale-state checks. UNDO SKIPS CHAT: the target is
  the last GAME entry (the open entry, else the newest non-chat
  closed entry); trailing chat entries survive in place, their folds
  re-applied, and survivors renumber so entry seq == ledger index
  (redactEntry reconstructs by it) — chat itself is never undone and
  never blocks undo, and with only setup + chat left, undo refuses.
  foldLog routes chat actions through postChat (like rolls through
  the roll operation), so rebuilds keep the entry boundaries;
  checkpoint reconstruction folds them as the eventCount bump they
  are. Playback plans nothing for a chat entry (no visual actions).
  GM support: `gmContext` gains a `chat` field —
  `{latestSeq, recent}`: the newest message's action seq (null when
  nobody has spoken) and the last 5 messages as
  `{seq, entrySeq, actor, text, at}` — so a woken GM can tell a
  waiting question from nothing happening on the one read it already
  makes, and answers by posting its own chat message as the GM.
  Client: a Chat panel block (input + Send, Enter sends; posting
  bypasses the draft/optimistic machinery and does not cancel
  playback) between Annotate and Ledger; `ledgerEntryEl` renders a
  chat entry as a chat block ("Chat — <name>" header, speaker in
  bold, the real #seq, the usual timestamp label); the filter
  buttons switch `filterLedgerEntries` over the entries as served
  (same objects — true numbering in every view) and the choice
  persists in localStorage (`bgs-ledger-view`, the GM accordion's
  pattern). Gallery: one new Components section rendering a chat
  entry through the same builder (section count pin 45 → 46).
- **Tests:** new `test/chat.test.js` (68 assertions: post shape and
  state-neutrality, validation and the cap, idempotent retry, both
  movement-path refusals, GM-table poster gate, chat during an open
  turn, chat around a pending turn through a gmRule approval, the
  gmContext chat read, undo skipping chat incl. the setup refusal,
  checkpoint/stateAtEntry reconstruction and restore across 27
  interleaved entries, playback skipping chat, the render/filter/
  persistence pins under jsdom, and the HTTP route + long-poll wake
  + undo over the wire) PASS against the local Node server AND
  under `wrangler dev`. All 31 unit suites PASS; e2e PASS on Node
  AND under `wrangler dev`; longpoll PASS under `wrangler dev`.
- **Deploy:** manifest regenerated (39 assets, unchanged count),
  fresh esbuild bundle verified to carry `chat_posted` / `postChat`
  / `ledger-view` before upload, script-only via deploy-bgs.py,
  migration old_tag v1, deployment
  `d4f4f6fc8d6747f2bae0cb9e6f1c5cb3`, live 16 Dec 2026 ~17:37 AWST.
- **Live verification:** scratch GM table t-162ad5b0 and scratch
  open table t-3a780fdb (both deleted afterwards, post-delete reads
  404; the pair from a crashed first verification run deleted too):
  a player chat post landed inline in the live ledger as its own
  entry; gm-context carried the question in `chat.recent` with
  `chat.latestSeq` == its seq; the GM answered with its own chat
  post; a held `wait=25` long poll returned `changed:true` in 2.62s
  (~0.6s after the waking post) with the post-chat eventCount; on
  the open table, undo after a chat post reverted the previous game
  entry and the message survived; the served page carries the chat
  input + filter buttons and the served app.js the wiring (DOM
  rendering itself is pinned by the jsdom suites — no live-browser
  check was run). Protected tables: t-4554bcee AND t-ec4ac00e both
  read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-
  matched) across the deploy. NOT pushed to GitHub (per the task
  brief). Follow-ups NOT in this build (per the approved scope):
  briefing the live session GM on t-b5862ec9 with the chat contract,
  and the cold-GM watcher waking on unanswered chat questions.

- **Redeployed 16 Dec 2026 ~19:46 AWST** (script-only update, same
  API route): **no ghosting for your own submitted turn** (Tyler's
  Quick Note, picked 16 Dec 2026: "Don't do piece ghosting for moves
  submitted by self, just show final state as though the turn is
  approved"). Client-only; no server/engine change. How it works:
  `web/optimistic.js` gains `foldOwnPendingTurns` — the viewer's own
  SUBMITTED pending entries (status 'pending', closed) fold over the
  CURRENT public summary with the browser's engine fold, mirroring
  `approveTurn`'s own fold (recorded spawn ids honoured; a stored id
  already taken on the table is remapped to a fresh id for the rest
  of the batch; an entry whose actions no longer apply cleanly is
  skipped whole, never blocks the others, and keeps the ghost
  overlay). `web/app.js` renders from that folded summary
  (`ownPendingView`, a third layer of `effectiveSummary` below the
  draft and playback, cached on the identity of the summary/pending
  inputs) and excludes exactly the folded entries from
  `computeGhosts`. Scope held: drafting is untouched (a probe of the
  wired page before the change confirmed the draft renders the moved
  piece solid at its destination — pinned as-is); other players'
  turns, open entries, history/replay and playback are untouched; the
  GM's view of a submitted turn still ghosts exactly as before; the
  pending status/lock text is unchanged — board rendering only. A
  rejection drops the entry from the pending list, the fold goes with
  it, and the board falls back to the public state (pinned in the
  suite). Files: web/app.js, web/optimistic.js, web/ghost.js (header
  note only), worker/web-assets.js (regenerated), web/engine.js
  (refreshed copy, unchanged), test/optimistic.test.js (extended),
  test/clientghost.test.js (rewritten for the submitter's view),
  test/clientghostgm.test.js (new — the GM's ghost view).
- **Tests:** all 32 unit suites PASS on Node (optimistic gains 11
  fold pins: only own submitted entries fold, stack draws and the
  taken-id remap match approveTurn, the counter/stock fold too, a
  broken entry blocks nothing, inputs never mutated; clientghost
  pins the draft rendering, the folded pending rendering — moved
  card solid exactly once at its destination, returned card absent,
  zero ghost elements, legend hidden — and the rejection fallback;
  clientghostgm pins the GM's crossed-ghost-at-origin + preview
  rendering and its legend wording); e2e PASS on Node AND under
  `wrangler dev`.
- **Deploy:** manifest regenerated (39 assets, unchanged count),
  fresh esbuild bundle verified to carry `foldOwnPendingTurns`
  before upload, script-only via deploy-bgs.py, migration old_tag
  v1, deployment `f10e07c6b9584ffb9f3491818f265b88`, live 16 Dec
  2026 ~19:46 AWST.
- **Live verification:** scratch GM table t-bcb5f228 (created,
  verified, deleted; post-delete read 404): seats claimed, a turn
  submitted as the player over the wire returned pending-1, and the
  pending entry as served to the submitter carries everything the
  fold reads (status 'pending', open false, a full prevState — 15
  pieces / 56 components — and the enriched action with its resolved
  pieceId); the served /app.js and /optimistic.js both carry
  `foldOwnPendingTurns`. (An earlier scratch table, t-6ebc9106, was
  created and deleted in a first attempt that confirmed the GM
  token's actor pinning — seat claims/submission as a player go
  unauthenticated, as the browser does.) DOM rendering itself is
  pinned by the jsdom suites — no live-browser check was run from
  this VM. Protected tables: t-4554bcee AND t-ec4ac00e both read
  back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched)
  across the deploy. NOT pushed to GitHub (per the task brief).
- **Redeployed 16 Dec 2026 ~20:25 AWST** (script-only update, same
  API route): **the canvas-evolution redesign of the table screen**
  (scoped with Tyler in chat 16 Dec 2026 through three mock-ups and
  approved by him: "Nice one. Do that. Go. Make it look nice for
  splendor as main focus"). Client-only; no server/engine change, no
  change to ledger semantics, GM flow, drafts, sealed rolls,
  playback, or sync/long-poll. What changed: (1) the table page's
  header is one slim row — hamburger, the game's name, and a TURN
  PILL at the right (new pure helpers in web/render.js:
  `turnPillText` mirrors the status block's derivation — simultaneous
  phase awaiting first, then the current_turn marker, with the
  viewer's own submitted turn outranking the stale marker as
  "Waiting for the GM"; it reads the client's LIVE pending list,
  because a submission advances the sync watermarks past itself and
  the summary's pending copy can lag one ruling behind). The
  username input, join box, table-id label and hint paragraph left
  the header. (2) Joining is its own screen: new web/join.html +
  web/join.js (table id/link field — `tableIdFrom` in
  web/url-params.js accepts a pasted link or a bare id — name field,
  Join, links to Games and New game); opening `/` with no table id
  redirects there; player links skip it as before; name changing
  lives in the hamburger (web/name.js gained an `?edit=1` mode).
  (3) The table screen is a fixed full-viewport shell
  (`body.table-page`, 100dvh, no page scroll); the board area flexes
  to fill; the approved Splendor layout proportions are unchanged.
  (4) Counters declared with an `at` placement now render ON the
  board as tiles (web/render.js `counterTileEl`; −/+ buttons ride
  the existing counter_changed path; playback ticks tiles by
  data-counter-id) — and the saved Splendor setup (NEW tables only)
  declares its two prestige counters as tiles in the empty strip
  right of the nobles row (p1 {x:8.45,y:9.2,w:4.9,h:2.6}, p2
  {x:13.55,y:9.2,w:4.9,h:2.6}). DEVIATION from the brief's "in the
  player bands", recorded deliberately: the approved bands are
  packed exactly edge-to-edge and the gallery pins a ≥0.15
  frame-margin invariant for band slots, so any in-band tile would
  overlap a pool/zone or move an approved placement; the strip is
  the board's one empty area and nothing approved moved. Counters
  NOT placed on a board (every existing table) still render, in the
  sheet's Table view. (5) A floating action cluster rides the canvas
  with the zoom controls (which moved to bottom-right): Submit turn
  on GM tables (primary), draft Undo/Redo/Discard while drafting,
  End turn ONLY on open tables; the sheet's copies hide while a
  canvas exists; board-less games keep the panel actions as their
  only home. (6) A slim chat bar at the bottom shows the latest
  chat message; tapping it (or its Table button) pops a bottom
  sheet over the canvas — a right-side drawer on wide screens —
  with Table / Chat / Ledger tabs holding everything the old side
  panel held (status, seats, markers, GM accordion/brief/pending/
  pass-play, scorecards, annotate, off-board counters, fallback
  actions) plus the chat composer and the ledger with its
  All/Chat/Ledger filter. (7) A legend strip renders on the canvas
  from generic declared state only (new pure helpers `seatSymbols`
  / `legendItems`: a seat's glyph is the ≤2-char label of a piece a
  supply declares for that seat); tic-tac-toe's supplies now
  declare their seats (✕/○ legend); Splendor declares none, so it
  gets no strip — its frames already title the players. The
  component gallery gained the placed-counter story and the
  Splendor stories now render the prestige tiles (the off-board
  Counters panel is gone from them). Yahtzee's scorecard stays
  rendered in the canvas area, stacked under its board as before,
  rather than moving into the sheet — filling cells mid-turn from
  inside a sheet would be worse, and nothing is lost; the sheet's
  Table view carries the same scorecard block for board-less
  tables. Files: web/index.html (rewritten shell), web/join.html +
  web/join.js (new), web/url-params.js, web/name.js, web/app.js,
  web/render.js, web/boardenv.js (pointer guard for the cluster),
  web/style.css, web/gallery.js, setups/tic-tac-toe.json,
  setups/build-splendor.mjs, setups/splendor.json (regenerated),
  worker/web-assets.js (regenerated), web/engine.js (refreshed
  copy, unchanged), test/clientshell.test.js +
  test/clientshell-ttt.test.js (new), test/render.test.js,
  test/gallery.test.js, test/url-params.test.js, test/e2e.js (the
  stale "prestige counters carry no board placement" pin updated
  to the new rects).
- **Tests:** all 34 unit suites PASS on Node (render 219 pins incl.
  the new counter-tile/legend/pill pins; gallery 79 incl. the
  drift pin against the regenerated splendor.json; the two new
  client suites pin the whole shell end to end — slim header, pill,
  tiles on canvas, cluster Submit flow, chat bar, sheet tabs on a
  GM Splendor table, and the legend + panel-actions home on an
  open tic-tac-toe table); e2e PASS on Node AND under
  `wrangler dev`.
- **Deploy:** manifest regenerated (41 assets — join.html and
  join.js are new), fresh esbuild bundle verified to carry
  `turnPillText` / `board-actions` / `join.html` before upload,
  script-only via deploy-bgs.py, migration old_tag v1, deployment
  `da8cb3ee36d14b4fa2045267da1eef6d`, live 16 Dec 2026 ~20:25 AWST.
- **Live verification:** protected tables t-4554bcee AND
  t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and
  ledger, md5-matched) across the deploy; the parked live game
  t-82b87b13 (Tyler vs Janelle) also reads byte-identical and its
  page serves 200. A fresh live Splendor table (t-54ec64a4,
  created, verified, deleted) carries both prestige counters at
  the new tile rects, claimed both seats and took the turn marker
  over the wire; the full submit flow is pinned against the same
  worker code by the clientshell suite (the GM token pins
  over-the-wire reads/acts to "Muse", as before). The served
  /join.html returns 200 and the served /, /app.js, /render.js and
  /style.css all carry the new markers. DOM rendering itself is
  pinned by the jsdom suites — no live-browser check was run from
  this VM. NOT pushed to GitHub — the next gitsync picks up:
  web/index.html, web/join.html, web/join.js, web/url-params.js,
  web/name.js, web/app.js, web/render.js, web/boardenv.js,
  web/style.css, web/gallery.js, worker/web-assets.js,
  setups/tic-tac-toe.json, setups/build-splendor.mjs,
  setups/splendor.json, test/clientshell.test.js,
  test/clientshell-ttt.test.js, test/render.test.js,
  test/gallery.test.js, test/url-params.test.js, test/e2e.js,
  DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js;
  bgs-server: the rest, per each repo's path convention).
- **Redeployed 16 Dec 2026 ~20:57 AWST** (script-only update, same
  API route): **the canvas sits flush** (Tyler, testing the canvas
  evolution on his phone: "Just stretch the canvas all the way to
  the edge, no padding, no round edging. On all 4 corners.").
  CSS-only, in the table-page shell rules of web/style.css:
  `.table-page main` padding is now 0, and `.table-page
  .board-viewport` loses its frame border and its border-radius
  (square corners on all four sides), with `.table-page
  .board-surface` also squared (radius 0, no shadow) — the board
  now meets the shell edge-to-edge between the slim header and the
  chat bar. The floating zoom controls and action cluster keep
  their small insets inside the canvas. No board proportions,
  setups or behaviour changed; other pages keep the framed board
  they always had. Files: web/style.css, worker/web-assets.js
  (regenerated).
- **Tests:** clientshell, clientshell-ttt, gallery and render
  suites PASS; e2e PASS on Node.
- **Deploy:** manifest regenerated (41 assets, unchanged count),
  fresh esbuild bundle verified to carry the flush rules before
  upload, script-only via deploy-bgs.py, migration old_tag v1,
  deployment `41ce94b2ffa2489fb2dca3d46ce8383b`, live 16 Dec 2026
  ~20:57 AWST.
- **Live verification:** protected tables t-4554bcee AND
  t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and
  ledger, md5-matched) across the deploy; the parked live game
  t-82b87b13 also reads byte-identical and its page serves 200;
  the served /style.css carries the flush rules. NOT pushed to
  GitHub — the next gitsync adds web/style.css and
  worker/web-assets.js to the pending set from the canvas
  evolution entry above.
- **Ledger newest-first + sync wake + shared waiting pill (Tyler, 16 Dec 2026 ~23:26 AWST — three requests in one message thread):** (1) "fix the ledger so latest is at the top" — the sheet's Ledger list (All / Chat only / Ledger only) and the Chat view now render NEWEST FIRST: display only, each view renders a reversed copy of its filtered entries and scrolls to the top; `entries` itself stays in seq order for playback, merges and GM reads, and the chat bar's latest line still names the newest message (it shares the render path, so the Chat view flipped with the ledger; the chat TAB's list is that same `#chat-ledger` element — there is no separate chat list). (2) "on mobile, we need a way to wake up the client-server poll when i exit and enter, perhaps a tap if nothing else" — the sync loop now tracks its live request (an AbortController flight, in web/app.js) and its last completion; every wake signal — visibilitychange, window/document focus, pageshow (the bfcache restore a phone may fire instead of the other two), and pointerdown as the tap fallback (a canvas pan starts with pointerdown and may never click) — is answered by the pure `syncWakeDecision` (web/polling.js, SYNC_STALE_MS 10s): a genuinely live request is left alone, one hanging past the stale line is aborted and re-issued at once (the aborted run unwinds through its finally — no watermark moves), with nothing in flight a page return polls when the last completed sync is >3s old (the existing return rule, now measured from completion) and a tap only past the stale line. poll() also gained a single-flight guard: a non-forced call during a run queues exactly one follow-up instead of racing watermark commits (forced resyncs still run at once and do not own the guard). Backoff, the D1-stamp interplay, drafts, playback and no-ghosting rendering are untouched; api() gained an optional AbortSignal parameter. (3) The turn pill's waiting state is now shared: it used to read only the viewing client's own pending list, so the opponent's pill kept saying "X to move" while a ruling was awaited (their list is filtered empty by design). `turnPillText` (web/render.js) now names the submitter from the viewer-visible pending list when the viewer may see it (submitter, GM) and otherwise from the public `pendingCount` + the turn marker that still names the submitter — both ride the sync payload every client receives (a submission moves the pending version, so the opponent's next poll carries them). The wording is unified for every viewer: "✕ Tyler — waiting for the GM"; with nothing pending the pill falls back to the marker's "X to move" as before.
- **Tests:** three new suites — test/clientledger.test.js (newest-first in All / Chat only / Ledger only and the Chat view, wire order unchanged, chat bar still names the newest), test/clientwake.test.js (a hung sync is left alone while fresh by visibility/focus/tap, aborted + re-issued exactly once past the stale line with the page catching up, pageshow wakes, a tap on a healthy loop is ignored; ~20s, it waits out the real 10s line), test/clientpill.test.js (the opponent's live page: pill shows "✕ Tyler — waiting for the GM" from pendingCount + marker while her pending list provably stays empty, and clears to "○ Janelle to move" after the ruling). Updated pins: test/render.test.js (223 pins — the unified waiting wording, plus opponent/GM/draft-only derivations), test/clientshell.test.js (the submitter's pill now reads "Tyler — waiting for the GM"), test/polling.test.js (syncWakeDecision rules). Full suite: all 37 suites PASS (the 34 prior + the 3 new), e2e PASS on Node, longpoll PASS.
- **Deploy:** manifest regenerated (41 assets, unchanged count), fresh esbuild bundle verified to carry `syncWakeDecision` / the waiting wording before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `d0762d5aeecf43e4a2d6574957fa536c`, live 16 Dec 2026 ~23:40 AWST. (The identical bundle was uploaded twice in quick succession while capturing the deployment id — the second upload is the live one; content is byte-identical either way.)
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched against pre-deploy baselines). t-82b87b13's page serves 200 and the served /app.js + /polling.js carry the new code; its state/ledger differ from the pre-deploy baseline only by live play during the deploy window (12 new entries, seq 248–259: both players' turns and GM rulings, the game reaching its end — Tyler's prestige 18, marker cleared). NOT pushed to GitHub — the next gitsync adds: web/app.js, web/polling.js, web/render.js, web/api.js, worker/web-assets.js, test/clientledger.test.js, test/clientpill.test.js, test/clientwake.test.js, test/polling.test.js, test/render.test.js, test/clientshell.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **Sheet restructure + winner rendering + canvas fixes + shared menu (Tyler, 16 Dec 2026 ~23:58–00:20 AWST, one build):** (1) The bottom sheet's three tabs are now **Admin | Table | Log**. Table keeps the info card (game, seats, whose turn) and the counters card. Log is ONE merged stream — chat and ledger entries in a single newest-first list with the existing All / Chat only / Ledger only filters — replacing the separate Chat and Ledger tabs (the chat composer moved to the top of the Log; the chat bar still opens it and its latest line is unchanged). The **annotate form is deleted** (chat made it redundant for players; GM annotations still arrive via the API and render in the Log). The Game master section (brief view, pending list, pass-play) moved from the Table view into the new **Admin** tab, which on an open table shows only a nothing-to-administer note. **Replay last turn** left the Table view for a **rewind arrow (↺) in the floating canvas cluster**, beside the zoom controls, same view-only behaviour, disabled while drafting or when no completed turn exists. (2) **GM on/off does NOT exist in the engine** — checked the server source: table config is chosen at creation (`shared/engine.js`: "chosen at creation… no movement can change it"), set only via POST /api/tables → /init, and no route mutates it afterwards; so no toggle was shipped (no dead controls). It would take a new server capability, scoped separately if wanted. (3) **Winner rendering (Addition A + corrected B):** declaring a winner is a GM-side act only — NO player-facing control anywhere. The GM sets the reserved `winner` marker through the existing marker_set action (the same path as current_turn; bgs.py `act <table> marker_set '{"key":"winner","value":"Tyler"}'`), and clears it with value null. Clients render it from the shared markers: the turn pill reads "🏆 Tyler wins" (outranking every turn shape, for every viewer), the Table status line carries "🏆 Game over — Tyler wins", and the draft gate answers "the game is over — Tyler wins" instead of the not-passed-play line — which now shows only when there is no turn set AND no winner declared. (4) **No text selection on the canvas:** `.board-viewport` carries `user-select: none` (+ -webkit- prefix, `-webkit-touch-callout: none`), scoped to the viewport (everything the board renders, cluster and legend included); scorecard inputs inside it opt back in, and the sheet/forms are untouched. The dead `.annotate-row` CSS went with the form. (5) **Zoom dialled back:** every gesture now moves at half its old logarithmic rate — wheel step 1.12 → **1.06** per notch, buttons 1.25 → **1.12** per click, pinch applies the **square root** of the finger-spread ratio (exponent 1 → 0.5); named constants WHEEL_ZOOM_STEP / BUTTON_ZOOM_STEP / PINCH_ZOOM_EXPONENT in web/boardenv.js; the range (MIN_SCALE 0.1 / MAX_SCALE 3) is unchanged. (6) **The hamburger menu is on every page:** identical markup (button + nav, now including an API token item) in the headers of index/join/games/gallery/lab/create/name/token, wired by ONE shared module, web/menu.js (`wireMenu`) — the table page passes its live table id for the Change name link, other pages read ?table= from their URL; app.js's private menu wiring was removed in favour of it.
- **Tests:** new suite test/clientsheet.test.js (static pins on the sheet shape, the annotate form's absence, the menu on all eight pages, the canvas selection rule; live: tab swaps, the not-passed-play hint with no turn and no winner, the GM setting/clearing `winner` over the API → pill + status + gate wording flip and restore, the shared marker visible in the opponent's state read, the menu toggle). Updated pins: test/clientshell.test.js (Log/Admin tab flow, the cluster rewind present and disabled pre-completion, no sheet Replay button), test/clientledger.test.js (the merged Log — posting from its composer lands in the same stream; filters re-pinned), test/clientreplay.test.js and test/clientghost.test.js (the replay control is the cluster's float-replay-turn now), test/render.test.js (228 pins — winner pill for both viewers, winner outranking an uncleared marker, status-line wording), test/boardenv.test.js (the halved zoom rates, wheel + pinch pins). Full suite: all 39 suites PASS (38 .test.js + e2e), including longpoll and clientwake.
- **Deploy:** manifest regenerated (42 assets — web/menu.js added), fresh esbuild bundle verified to carry `sheet-tab-admin` / `float-replay-turn` / `wireMenu` before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `a65c605a6d6049eda4b575e22ce5ab45`, live 17 Dec 2026 ~00:24 AWST. (An intermediate upload of the same build without the menu work, deployment `203ecad0c59347f79423a04dcbff183e`, was superseded within minutes; the bundle now live is a65c605a.)
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched vs pre-deploy baselines); t-82b87b13 serves 200 and the served /index.html, /app.js, /render.js (md5-matched to disk), /boardenv.js, /menu.js, /join.html and /style.css carry the new code. t-82b87b13's markers read `{current_turn: null}` with NO winner set — the GM path exists (marker_set over the API) but the winner was not declared by this build, per instructions. NOT pushed to GitHub — the next gitsync adds: web/index.html, web/join.html, web/games.html, web/gallery.html, web/lab.html, web/create.html, web/name.html, web/token.html, web/app.js, web/render.js, web/boardenv.js, web/menu.js, web/style.css, web/join.js, web/games.js, web/gallery.js, web/lab.js, web/create.js, web/name.js, worker/web-assets.js, test/clientsheet.test.js, test/clientshell.test.js, test/clientledger.test.js, test/clientreplay.test.js, test/clientghost.test.js, test/render.test.js, test/boardenv.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **PWA phase 1 — the sandbox is installable (Tyler, 16 Dec 2026 ~00:31 AWST, a separate deploy from the sheet restructure):** (1) **Web app manifest** at /manifest.webmanifest: name "Board Game Sandbox", short name "Sandbox", display standalone, start_url /games.html, scope /, theme/background #f6f4ef (the app's chrome). Linked (with a theme-color meta) from every page: table, join, games, gallery, lab, create, name, token. (2) **Icons:** source art web/icon.svg + web/icon-maskable.svg (a cream die on warm ink, drawn for this; the repo had no logo asset — web/assets holds only game art), rasterised by app/build-icons.mjs (sharp) into committed PNGs web/icons/icon-192.png, icon-512.png, icon-maskable-512.png. PNGs are binary, so worker/build-web-assets.mjs now inlines them base64-marked and worker/deploy-entry.js decodes them back to bytes at serve time (content types added: image/png, application/manifest+json; the local server's MIME map gained both too). (3) **Service worker** (web/sw.js): caches ONLY the app shell (pages, JS, CSS, manifest, icons — an explicit list); its fetch handler returns immediately for non-GET, cross-origin and **/api/ requests — API traffic is never intercepted or cached**. The cache name carries a per-build stamp (a hash of the asset manifest, substituted by build-web-assets.mjs), so each deploy's worker installs in the background, activates, deletes the old shell caches and claims clients — no forced reload, no disruption to a game in progress. (4) **Install affordance:** web/menu.js registers the worker on every page and owns the menu's "📲 Install app" entry — it appears only while the browser has fired beforeinstallprompt (which is captured and suppressed — no popups) and the app is not already standalone; a tap runs the browser prompt once; appinstalled hides it again. The pure show/hide rule is exported as installItemVisible. NO push notifications in this pass — that is phase 2, separately approved and deployed.
- **Tests:** new suite test/pwa.test.js (manifest contents + real PNG dimensions; linkage + Install entry on all eight pages; installItemVisible rules; the service worker driven with fakes — install precaches the shell and skips waiting, activate prunes only old shell caches and claims clients, /api/ and POST are never intercepted, a cached shell file serves with no network, a miss is fetched once and cached; the built web-assets carry the manifest, base64 PNGs and a stamped worker; the local server serves the manifest with its content type, the worker, and a real PNG icon). Full suite: all 40 suites PASS.
- **Deploy:** manifest regenerated (49 assets — manifest, sw.js, both icon SVGs and the three PNGs added), fresh esbuild bundle verified to carry the stamped `bgs-shell-` cache name and the base64 icons before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `6852ecf6cf764b87825baf3b89e8417a`, live 17 Dec 2026 ~00:33 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched); t-82b87b13 serves 200; /manifest.webmanifest serves 200 as application/manifest+json; /icons/icon-512.png serves 200 as image/png (20,508 bytes, a real 512×512 PNG — the base64 round-trip through the bundle is lossless); /sw.js serves; /games.html links the manifest. NOT pushed to GitHub — the next gitsync adds: web/manifest.webmanifest, web/sw.js, web/icon.svg, web/icon-maskable.svg, web/icons/icon-192.png, web/icons/icon-512.png, web/icons/icon-maskable-512.png, web/menu.js, web/index.html, web/join.html, web/games.html, web/gallery.html, web/lab.html, web/create.html, web/name.html, web/token.html, worker/build-web-assets.mjs, worker/deploy-entry.js, worker/web-assets.js, local/server.js, build-icons.mjs, test/pwa.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **Push notifications — Phase 2 (Tyler, 16 Dec 2026; user-level per his correction the same night; a third separate deploy after the sheet restructure and the PWA pass):** when play passes to a player, their devices get a Web Push — "GM ruled — your move on Splendor" — tapping it opens the table as that user. (1) **Identity model:** a push subscription is anonymous (endpoint + keys), so the client registers it under the username it plays as; D1's new `push_subscriptions` table (created live via the Cloudflare API; also in worker/schema.sql) stores {endpoint (PK), username, p256dh, auth, createdAt} — **no table binding**: which table an event belongs to comes from the event, and the server sends to every subscription under the recipient's username (phone + tablet all ping). (2) **VAPID:** one P-256 keypair generated for this; the PRIVATE key lives only as a Worker secret (`VAPID_PRIVATE_KEY`; `VAPID_PUBLIC_KEY` alongside it — both set via the secrets API before this deploy and confirmed still present after it; the public key is also the constant in shared/push.js and is served at GET /api/push/vapid-public-key). The private key is in no repo, bundle or chat. (3) **Client:** the hamburger menu on every page gained a "🔔 Notifications for <username>: on/off" entry (a <button> wearing the menu-item look). Permission is requested ONLY on the tap that turns it on; turning off deletes the server record (DELETE /api/push/subscribe, scoped to endpoint+username) and unsubscribes in the browser; a found live subscription re-registers its server record on menu wiring (idempotent upsert) so a pruned row self-heals. On iOS without the installed app the entry instead reads "Notifications need the installed app — add Sandbox to your home screen first" (Safari delivers push only to home-screen apps). The state rule is the exported pure helper `notifyUiState` in web/menu.js. (4) **Triggers — exactly two, both in the table's Durable Object (mirrored in the local server):** a gm-rule/approve-turn ruling that moves the `current_turn` marker to a seated non-GM player pings that player; an open (non-GM) table's end-turn pings the player the marker sits with when it isn't the player who ended. Nothing else sends — submissions and chat never ping (pinned in tests). Sends ride ctx.waitUntil and can never fail or delay the move. (5) **Protocol:** implemented in shared/push.js with WebCrypto only — VAPID JWT (ES256) + RFC 8291 aes128gcm payload encryption (ECDH/HKDF/AES-GCM); no third-party push service; sends are per-event fetches; subscriptions answering 404/410 are pruned at send time. The service worker gained `push` (show the notification) and `notificationclick` (focus/navigate or open the table URL) handlers. worker.js gained the three /api/push routes (public key, subscribe upsert, username-scoped delete).
- **Tests:** new suite test/push.test.js — the pure trigger rules (ruling pass → recipient only; no pass / pass-to-GM / nowhere → nobody; open end-turn → marker holder; GM-table end-turn → nobody; payload wording + per-user table URL); notifyUiState's full matrix incl. the iOS explanation; static pins (the entry on all eight pages, the schema table, the worker's push handlers); an RFC 8291 round-trip (encrypt with shared/push.js, decrypt with an independently written receiver, exact JSON back); and a live run against the local server with a throwaway VAPID keypair and a capture server standing in for the push services — subscription CRUD + refusal of keyless subscriptions, a ruling pinging ONLY Janelle (a real vapid/aes128gcm request), submissions and chat pinging nobody, an open-table end turn pinging the next player, a wrong-username delete NOT removing Janelle's subscription while her own delete stops the pings, and a 410 endpoint being pruned after one attempt. Full suite: all 41 suites PASS.
- **Deploy:** manifest regenerated (49 assets), fresh esbuild bundle verified to carry the push routes/crypto and NO private-key material before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `49c2221457b04be583d5cc281da8b407`, live 17 Dec 2026 ~00:44 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched); t-82b87b13 serves 200; GET /api/push/vapid-public-key returns the production public key; a subscribe→delete round-trip against the live API returned 201 then 200 {"deleted":true} (the check row cleaned itself up — an early curl attempt at the DELETE showed a spurious 404, traced to the curl invocation: the same request via a clean HTTP client succeeds, twice). Both VAPID secrets confirmed present on the Worker after the script upload. A real end-to-end push to a phone needs Tyler to flip the new menu toggle on his device — the server side, protocol and triggers are all test-proven. NOT pushed to GitHub — the next gitsync adds: shared/push.js, worker/worker.js, worker/table-object.js, worker/schema.sql, web/menu.js, web/style.css, web/sw.js, web/index.html, web/join.html, web/games.html, web/gallery.html, web/lab.html, web/create.html, web/name.html, web/token.html, local/server.js, worker/web-assets.js, test/push.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **Four Android/iOS fixes (Tyler's screenshots + Janelle's iOS testing, 17 Dec 2026 ~08:19–08:30 AWST, one build):** (1) **Hamburger menu transparent (Bug 1):** root cause — the menu and its button are written against the theme tokens `--panel/--panel-2/--line/--ink/--muted`, but those variables were NEVER defined anywhere, so `background: var(--panel)` resolved to nothing and the panel rendered see-through over the canvas (the board showed through the open menu). Fix: the tokens are now defined once in a `:root` block in web/style.css (the one stylesheet all eight pages link — warm palette: panel #fffdf8, panel-2 #efe9db, line #d9d2c2, ink #222, muted #666), the `.menu`/`.menu-btn` declarations additionally carry literal fallbacks (`var(--panel, #fffdf8)` etc.) so the panel stays opaque even if the tokens ever fail to load, `.menu` gains `position: relative; z-index: 95`, and a `prefers-color-scheme: dark` block re-scopes the tokens on the menu subtree (panel #26241f, ink #f0ead9) so panel and items go dark together. (2) **Chat bar clipped in the Android PWA (Bug 2):** the fixed 100dvh shell ignored the device safe area, so the bar's lower half sat under Android's gesture/navigation area. Fix: the table page now declares `viewport-fit=cover` (without it the insets report 0), `.chat-bar` bottom padding is `calc(.45rem + env(safe-area-inset-bottom, 0px))`, the bottom `.sheet` (also fixed to the bottom edge) gains `padding-bottom: env(safe-area-inset-bottom, 0px)`, and the header grows by `env(safe-area-inset-top)` the same way; the shell height keeps its `100vh` → `100dvh` fallback order (pinned). The floating cluster/zoom controls live inside the board viewport, which the flex shell bounds above the chat bar, so they can never reach the device edge — no change needed there. Where env() is unsupported or the inset is 0 (desktop, browser tabs) every value reduces to the old layout. (3) **Push tap opened the browser, not the app (Bug 3):** the push itself arrived on Tyler's real phone — the send chain works end to end. The payload URL was already a same-origin absolute path (`/?table=…&user=…`) and the manifest already declared `scope: "/"` explicitly; the weakness was in web/sw.js — notificationclick passed the RELATIVE path to `WindowClient.navigate()` (rejected in some browsers; the failure was swallowed and the handler then focused whatever window came first, e.g. a browser tab) and to `openWindow`. Fix: the push handler resolves the payload URL to a full absolute URL against `self.registration.scope` and stores THAT on the notification; notificationclick prefers a same-origin window already showing the target table (focus only), else navigates another same-origin app window with the absolute URL and focuses it, else `openWindow(absolute)` — cross-origin windows are ignored. What only a real device can confirm: that Android hands the tap to the installed app when a browser tab of the site is also open (the handler now does everything the platform offers; the definitive check is Tyler's next tap). (4) **Install entry dead on iOS (Bug 4):** no iOS browser fires `beforeinstallprompt` (Apple provides no programmatic prompt at all), so the entry — visible only with a live prompt — never appeared/worked for Janelle. Fix in web/menu.js: the pure helpers now decide by route — `installItemVisible({hasPrompt, standalone, ios})` shows the entry whenever the app isn't standalone AND a route exists (live prompt OR iOS), and `installClickRoute(...)` returns 'prompt' | 'instructions' | 'hidden'. A tap on the instructions route opens a small panel (built by menu.js, so all eight pages get it; styled `.install-help` in style.css, safe-area aware) reading: "Tap the Share icon (the square with an arrow pointing up), then choose 'Add to Home Screen'" — worded to fit iOS Safari and iOS Chrome, both of which install via the Share sheet. The prompt route is unchanged on Android/desktop Chrome, and the entry still hides when installed/standalone.
- **Tests:** test/pwa.test.js extended — the fake service worker now drives push + notificationclick (the notification stores the absolute same-origin URL; a window already on the table is focus-only; another app window is navigated with the absolute URL; a cross-origin window is ignored; openWindow receives the absolute URL; a relative stored URL is still resolved), and the Install rules are pinned as a matrix (visibility + click route for prompt/iOS/installed/no-route, plus the instructions panel's presence in menu.js); the manifest scope pin (`scope === '/'`) already stood. test/clientsheet.test.js gained the CSS pins (theme tokens defined, the menu background's opaque fallback, the dark re-scope, chat-bar + sheet safe-area padding, viewport-fit=cover, the vh→dvh fallback order). Full suite: all 41 suites PASS, e2e PASS on Node, longpoll PASS.
- **Deploy:** manifest regenerated (49 assets, unchanged count), fresh esbuild bundle verified to carry the `:root` tokens, the safe-area rules, `installClickRoute` and the new sw.js handler before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `83a786c8256a42a9a55b9110010c8778`, live 17 Dec 2026 ~08:52 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched against pre-deploy baselines); t-82b87b13's page serves 200; the served /style.css is byte-identical to disk and carries the tokens + safe-area rules + .install-help, the served /menu.js carries installClickRoute, the served /index.html carries viewport-fit=cover, and the served /sw.js matches disk modulo the per-build cache stamp. NOT pushed to GitHub (per Tyler: the sync comes after these fixes) — the next gitsync adds: web/style.css, web/index.html, web/sw.js, web/menu.js, worker/web-assets.js, test/pwa.test.js, test/clientsheet.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **Sheet tabs actually partition (Tyler's screenshot, 17 Dec 2026 ~08:36 AWST):** with the Log tab selected, the sheet still rendered the collapsed Game master section AND the Table info card above the Log stream — every tab showed everything. **Root cause (CSS cascade, not JS):** `applySheet()` had set the `hidden` property correctly all along, but the two `<aside>` views carry `.side-panel`, whose `display: flex` (style.css, both the base rule and `.sheet .side-panel`) is an author rule and overrides the UA stylesheet's `[hidden] { display: none }` — so the Admin and Table views never hid. The Log view, a plain `<div>` with no display rule, was the only one that ever swapped, which is why the old clientsheet assertions (they checked the `.hidden` property, never rendered visibility) stayed green. **Fix:** three explicit rules beside `.sheet[hidden]` — `#sheet-admin-view[hidden]`, `#sheet-table-view[hidden]`, `#sheet-log-view[hidden]` all `display: none` — the same per-element pattern the file already uses for `.sheet`, `.chat-bar`, `.turn-pill` etc. No JS, markup or sheet behaviour changed; the chat bar's collapsed behaviour and the sheet's open/collapse are untouched.
- **Tests:** test/clientsheet.test.js extended three ways. (1) A jsdom cascade section (the clientcascade pattern: REAL index.html + REAL style.css, computed styles) — for each tab selection it performs exactly applySheet's hidden assignments and asserts the active view computes to a displayed value and the other two to `display: none`, plus static pins for the three rules; verified against the pre-fix CSS this section FAILS (admin/table compute to `flex` with Log active — Tyler's screenshot exactly) and passes after. (2) The live GM-table flow now checks ALL THREE views' hidden flags on every tab, not just the incoming one. (3) The open-table partition runs live in a child process (new helper test/clientsheet-open.js — one client boot per process, since app.js wires itself to the first document): real tab clicks on an open Splendor table assert the same partition, plus Admin shows the nothing-to-administer note with the GM block hidden. Full suite: all 41 suites PASS (40 .test.js + e2e, longpoll included).
- **Deploy:** manifest regenerated (49 assets, unchanged count), fresh esbuild bundle verified to carry the `[hidden]` view rules before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `952e67cfe2a64fb190951f7f3f7ea584`, live 17 Dec 2026 ~08:47 AWST. (The identical bundle was uploaded twice in quick succession while capturing the deployment id; the second upload is the live one, content byte-identical.)
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched vs pre-deploy baselines); t-82b87b13 serves 200; the served /style.css is byte-identical to disk and carries the three view rules. NOT pushed to GitHub — the next gitsync adds: web/style.css, worker/web-assets.js, test/clientsheet.test.js, test/clientsheet-open.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **Game start is a push trigger (Tyler, approved 17 Dec 2026; verified live the same morning on t-ef2c19bc):** Janelle was subscribed, the GM auto-started her game and set `current_turn` to her with a plain `marker_set` — and no push fired, because the Phase 2 triggers only covered (a) gm-rule/approve-turn rulings moving `current_turn` and (b) open-table end-turns. A game start is neither: the auto-start is three ordinary `/events` calls (marker_set, annotation, end_turn), and on a GM table end-turn never notifies. **Fix:** a third pure trigger in shared/push.js, `gameStartPushTarget` — it fires on a `marker_set` of `current_turn` to a non-GM player when the table is a GM table, the marker was unset before the action, and NO earlier ledger action has ever set the turn marker to a player. "First" is read off the ledger itself (the same bookkeeping the auto-start rule uses — a fresh table holds only setup and seat claims, and no setup script sets a marker at creation), never a stored flag, so a mid-game clear-and-reset, a re-marked finished table and a repeated start cannot re-fire; an undone start leaves the ledger, so starting again after an undo pings again, the ledger being the record. Both `/events` handlers (the Durable Object and the local server's mirror) decide the target BEFORE `appendAction` lands and send after a successful non-duplicate append, riding the same waitUntil/fire-and-forget path (`notifyTurnPassed` / `notifyLocal`) that can never fail or delay the move; dead subscriptions prune as before. New payload kind `start`: "New game of Splendor — you move first", same tap-through to the table as that user. **Phase games:** the phase declaration sets `awaiting`, not `current_turn`, so a simultaneous-phase game's first turn marker typically lands inside a ruling plan and is covered by the existing ruling trigger with the ruling wording — no separate start ping there.
- **Tests:** test/push.test.js extended — pure rules for `gameStartPushTarget` (start shape; open table; non-marker action; the `awaiting` declaration; clearing; first turn to the GM; marker change mid-play; a ledger already holding a start; a ledger holding only a clear) and the start payload wording; live against the local server with the capture endpoints: the existing GM-table flow now asserts the start ping to the first player (Tyler) and that submissions/chat add nobody new and the later ruling adds exactly one (no double-ping); a second GM table proves Janelle-first starts ping her and a subsequent clear-and-reset plus an unrelated marker ping nobody; open tables unaffected (their first turn marker is not a start — the helper refuses non-GM tables, and the open-table counts moved only by the end-turn rule). Existing count assertions downstream of the first start ping were re-based on the new totals. Full suite: all 41 suites PASS.
- **Deploy:** manifest regenerated (49 assets, unchanged count — no web changes; web/engine.js re-copied identical), fresh esbuild bundle verified to carry `gameStartPushTarget` and the start wording before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `4e9c28fcef3241a8b8014794b4b94b7a`, live 17 Dec 2026 ~08:51 AWST, a separate deploy after the sheet-partition fix (`952e67cfe2a64fb190951f7f3f7ea584`) — the two were not merged.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched vs pre-deploy baselines); t-82b87b13 serves 200; GET /api/push/vapid-public-key returns the production public key. A real start ping to a phone lands with the next game the GM auto-starts for a subscribed player. NOT pushed to GitHub — the next gitsync adds: shared/push.js, worker/table-object.js, worker/web-assets.js, local/server.js, test/push.test.js, DEPLOY.md (bgs-web: worker/web-assets.js; bgs-server: the rest, per each repo's path convention).
- **Phase pings + rejection pings + headline wording (Tyler, 17 Dec 2026 — one build, three asks from the same conversation):** (1) **Per-person phase pings:** on a GM table, whenever a player is NEWLY named in the `awaiting` marker they are pinged once. "Newly" is a pure set difference in shared/push.js — `phasePushTargets` (a single action: a `marker_set` of `awaiting` against the marker as it stands before the append) and `newlyAwaitingPlayers` (the same diff over two marker values) — never a stored "already pinged" flag, so membership is the whole rule: a player who stays in the set across a re-declaration is a carry-over and is NOT re-pinged; a player who drops out (or the phase is cleared) and is declared again IS pinged, that being a genuinely new phase for them; the GM named in a set is never pinged. Both `/events` handlers (the Durable Object and the local mirror) decide from the marker BEFORE `appendAction` lands and send after a successful non-duplicate append — this is also how a game that STARTS in a phase pings everyone in it, the declaration being its start (previously such a game got no start ping at all, its first turn marker landing inside a ruling). A phase declared inside a ruling plan's bookkeeping is caught by the gm-rule routes diffing the awaiting marker across the whole plan (plan granularity: the net set the plan leaves behind, so a clear-and-redeclare inside one atomic plan does not double-ping). **Open tables: unchanged** — the helper refuses non-GM tables outright, so an open table's `awaiting` marker (settable there in principle) sends nothing, exactly as before. (2) **Rejection pings (new):** a GM ruling that REJECTS a player's turn now pings THAT player — headline "<Game> - Rejected Turn", body the GM's reason. Wired in all three rejection paths in both servers: gm-rule (per rejected verdict in the plan's result, the reason taken from the plan itself — top-level for the single-verdict shape, per-verdict for the list shape) and the standalone reject-turn route (reason and owner read off the rejected entry rejectTurn recorded). A duplicate ruling retry pings nobody twice (the existing !duplicate guard covers all three new sends), and an approval never produces a rejection ping (pinned live). The reason is capped at 200 characters in the payload (`rejectionPayload` in shared/push.js, cut with an ellipsis) — the full reason still sits on the rejected turn in the app, one tap away. (3) **Wording pass (Tyler's exact formats):** every turn ping's headline is now **"<SetupName> - Your turn"** — ruling, game start, phase opening and open-table end turn alike (the payload's `title` field; it was the constant "Board Game Sandbox" before, with the wording in the body). The bodies keep each kind's detail: ruling "The GM ruled — play passes to you", start "New game — you move first", phase "A new phase has opened — you're being waited on", open-table end turn "<actor> ended their turn". All sends ride the same waitUntil / fire-and-forget path and can never fail or delay the move; dead subscriptions prune as before. No web changes — the service worker already renders whatever title/body the payload carries.
- **Tests:** test/push.test.js extended — pure rules for `phasePushTargets` / `newlyAwaitingPlayers` (opening pings all named; same-set re-declare pings nobody; narrowing pings nobody; an added player pings, the carry-over doesn't; removed-cleared-redeclared pings again; clearing pings nobody; open table, non-marker action and turn-marker all refuse; the GM in a set is skipped; the plan-level diff follows the same rule) and for the payloads (exact headlines "Splendor - Your turn" asserted for ruling, open-table end turn, start and phase; "Splendor - Rejected Turn" with the reason as body, a 300-char reason truncated to ≤200 with an ellipsis, an empty reason still carrying a body); the two pre-existing wording assertions (ruling, start) updated to the new format. Live against the local server with the capture endpoints: a game starting in a phase pings both players; a same-set re-declaration, a narrowing to the carry-over, and the phase submission itself ping nobody; re-declaring a dropped player pings him again while the carry-over stays silent; clear-then-new-phase pings afresh; a gm-rule rejection pings the submitter exactly once (an idempotency-key retry does not re-ping), his resubmission's approval pings only the player play passes to (no rejection ping), and the standalone reject-turn route pings its submitter too. (One test-authoring note: the new sections' Tyler counts are based on 3 entering them — his start ping plus the pruning section's two ruling pings, which are delivered to every subscription under his name; the first draft of these sections miscounted that and failed on arithmetic, not on behaviour — the isolated phase flow was verified separately before the counts were re-based.) Full suite: all 41 suites PASS (40 .test.js + e2e, longpoll and clientwake included).
- **Deploy:** manifest regenerated (49 assets, unchanged count — no web changes; web/engine.js re-copied identical, worker/web-assets.js byte-identical), fresh esbuild bundle verified to carry `phasePushTargets` / `newlyAwaitingPlayers` / `rejectionPayload`, the "- Your turn" / "- Rejected Turn" headlines and the phase/start bodies (the em dashes ride as \u2014 escapes in the bundle's string literals), and the old "GM ruled — your move" wording gone, before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `63ade8b7368f4336b4beb7dccec77da2`, live 17 Dec 2026 ~09:24 AWST. (The identical bundle was uploaded twice in quick succession while capturing the deployment id; the second upload is the live one, content byte-identical either way.)
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched against pre-deploy baselines); t-82b87b13 serves 200; GET /api/push/vapid-public-key returns the production public key. Real-device confirmation lands with the next phase opening or rejection on a live table. NOT pushed to GitHub — the next gitsync adds: shared/push.js, worker/table-object.js, worker/web-assets.js, local/server.js, test/push.test.js, DEPLOY.md (bgs-web: worker/web-assets.js; bgs-server: the rest, per each repo's path convention) — all already in the combined staging set, so the pending push carries this build unchanged.
- **Custom dice + piece toolbar + dice tray (Tyler's programme, approved 17 Dec 2026 ~11:29 AWST — future-features items 4 and 6 plus the custom dice Railroad Ink needs):** (1) **Custom dice:** a die's `faces` list already carried objects; face declarations are now validated (`facesError` — a face object must name a `label` or `value`; `image`/`color` must be strings; null faces refused) at component_added and at direct-prototype spawn, and a face may repeat in the list — duplication IS the weighting, since rolls pick a uniform list index server-side exactly as before (sealed-roll rules unchanged). Face art (`image`) already rendered; numeric dice are untouched. (2) **Piece orientation + toolbar:** components may declare `rotate` / `flip` (booleans), a `flipImage` (the flipped side's own asset) and seeded `facing`/`flipped`, all validated (`orientationError`). A spawn from a prototype declaring either capability normalises `facing` (0–3) + `flipped` onto the piece; pieces declaring neither carry NO orientation fields, so every existing state shape is unchanged. The new movement **`piece_oriented`** {pieceId, facing, flipped} is seat-gated like piece_moved, folds through drafts and approvals like any movement, refuses no-ops and capability overreach (a facing change needs `rotate`, a flip change needs `flip`), and its ledger text names the gesture ("rotated right", "flipped and rotated", …). GM state reads expose facing + flipped (they ride the piece). On the client, tapping a piece with declared actions SELECTS it instead of picking it up (drag still moves it; the drop-completion routing is unchanged) and floats an icon-only toolbar above it — ⟲ rotate left, ⟳ rotate right, ⇋ flip (Tyler: icons only) — whose presses route through the same draft/optimistic path as any move. Rendering is a pure function of state: fillPiece draws `flipImage` while flipped, and an inner `.piece-orient` wrapper (never the piece element itself, so FLIP/playback transforms don't fight it) applies rotate(facing×90°) and a mirror when flipped without a flipImage. (3) **Dice tray:** a zone may declare `tray: true` and `rollBy` ("any" | "gm" | "seated", zones only, both validated in validateSetup). A tray renders as a tray (solid rim, warm felt) with its own ↻ roll button ON the tray (bottom-right corner) instead of the header Roll button — the deliberate, declared exception to the header rule; per-die handling goes through the toolbar, whose reroll action appears for a die standing in a tray the viewer may roll. Rolls accept an optional `pieceIds` subset (validated: distinct ids, dice standing in the zone) — the per-die reroll — forwarded by both /roll routes; omitted means all dice, as before. The new engine helper `rollPermittedError` enforces `rollBy` in BOTH roll paths (public rollDiceInZone and the sealed sealRoll): "gm" means the table's GM alone (nobody on an open table), "seated" means seat-holders, absent/"any" is the unchanged sandbox default. The client mirrors the gate (`rollAllowedFor`) only to decide whose controls are drawn.
- **Tests:** three new engine suites — test/customdice.test.js (face validation refusals; 600 subset rolls: the twice-printed face landed 194 vs the single face's 104; roll results report the face's declared label), test/orientation.test.js (spawn normalisation incl. no-fields-on-plain-pieces; declaration validation; fold + ledger wording; capability gates; undo restores orientation; the GM draft→approve path lands orientation and the GM summary exposes facing + flipped), test/tray.test.js (tray/rollBy validation; subset rolls record only the named dice; rollBy seated/gm enforcement incl. the sealed path; defaults unchanged) — and two client suites driving the real page — test/clienttray.test.js (tray renders with its on-tray ↻ and no header button; custom die face ART renders; the tray button records a 2-dice roll; the tile's toolbar is exactly ⟲⟳⇋ icon-only; rotate lands in state and renders rotate(90deg); flip lands and renders the flipImage; both presses are piece_oriented ledger movements; a tray die's toolbar offers exactly ↻ and its reroll records a 1-die roll for that die) and test/clienttraygate.test.js (a seatless spectator gets no tray button, no die toolbar, while the tile's movement toolbar still shows). Full suite: all 45 suites PASS.
- **Deploy:** manifest regenerated (49 assets, unchanged count; web/engine.js refreshed from shared/engine.js by build-web-assets.mjs — it now carries piece_oriented), fresh esbuild bundle verified to carry `piece_oriented` / `rollPermittedError` / `tray-roll-btn` / `piece-toolbar` / `flipImage` before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `20d58f0f-dfa1-4a66-8c1a-89951509aa9b` (version `21867c45-e2ef-40e1-8ba8-a514c7f71807`), live 17 Dec 2026 ~11:44 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched against pre-deploy baselines: 32fab1f6… and 30fa6513…); the finished game t-82b87b13 also byte-identical (323e5ef6…); /games.html serves 200 and the served /render.js, /style.css and /engine.js carry the toolbar, tray and orientation code. NOT pushed to GitHub — the next gitsync adds: shared/engine.js, web/render.js, web/app.js, web/style.css, web/engine.js, worker/table-object.js, worker/web-assets.js, local/server.js, test/customdice.test.js, test/orientation.test.js, test/tray.test.js, test/clienttray.test.js, test/clienttraygate.test.js, DEPLOY.md.
- **Railroad Ink gallery draft (Tyler's programme, 17 Dec 2026 — gallery-first: a draft for review, NOT a live setup; no Railroad Ink setup or tables were created):** a fifth gallery tab, "Railroad Ink", drafting the game's layout with the real builders per games/railroad-ink/design.md. One canvas (17 × 26): a shared strip across the top — the dice tray (a `tray: true` zone declaring `rollBy: 'gm'`: its ↻ is the GM's round-start roll; players never see it on a live table, the gallery env draws every control) with the Round counter tile beside it — and the four player boards in a 2×2 grid below (Janelle + Sam above, Tyler + Alex below). Each board is a seat-titled frame holding the six Special Route tiles in a title-less row, a 7×7 grid of cell zones (the nine central cells tinted via their zones' declared colour; the 12 Exits drawn as stub pieces at the outer edge of their edge cells, amber Highway / steel-blue Railway alternating clockwise from Highway at the top-leftmost, as the brief lists), and a title-less hand space under the grid. The 15 route patterns (9 dice routes + 6 specials) are generated in the gallery from their edge definitions — Highway a broad amber line with a dashed centre line, Railway steel blue with sleeper ticks, a station a pale building node, the overpass crossing on a halo gap — one base SVG per pattern, turned/mirrored at render by each tile's facing/flipped; the 4 custom dice (3 route dice + the station die with its three faces printed twice) carry the same drawings as faces. Three stories: **Fresh game** (tray empty, Round 1, specials unspent), **Mid-game — round 4, drafting** (the tray's roll dealt as identical hand tiles to every player; Tyler's network out of B1/D1/A4 with his T-Station spent ON the grid at D2 and one flipped tile at E2 rendering mirrored), **End game — scored** (full boards, three specials spent by Tyler, the GM's scorecard filled in a side panel — Networks / Longest Highway / Longest Railway / Central spaces / Errors, Total summed at display; Tyler 40, Janelle 32). Draft calls recorded in the tab's header comment for Tyler to strike out: a used special is the tile on the grid (the row keeps the unspent), exits as stub pieces in edge cells (board art has no component surface yet), generated data-URI tile art (the setup build decides assets vs generation), cell zones at 49 per board (the design doc's open scale question, shown honestly). future-features items 4 and 6 marked BUILT.
- **Tests:** test/gallery.test.js updated — the tab pins now read five tabs (…|Railroad Ink, panel tab-railroad-ink) and a new Railroad Ink block pins: three stories, three boards through the real board builder, the tray component on every board, the fresh tray empty of dice, the mid-game tray holding exactly the 4 custom dice with generated SVG face art, the tray roll button present only where dice sit (2 of 3 stories), four player frames per board, a flipped tile rendering mirrored through .piece-orient, and the end-game scorecard carrying the brief's categories. 89 assertions in the suite. Full suite: all 45 suites PASS.
- **Deploy:** manifest regenerated (49 assets, unchanged count; web/gallery.js and worker/web-assets.js changed), fresh esbuild bundle verified to carry the Railroad Ink tab before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `3c7f3ad7-79e1-40e2-a52c-5639a2263367` (version `f8b4bfc0-e802-4235-8026-f17c90e5d7be`), live 17 Dec 2026 ~11:52 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL (state and ledger, md5-matched against pre-deploy baselines: 32fab1f6… and 30fa6513…); t-82b87b13 also byte-identical (323e5ef6…); /gallery.html serves 200 and the served /gallery.js carries the Railroad Ink draft. NOT pushed to GitHub — the next gitsync adds: web/gallery.js, worker/web-assets.js, test/gallery.test.js, DEPLOY.md, and future-features.md (outside the app tree).
- **Railroad Ink gallery draft fix — bare cells, square tiles, live scenes (Tyler's review, 17 Dec 2026 ~12:02 AWST):** Tyler reviewed the gallery draft and called three things out: the 7×7 cell zones rendered as dashed rounded boxes with gaps ("the drop zones probably needs to be hidden and sharep edges, and very tight together"), the tiles "look a bit circular... Should be square", and "the canvas isn't interactive enough for me to test the toolbar and rotate pieces etc." All three are fixed through two new DECLARED presentation options (declared-not-inferred, like fan/stack/title/tray), so live tables and other games are untouched unless a setup declares them:
  (1) **Bare zones** — a zone may declare `bare: true` (engine-validated in validateSetup: zones only, boolean). render.js stamps `.zone-bare` on the zone and `.board-slot-bare` on its board slot; style.css renders a bare zone with no border, no background, sharp corners, a padding-less slot and a padding-less/gap-less flow grid, so cells at full pitch butt exactly edge to edge and the grid reads as one continuous board. Cascade order is deliberate: the bare rule sits BEFORE the pool-tint rules (a tinted bare zone — the nine central cells — keeps its tint; the tint is the board's dressing), and a bare-specific drop-target rule (green wash + sharp inset outline) keeps the platform's drag-over highlight working while dragging. The Railroad Ink fixture's 588 cell zones now declare `bare: true` at w/h 1.0 (was 0.96 in padded slots).
  (2) **Square tiles** — a prototype may declare `shape: 'square'` (engine-validated next to the orientation declarations; 'square' is the only shape). render.js stamps `.square` in fillPiece; style.css renders a square piece with sharp corners, no token border/backing, its art filling it edge to edge, sized BY the space it sits in (zone-grid height, square by aspect ratio) — a tile fills its cell, and hand/specials tiles stand at their row's height instead of the fixed 48px token that overlapped neighbours. The Railroad Ink tiles and exit stubs declare it; the dice keep their die shape, and a custom die's face art now fills the die face edge to edge (`.piece.die img.piece-img`), consistent with the tile art (label-faced dice untouched). One fixture correction rode along: an exit stub is now omitted from any cell a placed tile covers (riCoverExits) — the tile fills the cell and its own route reaches the edge, so the stub would only double up underneath an opaque square tile.
  (3) **Live gallery scenes** — the three Railroad Ink stories now render through the real board builder with a gallery-local env (boardEl gained an optional extraEnv, merged over the shared inert env; every other gallery board is unchanged). The env answers the same callbacks app.js supplies on a live table, locally: pieceActions mirrors pieceActionsFor (rotate/flip from the piece's declared capabilities, ↻ reroll for a die standing in the tray), tapping a tile selects it and floats the REAL piece toolbar, ⟲ ⟳ ⇋ genuinely re-orient the tile in the scene's own state (deep copy of the fixture — interactions never touch the fixture; reload restores the story), the tray's roll button re-faces the scene's dice, and drags work: zoneDrop moves a dropped piece into the zone positionless, wireDrop mirrors app.js's drop-target wiring. Story notes updated to say the scenes are live. No live Railroad Ink setup or tables were created — this is still the gallery draft awaiting Tyler's approval.
- **Tests:** test/gallery.test.js extended by 23 assertions (112 total): all 588 cell slots are board-slot-bare at full 1-unit pitch with a zone-bare zone inside; scoping pins — zero zone-bare in the Splendor/Components/Ninety-nine panels and zero square pieces in Splendor; placed/hand/special/exit-stub pieces render square, dice do not; fresh B1 holds only its stub, mid-game B1 holds only the placed tile; interactivity — tap selects p1-h0, the real toolbar appears with exactly ⟲⟳⇋, rotate-right lands rotate(90deg) on the orientation wrapper with the selection staying open, flip adds scaleX(-1), rotate-left returns to rotate(0deg) scaleX(-1); dragover highlights a bare cell, a drop moves p1-h1 from the hand into C3. test/tray.test.js gained the bare validation pins (clean / non-boolean / non-zone); test/orientation.test.js gained the shape pins (unknown shape refused, 'square' clean). Full suite: all 46 suites PASS (45 test files + e2e).
- **Deploy:** manifest regenerated (49 assets, unchanged count), fresh esbuild bundle (/tmp/bgs-bundle-ri-gallery-fix-1797481069.mjs) verified to carry zone-bare / board-slot-bare / shapeError / riCoverExits before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `75af63230f83447daeb407aa52fb2bf7`, live 17 Dec 2026 ~12:18 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back BYTE-IDENTICAL post-deploy (md5 32fab1f6b9d708ad46393176185e7bc9 and 30fa65138a29e46a932f935e4cd01510, matching the pre-deploy baselines captured for this task); t-82b87b13 also byte-identical (323e5ef68744b47914ac04951b8b52a5); /gallery.html serves 200. NOT pushed to GitHub — the next gitsync adds: shared/engine.js, web/render.js, web/style.css, web/gallery.js, web/engine.js (refreshed), worker/web-assets.js, test/gallery.test.js, test/tray.test.js, test/orientation.test.js, DEPLOY.md.
- **Board backgrounds — the Railroad Ink board is printed art now (Tyler, 17 Dec 2026 ~13:07 AWST, from his photo of the physical board):** reviewing the fixed gallery draft, Tyler asked for the grid lines back and named the pattern himself: "either a background image in the frame that the drop zones align onto (would be a good poc for future games), or add the sharp outlines and backgrounds to the dropzones... You generate background and then map drop zones onto it" — and noted the edge roads/trains "dont actually need separate pieces. they can just align in the background". He picked the background image. Built as a small PLATFORM capability, not a Railroad Ink hack: **a frame may declare `background: { image, x, y, w, h }`** (the rect in board units relative to the frame's own origin), engine-validated in validateSetup alongside the other display declarations (frames only; image a non-empty string; rect finite, x/y ≥ 0, w/h > 0, and it must fit inside the frame's own rect — a spill is refused). render.js's frameEl stamps a `.board-frame-bg` layer inside the frame at that rect, style.css stretches the art to the rect exactly (background-size: 100% 100%, never tiled or cropped) and keeps it pointer-transparent like the frame itself. **Alignment, and why it holds at any zoom:** the board surface is one fixed-size element under a single translate+uniform-scale transform; board slots are stamped as percentages OF THE BOARD from their board-unit `at` rects, and the background is stamped as percentages OF THE FRAME from its board-unit rect — both are pure functions of the same unscaled board geometry, so the transform scales them together exactly (a gallery test pins the identity in the DOM's own numbers: the background's grid origin lands on cell A1's slot origin to <1e-6). **The Railroad Ink draft rewired onto it:** one generated background asset per board (a 700×700 SVG in the gallery, in the physical board's spirit and the tiles' art language: the pale board in the tiles' cream, dark grid lines, the 12 Exits drawn at their edge cells in their track drawings — broad amber band with dashed centre for a Highway, steel-blue line with sleeper ticks for a Railway, a small arrowhead at the border — alternating clockwise from Highway at the top-leftmost exactly as the brief lists, and the central 3×3 outlined in red as the photo has it). Each player frame declares it over exactly the grid rect (x 0.55, y 1.85, 7×7 — the same units the cell zones are placed in); the 49 bare cells per board map onto it invisibly and the printed board shows through them. REMOVED: the 12 exit stub pieces per board (riExits/riStubArt/riCoverExits and every use — an empty exit cell now holds nothing, a placed tile fills its cell alone over the printed track) and the central cells' declared colour tint (the centre is the background's red outline now). The specials row and the hand are NOT in the background — they are live zones; the art covers the grid only. All three stories and last pass's interactivity (tap → real toolbar rotate/flip, drags between hand/specials/grid, tray roll) work unchanged on the aligned zones. Still a gallery draft: no live Railroad Ink setup or tables. future-features.md gained item 7 ("Board backgrounds — generate a background, map drop zones onto it", POC built) and games/railroad-ink/design.md's board section now describes the printed background (exits at the border in their track drawings, centre in a red outline) instead of stub pieces and a shaded centre.
- **Tests:** test/gallery.test.js — the stub assertions replaced: 119 assertions in the suite (was 112). New pins: every RI frame renders a `.board-frame-bg` (12 across the three boards) carrying the one generated asset (its red #cf3527 centre outline rides in the SVG), all twelve frames share the identical asset, the layer's percentages are exactly the declared grid rect (0.55/8.1, 1.85/10.9, 7/8.1, 7/10.9), the alignment identity above, zero `-exit-` pieces anywhere on the tab, zero `pool-tinted` cells on the tab, zero `.board-frame-bg` in the Splendor/Components/Ninety-nine panels (declared-only scoping), fresh B1 empty, mid-game B1 holding only its tile; the interactivity assertions (toolbar ⟲⟳⇋, rotate/flip transforms, bare-cell drag highlight, drop into C3) all still pass on the aligned zones. test/tray.test.js gained the background validation pins (clean frame / opt-in absent / non-frame refused / non-object refused / empty image refused / zero-width rect refused / spilling rect refused). Full suite: all 46 suites PASS (45 test files by exit code + e2e).
- **Deploy:** manifest regenerated (49 assets, unchanged count; web/engine.js refreshed from shared/engine.js — it now carries the background validation), fresh esbuild bundle (/tmp/bgs-bundle-ri-bg-1797484711.mjs) verified to carry `board-frame-bg` / `only a frame can carry background` / `riBoardBgArt` before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `9d042349-3a1d-47a8-b4dd-accd8e27a987` (version `d9029530-fbbf-4b73-94fa-a34738b08c29`), live 17 Dec 2026 ~13:18 AWST. (The identical bundle was uploaded twice in quick succession while capturing the deployment id; the second upload is the live one, content byte-identical.)
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL post-deploy (md5 32fab1f6b9d708ad46393176185e7bc9 and 30fa65138a29e46a932f935e4cd01510, matching the pre-deploy baselines captured for this task); t-82b87b13 also byte-identical (323e5ef68744b47914ac04951b8b52a5); /gallery.html serves 200 and the served /gallery.js carries riBoardBgArt with no riExits, /render.js carries board-frame-bg, /engine.js carries the background validation, /style.css carries the .board-frame-bg rule. NOT pushed to GitHub — the next gitsync adds: shared/engine.js, web/render.js, web/style.css, web/gallery.js, web/engine.js (refreshed), worker/web-assets.js, test/gallery.test.js, test/tray.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest, per each repo's path convention), plus future-features.md and games/railroad-ink/design.md (outside the app tree).
- **Railroad Ink gallery draft — standard-edition specials + exits outside the perimeter (Tyler, 17 Dec 2026 ~13:28 AWST):** Tyler caught the draft's Special Routes coming from the WRONG EDITION: the brief and gallery carried a Challenge-edition set (Double Curve Highway/Railway, Dead-End Highway/Railway, two three-end T-Stations), and his screenshot showed the fictional Double Curve tile on Janelle's board ("did you imagine the double curve? ... see the photo, there is no double curve, its a T piece"). He confirmed: "match the deep blue standard edition please." The six were read off his photo of his physical board tile by tile (road = dashed centre line, rail = sleeper ticks, station = black square centre) and are now encoded identically in the brief, the design doc and the gallery fixture: **(1) T-Station (Railway arm)** — Highway N/E/W + Railway S through a station; **(2) T-Station (Highway arm)** — Highway N + Railway E/S/W through a station; **(3) Highway Crossroads** — Highway on all four arms, no station; **(4) Railway Crossroads** — Railway on all four arms, no station; **(5) Station Cross (mixed)** — Highway N/W + Railway E/S through a station; **(6) Station Cross** — Highway N/S + Railway E/W through a station. (One flag: the task list that kicked this build off named a seventh reading, a "mixed B" station cross — Railway N, Highway E, Railway S, Highway W — which is NOT on the board; tiles 3 and 4 of the photo's top row are the two plain crossroads. The photo governed, per the brief for this build.) REMOVED entirely: the double-curve and dead-end patterns and the old three-end t-station patterns (definitions, the riArt dead-end cap branch, RI_SPECIALS entries, every story use — the mid-game story's spent special at D2 is now the Station Cross turned a quarter so its railway runs north–south; the end-game story spends Station Cross / T-Station (Railway arm) / Railway Crossroads for Tyler, T-Station (Highway arm) for Janelle, Railway Crossroads for Alex), the brief's Dead-End sentence in Errors, and the wireframes.html schematic specials. Brief D7 now records the verification against Tyler's physical standard-edition board (17 Dec 2026) and that the old list is superseded. **Exits outside the perimeter (the second half of Tyler's original ask):** the generated board background is now an 800×800 asset whose inner 700×700 (offset 50) is the grid; the 12 exits are drawn in the 50-unit margin OUTSIDE the border line (riBgExit replaces riBgStub), track drawing + outward arrowhead, aligned with their rows/columns; the frame's background declaration grew to the grid rect plus the half-cell margin (x 0.05, y 1.35, 8×8) while the 49 bare zones still map onto the inner grid at the same origin and pitch — an edge-cell tile fills its cell exactly and can no longer touch any exit art. Still a gallery draft: no live Railroad Ink setup or tables.
- **Tests:** test/gallery.test.js — 126 assertions (was 119). New/changed pins: the fresh board's specials row holds exactly the six standard-edition keys; zero pieces anywhere on the tab carry a removed pattern; the mid-game D2 cell holds the one spent special; the background layer's percentages are the new grid-plus-margin rect (0.05/8.1, 1.35/10.9, 8/8.1, 8/10.9); the alignment identity now insets by the margin — the art's grid origin (50/800 in) lands on cell A1's slot to <1e-6 and the art's cell pitch (100/800) lands on the cell slots' size; the decoded asset is an 800×800 viewBox with exactly 12 exit arrowhead polygons and EVERY arrowhead point outside the 50..750 grid rect. The toolbar/drag interactivity assertions still pass unchanged. Full suite: all 46 suites PASS (45 test files by exit code + e2e).
- **Deploy:** manifest regenerated (49 assets, unchanged count), fresh esbuild bundle (/tmp/bgs-bundle-ri-std-1797485749.mjs) verified to carry `t-station-rail-arm` / `riBgExit` and zero `double-curve` before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `3a4fee6424634d5681c39d3b3351d8c6`, live 17 Dec 2026 ~13:36 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL post-deploy (md5 32fab1f6b9d708ad46393176185e7bc9 and 30fa65138a29e46a932f935e4cd01510, matching the pre-deploy baselines captured for this task); t-82b87b13 also byte-identical (323e5ef68744b47914ac04951b8b52a5); /gallery.html serves 200 and the served /gallery.js carries t-station-rail-arm / station-cross / riBgExit with zero double-curve, dead-end or riBgStub. NOT pushed to GitHub — the next gitsync adds: web/gallery.js, worker/web-assets.js, DEPLOY.md (bgs-web: web/gallery.js + worker/web-assets.js; bgs-server: DEPLOY.md), plus games/railroad-ink/brief.md, games/railroad-ink/design.md and games/railroad-ink/wireframes.html (outside the app tree).
- **Railroad Ink: approved tile art shipped + background alignment and red-outline fixes (Tyler approved the tile sheet 17 Dec 2026 ~13:49 AWST — "Now we're talking. looks good" — then corrected the Overpass before ship):**
- **Overpass correction (Tyler, before ship):** the train goes UNDER the road — the mockup's gapped railway (two segments stopping clear of the highway band) read as two dead ends and was wrong for the rules. `riDrawRailUnder` is gone; the new `riDrawOverpass` (web/gallery.js) draws the railway CONTINUOUS at full length first, then the highway band over it — the rail is occluded only by the band's own width and emerges the other side, no halo (tiles are transparent), no extra gap. Pinned in gallery.test.js on the end story's placed Overpass tile (P3 C4): one continuous `M 98 50 L 2 50` rail path, no gap segments, rail drawn before the road. The saved tile sheet (games/railroad-ink/tile-sheet-mockup.png) was regenerated from the corrected generator so the record matches what shipped.
- **Background alignment — cause and fix:** the printed grid could never coincide with the cell zones. The art was a child of the frame element, so its percentages resolved against the frame's PADDING box: the slot's 2px padding plus the frame's own 2px border inset it a fixed 4px a side and squeezed it to the padding box — anisotropically (frame 8.1×10.9 units), while zones are stamped as exact percentages of the board. At BOARD_UNIT 48 that put the art's grid origin ~3.5px off cell A1 and the far grid lines ~3.5px off the other way at scale 1, worse under zoom — Tyler's "grid doesn't align perfectly" and doubled lines. The old test composed the percentages through the frame slot's, which is true only if the frame fills its slot exactly, so it could not see the inset. Fix: render.js no longer puts the art inside frameEl; the new exported `frameBackgroundEl(comp, board)` stamps it as a SURFACE-level element in boardComponentEl (appended right after its frame's slot — above the frame outline, below every zone) using the SAME board-percentage math as the slots: left/top = the frame's `at` plus the declared rect, width/height straight from the declaration. The art's rendered rect now IS the declared rect, so every printed line lands on its zone edge at any zoom by construction. Engine validation unchanged (its comment now points at frameBackgroundEl; shared/engine.js, refreshed into web/engine.js by the manifest build).
- **Red centre outline:** painted LAST in the background SVG pass (after the grid lines, exits and border stroke — nothing in the same pass can knock a segment out), and in the DOM the art now sits directly under the bare transparent cell zones, so nothing in the resting render covers or clips it. A tile placed over it in play still covers it, as it should.
- **Tests:** gallery.test.js — 133 assertions (was 126). New/changed pins: the art is stamped in board percentages (frame origin + declared rect over the 17×26 board); every art element is a direct child of .board-surface and NO frame element contains art; EVERY vertical and horizontal grid line (all 8 per axis, art fractions (50+100k)/800) lands on the corresponding cell slot edge to <1e-6; the red outline (250..550 of 800) lands exactly on the central cells' outer edges (C3 top-left to E5 bottom-right); the red stroke is painted after the border stroke in the decoded SVG; the three Overpass pins above. Full suite: all 46 suites PASS (45 test files by exit code + e2e PASS on Node).
- **Deploy:** manifest regenerated (49 assets, unchanged count; web/engine.js refreshed from shared/engine.js), fresh esbuild bundle (/tmp/bgs-bundle-ri-align-1797487123.mjs) verified to carry `frameBackgroundEl` / `riDrawOverpass` / `#cf3527` and zero `riDrawRailUnder` before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `872cfca8416a45078cb7de8760a0c219`, live 17 Dec 2026 ~13:58 AWST.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL post-deploy (md5 32fab1f6b9d708ad46393176185e7bc9 and 30fa65138a29e46a932f935e4cd01510, matching the pre-deploy baselines captured for this task); t-82b87b13 also byte-identical (323e5ef68744b47914ac04951b8b52a5); /gallery.html serves 200; the served /render.js carries frameBackgroundEl and the served /gallery.js carries riDrawOverpass, with zero riDrawRailUnder served anywhere. Still a gallery draft: no live Railroad Ink setup or tables. NOT pushed to GitHub — the next gitsync adds: web/render.js, web/gallery.js, web/style.css, shared/engine.js, web/engine.js (refreshed copy), worker/web-assets.js, test/gallery.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: shared/engine.js, test/gallery.test.js, DEPLOY.md), plus games/railroad-ink/tile-sheet-mockup.png (regenerated, outside the app tree).
- **Redeployed 17 Dec 2026 ~14:08 AWST** (script-only update, same API route; deployment `8ea9e730cecf4bfea2a5433e7ba35c49`): **Railroad Ink launches as a live game for playtesting** (Tyler approved the gallery draft and authorised the launch: "Happy for you to launch as a new game for play testing. Ill playtest myself first"). What changed: (1) New bundled setup `setups/railroad-ink.json` (240 setup events), generated by the new `setups/build-railroad-ink.mjs` — the generator EXTRACTS the art section of web/gallery.js and evaluates it, so the setup's tile art, dice faces and board background are the approved gallery's by construction, never a copy that can drift. The setup is the approved geometry exactly: one 17 × 26 board, the dice tray (tray: true, rollBy: 'gm') and Round counter in the shared strip, four seat-titled frames in a 2×2 grid, each declaring the printed board background (grid lines, 12 exits OUTSIDE the perimeter, red central outline) with its 49 bare cell zones mapped onto it, a specials row holding the standard edition's six Special Routes (brief D7) as square rotate/flip tile pieces, and a hand zone. The four custom dice stand in the tray from setup on their first faces (three route dice with the six plain faces; the station die with Overpass / Straight Station / Curved Station each printed twice — duplication is the weighting); each round's hand tiles are GM bookkeeping spawns, per the brief. One generic scorecard (Networks / Longest Highway / Longest Railway / Central spaces / Errors entered negative / Total sum) is filled by the GM at game end. The bundled brief is games/railroad-ink/brief.md verbatim. (2) worker/worker.js registers 'railroad-ink' in the bundled SETUPS (the local server picks the file up from setups/ automatically). (3) Registry: game-registry.md gained the Railroad Ink entry at stage **playtesting**, and web/lab-data.js mirrors it; the gallery's Railroad Ink header comment and games/railroad-ink/design.md now record the approval and launch.
- **Tests:** new suite test/railroadink.test.js (37 assertions: setup validation, the gallery geometry + background/cell alignment identity per board, the six specials per player with no wrong-edition patterns, dice faces and weighting order, scorecard rows, and rollBy: 'gm' enforced — a seated player cannot roll the tray, the GM's roll turns all four dice). Full suite: all 47 suites PASS (46 test files by exit code, including the new one, + e2e PASS on Node).
- **Deploy:** manifest regenerated (49 assets, unchanged count; web/gallery.js and web/lab-data.js changed, web/engine.js refreshed), fresh esbuild bundle (/tmp/bgs-bundle-ri-launch-1797487725.mjs) verified to carry the railroad-ink setup before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `8ea9e730cecf4bfea2a5433e7ba35c49`, live 17 Dec 2026 ~14:08 AWST. (The first /api/setups read after upload still showed the old registry — deployment propagation; a re-read ~20 s later lists railroad-ink.)
- **Live verification:** GET /api/setups lists railroad-ink with its brief. Playtest table created: **t-7100183b** — GM mode on, GM username "Muse", seat P1 claimed for Tyler (P2–P4 open); state read back via bgs.py get_state/get_context: 212 components (205 zones incl. 196 bare cells, 4 frames all carrying their background art, board, Round counter at 1, scorecard), 28 pieces (the four dice standing in the tray with six faces each, 24 special tiles — six per player), brief present with D7, baseEventCount 241, no pending turn. Protected tables t-4554bcee AND t-ec4ac00e read back via bgs.py BYTE-IDENTICAL post-deploy (md5 32fab1f6b9d708ad46393176185e7bc9 and 30fa65138a29e46a932f935e4cd01510, matching this task's pre-deploy baselines); t-82b87b13 also byte-identical (323e5ef68744b47914ac04951b8b52a5). NOT pushed to GitHub — the next gitsync adds: setups/railroad-ink.json, setups/build-railroad-ink.mjs, worker/worker.js, web/gallery.js, web/lab-data.js, web/engine.js (refreshed copy), worker/web-assets.js, test/railroadink.test.js, test/gallery.test.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest), plus game-registry.md and games/railroad-ink/design.md outside the app tree.

- **Redeployed 17 Dec 2026** (script-only update, same API route): the bare-zone drop snap — a fix from Tyler's live Railroad Ink playtest on t-7100183b (issue #1 in games/railroad-ink/issue-log.md): dragging a tile onto a grid cell left it rendered straddling the cell boundaries, offset by the pointer's within-cell position. Cause: the live client's zoneDrop (web/app.js) converted every real drag-drop into an in-zone fractional position, which the renderer honours exactly — by design for ordinary zones, where a chosen spot is how dealt cards and nobles are spread — but a bare zone is a single cell of a printed grid, where a within-cell fraction is meaningless and the cell-sized tile rendered displaced by it. Tap-drops were already position-less and the gallery env never attached fractions; only the live client's drag path did. Fix: a drop onto a zone declaring `bare: true` now lands position-less, exactly like a tap-drop, so the piece flows into the zone's flow grid and a square tile fills the cell exactly. Declared, never inferred — bare zones only; every other zone keeps fractional free positioning (Splendor pools/cards, Yahtzee zones untouched). New test suite test/clientbarezone.test.js drives the real page against a scratch open Railroad Ink table: a drop onto cell C3 at an off-centre pointer spot under a simulated ~2.6x zoom rect records no fractions and renders inside the cell's flow grid, and a control drop onto the non-bare hand still records the pointer fractions; the suite fails on the pre-fix client in exactly the three bare-zone assertions. Full suite: all 48 suites PASS (47 test files by exit code, including the new one, + e2e PASS on Node).
- **Deploy:** manifest regenerated (49 assets, unchanged count; web/app.js changed, web/engine.js refreshed), fresh esbuild bundle (/tmp/bgs-bundle-baredrop.mjs) verified to carry the `comp.bare !== true` guard before upload; script-only via deploy-bgs.py, migration old_tag v1, deployment `e8535b59-2aa0-49c9-be25-71e2f0bbe951`, live 17 Dec 2026 ~14:27 AWST. (The identical bundle was uploaded twice in quick succession while capturing the deployment id; the second upload is live, content byte-identical.) Served /app.js verified to carry the fix.
- **Live verification:** protected tables t-4554bcee AND t-ec4ac00e read back BYTE-IDENTICAL post-deploy against this task's pre-deploy baselines (capture.py method: md5 32fab1f6b9d708ad46393176185e7bc9 and the same before/after response hash respectively); t-82b87b13 also byte-identical (323e5ef68744b47914ac04951b8b52a5). The live playtest table t-7100183b is also byte-identical (37d149d8cd056ef359e5becef3c282c1) — the fix is client-only and touched no table state; its public state holds no fractional placement (the straddling tile from Tyler's screenshot sits in his unsubmitted local draft). NOT pushed to GitHub — the next gitsync adds: web/app.js, web/engine.js (refreshed copy), worker/web-assets.js (bgs-web); test/clientbarezone.test.js, DEPLOY.md (bgs-server); plus games/railroad-ink/issue-log.md outside the app tree.

## GM manager (Workstream A, option B) — 17 Dec 2026

Deployment `b049e286979241f79635609015d34106` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 49 assets, unchanged count). What shipped: a D1 `gm_manager` table (schema in worker/schema.sql, applied to remote D1 before the deploy) with one row per GM table — needs-GM state recomputed by the table's Durable Object on every mutation (shared/gm-manager.js holds the rules: pending turn awaiting ruling, simultaneous-phase submissions awaiting ruling, or unstarted with ≥2 seats filled; need clears only when that work resolves, never by time passing) — plus three GM-token endpoints: POST /api/gm-manager/claim (long-poll up to ~25s, atomic conditional lease grant, priority: lapsed-GM work, then pending turns, then startable games, then longest-waiting / most-recent-activity), POST /api/gm-manager/heartbeat and POST /api/gm-manager/release ({tableId, leaseId}). Lease TTL 120s. The existing hook system and every live table's game state are untouched; no test tables were created. Tests: new test/gmmanager.test.js (55 assertions) plus the full suite — all 48 test files PASS and e2e PASS on Node. Live verification: GET / 200; claim without a token returns 401; manager rows began populating for woken GM tables (e.g. t-ef2c19bc needs_gm=1 reason pending_turn pending-24; t-7100183b needs_gm=1 reason phase). Protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9) and t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610 — both its state and ledger reads currently return 404, and that 404 pair is byte-identical before/after) verified byte-identical pre/post deploy via deploy-checks/capture.py; t-82b87b13 also identical.

## Railroad Ink scorecard hints go live — 17 Dec 2026

Deployment `e3712607a3f1486f8bff7a268763220c` (script-only via deploy-bgs.py; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry the new hint strings before upload. Process note: the identical bundle was uploaded twice seconds apart — the first run's output was truncated before the deployment id and the script was re-run to read it back; the second upload is the live deployment, no code difference.) What shipped: the scorecard hint lines Tyler approved from the gallery draft (deployment 6beb7108) are now in the live Railroad Ink setup — `hint` added to the SCORE_ROWS in setups/build-railroad-ink.mjs (Networks carries the full exits→points table; Longest Highway/Railway the non-branching-path rule; Central spaces the 3×3 rule; Errors' hint replaced 'Subtracted' with '−1 per unconnected route end'; Total none) and setups/railroad-ink.json regenerated. The regenerated JSON's only other difference is the brief's "Derived state:" line, pulled in from games/railroad-ink/brief.md where the handbook §14 workstream added it earlier today (the shipped setup predated it). Tests: all 48 test files PASS, e2e PASS. Live verification: GET /api/setups serves the regenerated setup (brief read back with the Derived-state line); protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9) and t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610) byte-identical pre/post via deploy-checks/capture.py; t-82b87b13 also identical. No tables created or modified. Existing tables keep the setup they were created with; the hints appear on newly created Railroad Ink tables.

## GM lease TTL 120s → 300s — 17 Dec 2026

Deployment `a96e5d672e85418f9091bd357248dd56` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry `LEASE_TTL_MS = 3e5` before upload). What shipped: `LEASE_TTL_MS` in shared/gm-manager.js raised 120_000 → 300_000 (Tyler's call), after the 16:58 incident on t-ef2c19bc where a resident B GM's lease lapsed mid-ruling — the GM heartbeats only between rulings, so a long ruling outran the 120s TTL, the manager granted a second lease, and the resident stood down on a 409, leaving the turn to a successor. The claim hook's separate 120s claim-file staleness window (CLAIM_MAX_AGE_SECS, spawn promptness) is unchanged. Companion prompt changes (no deploy needed — read at spawn): gm-prompt-b.md now has the GM heartbeat immediately before judging a picked-up turn and immediately after a successful plan write, posts the pickup ("thinking") annotation as the first write after the detection read, and posts a takeover note ("A new GM has taken over this table.") when a successor GM first serves a table a previous GM already served; gm-handbook.md §8 gained the matching warm-session note-timing alignment. Tests: gmmanager pin updated (TTL 300s); all 48 test files PASS, e2e PASS. Protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9) and t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610) byte-identical pre/post via deploy-checks/capture.py; t-82b87b13 also identical. Live GET / 200. No table's game state was touched by this work.

## GM manager: chat can summon a GM + standing unaddressed-chat duty — 17 Dec 2026

Deployment `63e91bb7-3c8f-483c-b914-545cef16b3b0` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry `chatFactsFromEntries` before upload). Tyler's call: table chat summons a GM too, through the SAME flow as any other claim, with the dedup intact; and ANY GM session, whatever its claim reason, checks for unaddressed chat on arrival and addresses it under handbook §12. What shipped: (1) A fourth need reason, `chat`, in shared/gm-manager.js — a seated player's chat (never the GM user, never a non-seated poster) on a STARTED, unfinished GM table that no GM has addressed yet. The seen marker is DERIVED FROM THE LEDGER by the new pure `chatFactsFromEntries`: a message is addressed once the GM afterwards posts a chat reply or an annotation (a ruling's final say is an annotation, so rulings count — Tyler's definition: replied to, actioned, or annotated). No stored marker, so it cannot drift; it advances only on a visible GM response, so a claim that ends with no GM action leaves the need standing for the same seq — a retry after the lease cycle, not a loop — and dedup is structural (one row per table, reason precedence pending_turn/phase > startable > chat on that row, no claim while a lease is live, so chat landing under a resident GM spawns nothing). Priority: chat is a new tier 3, ALWAYS last — the lapsed-lease boost never lifts it. `computeNeedsGm` also always returns `chatUnaddressedSeq`, so a turn-summoned GM's computed arrival state carries the waiting question even when the turn masks the need. (2) The table DO's writeManagerRow feeds the recompute the ledger-derived chat facts (seated usernames from state, finished = winner marker set) on every mutation — a chat post is itself a mutation, so the need lands the moment the question does. (3) Worker backfill guard: upsertManagerFromStamp never overwrites a row whose reason is 'chat' — the stamp carries no chat facts and the object's row is authoritative. No schema change (reason is free text); the claim response already carried `reason`, and the claimer needed NO change (verified: it is reason-agnostic and writes only {tableId, leaseId} to the claim file, so 'chat' flows through unchanged). Companion prompt change (no deploy — read at spawn): gm-prompt-b.md step 2 gained the UNADDRESSED CHAT arrival duty for every session (work through chat.recent before setting the seen-mark; pickup annotation still first when a turn also waits; only a visible response marks chat addressed) and a "Summoned by chat alone" line (the chat IS the work; address it, then hold and idle-exit normally). Tests: test/gmmanager.test.js +25 assertions (facts derivation incl. non-seated/GM/player-annotation exclusions, need gating on started/finished, precedence + the unaddressed seq riding in a turn-masked state, tier-3 pinning incl. lapsed chat leases, live-lease no-claim, one-claim arbitration, claim-response reason, and the no-loop clear-on-action sequence); all 48 test files PASS, e2e PASS. Live verification: protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9) and t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610) byte-identical pre/post via deploy-checks/capture.py; t-82b87b13 also identical; live GET / 200. Disposable-table proof on the live system (tic-tac-toe GM table t-d5d4a8c3, created and deleted for this test): after the GM start marker the gm_manager row read needs_gm=0; a seated player's chat post flipped it to needs_gm=1 reason 'chat' — and the live claimer had already claimed it (a lease_id was in the row within ~1s); a GM chat reply cleared it to needs_gm=0; the claimer lease was released via the manager endpoint, the table deleted (200), and its manager row confirmed gone. No live game's state or chat was touched.
- **Splendor bought cards in purchase order (Tyler, 17 Dec 2026):** the bought-card columns now stand in ARRIVAL order — oldest purchase at the top of the fan, the latest purchase at the fan's front (the bottom of the vertical cascade: drawn last, on top, fully visible, cost and all) — replacing the declared key sort (bonus colour, points, tier). The mechanism is a new declared form of the existing zone `sort` config: `sort: 'arrival'` in place of the key list. `sortedPieces` (web/render.js) honours it in the two fan branches only (vertical + horizontal; the stack and tight frame are untouched, and the nobles/reserved declarations are unchanged) using a new view lookup, `view.arrivalRank`: the live page (web/app.js) derives a piece's rank from the ledger it already holds — the global sequence of the last action (spawn or move) that placed the piece where it now sits, removals clearing the rank. One snapshot caveat, verified against t-ef2c19bc after the deploy: a table's zone declarations are part of its creation snapshot, so tables already running still carry the OLD key sort in their stored components and keep rendering in points order — the arrival order applies to Splendor tables created from the regenerated setup onward (the same snapshot rule as every setup change before this one; no live table's state was modified to change it). A piece with no rank (placed by a local draft/submitted fold ahead of the ledger) settles after every ranked piece, as the newest; a view with no ranks (the component gallery) keeps the given order, so the gallery fixtures — whose bought cards are written in purchase order — render exactly as a live table does. Setup: `setups/build-splendor.mjs` regenerated `setups/splendor.json`; the JSON diff is exactly the ten bought zones' `sort` fields (key list → "arrival") plus the one notes sentence describing the declaration — no placements or other fields moved. Gallery (same pass, per the gallery rule): web/gallery.js mirrors the declaration on its Splendor fixtures and the Late-game story note now describes purchase order; test/gallery.test.js pins flipped (late-game emerald lb1,lb6 and sapphire lb0,lb5 — purchase order, NOT points order) plus a new end-game pin (the eight emerald cards eb0..eb7 in purchase order, the eighth at the fan's front). Tests: test/render.test.js +6 assertions (arrival ordering by rank, unranked-last, no-rank fallback, input never mutated, and a DOM fan pin: state order ac0,ac1,ac2 with ranks 20/30/10 cascades ac2,ac0,ac1 — newest at the bottom, fully visible); test/e2e.js's setup-declaration pin updated to `sort === 'arrival'`; all 48 test files PASS, e2e PASS. Deploy: manifest regenerated (49 assets, unchanged count; web/render.js, web/app.js, web/gallery.js and worker/web-assets.js changed, web/engine.js refreshed identical), fresh esbuild bundle grep-verified to carry `sort: "arrival"` on the bought zones and the arrivalRank wiring before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `b8baa441fb324a79a31a5d8addae022a`, live 17 Dec 2026 ~17:56 AWST. Live verification: protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9) and t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610) byte-identical pre/post via deploy-checks/capture.py (t-82b87b13 also identical); served /render.js carries arrivalRank, /app.js carries arrivalRanks, /gallery.js carries the arrival declaration; GET / 200. Review: the gallery's Splendor tab (https://board-game-sandbox.tylerforden.workers.dev/gallery.html), Late game and End game stories. NOT pushed to GitHub — the next gitsync adds: web/render.js, web/app.js, web/gallery.js, setups/build-splendor.mjs, setups/splendor.json, test/render.test.js, test/gallery.test.js, test/e2e.js, worker/web-assets.js, DEPLOY.md.

## GM assignment visibility in the ledger — 17 Dec 2026

Deployment `c0387ab67644471c890232ba75b6f6c2` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; bundle grep-verified to carry `gm_assigned` and the note text before upload). Tyler's requirement: assignment itself must be visible on the table — until now the first ledger trace of a GM was its pickup note, so a claim whose session never materialised (the 17:23/17:28 claims on t-986f8049) left no trace. What shipped: the moment a claim GRANTS a lease, a system note lands on the table's ledger — an annotation action, text "A GM has been assigned to this table.", authored by the platform actor `system`, carrying the reserved payload signal `gm_assigned` (consts GM_ASSIGNED_ACTOR/SIGNAL/TEXT in shared/gm-manager.js). Posted from the platform side, never the session: worker.js's claim handler calls the new table-object route POST /gm-assigned exactly once after tryClaimOnce's conditional UPDATE lands (the grant's single atomic point, so exactly one note per grant — retry claims included, which is the visibility wanted), and the object appends it via the newly exported engine appendLedgerNote (the turn_submitted note's vehicle) and persists. The call is best-effort: a failed note never fails a granted claim. Derivations treat the note as invisible: chatFactsFromEntries skips any action whose payload.signal is `gm_assigned` in its GM-addressing branch (pinned even under the GM username), so a chat claim can never clear its own need; gm-prompt-b.md's TAKEOVER NOTE now states assignment notes are not prior GM service. Client: no change needed — a standalone annotation entry renders in the Log tab with the existing annotation styling (verified in web/render.js ledgerEntryEl). Tests: gmmanager.test.js +9 assertions (settled wording; signal skipped under both the system actor and the GM username; the chat need survives its own grant; on a real tic-tac-toe runtime — exactly one entry per appendLedgerNote call with the platform shape, the waiting chat still unaddressed over the real ledger, a second append adds exactly one more); all 48 test files PASS, e2e PASS. Live verification: protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9), t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610) and t-82b87b13 (323e5ef68744b47914ac04951b8b52a5) byte-identical pre/post via deploy-checks/capture.py. Disposable live proof (tic-tac-toe GM table t-30c70a92, created and deleted): seats claimed 18:02:55, and by 18:03:07 the ledger held exactly one assignment entry (entry seq 3, actor `system`, text as settled, signal `gm_assigned`); still exactly one 20s later; table deleted (200). Companion non-deploy changes from the same workstream (claimer/prompt/hook, no Worker code): the claimer now heartbeats each lease it hands off (keepalive, 45s cadence, 540s window) so a spawn queued behind another worker still validates; the claim file moved off the hook's state file to ~/hooks/state/bgs-gm-claim-pending.json (claimer DEFAULTS + config.json + hook script); gm-prompt-b.md and the claim hook prompt now carry Tyler's lifecycle numbers — total window cap 2 hours from lease confirmation, and the 10-minute idle exit measured from the most recent of player activity and the GM's own actions on the table.

## Supply membership: a supply holds only its own declared pieces — 17 Dec 2026

Deployment `7afcef0d1d124169a84e758d20d7777a` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 49 assets; fresh esbuild bundle grep-verified to carry `supplyAccepts` and the refusal wording before upload. The identical bundle was uploaded twice — the first run's output was truncated before the deployment id; the second upload is the live deployment, no code difference.) Tyler's live Splendor report: "I picked up a onyx from supply and put it in my emerald supply. An emerald supply should not accept onyx token" — and his priority call: "Don't even let it happen. Like the draft shouldn't even allow it." Reproduced first on every path: the fold accepted a foreign token into a supply both ways it can happen (piece_spawned pool-to-pool into a foreign pool; piece_removed with a foreign toSupply), and the client drafted both by drag and by tap (no committed ledger entry on either live Splendor table carried the move — Tyler hit it in a client-local draft). The rule is declared, never inferred: a plain supply declares ONE prototype (`piece`); a stack supply declares its whole stack (`pieces`). New engine exports in shared/engine.js — `supplyAccepts(supply, proto, originId)`, `prototypesMatch`, `prototypeIdentity`: an item may enter a supply only if its prototype IS one of the supply's own (by deep value over the declared fields; a stack's own dealt pieces may also return by origin). Play state is not identity — the comparison strips id/fromSupply/location and the current die face/orientation from both sides, so a die showing 5 is still the D6 its cup declares. Fold (backstop): applyEvent refuses a piece_spawned whose supply destination fails the check (before any stock moves) and a piece_removed whose foreign toSupply fails it, with `a <label> cannot go into supply "<id>" — it holds <label> pieces only`; the plain origin return is unchecked by construction, and the movement-vocabulary comments now state the rule where they previously documented the permissive behaviour. Client (the primary fix): the supply drop handler (web/app.js env.supplyDrop) carries a `canDrop` predicate judged by the same engine `supplyAccepts`; render.js now reports dragstart/dragend through new env callbacks (dragStarted/dragEnded, NOOP defaults so the gallery is untouched) and app.js tracks the in-flight drag — a refused drag gets no dragover preventDefault (no-drop cursor, the drop event never fires), no highlight class, a landed drop is ignored, and tap-drops refuse on both routes (the supply element's click and the routed tap through a piece inside the target, via completeTapDrop). Tests: new test/supplymembership.test.js (23 assertions — predicate incl. extra-field and die-face identity, foreign/legit pool-to-pool spawns, foreign/legit toSupply removals, plain origin return, deck stack self-return and gem-into-deck refusals both ways); new test/clientsupplydrop.test.js (11 assertions on the real page, GM Splendor table, Tyler drafting — foreign tap, foreign piece tap, routed tap, foreign drag with no highlight and unaccepted dragover, landed-drop refusal, and the matching-kind controls drafting exactly as before, incl. the loose-token-into-own-pool removal of the precedents 3/12/13 shape); test/e2e.js's foreign-supply block flipped from pinning absorption (200) to pinning refusal (400) plus a foreign pool-to-pool spawn refusal and the plain deck return. Full suite: all 50 test files PASS, e2e PASS. Live verification: protected tables t-4554bcee (md5 32fab1f6b9d708ad46393176185e7bc9) and t-ec4ac00e (md5 012da67b931f72f82aee1bf03bc19610) byte-identical pre/post via deploy-checks/capture.py; t-82b87b13 also identical (323e5ef68744b47914ac04951b8b52a5); GET / 200; served /app.js and /engine.js carry supplyAccepts. Disposable live proof (Splendor table t-121efa37, created and deleted): the foreign Onyx→Emerald-pool spawn returned 400 with the membership error; the matching Emerald take returned 200. No live game's state was touched. NOT pushed to GitHub — the next gitsync adds: shared/engine.js, web/engine.js (refreshed copy), web/app.js, web/render.js, worker/web-assets.js, test/supplymembership.test.js, test/clientsupplydrop.test.js, test/e2e.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: shared/engine.js, the tests, DEPLOY.md).

## INCIDENT + ROLLBACK: supply membership broke ledger reads on two live tables — 17 Dec 2026 ~21:30–21:38 AWST

Deployment `7afcef0d` (supply membership) broke GET /ledger on t-0a05c90e and t-986f8049 (HTTP 500, Cloudflare error 1101 — uncaught exception in the Durable Object) while state and gm-context reads kept working; Tyler reported his game broken. ROOT CAUSE: ledger reads serve entries through redactEntries → redactEntry → stateAtEntry, which RECONSTRUCTS non-checkpoint entries' before-states by replaying recorded actions through applyEvent (rebuildFromCheckpoint). The new membership refusal fired on those replays, and both tables' histories contain foreign-token absorptions that were legal when played under the permissive fold: t-0a05c90e seq 96 is Tyler's own reported move (Onyx spawned into p1-gems-emerald, GM-corrected at seq 97 by spawning back out of the Emerald pool — a correction that itself only folds if the absorption stands), and t-986f8049 seq 145/148/161 are Jacob's wrong-pool takes from the house-rules game. Proven locally: both tables' full action histories fold cleanly under the pre-fix engine and fail at exactly those actions under 7afcef0d's. Tables without such history (t-ef2c19bc, t-7100183b) read fine throughout.

ROLLBACK, two steps: (1) a deployments-API rollback (new deployment `6416e9dc` pointing 100% at version c0387ab6) restored the Worker's served code — /engine.js verified free of supplyAccepts — but the two tables' DOs kept executing the 7afcef0d code from memory (kept hot by resident GM long-polls) and kept 500ing; (2) a FRESH script upload of the pre-fix code — deployment `387c8ce9c1f14fa38ca91cdd3ae64e43`, bundle rebuilt in a scratch tree from the pre-fix assets as served by the rolled-back Worker (web/app.js, web/render.js, web/engine.js + shared/engine.js restored byte-for-byte from the live pre-fix serving; manifest regenerated, 49 assets; zero supplyAccepts in the bundle) via deploy-bgs.py, migration old_tag v1 — restarted the DOs on pre-fix code. VERIFIED RESTORED ~21:38: ledger + state + gm-context return 200 for t-0a05c90e, t-986f8049, t-ef2c19bc, t-7100183b; protected tables byte-identical pre/post via deploy-checks/capture.py (t-4554bcee md5 32fab1f6b9d708ad46393176185e7bc9; t-ec4ac00e 012da67b931f72f82aee1bf03bc19610; t-82b87b13 also identical). No table data was written or repaired by hand — the stored ledgers were always intact; only the serving code was wrong for them. LESSON for future rollbacks: a version-pointer rollback does not restart hot Durable Objects; roll back by re-uploading the old code as a new version.

CORRECTED FIX — PREPARED IN THE WORKING TREE, **NOT DEPLOYED** (awaits Tyler's go-ahead): membership refusal is now a LIVE-fold rule only. `applyEvent(state, event, opts)` takes `{ replay: true }` for folds of recorded history; the two refusal sites (piece_spawned into a supply, piece_removed with toSupply) skip the refusal under replay and reproduce the recorded absorption exactly. Replay call sites pass it: rebuildFromCheckpoint, stateAtEntry's fallback, replayEntry, and foldLog (via a new optional `opts` passthrough on appendAction — every live caller omits it and keeps the refusal; the client draft prevention from 7afcef0d is unchanged). New regression suite test/supplyreplay.test.js (19 assertions) builds the two live tables' exact recorded shapes on the real Splendor setup and pins: foldLog import, stateAtEntry at every index, redactEntries for player and GM, replayEntry, absorbed counts, AND the live refusal still firing with state untouched. Verified it FAILS against the uncorrected fold with the production error and passes against the correction. Full suite with the correction: all 51 test files PASS + e2e PASS. Files for the eventual deploy/gitsync: shared/engine.js, web/engine.js (refreshed copy), worker/web-assets.js, test/supplyreplay.test.js, DEPLOY.md (bgs-web: web/engine.js, worker/web-assets.js; bgs-server: shared/engine.js, test/supplyreplay.test.js, DEPLOY.md).

## Sleeping GM manager: read-only needs peek — 18 Dec 2026

Deployment `a90fbd1e87df413a919151b382bea931` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry `gm-manager/peek` before upload; the identical bundle was uploaded twice to read back the deployment id — the second upload is the live deployment, no code difference). Tyler's call (18 Dec 2026): no resident GM manager while no table needs one — an overnight benchmark showed the resident manager + watchdog burned 3 percentage points of the weekly limit in 8 idle hours with zero GM sessions. What shipped in this deploy (the server half):

- **`POST /api/gm-manager/peek`** — a READ-ONLY needs check inside the same GM-token-authenticated manager block as claim/heartbeat/release (401 without a token, verified live). It returns the currently claimable needs (tableId + reason, in claim priority order) computed by the SAME logic a claim uses: `tryClaimOnce` and peek now share `readNeedingRows` in worker.js, and the new pure `peekResponse`/`selectClaimCandidates` in shared/gm-manager.js (selectClaimCandidate is now defined over selectClaimCandidates). Peek grants NO lease, posts NO assignment note, and mutates nothing — verified live: two consecutive peeks returned identical needs and the waiting table's ledger was byte-identical afterwards.
- The bundle also carries the previously prepared corrected supply fix (`opts.replay` in shared/engine.js + refreshed web/engine.js, staged for the 9am deploy job) — one bundle, one upload; the full suite below covers it.
- **Tests:** gmmanager.test.js +9 assertions (peek lists every claimable need in claim order with reasons; a live-leased table and a no-need table never appear; peek entries carry no lease fields; rows byte-identical after peek; a claim after a peek picks the same first candidate; peek order == claim candidate order; empty when nothing claimable). Full suite: all 51 test files PASS, e2e PASS.
- **Live verification:** peek without a token → 401; with the GM token → 200 `{needs: []}` (correct at the time: no table was claimable — t-f9512a11, solo-seated, generates no need under the ≥2-seats startable rule; that is a separate table-specific issue Tyler has parked). Protected tables byte-identical pre/post via deploy-checks/capture.py (before-sleeping-manager.json == after-sleeping-manager.json; all three protected ids currently read as the deleted-table 404 pair, unchanged).
- Companion non-deploy changes (same workstream): the sleep rule in gm-manager-agent.md (a manager with no claim, no active child and no served need for 15 continuous minutes writes state "stopped" and ends its session), and the wake watcher hook that replaces the resident manager + hourly watchdog (see ~/memory/topics/board-game-sandbox.md).

## Corrected supply-membership fix deployed — 18 Dec 2026

Deployment `499cb32918a44abfbb1091402ca4534d` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 49 assets; esbuild bundle from worker/deploy-entry.js grep-verified to carry `supplyAccepts` + `opts.replay`). This is the corrected fix prepared after the 17 Dec incident (see above): history replay (`opts.replay`) reproduces recorded foreign-supply absorptions exactly, live moves into a foreign supply are still refused, client draft prevention unchanged. Tyler approved 21:53 on 17 Dec for the 1am deploy job (ran 09:00 AWST 18 Dec). Note the same fix had already ridden along in the sleeping-GM-manager deploy `a90fbd1e` earlier on 18 Dec; this deploy re-ships the identical working tree as its own deployment. Tests: all 51 test files PASS + e2e PASS, including test/supplyreplay.test.js. Live verification: t-986f8049 (a table whose history 500'd under the uncorrected fix) returns 200 for ledger, state and gm-context; GET / 200; served /engine.js carries supplyAccepts + replay. t-0a05c90e, t-ef2c19bc and t-7100183b return clean 404 "table not initialised" — those tables no longer exist (the live directory holds only t-986f8049 and t-f9512a11; a script-only deploy cannot delete tables, and the protected tables were already reading as the deleted-table 404 pair before this deploy), so no rollback was performed: re-uploading the pre-fix bundle cannot restore deleted tables. Protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (before-supply-fix-1am.json == after-supply-fix-1am.json, md5 012da67b931f72f82aee1bf03bc19610 — the 404 pair, unchanged).

## Declared table lifecycle: Start button + end state, server half — 18 Dec 2026

Deployment `91b377faa11643568dd966450556073d` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry `ready_to_start` / `pressStart` / `gm-manager/peek` before upload). Tyler approved building future-features items 8 + 9 as ONE pass on 18 Dec 2026, conditional on the sleeping-manager build being finished (it was — deployment a90fbd1e). What shipped — a declared lifecycle replacing inferred states: not started → ready-to-start → in play → finished.

- **Start press (item 9, Tyler's design exactly):** a Start button in the bottom sheet's Table tab, in the players section (his placement — `#start-block` after `#seats` in web/index.html; web/app.js swaps it for a "Start pressed — the GM will begin the game shortly." note once pressed). Any SEATED player presses it when they want to begin; the game starts with whoever is seated at that moment — no seat-fill wait, no unanimity. New engine operation `pressStart` (shared/engine.js, POST /api/tables/:id/start in both servers): appends a standalone closed ledger entry holding one `marker_set` of `ready_to_start = true` (the postChat entry mechanics, so it folds/replays like any marker), refuses non-seated pressers, started games and finished games, and answers a repeat press as a no-op `alreadyReady`. Idempotent per key.
- **Startable keys off the press:** `computeNeedsGm`'s startable branch is now `!started && readyToStart` — `MIN_SEATS_TO_START` is GONE (export removed); solo tables are startable. The DO's writeManagerRow passes the marker through; peek's contract is unchanged and now lists solo ready tables.
- **End state, server half (item 8):** `started` means EVER started everywhere. `summarize` now carries the declared lifecycle (`started` derived from the ledger via the engine's new `gameEverStarted`, `finished` = winner marker set, `readyToStart` = the press marker), `stampFromSummary` carries all three into the stamp, and `table_stamps` gained `started` / `finished` / `ready_to_start` columns (schema.sql updated; the three ALTERs were applied to the remote D1 BEFORE the deploy, per the awaiting-column precedent). `upsertManagerFromStamp` reads the lifecycle FROM THE STAMP and passes all three facts to computeNeedsGm — the current_turn/awaiting approximation that resurrected finished games is deleted. And `computeNeedsGm` returns no need for a finished table in EVERY branch (previously only chat was gated): finished excludes pending_turn, phase, startable and chat alike. GM pickup states after this build: (1) ready-to-start, (2) in play with a turn waiting, (3) in play with a lapsed GM's work outstanding, (4) in play with an unanswered player chat; never still-gathering, never finished. The directory rows (stamp and summary shapes) carry the three lifecycle fields too. The handbook instruction half (winner marker as a required part of the game-ending ruling) landed earlier on 18 Dec and is unchanged.
- **Sleeping manager untouched:** peek contract, the wake hook and the manager prompt's sleep rule are exactly as a90fbd1e left them. The serving manager (76747950) was not closed or disturbed; it exited on its OWN sleep rule at 01:06Z (15 quiet minutes after its 00:41 claim, before this deploy uploaded at 01:11Z) — heartbeat state "stopped", which is the designed state the wake hook watches for. (That also incidentally OBSERVES the sleep half the sleeping-manager entry left unproven.)
- **Tests:** gmmanager.test.js rewritten/extended (startable = the press at any seat count incl. solo; full-but-unpressed = still gathering; finished excludes every branch; summary path: ever-started survives current_turn clearing — the backfill regression shape — and the winner-marker fallback; a full pressStart lifecycle on a real tic-tac-toe runtime: solo press → startable need + stamp facts, repeat press no-op, GM start clears the need, winner + cleared turn marker still reads started/finished end to end; peek lists a solo startable row) and e2e gained a Start-press section (served button wiring; solo press over HTTP; state + directory lifecycle facts; press refusals after start and after finish). Full suite: all 51 test files PASS (exit-code verified) and e2e PASS on the Node server AND under wrangler dev. (The wrangler run first needed the documented schema migration applied to the stale LOCAL D1 — the three ALTERs plus schema.sql's CREATE IF NOT EXISTS for the gm_manager table the local state predated; both were local-environment gaps, not code failures.)
- **Live verification:** protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (t-82b87b13 also identical; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610); live game t-986f8049 reads 200 on state, ledger and gm-context; served / carries the Start button and /app.js the wiring. Disposable live proof (Splendor GM table t-c6ccf582, created and deleted): ONE seat claimed, Start pressed via POST /start (200, its own ledger entry), and peek then listed it as `{reason: 'startable', playerCount: 1}` — the solo wake signal that could not exist under the seat-count rule; table deleted (200) and peek returned to no needs. Tyler's parked table t-f9512a11 was NOT touched (read-only check only: markers {}, no press) — under the new rule it generates a need the moment Tyler presses Start on it himself.
- NOT pushed to GitHub — the next gitsync adds: shared/engine.js, shared/gm-manager.js, worker/worker.js, worker/table-object.js, worker/schema.sql, local/server.js, web/index.html, web/app.js, web/engine.js (refreshed copy), worker/web-assets.js, test/gmmanager.test.js, test/e2e.js, DEPLOY.md (bgs-web: the web/ files + worker/web-assets.js; bgs-server: the rest).

## Scorecard fold — GALLERY DRAFT, 18 Dec 2026

Deployment `6ca89b9079d64bdd9fe27c04d0e36802` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry `scorecardFoldToggled` / `pg-sc-ri-folded` before upload). Tyler's report from a phone screenshot of a Railroad Ink table: the scorecard eats the screen — four player columns, most empty in a 1-player game, and the hint text wrapping into a wall. His pick from the offered shapes: ONE "Scores" header that folds the whole card away (not per-player, not per-row accordions). This deploy is the GALLERY DRAFT ONLY, per the gallery-first rule — the live starting default is unchanged until Tyler approves the draft.

- **The component (`web/render.js` `scorecardEl`, the one builder both pages use):** the card's plain title div is now a header BAR — a button wearing the accordion pattern's classes (`accordion-toggle` + `scorecard-head`, chevron `▸` rotating open, `aria-expanded`), labelled with the card's declared label ("Scores"). Tapping it folds the whole body (every row, hint and player column) away under the bar; tapping again reopens it. The fold is painted by the builder in place (`table.hidden`, the `open` class) and reported through two new env entries — `scorecardOpen(comp)` decides the STARTING state (DEFAULT_ENV: open) and `scorecardFoldToggled(comp, open)` reports a tap — so the builder owns no default of its own and each page decides. CSS in web/style.css: the head styled as the component title it replaces (full-width bar, chevron muted), `.scorecard[hidden]` pinned to display:none, board-slot size mirrored from `.component-title`.
- **Live tables (NOT gallery-only — single bundle, so the component ships):** web/app.js wires the env — a card starts EXPANDED everywhere, exactly as cards have always rendered, and the viewer's tap is kept in an in-memory per-card map for the session so the poll re-render never reopens a card they shut. The folded-on-narrow starting default is NOT in the live path.
- **The draft (web/gallery.js):** the gallery passes `scorecardOpen: () => scorecardDraftOpen()` — folded at ≤640px (the stylesheet's phone breakpoint), expanded above it — to the Components-tab Scorecard fixture, the Stories — Scorecard stories + playground, and every Railroad Ink tab scene, so opening the gallery on a phone vs a desktop shows the proposed default in both widths. The Stories — Scorecard group also gains two pinned stories on the Railroad Ink card's exact shape (RI_SCORE_ROWS with their five hints, RI_SEATS' four columns, end-game values): "Railroad Ink card, folded" (starts shut under its header) and "Railroad Ink card, expanded" (the same card open), so both states judge side by side at any width. Review: /gallery.html → Components tab → "Stories — Scorecard" group (and the Scorecard section / Railroad Ink tab for the width default).
- **Tests:** render.test.js +4 assertions (default starts expanded under the Scores header; env starting shut folds the body away; a tap opens in place and reports (scorecard, open); a second tap folds and reports shut); gallery.test.js +6 (the two RI fold stories exist; folded body hidden + header not open; expanded shown + open; five hints; four player columns Tyler|Janelle|Sam|Alex). Full suite: all 51 test files PASS, e2e PASS on Node.
- **Live verification:** GET / and /gallery.html 200; served /render.js carries scorecardFoldToggled, /gallery.js the folded story, /style.css the scorecard-head rules, /app.js the fold wiring. Protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (t-82b87b13 also identical; all three read as the 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged). No table's state was touched.
- NOT pushed to GitHub — the next gitsync adds: web/render.js, web/app.js, web/gallery.js, web/style.css, worker/web-assets.js, test/render.test.js, test/gallery.test.js, DEPLOY.md.

## Scorecard fold — LIVE, 18 Dec 2026

Deployment `d00b2d7bb01d44399dbd913447c52f7b` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated, 49 assets; fresh esbuild bundle grep-verified to carry `scorecardDefaultOpen` / `tapped !== undefined` before upload). Tyler approved the gallery draft above ("Perfect. Send it", 18 Dec 2026) — this ships it exactly as drafted, the ONLY change being the live starting default.

- **The flip (web/app.js only):** the live `scorecardOpen` env now mirrors the gallery draft's rule — a card the viewer has tapped keeps their remembered choice for the session (the per-card map, unchanged); an untouched card starts folded on narrow screens (≤640px, the stylesheet's phone breakpoint) and expanded on wider ones (`scorecardDefaultOpen`, the same expression the gallery's `scorecardDraftOpen` uses). Header, chevron, fold behaviour and the gallery stories are exactly as the draft shipped them — render.js and gallery.js untouched.
- **Tests:** full suite — all test files PASS (an early sweep hit a transient module-loader error in three client suites under back-to-back load; all three pass individually and a clean re-sweep showed 0 real failures) + e2e PASS on Node.
- **Live verification:** served /app.js byte-identical to disk and carrying the new default; live tables t-986f8049 (Splendor) and t-f9512a11 (Railroad Ink) read 200 on state, ledger and gm-context. Protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (t-82b87b13 also identical; all three still read as the 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged). No table's state was touched.
- NOT pushed to GitHub — the next gitsync adds: web/app.js, worker/web-assets.js, DEPLOY.md.

## Tap-tap move for toolbar pieces — 18 Dec 2026

Deployment `3c3874d983474673a90ccad161b3b4c6` (script-only via
deploy-bgs.py; manifest regenerated by `worker/build-web-assets.mjs` —
49 assets). Tyler's live Railroad Ink report: tap-tap move did nothing
(tap a route tile, tap its destination cell — the tile stayed put);
drag-and-drop worked.

- **Root cause:** every Railroad Ink route tile declares rotate/flip,
  so its tap SELECTS it (opening the piece toolbar,
  `wireActionableTap` in web/render.js) instead of picking it up — and
  no tap path ever moved a selected piece. The destination side was
  never broken: bare cell zones carry the same tap-drop click handler
  as every drop target, and a tap-drop lands position-less.
- **Fix (generic, client input handling only — no engine change, no
  per-game logic):** in `web/app.js`'s `addDropTarget`, a click with
  nothing in hand now falls back to the SELECTED piece: a tap landing
  on a drop target's own surface moves the selected piece there,
  position-less, exactly like a tap-drop. Selection stays a deliberate
  in-place state — the piece is never silently "in hand", so working
  one tile's toolbar and then tapping another piece can never move
  the first tile by accident (a tap landing on a piece keeps its own
  meanings: select it, or drop a genuinely in-hand piece into its
  target). The drop handlers declare where they land a piece in a
  `target` property ({ component, cell? } on env.zoneDrop / gridDrop
  / supplyDrop, alongside supplyDrop's existing `canDrop`), and the
  fallback leaves a selected piece already standing in its target
  alone — no re-drop into its own zone/cell. A refused target
  (canDrop) refuses the selected piece the same way. The gallery's
  Railroad Ink scene env mirrors the rule (its wireDrop click falls
  back to the scene's selected tile, same already-here check), so the
  gallery behaves as the live table does.
- **Tests:** new `test/clienttapmove.test.js` (11 assertions on the
  real railroad-ink setup through the real client: select + toolbar on
  tap, no pick-up, own-zone surface tap records nothing, deselect on
  second tap, tap-tap into a bare cell position-less, destination tap
  landing on a piece selects it instead of dropping); clienttray
  gained a tap-tap section (selected tile → tray surface tap moves
  it). Full suite: all 52 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables t-4554bcee and t-ec4ac00e
  byte-identical pre/post via deploy-checks/capture.py (t-82b87b13
  also identical; the 404 pair, md5 012da67b931f72f82aee1bf03bc19610);
  served /app.js carries the fallback (`onDrop.target` ×4 + the
  comment marker); live tables t-986f8049 and t-f9512a11 read back
  normally and were not touched (reproduction ran entirely on the
  local harness server, so no disposable live table was needed).
- NOT pushed to GitHub — the next gitsync adds: web/app.js,
  web/gallery.js, worker/web-assets.js, test/clienttapmove.test.js,
  test/clienttray.test.js, DEPLOY.md.

## GM batching rule — prompt + Railroad Ink brief — 18 Dec 2026

Deployment `e4c5797101f844229bbe7a940baf5cae` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 49 assets; fresh esbuild bundle grep-verified to carry the new brief text "never separate calls per tile" before upload). Tyler approved after a timed diagnosis of the 4-player Railroad Ink start on t-c0b5554d: pickup took 1.5s, but the GM then issued the 16-tile deal as individual `act` calls, ~4s each, ~76s of dealing (plus ~2m15s of spin-up reading the brief and the heavy table state). The fix is instruction-level, two homes:

- **gm-prompt-b.md** (read at spawn, no deploy needed): step 4 gained a standing rule — BATCH MECHANICAL ACTIONS. Several mechanical actions with no decision between them (dealing/spawning a set of pieces, handing tiles/cards/tokens to several players, routine multi-part bookkeeping) go out as ONE plan via `rule`, never one `act` call per action; individual `act` calls are for genuinely single actions.
- **Railroad Ink brief** (games/railroad-ink/brief.md, bundled into the setup): Round structure steps 1–2 now state the round open is ONE plan — the roll, spawning all 4 rolled tiles into every seated player's hand, the awaiting marker and the "Round N" annotation in a single `rule` plan — at game start and every round. `setups/railroad-ink.json` regenerated via build-railroad-ink.mjs; existing tables keep their current brief, new tables carry the update.

Tests: all 52 test files PASS + e2e PASS on Node. Live verification: GET / 200; protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (before-gmbatch.json == after-gmbatch.json, md5 012da67b931f72f82aee1bf03bc19610 — the deleted-table 404 pair, unchanged, same as every recent deploy); live tables t-c0b5554d, t-f150bb93 and t-986f8049 read back fine (gm-context OK) and were not touched — t-c0b5554d is mid-game and progressing under the currently serving GM children, which keep the prompt they spawned with; the batching rule reaches GMs as new children spawn. (The identical bundle was uploaded twice in this pass; the second upload is the live deployment id above — no code difference.)

NOT pushed to GitHub — the next gitsync adds: gm-prompt-b.md, games/railroad-ink/brief.md, app/setups/railroad-ink.json, app/worker/web-assets.js, app/DEPLOY.md.

## Batching correction — generic duty only, out of the brief — 18 Dec 2026

Deployment `9656138b-a3f8-4f59-84de-b1bdea19e3a9` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 49 assets; bundle grep-verified before upload: "never separate calls per tile" absent, corrected brief text present). Tyler's correction to the batching fix above (e4c57971): no game-specific batching details in a game's brief — batching is a generic GM duty, inferred from whatever plan the GM is executing, best effort on every game.

- **Railroad Ink brief** (games/railroad-ink/brief.md): Round structure step 2 no longer prescribes call grouping — it describes only WHAT the round open consists of (the 4 rolled tiles spawned into every seated player's hand; the awaiting marker names every seated player). `setups/railroad-ink.json` regenerated via build-railroad-ink.mjs; new tables carry the corrected brief, existing tables keep theirs.
- **gm-prompt-b.md**: the step-4 batching rule stays but is reworded as a general best-effort duty — on any game, the GM looks for the purely mechanical actions in whatever plan it is executing and sends them together in the one `rule` plan; the worked examples (dealing sets, handing tiles/cards/tokens, the dated 76-second incident, single-action examples) are gone.
- **Other briefs checked**: games/ holds only railroad-ink and robot-factory; robot-factory's brief has no batching or call-grouping instructions (grep hits were ordinary per-player wording). The handbook's "batch" mentions describe the player's submit-turn mechanism, not GM calls — untouched.

Tests: all 52 test files PASS + e2e PASS on Node. Live verification: protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (before-briefbatchfix.json == after-briefbatchfix.json, md5 012da67b931f72f82aee1bf03bc19610 — the deleted-table 404 pair, unchanged); live tables t-c0b5554d, t-f150bb93 and t-986f8049 read back fine (gm-context 200) and were not touched. (The identical bundle was uploaded twice in this pass; the second upload is the live deployment id above — no code difference.)

NOT pushed to GitHub — the next gitsync adds: gm-prompt-b.md, games/railroad-ink/brief.md, app/setups/railroad-ink.json, app/worker/web-assets.js, app/DEPLOY.md.

## Railroad Ink brief — floating placements anchored rule — 18 Dec 2026

Tyler pinned the exact defect: a player places all 4 tiles in one submission, all 4 connected to each other, but none connected to anything from previous rounds or to an Exit. Placement legality rule 1 ("Genuine connection") allowed connections to "tiles placed earlier in this same submission" without requiring the group to anchor to the pre-existing board, so a self-contained floating cluster could be read as legal tile-by-tile. Brief-only fix (games/railroad-ink/brief.md, Placement legality):

- A definition now names the concept: a tile, or a group of tiles placed together, is **floating** when no route end of the tile or group connects to an Exit and none connects to a tile placed in a previous round; a floating placement is illegal.
- Rule 1 states the **anchor requirement**: tiles in the same submission may connect to each other, but the group they form must be anchored — at least one tile in the group connects to an Exit of the same type, or to a tile placed in a previous round; a group connected only to itself is floating and every placement in it is illegal.
- Rule 3 is disambiguated: its "simply unconnected" covers single ends of an **anchored** tile only and never makes a floating tile or group legal.

Nothing else in the brief changed. `setups/railroad-ink.json` regenerated via build-railroad-ink.mjs; new tables carry the corrected brief, existing tables keep theirs.

Tests: all 52 test files PASS + e2e PASS on Node. Deploy: manifest regenerated by worker/build-web-assets.mjs (49 assets), fresh esbuild bundle of worker/deploy-entry.js grep-verified to carry the anchor sentence before upload, script-only via deploy-bgs.py, migration old_tag v1, deployment `5394113e04c9495288cf6da4792711e2`. Live verification: protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (before-floatingfix.json == after-floatingfix.json, md5 012da67b931f72f82aee1bf03bc19610 — the deleted-table 404 pair, unchanged); live tables t-c0b5554d, t-f150bb93 and t-986f8049 read back fine (gm-context 200) and were not touched.

NOT pushed to GitHub — the next gitsync adds: games/railroad-ink/brief.md, app/setups/railroad-ink.json, app/worker/web-assets.js, app/DEPLOY.md.

## Railroad Ink brief — per-group anchor + rulebook drawing test — 18 Dec 2026

Deployment `2524974ac6704eb88e733eb3fa318480` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 49 assets; fresh esbuild bundle grep-verified to carry the new sentences before upload). Two tightenings to Placement legality in games/railroad-ink/brief.md, both Tyler's:

- **Per-group anchor (his follow-up to 5394113e):** the rule holds at both levels — each tile itself connected, and each group anchored — "even if the group is split up". The floating definition now says to judge each group on its own (one submission's tiles can form two or more unconnected groups; an anchored group never makes a floating group legal), and rule 1's anchor passage applies the anchor rule to each group separately: each group must be anchored on its own, and every placement in an unanchored group is illegal even when another group in the same submission is anchored.
- **Rulebook p.5 "Drawing Routes" folded in (Tyler supplied the page):** rule 1 now carries the rulebook's per-route test in its own terms — a tile placed earlier in this same submission counts as **preexisting** for a later tile only when it traces back (directly, or through earlier tiles of this submission) to an Exit of the same type or a previous-round tile; a tile that traces back to nothing preexisting anchors nothing. And the consequence is stated where the all-4 rule sits: a route that cannot connect as rule 1 requires cannot be placed at all (the D2 skip exception hangs off that). Rulebook rules 2 (all 4, each face once) and 3 (no direct Railway–Highway connection without a Station) were already covered and are unchanged; the per-tile half of rule 1 is unchanged.

`setups/railroad-ink.json` regenerated via build-railroad-ink.mjs; new tables carry the corrected brief, existing tables keep theirs.

Tests: all 52 test files PASS + e2e PASS on Node (suite run twice — before and after the rulebook fold-in). Live verification: protected tables t-4554bcee and t-ec4ac00e byte-identical pre/post via deploy-checks/capture.py (before-pergroupfix.json == after-pergroupfix.json, md5 012da67b931f72f82aee1bf03bc19610 — the deleted-table 404 pair, unchanged); live tables t-c0b5554d, t-f150bb93 and t-986f8049 read back fine (gm-context OK) and were not touched.

NOT pushed to GitHub — the next gitsync adds: games/railroad-ink/brief.md, app/setups/railroad-ink.json, app/worker/web-assets.js, app/DEPLOY.md.

## Setup editor, chunk 1 — editor shell + safe drafts + presentation editing — 18 Dec 2026

Deployment `8cc50026-7bfa-450d-85e3-618f23ea3eb4` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; the `setup_drafts` CREATE TABLE was applied to the remote D1 BEFORE the deploy and verified via sqlite_master). Tyler approved the chunked build of future-features item 3c; this is chunk 1 of (1) shell + drafts + component presentation, (2) views/panes editing, (3) play mode, (4) publish.

- **The lock is structural (Tyler's hard limit):** new shared module `shared/setup-diff.js` (copied to web/setup-diff.js by the asset build, same rule as engine.js) diffs a draft against its bundled base and allows ONLY: `events[i].payload.component.at.{x,y,w,h}` (number → number, base must already carry it), board `width`/`height` (same rule), `displayName` (set/change/clear, strings only), and `color` (string → string, only where the base declares one). Everything else — ids, kinds, counts, nested piece prototypes, seats, brief, views/split, added/removed keys or events — is a violation named by path. The editor page imports the same module for live feedback; both servers enforce it on save, on top of validateSetup.
- **Drafts (inert):** D1 table `setup_drafts` (setup_id, username, draft, updated_at; PK setup+username — schema.sql updated), endpoints GET /api/setups/:id (full bundled setup, the editor's base) and GET/PUT/DELETE /api/setup-drafts/:id keyed by the client's player name (the push-subscription username pattern), mirrored in local/server.js over an in-memory map. Nothing but the editor reads drafts: table creation is untouched, proven by test (a table created after a geometry-moving draft saves carries the BASE geometry).
- **The page (web/editor.html + web/editor.js, in the shared hamburger menu on all pages + the SW shell):** lists the registered setups, opens one into a client-side draft (auto-loading the user's saved draft when one exists), and renders the setup's initial position with the REAL renderer (boardComponentEl over a createRuntime fold of the draft — no mock renderer). Tap a component on the board or in the component list to select it; the side panel shows editable presentation fields as inputs (live preview re-render) and every other declared field read-only. Save / revert-to-base / delete-draft actions; the status line runs the same validateSetup + diff gates locally so it says what the server will say.
- **Geometry coverage:** every component kind whose setup structure exposes geometry is editable — board (width/height), frame, supply, zone and placed counter (`at`). Kinds with NO geometry to expose: scorecard (its rows are data, rendered in the preview's unplaced stack), grid (cols/rows are structure, not position — locked), and unplaced counters/readouts (no `at` declared). Frame `background` art geometry stays locked (part of the art declaration, not the frame's own rect).
- **Tests:** new test/setupeditor.test.js (43 assertions: diff allowlist incl. the nested-prototype path `events[11].payload.component.pieces[0].points`; HTTP round-trip + per-username isolation + inertness; the real page under jsdom — lists setups, opens Splendor AND Railroad Ink through the real renderer, selects gem-emerald, exactly 7 inputs for its editable fields, page Save lands on the server). Full suite: all 55 test files PASS + e2e PASS.
- **Live verification:** /editor.html, /editor.js, /setup-diff.js serve 200; GET /api/setups/splendor 200; a live draft round-trip (PUT displayName edit → 200, GET back with the edit, PUT count change → 400 naming `events[5].payload.component.count`, DELETE → GET 404; proof draft cleaned up). Protected tables byte-identical pre/post via deploy-checks/capture.py (before-setupeditor.json == after-setupeditor.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged). No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: shared/setup-diff.js, worker/worker.js, worker/schema.sql, worker/build-web-assets.mjs, worker/web-assets.js, local/server.js, web/editor.html, web/editor.js, web/setup-diff.js, web/style.css, web/sw.js, the menu item in web/{index,create,gallery,games,lab,join,name,token}.html, test/setupeditor.test.js, DEPLOY.md.

## Setup editor, chunk 3 (final) — play mode + publish — 18 Dec 2026

Deployment `71aa989c4b2e4c43a053e57c1e251413` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; the `setup_overrides` CREATE TABLE was applied to the remote D1 BEFORE the deploy and verified via sqlite_master). Tyler approved the chunked build of future-features item 3c; this final chunk combines the planned (3) play mode and (4) publish. The editor is complete.

- **Resolved base:** one helper on each server (Worker `resolveBaseSetup`, local mirror) — a setup's base is its published override (new D1 table `setup_overrides`: setup_id PK, setup JSON, updated_at, by_user; schema.sql updated) when a row exists, else the bundled setup. GET /api/setups/:id serves the resolved base plus `published: {byUser, updatedAt} | null`; draft saves diff against it; POST /api/tables by setupId resolves through it. A missing/corrupt override row falls back to bundled rather than wedging creation. Existing tables never resolve anything — creation snapshot, unchanged.
- **Play mode:** POST /api/setup-drafts/:id/play creates a DISPOSABLE table from the caller's SAVED draft. The full gate re-runs first (validateViewsSplit → validateSetup → the presentation-only diff against the CURRENT resolved base — a base that moved under a saved draft refuses, naming the locked path). The table's setup is the draft retitled "Preview — <Setup name>", its config carries `preview: true` (engine normaliseConfig/summarize, present only when true — ordinary tables' shapes unchanged), GM off, and the editor is auto-seated at the first seat (a seat_claimed through the ordinary events path) so split view and Mine work on arrival. The response carries the tableId; the editor opens the player's own link in a new tab. Preview tables are ordinary tables otherwise — they snapshot the draft at creation and delete from the Games list as usual; no auto-delete machinery.
- **Publish:** POST /api/setup-overrides/:id promotes the caller's saved draft to the live setup (same full gate against the current resolved base at publish time); DELETE removes the row ("revert to bundled"). Drafts are untouched by publish/revert. The editor shows a published banner (by whom, when) whenever the base is an override, offers Unpublish, and Publish is a deliberate two-click arm/confirm. After publishing, the editor reopens the setup so the base it edits against is the published version.
- **Tests:** new test/setupeditor3.test.js (54 assertions: play mode end to end incl. directory title and deletion; play/publish refusal when the bundled base moves under a saved draft — the local server reads setup files per request, so the test rewrites tic-tac-toe.json and restores it byte-for-byte; the publish cycle — pre-publish table byte-identical after publish, editor base = override, drafts surviving publish and revert; no-draft 404s; the dangling-pane gate; the real editor page under jsdom — Play opens the player link, Publish arms/confirms, banner names the publisher, Unpublish clears it) plus a play/publish section in e2e.js. Full suite: all 57 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-setupeditor3.json == after-setupeditor3.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged). A scripted live proof (throwaway usernames, all cleaned up): draft → play (preview table marked/titled/seated, deleted); a corrupt draft seeded directly into D1 (a pane binding an undeclared view) refused by BOTH play and publish naming the dangling view, wrote no override, seed row deleted; publish → new table snapshots the override → revert → base bundled again and a fresh table confirms it, drafts deleted. Live table t-f150bb93 serves 200 throughout. No live setup carries an override at the end of the proof; no GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: shared/engine.js, worker/worker.js, worker/table-object.js, worker/schema.sql, worker/web-assets.js, local/server.js, web/editor.html, web/editor.js, web/engine.js (refreshed copy), test/setupeditor3.test.js, test/e2e.js, DEPLOY.md.

## Setup editor — desktop layout rework — 18 Dec 2026

Deployment `71c7ea593f954d318c966724b27f74ec` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry the new layout classes before upload). LAYOUT ONLY — no endpoint, validation or behaviour change; every element keeps its id and handler. Tyler's approved mockup (future-features item 3c), from his screenshot of the chunk-3 page rendering squeezed (the shared `main` flex sat the Setups and work blocks side by side).

- **Structure (web/editor.html):** the setup picker is a chip bar across the full width at the top (label + chips on one wrapping row, the presentation-only explainer under it). The work block opens with a slim header line — setup name, draft status, and the draft actions (Save / Play / Publish / Revert / Delete draft) right-aligned — with the published banner and Unpublish on their own line directly beneath it, still above the canvas (the banner is a full sentence; the mockup's one-line header couldn't carry it inline). Below: the canvas takes the whole main area on the left (the Board | Split views toggle and phone/desktop width switch stay with it), and the right rail stacks Selected, Components, Views, Panes, each in its own card. Two root causes fixed on the way: `main.editor-page` now opts out of the shared main flex, and the page widens past the app-wide 980px body cap (`body.editor-body`, 1560px) so the canvas gets the room the mockup gives it. On narrow screens everything stacks in order: setups bar, canvas, rail sections.
- **CSS only besides the markup:** web/style.css — the editor block gains the page-frame rules, setups bar, topline/publine, rail cards and a ≤760px stacking query. editor.js untouched; no test selectors needed changing (all editor tests address elements by id).
- **Tests:** the three editor suites (setupeditor, setupeditor2, setupeditor3) PASS unchanged; full suite all 57 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-editorlayout.json == after-editorlayout.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged). Live /editor.html serves 200 carrying the new structure in the approved order (setups → header line → canvas → Selected → Components → Views → Panes) and /style.css carries the new rules. No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: web/editor.html, web/style.css, worker/web-assets.js, DEPLOY.md.

## Zone internal padding (`pad`) + border placement (`border`) — 18 Dec 2026

Deployment `6fd28846c34042088577bf44eb334dca` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry the new declarations before upload). Two sibling zone display declarations, both Tyler's (the Splendor shop cards should sit further inside their slots; the zone border should be drawable in front of the contents), both presentation-only and editable in the setup editor.

- **`pad` — a zone's internal padding, in board units.** The inset between the zone's edge and the items the renderer LAYS OUT inside it: the tight card frame, the vertical/horizontal fans, the vertical stack (the three layout functions gained an optional pad parameter, CARD_PAD when undeclared) and the flow grid position-less drops land in (an inline padding on the .zone-grid container, declared only — the .card-fan container keeps its CSS geometry, whose asymmetric padding is part of the fan's overlap math). Pieces carrying their own in-zone position are exempt and keep their spots exactly. Undeclared = the built-in default inset (CARD_PAD, 6px = 0.125 units), pinned byte-for-byte in the render tests.
- **`border` — a zone's border placement: `"front"` or `"behind"`.** Today's render order is the default: an element's own border paints below its children, so contents sit OVER the frame line ('behind', declared or not, renders exactly that — no new DOM). 'front' appends a border-only overlay ring (.zone-border-overlay, style.css) as the zone's last child in every zone render path, painting the line over the contents; the ring mirrors the element border's variants (pool tint, tray solid, drop-target recolour, bare = no border, only its drop wash). Pointer-transparent.
- **Validation (shared/engine.js):** pad on a non-zone, or not a finite number ≥ 0, refused; border on a non-zone, or outside "front"/"behind", refused — in the same declaration-judgement pass as fan/stack/bare.
- **Editor (item 3c extended):** shared/setup-diff.js allowlists `pad` and `border` on zone components (gain/change/clear; values judged; still refused on other kinds, and a fan change on the same zone is still refused while its pad edit passes — pinned). The Selected panel offers both on a zone: a pad number input (empty = undeclared, the default 0.125 as its hint) and a border select (default/front/behind), live in the real-renderer preview.
- **Gallery:** the Zone storybook section carries a paired padding story (the same three cards at the default inset and at pad: 0.5 — first card at 6px vs 24px) and a paired border story (an edge gem covering the frame line by default, the line over it with border: 'front' — exactly one overlay ring), the section note names both declarations, and the Zone playground gains pad and border dropdowns.
- **Tests:** render.test.js (255 assertions: layout default-equivalence and padded values, shop/fan/stack/grid insets, positioned-piece exemption, border default/behind/front incl. the slot path), setupeditor.test.js (diff allowlist + validateSetup refusals + the jsdom editor flow — select the nobles zone, set pad 0.5 and border front, save, reload, preview shows the ring), gallery.test.js (175 assertions: both stories + playground dropdowns pinned). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); /editor.html, /gallery.html, /render.js, /style.css, /gallery.js, /editor.js, /engine.js and /setup-diff.js serve 200 carrying the new code. No live setup, table, GM prompt or handbook touched — Splendor's shop padding is Tyler's to set in the editor.
- NOT pushed to GitHub — the next gitsync adds: shared/engine.js, shared/setup-diff.js, web/render.js, web/style.css, web/editor.js, web/editor.html, web/gallery.js, web/gallery.html, web/engine.js (refreshed copy), web/setup-diff.js (refreshed copy), worker/web-assets.js, test/render.test.js, test/setupeditor.test.js, test/gallery.test.js, DEPLOY.md.

Deployment `98e323919bdb4b79b14933aed6abead5` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry splitPaneLayout before upload). **Aspect-true split panes** (Tyler, 18 Dec 2026): a pane shows exactly its canvas view's rect — nothing outside it.

- **The defect:** `fitRectTransform` fitted the rect inside the pane preserving aspect, so when the pane's shape differed from the rect's, the visible window ran larger than the rect on one axis — Splendor's Main board pane (rect 19×12.55) in a tall phone pane also showed strips of the player bands above and below.
- **The fix (web/boardview.js, web/splitview.js, web/style.css):** a new pure arrangement, `splitPaneLayout`, sizes each pane's VIEWPORT to its current view's aspect. Shares weight the division of the stacking axis (column ≤640px container width, row above it); each pane's cross-axis size follows from its aspect; if the arrangement would overflow the cross axis, every pane scales down uniformly until it fits; each pane's header height is measured and accounted inside the stacking axis. splitview's `relayout()` applies the sizes as inline styles on the pane wraps (the stylesheet's flex proportions now only carry the first paint, and the container is flex-start on both axes so space the aspects cannot use collects at the end of the stacking axis as background — a pane is never stretched off-aspect). A pane bound to a list re-shapes when its view switches (`goView` re-runs relayout and the mount's resize path re-fits the camera, multiplier preserved). Undeclared shares keep the historical weightings as layout weights (55:45 stacked, 3:2 side by side); declared shares rule with undeclared = 1, as before. Zoom/clip behaviour otherwise unchanged — hard clip's fit floor and window clamp, free clip's pan-beyond, the single-canvas path untouched. Applies everywhere the module renders: live table, editor split preview, gallery story (whose copy no longer claims ~55% / ~3:2).
- **Tests:** boardview.test.js gains the splitPaneLayout pins (column/row math, share weighting, uniform scale-down on cross overflow, header accounting, null on impossible arrangements); clientsplitview.test.js gains a module-level 'layout' scenario — the real Splendor declaration at five window sizes × both form factors, asserting each pane box's aspect equals its view's AND the composed window equals the rect exactly (float-exact in the event), the arrangement meeting a cap at every size, the 55:45 undeclared weighting, declared 3:1 shares sizing boxes 3:1, and a view switch re-aspecting its pane. setupeditor2's layer-3 share pins moved from the old flex-grow mechanism to the laid-out sizes (same three rules). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged; before/after-aspectpanes.json); /splitview.js and /boardview.js serve 200 carrying the new code. No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: web/boardview.js, web/splitview.js, web/style.css, web/gallery.js, worker/web-assets.js, test/boardview.test.js, test/clientsplitview.test.js, test/setupeditor2.test.js, DEPLOY.md.

## Zone size independence — no authority (tight frame fix) — 18 Dec 2026

Deployment `e8b60b17-cf87-4957-9650-356455ccf57b` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry the fix before upload). Tyler's report: drop zones sometimes resized when an item was added. His principle: **no authority — zone and contents are independent**: a zone's rendered size comes from its own declaration alone, an item's from its own alone; containment is spatial only. NOT a fill change — items are never scaled to zones (a correction Tyler issued twice during scoping).

- **What was actually broken (measured on the real Splendor board, local harness):** the on-board **tight card frame** (web/render.js zoneComponentEl, the `isCardZone` branch) sized the zone element from `tightCardLayout(count, …)` — the contents' row extent. Shop slots (one card max) sat at 98×128 against a declared 104×135.2 and happened not to change between empty and full; accumulating tight zones grew card by card (98 → 190 → 282px wide at counts 1 → 2 → 3 in a 300px slot); the Splendor **nobles row shrank 282 → 190px** the moment a noble left it; and a zone with no `holds` designation flipped from its slot size (generic path) to the content hug the moment its contents became all cards. Item sizes never derived from the zone in any path (cards/tokens render at their own CSS size everywhere — verified).
- **The fix:** the tight branch now sets the zone box to the slot (`opts.slot.w × opts.slot.h`), exactly like the fan and stack branches already did; `tightCardLayout`'s step still arranges the row inside, its width/height outputs size nothing. One sibling path fixed in the same pass: a dice **tray** with a suppressed title (`title: false`, Railroad Ink's dice-tray) grew an empty header element whenever a die landed in it (its Roll control rides on the tray itself, so the header carried nothing) — in a board slot that strip comes out of the zone's height; trays are now excluded from the dice-header exception.
- **Did `pad` introduce it? No.** The content-derived frame predates the pad build: pad only parameterised the inset (CARD_PAD → declared pad), and the default-equivalence pins prove the undeclared math is the old math. The hug dates from the tight frame's introduction.
- **Flagged, deliberately NOT changed:** (1) the off-board **card-fan** (`.zone.zone-cardfan { height: auto }`) — an off-board hand zone's height follows its fan rows; that was a deliberate fix for rows spilling over the next zone's title, and off-board zones carry no declared `at` size to be authoritative instead. (2) A non-tray dice zone with a hidden title still gains its header strip (the Roll control's home) when dice are present — no current setup combines a hidden title with a non-tray dice zone. (3) `shape: 'square'` pieces size from the space they sit in by their OWN declaration — that is the item's declared semantics, not a zone exercising authority.
- **Tests:** render.test.js 266 assertions — the four pins that encoded the hug rewritten to the declared box, plus a new size-independence regression section (five board zone kinds — designated tight, contents-inferred, vertical fan, vertical stack, flow grid — filled one item at a time, box asserted at the declared slot size at every count 0–5, items asserted to carry no zone-derived size, and the tray-header case). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-zonesize.json == after-zonesize.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); live /render.js serves the fix (tight branch slot-sized, no `layout.width` sizing remains). No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: web/render.js, worker/web-assets.js, test/render.test.js, DEPLOY.md.

## Zone rendering modes (guidance / contains), bare editing, editor multi-select — 18 Dec 2026

Deployment `fdc38e97ffb141be89d0e4ac6af2a475` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry zone-contains, renderBulkFields and the contains validation before upload). Tyler's report on the heels of 6fd28846/e8b60b17: items render behind the zone's border and the zone cuts items off; `border: "behind"` doesn't work either. His model: a zone either GUIDES placement (items paint over it, may render outside its box) or CONTAINS its items (they cannot render outside it).

- **The mechanism (one rule, both symptoms):** the only zone-content clip in the stylesheet was `.board-slot.zone.zone-tight { overflow: hidden; }` — it covered the on-board tight card frame, both fans and the stack. With overflow hidden, descendants clip to the element's PADDING box, which sits inside the border — so contents could never paint over the border line (behind/default looked broken in tight zones) and any item extending past the frame's edge was sliced there (the cut-off items). The generic, flow-grid, card-fan and bare paths never clipped; the board viewport / split-pane window clip at the board/view edge is the window onto the table, not a zone, and is unchanged.
- **The fix:** the clip is gone from `.zone-tight` (guidance is the default everywhere — contents paint over the element's own border and render whole wherever they sit). A zone declaring **`contains: true`** gets the class `zone-contains` (stamped once in render.js `zoneComponentEl`), and `.zone.zone-contains { overflow: hidden; }` restores the cut on every path. Border invariants hold: behind/undeclared = contents over the line, no overlay ring (pinned on the tight path too, where the clip used to forbid it); front = the `.zone-border-overlay` ring still appended last in every path. Zone and item sizes untouched — the independence invariant from e8b60b17 stands (no content-derived sizing reintroduced).
- **Validation + diff guard:** shared/engine.js validateSetup refuses `contains` on a non-zone ('only a zone can contain its items') or non-boolean ('declares contains'); shared/setup-diff.js allowlists `contains` and `bare` on zones (booleans; gain/change/clear) alongside pad/border.
- **Editor:** a selected zone gains two checkboxes — `contains` (containment) and `bare` (Railroad Ink's invisibility declaration, exposed faithfully as the one toggle: invisible at rest — no background/border, square corners; a declared pool tint still shades it and the drop-target highlight still shows while dragging; no slot padding; its flow grid carries no padding/gap; drops onto it land position-less so pieces fill the space). **Multi-select (Tyler, same pass):** Cmd+click (macOS) / Ctrl+click (Windows) toggles an item in the selection on the board preview and in the Components list; a plain click selects just the one. With several selected the panel head reads "N selected" and shows bulk fields: a field shows its shared value, or blank with a "mixed" placeholder (checkboxes indeterminate) when values differ; setting it applies to every selected item that supports the field — pad/border/contains/bare to the zones among them, width/height/at to the items carrying them, colour to the items declaring one, displayName to all — skipping the rest, never an error. The selection persists across field edits; draft save/load unchanged.
- **Gallery:** the Zone section gains a paired "Guidance vs contains" story — nine cards fanned in a six-unit column on both sides; the guidance side's lowest cards overhang the frame whole, the contains side (contains: true) is cut at the edge — plus `contains` and `bare` dropdowns in the Zone playground and the mode named in the section note.
- **Setups audit (what looks different under the guidance default):** only Splendor's bought-card fan columns (`p1/p2-cards-*`) — once a player holds 8+ cards of one colour the fan step floors at 24px in the 284px slot, so the lowest cards were sliced at the frame's bottom edge and now paint whole past it (reachable: 18 cards per colour across tiers). Everything else audited unchanged: Splendor player nobles zones (same geometry; 8 won nobles unreachable in real play), reserved stacks (max 3, fits), shop slots (one card inside its slot), the shared nobles row (fits at min step), Ninety-nine bid/trick zones and hands (slots sized to fit; hands are the off-board card-fan path, never clipped), Yahtzee cup/tray/held and Railroad Ink's bare cells/hand/specials (generic path, never clipped). Tyler can set `contains: true` on the bought columns in the editor if he wants the old cut-at-the-edge look — no live setup was edited.
- **Tests:** render.test.js 272 assertions (contains class stamped only when declared, on generic + tight + fan + stack paths; a tight-path behind pin — no ring); clientcascade.test.js 14 (computed-style proof against the real stylesheet: guidance tight zone overflow visible, contains hidden on tight AND generic paths, an overhanging stack card's geometry past the frame unclipped); setupeditor.test.js (diff allowlist + validateSetup for contains/bare, the jsdom flow extended — zone checkboxes tick/save, then multi-select: cmd+click two shop slots, one bulk pad edit lands on both, ctrl+click adds the nobles zone, pad shows blank/"mixed", setting it unifies all three, plain click returns to single); gallery.test.js 179 (the paired story + playground dropdowns pinned). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-contains.json == after-contains.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); /render.js, /style.css, /editor.js, /gallery.js, /engine.js and /setup-diff.js serve 200 carrying the new code. No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: shared/engine.js, shared/setup-diff.js, web/render.js, web/style.css, web/editor.js, web/gallery.js, web/engine.js (refreshed copy), web/setup-diff.js (refreshed copy), worker/web-assets.js, test/render.test.js, test/clientcascade.test.js, test/setupeditor.test.js, test/gallery.test.js, DEPLOY.md, future-features.md.

## Canvas colour (felt green default) + the pane enlarge pass — 18 Dec 2026

Deployment `e903266d75274ee8911f7ea3f5dbe215` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry FELT_GREEN, boardColorOf, surfaceColor and the enlarge pass — and `.split-panes` at flex-start — before upload). Two of Tyler's changes in one pass:

- **Canvas colour:** a board declares its canvas colour as **`color`** (a CSS colour) — the same field name the other components already declare. web/render.js resolves it via `boardColorOf(board)`: the declared colour, else **FELT_GREEN `#35654d`**. boardComponentEl paints the board SURFACE in it (the grid lines and any frame background art sit on top, as before) and the VIEWPORT around the surface to match. The area behind the canvas matches too: createSplitPanes takes a `surfaceColor` (app.js, the editor's split preview and the gallery's split story all pass their board's colour) and paints the panes container with it; in single-canvas mode app.js paints the `#components` column in the first board's colour (cleared when a table has no board). The whole screen reads as one continuous table surface.
- **Editor + guards:** the Selected panel offers the colour field on a board even when undeclared (empty text naming the felt-green default, swatch at the default; setting gains the declaration, clearing returns to the default; the bulk panel treats boards as colour targets too). shared/setup-diff.js allowlists `color` gain/change/remove for BOARD components only — every other kind keeps the stricter declared-only rule (pinned both ways). shared/engine.js validateSetup refuses a board `color` that isn't a non-empty string. Drafts stay inert, as ever.
- **Gallery:** a new Components story, "Board canvas — the canvas colour", pairs the same small board undeclared (felt green) against a declared deep red (#7a2233), surface and viewport painted alike. The Splendor split story now passes surfaceColor and its copy describes the enlarge rule.
- **Blast radius (no live setup edited):** Splendor, Ninety-nine, Ninety-nine (dummy), Railroad Ink and Yahtzee all declare `table-board` with NO `color` — their canvases, previously cream #f3eddc, now render felt green, on new and existing tables alike (rendering-only; no state changes). Tic-Tac-Toe has no board component and is unaffected. Railroad Ink's frame background art is unaffected (the colour sits under the art). Tyler will set colours per game in the editor himself.
- **The enlarge pass (splitPaneLayout, web/boardview.js):** Tyler's rule, unified after two corrections in flight: **"enlarge it until a bound is met."** The panes are solved as before (common unit, exact aspects, shares weighting the stacking axis); then each pane enlarges uniformly — aspect exact, so the window == rect invariant holds at the bigger size — until a bound stops it: the container's width, the container's height, or the panes together filling the stacking axis. One logic for both orientations (stacking/cross terms): panes enlarge together at one rate, a pane that meets its cross-axis bound stops there while the rest keep enlarging, so no pane is privileged and the cases fall out of the geometry — the desktop player pane grows until the pair fills the width; a phone pane left a sliver under the width stretches to exactly the width; panes already at a bound don't move; leftover that no pane can use stays at the end of the stacking axis over the canvas colour. **Centring was implemented first (stylesheet center/center) and REPLACED by this rule at Tyler's direction before any of it shipped — the deployed `.split-panes` is flex-start on both axes, and clientcascade pins that it is NOT centred.**
- **Tests:** boardview.test.js 24 (the enlarge pins: desktop row — height-bound main unmoved, player pane grows to fill the width, aspects exact; the mobile sliver — a pane 380/400 wide enlarges to exactly 400, aspect exact, stack still short; equal panes enlarge together and end equal; the shares pin re-fixtured to a stack-bound container so it still pins the solve); clientsplitview.test.js (layout scenario: exact-match window == rect pins intact at all five sizes under the new sizes; the 55:45 pin replaced — at 375 wide the main pane enlarges to the width bound the player pane set; the declared-shares 3:1 scenario now ends with the smaller pane filled to the bounds; container + pane viewport backgrounds == felt green in split mode; viewport + #components backgrounds == felt green in single-canvas mode); render.test.js 278 (FELT_GREEN value, declared-wins/empty-falls-back resolution, surface + viewport painting both ways); clientcascade.test.js 16 (computed flex-start on both axes, both orientations — the not-centred pin); setupeditor.test.js (diff: board may gain/change/clear colour, non-string refused naming the path, zone gain still refused; jsdom flow: board colour field offered undeclared with the felt default named, edit → save → draft carries it → preview surface repaints); setupeditor2.test.js layer-3 re-fixtured (400x450, stack-bound at the solve) so its share-ratio pins still pin the solve; gallery.test.js 183 (Components count 46 → 47; the canvas-colour story pinned). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-canvascentre.json == after-enlarge.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); /render.js, /boardview.js, /splitview.js, /style.css, /editor.js, /gallery.js, /app.js, /engine.js and /setup-diff.js serve 200 carrying the new code. No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: shared/engine.js, shared/setup-diff.js, web/render.js, web/boardview.js, web/splitview.js, web/style.css, web/app.js, web/editor.js, web/gallery.js, web/engine.js (refreshed copy), web/setup-diff.js (refreshed copy), worker/web-assets.js, test/boardview.test.js, test/render.test.js, test/clientcascade.test.js, test/clientsplitview.test.js, test/setupeditor.test.js, test/setupeditor2.test.js, test/gallery.test.js, DEPLOY.md, future-features.md.

## Action bar — the floating cluster moves above the chat bar — 18 Dec 2026

Deployment `c97e9b2f6f554c63a5797fe5e59954e4` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry the new placement before upload). Tyler's request: the End turn button and its companion buttons floated over the board (in his screenshots the pill sat on top of the Onyx/Gold supplies); they now sit in a fixed spot floating just above the "Chat — tap to open / Table" bar at the bottom of the table page.

- **What was in the cluster (inventoried in web/app.js):** one element (`.board-actions`) holding, in order — draft Undo (↩), draft Redo (↪), Discard draft, the primary End turn / Submit turn button, and Replay last turn (↺). The GM-table draft controls DO live in the cluster (the draft trio mirrors the sheet copies' state exactly) and moved with it. The sheet's own copies (Table tab: Pass turn, End turn, draft trio, Undo last turn) were never in the cluster and did not move; the legend strip still overlays the canvas; per-pane zoom clusters and the single-canvas zoom controls stay in their viewports.
- **The move (web/app.js, web/style.css):** the cluster no longer gets ferried into the first board viewport by render()'s mount pass. It is placed once, at creation, as an in-flow flex row of the body shell directly above the chat bar (placement by re-append — cluster then chat bar appended to the body in that order — using only appendChild moves so the test harness's DOM shim places it identically). `.board-actions` is now a slim right-aligned bar (`flex: 0 0 auto`, small top padding) instead of `position: absolute; bottom: 52px` inside the viewport. Because the bar is in the flow, it can never overlap the split panes or the single canvas — the canvas area ends above it — and the fixed sheet (z-index 90) covers it when open, as it covers the canvas. render() now only toggles the bar's visibility (shown when the table has a canvas; hidden on board-less tables, whose actions keep their sheet home, unchanged).
- **Contents, order and behaviour unchanged:** same buttons, same mirroring of the sheet copies (label, disabled rules, draft trio only while drafting), same click paths.
- **Tests:** clientshell.test.js — the placement pins moved from "inside the board viewport" to the bar home (Submit/Replay NOT in a viewport; the cluster's parent is the body, ordered before #chat-bar and outside #table-area), behavioural assertions untouched; clientshell-ttt.test.js — the board-less pin updated (the bar sits in its shell home but stays hidden; the sheet's End turn remains the actions' home); clientsheet.test.js — header note updated only. Full suite: all 57 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-clustermove.json == after-clustermove.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); live /app.js and /style.css serve 200 carrying the new code (the old `bottom: 52px` float rule is gone). No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: web/app.js, web/style.css, worker/web-assets.js, test/clientshell.test.js, test/clientshell-ttt.test.js, test/clientsheet.test.js, DEPLOY.md.

## Setup editor round 2 — delete, zone titles, marquee, nudge — 18 Dec 2026

Deployment `7bd56b1dcf8d4dc2b3c97942c5e1ff2c` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry DELETABLE_COMPONENT_KINDS before upload. Process note: the identical bundle was uploaded twice seconds apart — the first run's output was viewed through a tail filter that cut the deployment id, and the script was re-run to read it back; the second upload is the live deployment. No code difference between the two.) Four editor capabilities Tyler asked for (future-features item 3c, round 2):

- **Delete non-functional components.** The deletable set is exactly **frame** and **readout** (exported from shared/setup-diff.js as DELETABLE_COMPONENT_KINDS, so the page and both servers judge by the same list). Frame: the engine's own words — pure display furniture; it holds nothing, no movement can target it, pieces cannot be placed in one; containment is spatial only, so pieces inside a frame's rectangle are independent of it and are left untouched. Readout: a display tile that only reads a marker's value — it holds no pieces and no value of its own, and movements write markers by key, never by component. Excluded as load-bearing: board (the surface placed components render against, and the canvas colour's home), grid/zone (hold pieces; zones are movement targets — rollsInto, privacy), supply (spawn source: fromSupply/toSupply), counter (counterId), scorecard (scorecardId). The Selected panel offers Delete for those kinds with Publish's two-click arm/confirm; bulk delete appears when every selected component is deletable, and a mixed selection instead names its blocker(s) in the panel. The diff guard gained the guarded path: `checkDraftDiff` now compares the events list by ALIGNMENT (checkEventsDiff) — surviving components pair by component id and their field edits are judged exactly as before, at base-index paths with draft values resolved against the paired event (so edits after a deletion still judge correctly); a base component with no draft counterpart is a removal, allowed only for the deletable kinds and otherwise refused at the `events` path naming the component and kind; added or reordered events refuse. A zone with spawned pieces is refused twice over (validateSetup names the dangling piece_spawned events first). After a deletion the draft must still pass validateSetup — pinned for frame and readout removals.
- **Zone titles.** The displayed title has three surfaces, and the investigation mattered: the HEADER title (the `.component-title` above a zone) already follows displayName (editable since chunk 1); the text painted ON the zone itself is driven by the zone's `title` string — that was the locked field in Tyler's screenshot. Zones now expose it: a mode select (header / on the zone / none) plus the text field when a string is in force, seeded from the label when switching a hidden title to on-the-zone; an empty string is never written (it is not a valid declaration — the mode select is how a title is removed). The diff guard allowlists `title` on zones with validateSetup's exact values (boolean or non-empty string; gain/change/clear); a bulk text field writes one title to every selected zone. `title` stays in the locked list for non-zone kinds.
- **Rectangle multi-select.** Shift+drag on the board preview draws a marquee (`.editor-marquee`, fixed-position, the draw band's colours). The press is claimed in the capture phase on the preview host, before the board environment's pointer wiring, so Shift+drag is the marquee INSTEAD of a pan; unmodified drags pan exactly as before. It stands down in the split preview, while a view rect is being drawn, and for presses on view outlines or the zoom controls. Hit rule: **intersect** — on release, every component whose rendered element overlaps the rectangle at all joins the selection (additive, like Cmd/Ctrl+click); the click that ends the drag is suppressed so it cannot collapse the result back to one item. Selection syncs with the Components list via the existing markSelected path, and bulk edit/nudge act on the result.
- **Nudge buttons.** An arrow cluster (← → ↑ ↓) in the Selected panel, single and bulk: each click moves every selected component carrying an `at` by **0.05** board units on that axis (the setups' own two-decimal granularity — Splendor's slots sit at 2.15/12.1/2.25; round2 keeps repeated clicks exact), skipping components without an `at` silently (a board offers no cluster). The at.* inputs re-render with the new values and the preview re-renders; the moves are ordinary draft edits under the existing geometry allowlist.
- **Tests:** new test/setupeditor4.test.js (74 assertions) — diff gate (frame/readout removal allowed and validateSetup-clean; zone/supply/board/counter/scorecard removals refused naming component + kind; a frame removal plus a count change refused for the count alone; a geometry edit after a deletion allowed and a locked edit after a deletion refused at its base-index path; addition and reorder refused; the title allowlist incl. empty-string, numeric and on-a-supply refusals), HTTP (frame-deleted draft saves and loads back; zone removal refused naming the zone; counter removal refused by the diff gate by name; deletion+count refused for the count), and the jsdom page flows (delete a divider two-click → save → reload: gone; bulk delete of two frames; a mixed selection naming the zone blocker; a zone offering no Delete; the reserved zone's title renamed → preview in-zone label + saved draft; a hidden title switched on and retyped; Shift+drag marquee uniting a pre-existing selection with two slots, the partly-covered one included under the intersect rule; two nudges moving a two-component selection by exactly 0.05 per click in x and y). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-editor2.json == after-editor2.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); live /editor.js, /setup-diff.js and /style.css serve the new code; live smoke with a throwaway username — a frame-deleted Splendor draft PUT returned 200, a counter-deleted draft PUT returned 400 naming "p1-prestige" as a counter, and the check draft was deleted afterwards. No live setup, table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: shared/setup-diff.js, web/setup-diff.js (refreshed copy), web/editor.js, web/style.css, worker/web-assets.js, test/setupeditor4.test.js, DEPLOY.md, future-features.md.

## Board deletion + the surface (mat) moves to the setup level — 18 Dec 2026

Deployment `9e9e7e4222b548d88dc90fc81f6bb18f` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry DELETABLE_COMPONENT_KINDS with board, canvasColor/canvasImage and #f3eddc before upload). Three of Tyler's changes in one pass, each landing because of the one before:

- **The board is deletable in the setup editor.** Tyler: "I don't think its functional" — correct: no movement can target a board and pieces cannot be placed IN one (the engine refuses both), and tic-tac-toe has run without one all along. `DELETABLE_COMPONENT_KINDS` (shared/setup-diff.js) is now {frame, readout, board}; the editor's single Delete (two-click, with a board-specific hint) and bulk delete follow the same set, and the diff guard's refusal message names the three kinds. Fallbacks, verified: **extent** — with no board there is no fixed-size canvas at all; every formerly-placed component becomes unplaced and renders in the stacked list (editor preview and live table alike), content-sized, exactly as board-less setups have always rendered; a declared split simply does not engage without a board (the declaration stays in the setup, valid and editable). **Multi-board** — each board is deletable; the renderer treats the FIRST surviving board in declaration order as the canvas (split board, legacy-colour source, the editor's currentBoardDims); deleting the first promotes the next (pinned on a synthetic two-board fixture — no bundled setup declares two).
- **The canvas colour moved to the setup level — and gained an image.** Tyler's catch: "if we allow me to delete the board, then how do i change the colour of the background?" The colour can't live on a deletable component, so the surface declaration — his word for it: the **mat**, "the surface we play on" — is now setup-level: **`canvasColor`** and **`canvasImage`** (engine: validated like views/split, snapshotted into the table config only when declared so existing tables' state reads stay byte-identical, served back on summarize). Resolution: **setup canvasColor → board legacy `color` → default** for colour; the image, when set, paints the canvas SURFACE itself (stretched to fill, the frame-art rule) over the colour, while the colour still paints everything behind/around (split container, #components surround, board viewport) — the background-match rule survives. A board `color` written during its few hours as the colour's home is read as the legacy fallback (no bundled setup declares one — the e903266d blast-radius check found none — so drafts are the realistic carrier; a live smoke below confirms a legacy-carrying draft still saves untouched); the editor no longer writes it and the diff guard refuses board-colour gain/change/clear by name. The editor's per-board colour field is GONE, replaced by a surface control in the header topline (colour text + swatch, image file upload + Remove image, an "image set" note) that is always available while a setup is open, board or no board; bulk colour no longer targets boards. **Storage:** an upload is read as a data URI and stored inside the setup JSON — it persists with drafts (D1 setup_drafts) and published overrides (setup_overrides) and rides table snapshots with no asset store; the editor refuses uploads over **384 KiB** and validateSetup caps the string at **700,000 chars** (worst-case draft — Railroad Ink's 204 KB setup + a max image — stays ~730 KB). Board deletion now has NO surface consequence: the declaration is the setup's and survives untouched (pinned in the editor: colour set in the header → board deleted → preview stacked, header colour intact, saved draft board-less with the colour).
- **The default canvas colour reverted to cream.** Tyler: "revert the default felt colour back to that creamy colour please? was nicer". The renderer's default constant is now `CANVAS_DEFAULT = '#f3eddc'` — the cream the boards rendered in before the colour was customisable. Felt green #35654d survives only as a colour someone can choose; nothing that declares its own colour changed. Undeclared setups (Splendor, both Ninety-nines, Railroad Ink, Yahtzee) render cream again on new and existing tables, as they did before e903266d.
- **Gallery:** the "Board canvas — the canvas colour" story now shows three boards — undeclared (cream), a setup-declared colour (passed through the host env, the way tables/editors pass it), and a setup image over the cream default — with copy describing the setup-level mat.
- **Tests:** setupeditor4.test.js extended (diff gate: board removal allowed + validateSetup-clean, board deletion + count change refused for the count alone, the two-board fixture; HTTP: board-deleted draft saves/loads, a board-less surfaced draft plays into a preview table carrying canvasColor + canvasImage with no board component; jsdom: the colour-resolution pins, header colour set → board two-click delete → no viewport, stacked preview, colour intact, saved draft board-less with the colour); setupeditor.test.js reworked (unit: canvasColor/canvasImage gain/change/clear allowed with validateSetup's values, over-cap and non-string refused naming the path, board colour gain/change/clear all refused, the old "removing an event" pin re-targeted from events[0] — which IS the board, now a guarded removal — to the nobles zone; jsdom: no colour field on a selected board, the header control set → save → draft carries canvasColor at the setup level and no board colour → preview surface paints it, the image upload → data URI in the saved draft → preview surface paints it → remove returns the surface to the colour, clearing the field clears the draft's canvasColor); render.test.js 284 (CANVAS_DEFAULT value, the resolution order, env-passed setup colour painting, image-over-colour painting with the colour framing); gallery.test.js 184 (the three-board story). Full suite: all 58 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-boarddelete.json == after-boarddelete.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); live /setup-diff.js, /editor.js and /render.js serve the new code (the deletable set reads ['frame', 'readout', 'board']). Live smoke — note the method change: **Tyler published his own Splendor override at 17:23 AWST** (byUser Tyler; 67 events — his round-2 deletions of the four frames/dividers, published from the editor), so the resolved base is his override, not the bundled setup; the first smoke built on the bundled file and was refused for misalignment against his base (it named a supply his override reorders — the gate working as designed). Rebuilt on the LIVE base: a board-deleted draft PUT returned 200, a board-less draft with canvasColor + canvasImage PUT returned 200, a counter-deleted draft PUT returned 400 naming "p1-prestige" as a counter under the new three-kind message, and the check draft was deleted (username travels in the DELETE body; verified gone by a 404 GET). His override was not touched.
- NOT pushed to GitHub — the next gitsync adds: shared/engine.js, shared/setup-diff.js, web/render.js, web/app.js, web/editor.js, web/editor.html, web/gallery.js, web/style.css, web/engine.js (refreshed copy), web/setup-diff.js (refreshed copy), worker/web-assets.js, test/render.test.js, test/gallery.test.js, test/setupeditor.test.js, test/setupeditor4.test.js, test/clientsplitview.test.js, DEPLOY.md, future-features.md.

## Frame background art in the editor + pane-header fixed slots — 18 Dec 2026

Deployment `a602b377e7494dc38682e4d19e3080f8` (script-only via deploy-bgs.py, migration old_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry the header grid template, the diff guard's frame-background rule and the editor's background-image field before upload). Two independent parts in one pass:

- **Part 1 — frame background images editable in the setup editor.** The engine has always validated a frame's `background: { image, x, y, w, h }` and the renderer has always painted it (Railroad Ink's printed boards); chunk 1 locked it in the editor, and Tyler's player-board use case ("a frame per player area with its own art") opens it. Selecting a frame in /editor.html now offers: an image upload riding the surface image's mechanism exactly (a data URI stored in the draft, the same 384 KiB editor cap, persisting with drafts and published overrides), Replace by uploading again, and Remove; adding art to a frame with none defaults the rect to the frame's own `at` (the art fills the frame). The rect (x/y/w/h) is editable numerically. `shared/setup-diff.js` allowlists `background` and its leaves on FRAMES only — gain the whole declaration, change image or rect numbers, or clear it; the image must stay a non-empty string under the same 700,000-char cap as canvasImage, rect leaves finite numbers, and validateSetup's existing rules judge the ranges and the fit inside the frame (a spilling rect refuses at save). A background on any other kind is refused by the guard naming the path (and by validateSetup over HTTP, which fires first). The preview is the real renderer throughout, so the art stamps through frameBackgroundEl exactly as on a table. Gallery, same pass: the Frame group gains a "Background art" story (a printed board at an inset rect in a seat-titled frame) and a background dropdown in the Frame playground (none / inset rect / fills the frame); the section note names the declaration and the editor path. (The Railroad Ink tab already demonstrated the art itself.)
- **Part 2 — the pane header's switcher no longer moves.** Tyler's report: the ‹ name › switcher hugged the name, so a longer view name pushed the › button sideways; Mine's `margin-left: auto` likewise made the zoom toggle's place depend on Mine's presence. The header (web/style.css) is now a CSS grid of FIXED SLOTS — `grid-template-columns: 1.6rem minmax(0, 1fr) 1.6rem 4.6rem 2.2rem` — with each control pinned to its column (.split-switch-prev 1, .split-pane-name 2, .split-switch-next 3, .split-mine 4, .split-controls-toggle 5) and both auto margins gone. The name alone takes the flexible track: centred, min-width 0, ellipsis on overflow. A control a pane doesn't have leaves its fixed track empty (Mine hidden is display:none — the track stays), so positions are a function of the track list alone: identical across view switches of any name length and across Mine present/absent/hidden. One shared stylesheet rule set serves the live table, the editor's split preview and the gallery story (all render through web/splitview.js). splitview.js itself changed only in its header comment.
- **Tests:** new test/setupeditor5.test.js — diff gate (frame gain/change/clear allowed; a bundled Railroad Ink rect edit allowed and valid; zone and supply backgrounds refused naming the path; empty and over-cap images refused; a non-numeric rect leaf refused at its path; a spilling rect refused by validateSetup), HTTP (frame-background draft saves and loads back; a zone background refused naming the declaration), and the jsdom flow (select Splendor's p1-frame → upload → the preview stamps the art with the rect defaulted to the frame's at → save → the draft carries it → edit the rect width → preview and draft follow → reopen the setup → the art persists and Remove is offered → remove → preview and draft both clean). New test/clientheader.test.js — positions computed from the REAL stylesheet's parsed track list (the harness's DOM shim does no layout): five tracks, exactly one flexible (the name's), every control pinned to its column, no auto margins; the real split-view module driven through switches between "Tyler — your area" and "Janelle" with identical computed positions, and a Mine-less build keeping every position (Mine's track reserved). gallery.test.js 191 (the Frame story + playground dropdown pinned; the Railroad Ink "no art elsewhere" pin re-scoped to allow the Frame group's own two demos). clientsplitview (all four scenarios) unchanged and passing. Full suite: all 60 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-framebg-header.json == after-framebg-header.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); live /style.css, /editor.js, /setup-diff.js, /gallery.js and /splitview.js serve 200 carrying the new code. No live setup (Tyler's published Splendor override untouched), table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: shared/setup-diff.js, web/setup-diff.js (refreshed copy), web/editor.js, web/gallery.js, web/splitview.js, web/style.css, worker/web-assets.js, test/gallery.test.js, test/setupeditor5.test.js, test/clientheader.test.js, DEPLOY.md, future-features.md.

## Split arrangement by shape + Layout override — 18 Dec 2026

Deployment `8bd32a28210145cc90fae4297abc2ac1` (script-only via deploy-bgs.py, migration_tag v1; manifest regenerated by worker/build-web-assets.mjs, 53 assets; fresh esbuild bundle grep-verified to carry `bgs-split-arrangement` and the `.split-arrange` rules before upload). Two of Tyler's decisions in one pass (future-features item 3b):

- **The arrangement follows the container's SHAPE, not its width.** Tyler, with his iPad Pro portrait screenshot (1032×1376) as the reference case: the ≤640px width breakpoint chose side by side there and left the bottom half of the screen empty — "cater to shape not width". `relayout` in web/splitview.js now resolves orientation from the panes element's own aspect (the window's dimensions standing in for whichever can't be measured yet): taller than wide → stacked (column), wider than tall → side by side (row), square or unmeasurable → side by side, the historical default. `SPLIT_STACK_MAX_WIDTH` is deleted; nothing else imported it. The exact-match solve and the enlarge pass are untouched — orientation only feeds the layout's direction — and a resize crossing square flips through the existing resize path, so per-view zoom multipliers and each pane's current view ride across (pinned). Everywhere the shared module renders follows: the live table, the editor split preview, the gallery story. The scorecard's start-folded default still keys off 640px — a separate component decision, left alone. The hosts' form-factor toggles now exercise aspect: the editor's Phone shape sets a portrait frame box (375×640; Desktop shape clears back to full), the gallery story's buttons are Phone shape / Desktop shape (its frame's fixed 600px height already made 375 portrait and 760 landscape), and both stories' prose says shape, not width.
- **The manual override (Tyler: "and a manual override between the two").** The live table's pane set (app.js passes `arrangementControl: true`; no other host does) builds its panes inside a `.split-wrap` carrying a slim bar over them — **Layout: [Auto] [Stacked] [Side by side]** — in the pane headers' colours, the choice in force filled like Mine's active state, `aria-pressed` set. Auto (the default) is the shape rule; Stacked / Side by side force the arrangement at any shape. Remembered **per setup + player** — localStorage `bgs-split-arrangement:<setupId>:<username>`, the per-view zoom persistence pattern (`bgs-view-zoom:<setup>:<view>`) — so Tyler and Janelle sharing a tablet keep their own calls. Control-less pane sets (editor preview, gallery) never read or write the stored choice: their previews follow the shape alone (pinned).
- **Tests:** clientsplitview.test.js — the layout scenario's orientation rule is now `H > W` (its 768×1024 case stacks under the shape rule where the width rule sat it side by side; all aspect/window pins hold in both orientations); new 'aspect' scenario (module level): the iPad pin — 1032×1376 stacks, both panes exactly on the 1032 width bound, aspects exact, the stack filling 84% of the height where the row stopped at about half; a 1200×800 → 700×1100 resize flips to stacked with pane 2 still on Janelle's view and its zoom multiplier intact (1.254 → 1.254), and back; the override — three labelled buttons, Auto default, Stacked forcing a stack at a landscape shape, Side by side forcing the row at a portrait shape, Auto restoring the rule, persistence across a remount, and a control-less set ignoring the stored choice; the main page scenario pins the bar on the real table (labels, Auto default, Stacked stacking at the harness's landscape shape, the storage key written, Auto restoring). Full suite: all 60 test files PASS + e2e PASS on Node.
- **Live verification:** protected tables byte-identical pre/post via deploy-checks/capture.py (before-aspectlayout.json == after-aspectlayout.json; all three read as the deleted-table 404 pair, md5 012da67b931f72f82aee1bf03bc19610, unchanged); live /splitview.js, /style.css, /gallery.js, /app.js and /editor.js serve 200 carrying the new code (the arrangement key, the bar rules, the shape labels, `arrangementControl`, `splitFrameSize`). No live setup (Tyler's published Splendor override untouched), table, GM prompt or handbook touched.
- NOT pushed to GitHub — the next gitsync adds: web/splitview.js, web/app.js, web/gallery.js, web/editor.js, web/editor.html, web/style.css, worker/web-assets.js, test/clientsplitview.test.js, DEPLOY.md, future-features.md.
