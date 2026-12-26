CREATE TABLE identities (
  address TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0
);
