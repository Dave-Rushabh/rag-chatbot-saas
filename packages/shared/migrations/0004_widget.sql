-- Stage 3: the chat on customers' websites.

ALTER TABLE bots
  ADD COLUMN color text NOT NULL DEFAULT '#0b6b4a' CHECK (color ~ '^#[0-9a-f]{6}$'),
  ADD COLUMN greeting text NOT NULL DEFAULT 'Hello! Ask me a question.'
    CHECK (char_length(greeting) BETWEEN 1 AND 200),
  -- A choice from a fixed list. Free text would let an owner rewrite the model's rules.
  ADD COLUMN tone text NOT NULL DEFAULT 'friendly' CHECK (tone IN ('friendly', 'formal', 'brief')),
  ADD COLUMN daily_replies integer NOT NULL DEFAULT 200 CHECK (daily_replies BETWEEN 0 AND 10000),
  ADD COLUMN logo_key uuid UNIQUE,
  ADD COLUMN logo_type text CHECK (logo_type IN ('image/png', 'image/jpeg', 'image/webp')),
  ADD CHECK ((logo_key IS NULL) = (logo_type IS NULL));

-- The owner proves control of a website by publishing this random value there.
ALTER TABLE allowed_sites
  ADD COLUMN verification_token text NOT NULL
    DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

-- Now there is code that checks a website, so the app may store the result.
GRANT UPDATE (status, verified_at) ON allowed_sites TO app_user;

-- A public key names one bot. It is not a secret and gives no other permission.
CREATE TABLE widget_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  public_key text NOT NULL UNIQUE CHECK (public_key ~ '^pub_[A-Za-z0-9]{32}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX widget_keys_owner ON widget_keys (owner_id, bot_id);

ALTER TABLE widget_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE widget_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON widget_keys
  USING (owner_id = current_owner_id()) WITH CHECK (owner_id = current_owner_id());
GRANT SELECT, INSERT ON widget_keys TO app_user;
-- A key can be cancelled. Its text and bot can never change.
GRANT UPDATE (revoked_at) ON widget_keys TO app_user;

-- A visitor is not signed in, so the owner is not known yet. This function is the only way to
-- get from a public key to an owner. It returns two ids for one exact, active key, and nothing
-- else. SECURITY DEFINER lets it look past row-level security for this one question.
CREATE FUNCTION find_widget(wanted_key text)
  RETURNS TABLE (owner_id uuid, bot_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $$
  SELECT k.owner_id, k.bot_id FROM public.widget_keys k
  WHERE k.public_key = wanted_key AND k.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION find_widget(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_widget(text) TO app_user;
