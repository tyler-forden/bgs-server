# Board Game Sandbox — app

A 2D sandbox for prototyping and playing board games: generic pieces on a
generic table, an append-only per-turn ledger underneath everything, and
interpretation left where it belongs — with the players and the AI game
master. (Design docs: `../component-scope.md`, `../project-breakdown.md`.)

## The model, plainly

**Generic movements; the agent interprets.**

- The engine knows ONLY generic components — **grids, zones, supplies,
  counters, markers** — and a generic movement vocabulary: `component_added`,
  `piece_spawned`, `piece_moved`, `piece_removed`, `counter_changed`,
  `marker_set`, `annotation`, `seat_claimed`. There are **no per-game
  definitions, no state machines, no turn enforcement and no win logic**
  anywhere in the engine, the servers or the front end.
- A "game" is a table **setup**: a script of generic setup movements (add a
  3×3 grid, add an X supply with 5 pieces, add an O supply with 5 pieces)
  stored as JSON in `setups/` and applied when a table is created. The
  tic-tac-toe feel of the bundled setup comes only from that file.
- **Anyone at the table can move anything** (freedom of play). The ledger
  records who did it. Whose turn it effectively is, whether a move completed
  a line, whether someone has won — none of that is the engine's business.
  The **AI GM** (or a human GM) knows the actual game being played, reads the
  movement ledger, determines what the movements mean for that game, and
  records rulings as `annotation` actions in the same ledger. A "pass the
  turn" in the UI is just a `marker_set` on the generic `current_turn`
  marker — the engine stores markers and never interprets them.
- Identity is just a **username, unique per table**. Seats are plain table
  furniture declared by a setup; claiming one gives movements an author.
  Seating is **table admin, not a turn**: a claim is recorded as a
  standalone single-action admin entry in the ledger and never opens or
  closes a turn entry. No accounts, no passwords.
- **GM-run tables are optional**, chosen at creation with a named GM
  username and a free-text **game brief** (which game, the rules that
  matter, house rules, GM duties — the context a GM agent is handed). On a
  GM table: only seated players may move pieces; only the player named by
  the `current_turn` marker (which the GM sets to pass play) may submit
  movements; and a player's movements collect into a **pending turn** that
  only that player and the GM can see. The public state does not change
  until the GM **approves** the turn (its actions fold into the public
  state as a normal ledger entry) or **rejects** it with a reason (recorded
  as an annotation inside the rejected entry, visible to player + GM only).
  The GM's own movements and annotations are rulings and land immediately.
  Still no game logic: approval is a generic entry status and the marker
  stays opaque. Open tables keep the free behaviour exactly.

## Persistence: ledger + current state (not event sourcing)

- Each table's **current state is a first-class stored object**, updated
  incrementally as each movement is appended and served directly on reads.
  Reads **never** fold or replay the log.
- The **ledger** is the append-only history, organised **per turn**: each
  entry is `{ actor, prevState, actions[] }` — the snapshot of the state as
  it was when that turn opened, plus the list of generic movements that
  actor carried out during the turn. Movements apply to the live state as
  they happen (others can watch) while being collected into the open entry;
  `end_turn` closes the entry, and the next movement opens the next one. An
  action from a different actor also closes the open entry and starts their
  own. GM bookkeeping between rounds is a GM entry of the same shape.
- The ledger exists for history, catch-up ("actions since N"), replay for
  humans, and the AI GM's interpretation — and because every entry carries
  its `prevState`, an entry is a clean per-turn unit to verify (fold its
  actions over `prevState` and you must land exactly on the next entry's
  `prevState`, or on the stored current state for the final entry) and the
  natural **undo unit**: reverting an entry restores its `prevState` and
  drops the entry.
- On a GM-run table, **pending turns are stored alongside the ledger, not
  in it**: a pending entry holds its own `prevState` (the public state when
  the turn opened) and its actions are validated against the fold of the
  two. Approval re-applies the actions onto the current public state and
  stamps them with global seqs as a normal entry; rejection leaves the
  entry in the pending list, marked rejected, where only its actor and the
  GM ever see it.
- The Durable Object mirrors this exactly: it persists the current state
  **alongside** the ledger and loads the state directly on wake — no replay
  on wake.

## Run it locally (no Cloudflare account needed)

```sh
node local/server.js            # http://localhost:8787  (PORT=3000 to change)
```

Open the page in **two browser windows**:

1. In each window, type a username (usernames are the whole identity system).
2. Window 1: **New table (tic-tac-toe setup)**, then **Claim seat X**. Note
   the table id shown at the top.
3. Window 2: enter that table id → **Join table**, then **Claim seat O**.
4. Play freely: drag pieces from a supply onto the board (or click a piece
   to pick it up, then click a target to drop it — the touch fallback), drag
   pieces around, drag a piece back onto its own supply to remove it. Either
   player can move either colour — that's deliberate. **Pass turn** sets the
   `current_turn` marker to the other player and closes your ledger entry;
   **End turn** just closes the entry; **Undo last turn** reverts the most
   recent entry. Use the **Annotate** box to leave rulings/notes in the
   ledger, the way a GM would.

Both windows poll the server every ~3 seconds, so movements appear live in
the other window, and the ledger panel shows actions grouped under each
turn's entry.

## Run the test

```sh
node test/e2e.js     # boots the local server, exercises the API end to end
npm test             # same thing

# The identical suite against the Cloudflare shape (wrangler dev):
npx wrangler dev --port 18799 &
BGS_BASE_URL=http://127.0.0.1:18799 node test/e2e.js
```

The test plays through the generic model: setup application, seat claims
(as admin entries, never turns), spawns/moves (including the "wrong"
player moving a piece — accepted and logged), per-turn entry grouping
with `prevState` chain verification, markers, annotations, counters with
caps, idempotency, undo, and rejection of the old per-game vocabulary
(`submit_turn`, `gameId`) — plus a full GM-table pass: seating and turn
gates, pending-turn invisibility to other players, rejection with a
reason, approval folding a turn into the public state, GM movements
landing immediately, and the brief round-tripping — and a token pass:
issuance, 401/403 pinning, an authenticated GM approve flow with
idempotent replay, re-issuance revoking the old token, and the
`GET /api/tables` directory. 129 assertions in total.

## Layout

```
setups/   Table setups as JSON data. tic-tac-toe.json: two seats, and a
          script of three component_added movements (a 3×3 grid, an X
          supply of 5 ✕ pieces, an O supply of 5 ○ pieces). Nothing else —
          no states, no transitions, no finish conditions.
shared/   engine.js — the whole engine, shared verbatim by every runtime:
          setup validation, generic movement application, the per-turn
          ledger (append / end_turn / undo), state summaries, per-entry
          folding for verification. Plain ES modules, no build step, no
          dependencies.
local/    server.js — Node stdlib HTTP server implementing the API with
          in-memory tables, and serving web/. This is the dev/test runtime.
worker/   worker.js — Cloudflare Worker entry with the same API.
          table-object.js — the TableObject Durable Object (one per table):
          persists the current state AND the ledger in DO storage and loads
          the state directly on wake.
          schema.sql — D1 directory schema (setups + tables listing only).
          (wrangler.toml lives at the app root — see DEPLOY.md.)
web/      The front end: index.html + app.js + style.css. Vanilla JS,
          fully generic — it renders whatever components a setup created.
test/     e2e.js — scripted end-to-end test; runs against the local server
          by default, or against `wrangler dev` when BGS_BASE_URL is set.
```

## How it maps to the Cloudflare shape

| Local slice | Cloudflare |
|---|---|
| `local/server.js` routes | `worker/worker.js` routes (identical API) |
| In-memory `Map` of tables | One `TableObject` Durable Object per table, addressed by table id |
| Runtime held in a JS object | Current state + ledger persisted in DO storage; state loaded directly on wake |
| Bundled JSON in `setups/` | Same JSON imported by the Worker; later a D1 `setups` table |
| (nothing) | D1 keeps only the directory: which setups/tables exist (schema.sql) |
| Browser polling `/events?since=N` | Identical — polling is the design's sync transport, not a local-only shortcut |

To deploy: see **DEPLOY.md** — log in with Wrangler, create the D1
database, put its id in the app-root `wrangler.toml`, apply
`worker/schema.sql` remotely, and `wrangler deploy`. One deployment ships
the API and the front end together: `web/` is served by Workers Static
Assets from the same Worker. The Cloudflare shape is verified locally —
`wrangler dev` (Miniflare) runs it with no account, and the e2e suite
passes against it via `BGS_BASE_URL` (see "Run the test").

## The API (identical on both servers)

```
POST /api/tokens                       { username } → 201 { username, token }
                                       (token shown ONCE; only its SHA-256
                                       hash is stored — D1 `api_tokens` on
                                       the Worker, in-memory locally.
                                       Re-issuing revokes the previous token.
                                       Presenting `Authorization: Bearer
                                       <token>` pins actor/?as= to that
                                       username: a mismatch is 403, an
                                       unknown token 401. No token = the
                                       original trusting behaviour.)
GET  /api/tables                       → { tables: [ { tableId, setupId,
                                         setupName, gmMode, gmUsername,
                                         players, openEntry, pendingCount } ] }
                                         (the directory the GM connector's
                                         list_tables wraps)
POST /api/tables                       { setupId } or { setup }, plus —
                                       for a GM-run table — { gm: true,
                                       gmUsername, brief }
                                       → 201 { tableId }
GET  /api/tables/:id                   → current state summary (seats,
                                         components, pieces, markers, counts,
                                         ledger bookkeeping) — served from
                                         the stored state, never folded.
                                         On a GM table also: gmMode,
                                         gmUsername, brief, and the pending
                                         entries visible to ?as=<username>
GET  /api/tables/:id/ledger            → { entries: [ { seq, actor, prevState,
                                         actions, openedAt, closedAt,
                                         closedBy, open, admin? } ],
                                         pending: [entries visible to ?as=] }
GET  /api/tables/:id/events?since=N    → { events: [actions with seq > N],
                                         latest, pendingVersion }
                                         (flattened across entries; each
                                         action carries its entrySeq;
                                         pending actions never appear)
POST /api/tables/:id/events            { type, actor, payload, idempotencyKey }
                                       → 200 { seq, entrySeq, duplicate }
                                       | 200 { pending: true, pendingId }
                                         (a non-GM movement on a GM table)
                                       | 400 { error }
POST /api/tables/:id/end-turn          { actor, idempotencyKey }
                                       → 200 { closedEntrySeq, duplicate }
                                       | 200 { closedPendingId } (GM table:
                                         submits the player's pending turn)
POST /api/tables/:id/approve-turn      { actor, pendingId, idempotencyKey }
                                       (GM only)
                                       → 200 { approvedEntrySeq, duplicate } | 400
POST /api/tables/:id/reject-turn       { actor, pendingId, text, idempotencyKey }
                                       (GM only)
                                       → 200 { rejectedPendingId, duplicate } | 400
POST /api/tables/:id/undo              { actor }
                                       → 200 { revertedEntrySeq } | 400
```

Reads accept `?as=<username>`: it changes nothing about the public state
or ledger — it only decides which pending entries (GM tables) the reader
may see: their own, or all of them for the GM.

Movement types: `component_added` `{component}`, `piece_spawned`
`{fromSupply | piece, to}`, `piece_moved` `{pieceId, to}` (the stored action
also records `from`), `piece_removed` `{pieceId}`, `counter_changed`
`{counterId, delta | value}`, `marker_set` `{key, value}`, `annotation`
`{text}`, `seat_claimed` `{seat, username}`. A location is
`{component, cell}` for a grid or `{component, x, y}` for a free zone.
Re-sending a movement with the same `idempotencyKey` returns the original
`seq`/`entrySeq` and appends nothing.

## What this slice deliberately simplifies (vs. the design docs)

- **Component subset.** Grids, free zones, supplies and counters exist; no
  cards, dice, tracks, tiles or staged pools yet. The setup format and the
  movement vocabulary have room for them; the renderers don't.
- **Table-side GM mechanics are in, and so is the GM connector** (built
  locally 14 Dec 2026, not yet deployed): token issuance (below) plus the
  CLI + connector doc at `~/workspace/custom-connectors/custom.boardgamesandbox/`
  — see `../gm-connector-design.md` for status, including the live deploy
  and secure credential registration still pending. A human GM uses the
  same page: pending turns appear in the Game master panel with
  Approve / Reject buttons and a pass-play control.
- **Optional token auth.** By default there is still no auth: a username
  is claimed per table and the server trusts the `actor` field to match
  it. But `POST /api/tokens` issues a per-username bearer token (only its
  SHA-256 hash is stored), and a request presenting one is pinned to that
  username — it cannot act or read-as anyone else. That is how the GM
  connector authenticates as the GM.
- **Polling is fixed at ~3s** in the page (the docs describe adaptive
  intervals/pausing when hidden; not implemented yet).
- **Durable Object persistence uses DO key/value storage** for the state
  and ledger rather than the object's SQLite tables; fine at this size.
- **No snapshots beyond prevState.** Each ledger entry already snapshots
  the state at its turn's start, which is the only snapshot the design
  currently needs.
