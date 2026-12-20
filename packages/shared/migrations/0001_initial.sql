-- First migration. It runs as the database owner, never as the app.
--
-- Two ideas protect customer separation here:
--   1. Row-level security: every row is compared with the owner set for the transaction.
--   2. Foreign keys that include owner_id: a row cannot point at another owner's bot or
--      document. Normal foreign-key checks ignore row-level security, so this is needed.
--
-- The role "app_user" must already exist (docker/postgres/init-app-user.sh creates it).
-- Permissions below are only what is needed so far. Later stages add more on purpose.

CREATE FUNCTION current_owner_id() RETURNS uuid
  LANGUAGE sql STABLE
  RETURN nullif(current_setting('app.owner_id', true), '')::uuid;

CREATE TABLE owners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Clerk keeps the password and the second factor. We store only Clerk's user id.
  clerk_user_id text NOT NULL UNIQUE CHECK (clerk_user_id <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);

CREATE TABLE allowed_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  -- An exact origin such as https://shop.example.com. No path and no wildcard.
  -- Plain http is accepted only for localhost, for development.
  origin text NOT NULL CHECK (
    origin ~ '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$'
    OR origin ~ '^http://localhost(:[0-9]{1,5})?$'
  ),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'revoked')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, origin),
  CHECK (status <> 'verified' OR verified_at IS NOT NULL),
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id),
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);

CREATE TABLE document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  -- A random name in file storage, never the name of the uploaded file.
  storage_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'uploaded'
    CHECK (status IN ('uploaded', 'processing', 'ready', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version),
  FOREIGN KEY (owner_id, document_id) REFERENCES documents (owner_id, id) ON DELETE CASCADE
);

CREATE TABLE credit_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('free', 'purchase')),
  credits integer NOT NULL CHECK (credits > 0),
  remaining integer NOT NULL CHECK (remaining BETWEEN 0 AND credits),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);
CREATE INDEX credit_batches_spend_order ON credit_batches (owner_id, expires_at) WHERE remaining > 0;

CREATE TABLE credit_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('grant', 'reserve', 'spend', 'refund', 'expire')),
  -- The change to the balance. A spend is 0 because the reserve already took the credit.
  amount integer NOT NULL,
  -- The same event sent twice has the same key, so it is stored once.
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, idempotency_key),
  CHECK (
    (kind IN ('grant', 'refund') AND amount > 0)
    OR (kind IN ('reserve', 'expire') AND amount < 0)
    OR (kind = 'spend' AND amount = 0)
  ),
  FOREIGN KEY (owner_id, batch_id) REFERENCES credit_batches (owner_id, id) ON DELETE CASCADE
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$'),
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_owner_time ON audit_log (owner_id, created_at);

CREATE INDEX allowed_sites_owner ON allowed_sites (owner_id, bot_id);
CREATE INDEX documents_owner ON documents (owner_id, bot_id);
CREATE INDEX document_versions_owner ON document_versions (owner_id, document_id);

-- Row-level security. FORCE applies it to the table owner too, not only to app_user.
ALTER TABLE owners ENABLE ROW LEVEL SECURITY;
ALTER TABLE owners FORCE ROW LEVEL SECURITY;
CREATE POLICY own_row ON owners
  USING (clerk_user_id = current_setting('app.clerk_user_id', true))
  WITH CHECK (clerk_user_id = current_setting('app.clerk_user_id', true));

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'bots', 'allowed_sites', 'documents', 'document_versions',
    'credit_batches', 'credit_ledger', 'audit_log'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY own_rows ON %I USING (owner_id = current_owner_id())
       WITH CHECK (owner_id = current_owner_id())',
      table_name
    );
  END LOOP;
END $$;

-- What the running app may do. Anything not listed is refused by PostgreSQL.
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT ON owners TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON bots, documents, document_versions TO app_user;
-- The app can add a website but cannot mark it as verified. Stage 3 adds that step.
GRANT SELECT, DELETE ON allowed_sites TO app_user;
GRANT INSERT (owner_id, bot_id, origin) ON allowed_sites TO app_user;
-- The app can read credits but cannot create them. Stage 4 adds that step.
GRANT SELECT ON credit_batches, credit_ledger TO app_user;
-- History can be added and read, never changed.
GRANT SELECT, INSERT ON audit_log TO app_user;
