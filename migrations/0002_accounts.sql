-- Profiles, preferences, the mail outbox, and the pending changes that need a second step.
-- Applied with: bun run schema   (wrangler d1 migrations apply)
-- Each statement here runs once, in order; wrangler remembers which migrations are done.

ALTER TABLE accounts ADD COLUMN username TEXT;
ALTER TABLE accounts ADD COLUMN display_name TEXT;
ALTER TABLE accounts ADD COLUMN prefs TEXT NOT NULL DEFAULT '{}';
ALTER TABLE accounts ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC';
-- The last time a signed-in device saved progress. Drives "come back" emails.
ALTER TABLE accounts ADD COLUMN last_active INTEGER;
-- When the next practice reminder and the next weekly summary are due, worked out in the learner's own time zone.
ALTER TABLE accounts ADD COLUMN next_remind_at INTEGER;
ALTER TABLE accounts ADD COLUMN next_weekly_at INTEGER;
-- How many "come back" emails went out since the learner was last here (at most 2, then none until they return).
ALTER TABLE accounts ADD COLUMN comeback_sent INTEGER NOT NULL DEFAULT 0;
-- Set when the address bounced or complained: learning emails stop, security emails still try.
ALTER TABLE accounts ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS accounts_username ON accounts(username);
CREATE INDEX IF NOT EXISTS accounts_remind ON accounts(next_remind_at) WHERE next_remind_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS accounts_weekly ON accounts(next_weekly_at) WHERE next_weekly_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS accounts_idle ON accounts(last_active) WHERE last_active IS NOT NULL;

ALTER TABLE devices ADD COLUMN label TEXT NOT NULL DEFAULT 'A device';
ALTER TABLE devices ADD COLUMN country TEXT;

-- A small summary the app sends with progress (counts, next mission, finished stages), so emails can speak about the course
-- without the server knowing the course.
ALTER TABLE progress ADD COLUMN digest TEXT;

-- Every email except the sign-in code goes through here: written first, sent after, retried if it fails, and never sent twice
-- (dedupe_key is unique). Sent rows lose their data, since it may hold a link that works once.
CREATE TABLE IF NOT EXISTS outbox (
  id         TEXT PRIMARY KEY,
  account_id TEXT,
  kind       TEXT NOT NULL,
  to_email   TEXT NOT NULL,
  data       TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  status     TEXT NOT NULL DEFAULT 'pending',
  attempts   INTEGER NOT NULL DEFAULT 0,
  send_after INTEGER NOT NULL,
  claimed_at INTEGER,
  sent_at    INTEGER,
  error      TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(status, send_after);
CREATE INDEX IF NOT EXISTS outbox_account ON outbox(account_id, created_at);

-- A new address waiting for its code. Only one per account.
CREATE TABLE IF NOT EXISTS email_changes (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  new_email  TEXT NOT NULL,
  hash       TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  tries      INTEGER NOT NULL DEFAULT 0
);

-- For seven days after an address changes, the old address can undo it.
CREATE TABLE IF NOT EXISTS reverts (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  old_email  TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Accounts that existed before this count from their creation.
UPDATE accounts SET last_active = created_at WHERE last_active IS NULL;
