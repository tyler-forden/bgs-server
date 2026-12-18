-- Board Game Sandbox — D1 schema (directory data only).
--
-- D1 holds the *directory*: which setups exist and which tables exist, so a
-- lobby can list them. A table's actual data — its current state AND its
-- per-turn ledger — lives in that table's Durable Object (see
-- table-object.js): the state as a first-class stored object, the ledger as
-- the history/verification record. Keeping the hot, strongly-ordered
-- per-table data in the DO and the cold listing data in D1 is what keeps
-- both inside the free tier comfortably.
--
-- Apply with:  wrangler d1 execute bgs --file=worker/schema.sql

CREATE TABLE IF NOT EXISTS setups (
  id          TEXT PRIMARY KEY,        -- e.g. 'tic-tac-toe'
  name        TEXT NOT NULL,
  setup       TEXT NOT NULL,           -- the setup JSON (generic setup script), as text
  updated_at  INTEGER NOT NULL         -- epoch ms
);

CREATE TABLE IF NOT EXISTS tables (
  id          TEXT PRIMARY KEY,        -- e.g. 't-3f9a1c2e' (also the DO name)
  setup_id    TEXT NOT NULL REFERENCES setups(id),
  setup_name  TEXT NOT NULL,
  created_at  INTEGER NOT NULL         -- epoch ms
);

-- Seating is username-based (unique per table, no accounts), and the seat
-- claims themselves are actions in the table's ledger — so there is
-- deliberately no users table.

-- API tokens (for the Muse GM connector): one row per username, holding
-- ONLY the SHA-256 hash of the token issued by POST /api/tokens. The
-- plaintext token is returned once at issuance and never stored or logged.
-- Issuing a new token for a username replaces the row (revoking the old).
-- Setup editor drafts (future-features item 3c, chunk 1, 18 Dec 2026):
-- one DRAFT setup per (setup, username) — the editor's working copy.
-- A draft is inert: table creation always reads the bundled setup,
-- never this table; publishing a draft is a later chunk. Drafts are
-- presentation-only by construction — the save endpoint re-validates
-- the draft with the engine's validateSetup AND refuses any diff
-- against the bundled base outside the presentation allowlist
-- (shared/setup-diff.js: component geometry, displayName, declared
-- colour; ids, types, counts and every gameplay property locked).
CREATE TABLE IF NOT EXISTS setup_drafts (
  setup_id    TEXT NOT NULL,           -- e.g. 'splendor'
  username    TEXT NOT NULL,           -- the editor's player name (localStorage 'bgs-username')
  draft       TEXT NOT NULL,           -- the draft setup JSON, as text
  updated_at  INTEGER NOT NULL,        -- epoch ms
  PRIMARY KEY (setup_id, username)
);

-- Setup editor, chunk 3 (item 3c): PUBLISHED setup overrides. One row
-- per setup whose editor draft has been deliberately published: table
-- creation resolves this row when it exists, else the bundled setup.
-- The publish re-runs the full draft gate (validateSetup + the
-- presentation-only diff against the then-current resolved base +
-- validateViewsSplit), so an override is always a setup a draft save
-- would have accepted. Existing tables never read this table — a
-- table's setup snapshots into its object at creation — so publishing
-- or reverting can only ever change FUTURE tables. Deleting the row
-- ("revert to bundled") makes the bundled setup live again.
CREATE TABLE IF NOT EXISTS setup_overrides (
  setup_id    TEXT PRIMARY KEY,        -- e.g. 'splendor'
  setup       TEXT NOT NULL,           -- the published setup JSON, as text
  updated_at  INTEGER NOT NULL,        -- epoch ms of the publish
  by_user     TEXT NOT NULL            -- the publisher's player name
);

CREATE TABLE IF NOT EXISTS api_tokens (
  username    TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL,
  created_at  INTEGER NOT NULL         -- epoch ms
);

-- Push subscriptions (Phase 2, 16 Dec 2026): USER-level, keyed by the
-- endpoint (one per browser/profile). A push subscription is
-- anonymous, so the client registers it under the username it plays
-- as; several rows can share a username (phone, tablet) and all
-- receive that user's pings. There is deliberately NO table binding
-- here — which table an event belongs to comes from the event; the
-- server looks up the recipient username's rows at send time.
-- Turning notifications off deletes the row (and unsubscribes in the
-- browser); dead endpoints (404/410 from the push service) are
-- pruned at send time.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint    TEXT PRIMARY KEY,        -- the push service endpoint URL
  username    TEXT NOT NULL,           -- the player this device plays as
  p256dh      TEXT NOT NULL,           -- subscription encryption public key (base64url)
  auth        TEXT NOT NULL,           -- subscription auth secret (base64url)
  created_at  INTEGER NOT NULL         -- epoch ms
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_username
  ON push_subscriptions (username);

-- Table stamps (15 Dec 2026): one row per table carrying ONLY public
-- metadata — the table's version (event_count), activity time, pending
-- count/version, GM facts, whose turn it is, who is seated, and (since
-- simultaneous phases, 15 Dec 2026) the awaiting list: the usernames
-- still to act in a declared phase, '[]' when a phase's submissions
-- are all in, NULL when no phase is active. Existing databases gain
-- that column with:
--   ALTER TABLE table_stamps ADD COLUMN awaiting TEXT; A
-- table's Durable Object rewrites its stamp after every mutation, so
-- the Worker can answer the two hot read paths WITHOUT waking the
-- object: the tables directory (GET /api/tables) and the client's
-- no-change poll (GET /api/tables/:id/sync). NO game state and NO
-- piece data ever lands here — stamps are safe to serve to anyone;
-- per-viewer redaction stays in the Durable Object, which remains the
-- only source of state. A missing stamp means "ask the object" (and
-- the answer backfills the stamp), never "the table is gone".
-- GM manager (Workstream A, option B): one row per GM table recording
-- whether the table NEEDS a GM right now and, when one is working it,
-- the lease they hold. The table's Durable Object recomputes the need
-- columns from its own runtime on every mutation (shared/gm-manager.js
-- holds the rules): need exists only while (a) a submitted turn awaits
-- a ruling, (b) a declared simultaneous phase has submissions awaiting
-- a ruling, or (c) the game is unstarted and a seated player has
-- pressed Start (the declared ready-to-start state, any seat count)
-- — and clears only when that work resolves, never by time passing.
-- A finished table (winner declared) never needs a GM again.
-- The lease columns are written ONLY by the manager endpoints
-- (claim / heartbeat / release in worker.js): a lease is live while
-- lease_expires_at > now (TTL 120s); an expired lease makes the table
-- claimable again at the highest priority and never clears need.
-- Non-GM tables get no row (a row is deleted if a table is deleted).
CREATE TABLE IF NOT EXISTS gm_manager (
  table_id         TEXT PRIMARY KEY,   -- e.g. 't-3f9a1c2e' (also the DO name)
  needs_gm         INTEGER NOT NULL DEFAULT 0,
  reason           TEXT,               -- 'pending_turn' | 'phase' | 'startable' | NULL
  pending_id       TEXT,               -- earliest pending turn awaiting a ruling
  pending_ids      TEXT NOT NULL DEFAULT '[]',  -- JSON array of every such pending id
  pending_version  INTEGER NOT NULL DEFAULT 0,  -- the DO pendingVersion the need is tied to
  pending_since    INTEGER,            -- epoch ms the pending work first waited (or, for startable, last activity)
  player_count     INTEGER NOT NULL DEFAULT 0,  -- filled seats (the startable input)
  last_activity_at INTEGER,            -- epoch ms of the table's latest action
  gm_username      TEXT,               -- the table's GM username
  lease_owner      TEXT,               -- token username holding the lease
  lease_id         TEXT,               -- random lease identifier (the claim secret)
  lease_expires_at INTEGER,            -- epoch ms; live while > now
  heartbeat_at     INTEGER,            -- epoch ms of the last claim/heartbeat
  claimed_at       INTEGER,            -- epoch ms the current lease was granted
  updated_at       INTEGER NOT NULL DEFAULT 0   -- epoch ms the need columns were last recomputed
);
CREATE INDEX IF NOT EXISTS idx_gm_manager_needs
  ON gm_manager (needs_gm, lease_expires_at);

CREATE TABLE IF NOT EXISTS table_stamps (
  table_id         TEXT PRIMARY KEY,   -- e.g. 't-3f9a1c2e' (also the DO name)
  setup_id         TEXT,
  setup_name       TEXT,
  gm_mode          INTEGER NOT NULL DEFAULT 0,
  gm_username      TEXT,
  players          TEXT NOT NULL DEFAULT '[]',  -- JSON array of seated usernames
  player_count     INTEGER NOT NULL DEFAULT 0,
  current_turn     TEXT,               -- markers.current_turn, or NULL
  awaiting         TEXT,               -- JSON array: the phase's still-to-act usernames; '[]' = a declared phase with every submission in; NULL = no phase
  open_entry       TEXT,               -- JSON {seq, actor, actionCount}, or NULL
  pending_count    INTEGER NOT NULL DEFAULT 0,
  pending_version  INTEGER NOT NULL DEFAULT 0,
  event_count      INTEGER NOT NULL DEFAULT 0,  -- the version: actions applied
  last_activity_at INTEGER,            -- epoch ms of the latest action
  -- The declared table lifecycle (18 Dec 2026): ready_to_start is the
  -- Start press's marker; started is EVER started (a turn marker set
  -- at any point in the game's history — it stays 1 after the ending
  -- ruling clears current_turn); finished is the winner marker being
  -- set. The stamp carries all three so the GM manager's backfill
  -- judges a table by the same facts the object does, instead of
  -- approximating "started" from the turn marker of the moment (the
  -- approximation that resurrected finished games as startable).
  -- Existing databases gain the columns with:
  --   ALTER TABLE table_stamps ADD COLUMN started INTEGER NOT NULL DEFAULT 0;
  --   ALTER TABLE table_stamps ADD COLUMN finished INTEGER NOT NULL DEFAULT 0;
  --   ALTER TABLE table_stamps ADD COLUMN ready_to_start INTEGER NOT NULL DEFAULT 0;
  started          INTEGER NOT NULL DEFAULT 0,
  finished         INTEGER NOT NULL DEFAULT 0,
  ready_to_start   INTEGER NOT NULL DEFAULT 0,
  updated_at       INTEGER NOT NULL DEFAULT 0   -- epoch ms the stamp was written
);
