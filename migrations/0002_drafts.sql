CREATE TABLE drafts (
  id TEXT PRIMARY KEY,
  from_addr TEXT NOT NULL,
  to_list TEXT NOT NULL DEFAULT '',
  cc_list TEXT NOT NULL DEFAULT '',
  bcc_list TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  reply_to TEXT,
  forwards_files INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX drafts_updated ON drafts (updated_at DESC);
