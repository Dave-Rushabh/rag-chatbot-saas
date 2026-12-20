-- Websites that tried to show an owner's chat without being on the owner's list, for example
-- with a copied script tag. One row for each website, with a counter. Nothing about the visitor
-- is stored.
CREATE TABLE blocked_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  origin text NOT NULL
    CHECK (char_length(origin) <= 260 AND origin ~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?$'),
  tries integer NOT NULL DEFAULT 1,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, origin),
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX blocked_sites_owner ON blocked_sites (owner_id, last_seen);

ALTER TABLE blocked_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE blocked_sites FORCE ROW LEVEL SECURITY;
CREATE POLICY own_rows ON blocked_sites
  USING (owner_id = current_owner_id()) WITH CHECK (owner_id = current_owner_id());
GRANT SELECT, INSERT, DELETE ON blocked_sites TO app_user;
GRANT UPDATE (tries, last_seen) ON blocked_sites TO app_user;

-- The regular cleanup now also removes websites that have not tried for 30 days.
CREATE OR REPLACE FUNCTION delete_old_conversations() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  old_replies integer;
  old_messages integer;
  old_sites integer;
BEGIN
  DELETE FROM public.replies WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS old_replies = ROW_COUNT;
  DELETE FROM public.contact_messages WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS old_messages = ROW_COUNT;
  DELETE FROM public.blocked_sites WHERE last_seen < now() - interval '30 days';
  GET DIAGNOSTICS old_sites = ROW_COUNT;
  RETURN old_replies + old_messages + old_sites;
END $$;
