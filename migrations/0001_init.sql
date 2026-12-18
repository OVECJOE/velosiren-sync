-- Velosiren sync. Run once per database: bunx wrangler d1 execute velosiren-sync --remote --file=schema.sql
-- Everything here is safe to run again.

CREATE TABLE IF NOT EXISTS accounts (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

-- One live sign-in code per address, kept as a keyed hash. The key is a hash of the address, so no address sits here.
CREATE TABLE IF NOT EXISTS codes (
  key        TEXT PRIMARY KEY,
  hash       TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  tries      INTEGER NOT NULL DEFAULT 0
);

-- A signed-in phone or laptop. Only a hash of its token is kept, so a copy of this table cannot sign anyone in.
CREATE TABLE IF NOT EXISTS devices (
  id         TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_seen  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS devices_account ON devices(account_id);

CREATE TABLE IF NOT EXISTS progress (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  version    INTEGER NOT NULL DEFAULT 0
);

-- Counters for slowing down anyone who asks too often. Keys are hashes, never addresses or network numbers.
CREATE TABLE IF NOT EXISTS limits (
  key      TEXT PRIMARY KEY,
  n        INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
