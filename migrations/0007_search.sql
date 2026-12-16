CREATE VIRTUAL TABLE search USING fts5(id UNINDEXED, subject, sender, recipients, body, tokenize = 'unicode61 remove_diacritics 2');

INSERT INTO search (id, subject, sender, recipients, body)
SELECT id, subject, COALESCE(from_name, '') || ' ' || from_addr, to_json || ' ' || cc_json, COALESCE(text, html, snippet)
FROM messages;

CREATE TRIGGER messages_search_insert AFTER INSERT ON messages BEGIN
  INSERT INTO search (id, subject, sender, recipients, body)
  VALUES (new.id, new.subject, COALESCE(new.from_name, '') || ' ' || new.from_addr, new.to_json || ' ' || new.cc_json,
          COALESCE(new.text, new.html, new.snippet));
END;

CREATE TRIGGER messages_search_delete AFTER DELETE ON messages BEGIN
  DELETE FROM search WHERE id = old.id;
END;
