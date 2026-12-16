-- Rebuilds messages to allow the 'spam' folder. attachments is rebuilt too:
-- dropping messages while attachments references it would cascade-delete every attachment row.
CREATE TABLE messages_new (
  id TEXT PRIMARY KEY,
  folder TEXT NOT NULL CHECK (folder IN ('inbox', 'sent', 'archive', 'trash', 'spam')),
  message_id TEXT,
  in_reply_to TEXT,
  thread_id TEXT NOT NULL,
  from_addr TEXT NOT NULL,
  from_name TEXT,
  to_json TEXT NOT NULL,
  cc_json TEXT NOT NULL,
  subject TEXT NOT NULL,
  snippet TEXT NOT NULL,
  text TEXT,
  html TEXT,
  raw_key TEXT NOT NULL,
  size INTEGER NOT NULL,
  has_attachments INTEGER NOT NULL DEFAULT 0,
  is_read INTEGER NOT NULL DEFAULT 0,
  is_starred INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  refs TEXT,
  dmarc TEXT
);
INSERT INTO messages_new (id, folder, message_id, in_reply_to, thread_id, from_addr, from_name, to_json, cc_json, subject,
  snippet, text, html, raw_key, size, has_attachments, is_read, is_starred, created_at, refs, dmarc)
SELECT id, folder, message_id, in_reply_to, thread_id, from_addr, from_name, to_json, cc_json, subject,
  snippet, text, html, raw_key, size, has_attachments, is_read, is_starred, created_at, refs, dmarc
FROM messages;

CREATE TABLE attachments_new (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES messages_new (id) ON DELETE CASCADE,
  filename TEXT,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  r2_key TEXT NOT NULL
);
INSERT INTO attachments_new SELECT id, message_id, filename, content_type, size, r2_key FROM attachments;

DROP TABLE attachments;
DROP TABLE messages;
ALTER TABLE messages_new RENAME TO messages;
ALTER TABLE attachments_new RENAME TO attachments;

CREATE INDEX messages_folder_created ON messages (folder, created_at DESC);
CREATE INDEX messages_thread ON messages (thread_id);
CREATE INDEX messages_message_id ON messages (message_id);
CREATE INDEX attachments_message ON attachments (message_id);

CREATE TRIGGER messages_search_insert AFTER INSERT ON messages BEGIN
  INSERT INTO search (id, subject, sender, recipients, body)
  VALUES (new.id, new.subject, COALESCE(new.from_name, '') || ' ' || new.from_addr, new.to_json || ' ' || new.cc_json,
          COALESCE(new.text, new.html, new.snippet));
END;

CREATE TRIGGER messages_search_delete AFTER DELETE ON messages BEGIN
  DELETE FROM search WHERE id = old.id;
END;

CREATE TABLE blocked (address TEXT PRIMARY KEY);
