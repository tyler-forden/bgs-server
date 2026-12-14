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
