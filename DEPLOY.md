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
