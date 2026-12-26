CREATE TABLE deliveries (
  message_id TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'deferred', 'delivered', 'complained', 'bounced', 'failed', 'rejected')),
  detail TEXT,
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (message_id, recipient)
);
