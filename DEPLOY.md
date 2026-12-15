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
