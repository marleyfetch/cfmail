ALTER TABLE drafts ADD COLUMN status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'held', 'sending', 'failed'));
ALTER TABLE drafts ADD COLUMN error TEXT;
