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
  updated_at       INTEGER NOT NULL DEFAULT 0   -- epoch ms the stamp was written
);
