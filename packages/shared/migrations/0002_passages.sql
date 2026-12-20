-- Stage 1: text passages of uploaded documents, with a vector for each one.

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE documents ADD UNIQUE (owner_id, bot_id, id);

ALTER TABLE document_versions
  ADD COLUMN page_count integer CHECK (page_count > 0),
  -- A short code that the dashboard turns into a sentence. Never an internal error message.
  ADD COLUMN failure text CHECK (
    failure IN ('unreadable', 'encrypted', 'too_many_pages', 'too_much_text', 'no_text', 'too_slow', 'internal')
  ),
  ADD CHECK ((status = 'failed') = (failure IS NOT NULL)),
  ADD UNIQUE (owner_id, document_id, id);

CREATE TABLE passages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  document_id uuid NOT NULL,
  version_id uuid NOT NULL,
  page integer NOT NULL CHECK (page > 0),
  content text NOT NULL CHECK (content <> ''),
  -- Vectors of two different models cannot be compared, so each row names its model.
  embedding_model text NOT NULL,
  embedding vector(768) NOT NULL,
  -- Both keys include the owner, so a passage cannot belong to another owner's document.
  FOREIGN KEY (owner_id, bot_id, document_id)
    REFERENCES documents (owner_id, bot_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, document_id, version_id)
    REFERENCES document_versions (owner_id, document_id, id) ON DELETE CASCADE
);
CREATE INDEX passages_bot ON passages (owner_id, bot_id, embedding_model);
CREATE INDEX passages_version ON passages (owner_id, document_id, version_id);
-- No vector index on purpose. Each bot has few passages, so comparing all of them is fast
-- and exact. An approximate index could miss passages when it is combined with the owner filter.

ALTER TABLE passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE passages FORCE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON passages
  USING (owner_id = current_owner_id()) WITH CHECK (owner_id = current_owner_id());

GRANT SELECT, INSERT, DELETE ON passages TO app_user;
