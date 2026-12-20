-- Stage 4: credits, payments, stored replies and the owner's own answers.
--
-- The app's role still cannot write credits directly. It can only call the functions below.
-- Each one does a single, complete step, and a repeated call changes nothing. They are
-- SECURITY DEFINER, which skips row-level security, so each one names the owner itself.

CREATE TABLE plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  price_paise integer NOT NULL CHECK (price_paise >= 0),
  credits integer NOT NULL CHECK (credits > 0),
  valid_days integer NOT NULL CHECK (valid_days > 0)
);
-- Example prices, to show how it could work. They are not tested on a market.
INSERT INTO plans VALUES
  ('free', 'Free', 0, 100, 14),
  ('starter', 'Starter', 99900, 1000, 30),
  ('growth', 'Growth', 399900, 5000, 30),
  ('business', 'Business', 1499900, 20000, 30);
GRANT SELECT ON plans TO app_user;

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES plans (id) CHECK (plan_id <> 'free'),
  provider text NOT NULL CHECK (provider IN ('fake', 'razorpay')),
  -- The provider's own number for this payment.
  order_id text UNIQUE,
  -- Copied from the plan, so a later price change does not change an old payment.
  price_paise integer NOT NULL,
  credits integer NOT NULL,
  valid_days integer NOT NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_owner ON payments (owner_id, created_at);

-- What the bot said, for the owner's dashboard. Deleted after 30 days.
CREATE TABLE replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  session_id uuid NOT NULL,
  question text NOT NULL CHECK (char_length(question) <= 500),
  answer text CHECK (char_length(answer) <= 4000),
  helpful boolean,
  -- The owner has dealt with it.
  done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX replies_owner ON replies (owner_id, created_at);

-- Answers that the owner wrote. They are searched together with the documents.
CREATE TABLE owner_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  question text NOT NULL CHECK (char_length(question) BETWEEN 3 AND 500),
  answer text NOT NULL CHECK (char_length(answer) BETWEEN 1 AND 1000),
  embedding_model text NOT NULL,
  embedding vector(768) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX owner_answers_bot ON owner_answers (owner_id, bot_id);

-- A visitor can leave a message when the bot has no credits. Deleted after 30 days.
CREATE TABLE contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
  bot_id uuid NOT NULL,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, bot_id) REFERENCES bots (owner_id, id) ON DELETE CASCADE
);
CREATE INDEX contact_messages_owner ON contact_messages (owner_id, created_at);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['payments', 'replies', 'owner_answers', 'contact_messages'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY own_rows ON %I USING (owner_id = current_owner_id())
       WITH CHECK (owner_id = current_owner_id())',
      table_name
    );
  END LOOP;
END $$;

GRANT SELECT ON payments TO app_user;
GRANT SELECT, INSERT ON replies TO app_user;
GRANT UPDATE (helpful, done) ON replies TO app_user;
GRANT SELECT, INSERT, DELETE ON owner_answers TO app_user;
GRANT SELECT, INSERT, DELETE ON contact_messages TO app_user;

ALTER TABLE webhook_events DROP CONSTRAINT webhook_events_provider_check;
ALTER TABLE webhook_events
  ADD CONSTRAINT webhook_events_provider_check CHECK (provider IN ('clerk', 'fake', 'razorpay'));

-- The owner of the running transaction, or an error. Used by the functions below.
CREATE FUNCTION required_owner_id() RETURNS uuid
  LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF public.current_owner_id() IS NULL THEN RAISE EXCEPTION 'no owner set'; END IF;
  RETURN public.current_owner_id();
END $$;

-- Gives the free credits once. Returns false when the owner already had them.
CREATE FUNCTION grant_free_credits() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  owner uuid := public.required_owner_id();
  batch uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(owner::text, 1));
  IF EXISTS (
    SELECT FROM public.credit_ledger WHERE owner_id = owner AND idempotency_key = 'welcome'
  ) THEN RETURN false; END IF;
  INSERT INTO public.credit_batches (owner_id, source, credits, remaining, expires_at)
    SELECT owner, 'free', credits, credits, now() + make_interval(days => valid_days)
    FROM public.plans WHERE id = 'free'
    RETURNING id INTO batch;
  INSERT INTO public.credit_ledger (owner_id, batch_id, kind, amount, idempotency_key)
    SELECT owner, batch, 'grant', credits, 'welcome' FROM public.credit_batches WHERE id = batch;
  RETURN true;
END $$;

-- Puts a reserved credit back, or marks it as spent. Only the first call for a reply counts.
CREATE FUNCTION settle_credit(reply uuid, spent boolean) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  owner uuid := public.required_owner_id();
  batch uuid;
BEGIN
  SELECT batch_id INTO batch FROM public.credit_ledger
    WHERE owner_id = owner AND idempotency_key = reply || ':reserve';
  IF batch IS NULL THEN RETURN false; END IF;
  INSERT INTO public.credit_ledger (owner_id, batch_id, kind, amount, idempotency_key)
    VALUES (
      owner, batch, CASE WHEN spent THEN 'spend' ELSE 'refund' END,
      CASE WHEN spent THEN 0 ELSE 1 END, reply || ':settle'
    )
    ON CONFLICT (owner_id, idempotency_key) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT spent THEN
    UPDATE public.credit_batches SET remaining = remaining + 1 WHERE id = batch;
  END IF;
  RETURN true;
END $$;

-- Takes one credit before the model is called, from the batch that expires first. Returns false
-- when there is none. The lock makes replies of one owner take turns here, for a moment only.
CREATE FUNCTION reserve_credit(reply uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  owner uuid := public.required_owner_id();
  batch uuid;
  lost text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(owner::text, 1));
  -- If the app stopped in the middle of a reply, its credit comes back here.
  FOR lost IN
    SELECT split_part(r.idempotency_key, ':', 1) FROM public.credit_ledger r
    WHERE r.owner_id = owner AND r.kind = 'reserve' AND r.created_at < now() - interval '10 minutes'
      AND r.created_at > now() - interval '2 days'
      AND NOT EXISTS (
        SELECT FROM public.credit_ledger s WHERE s.owner_id = owner
          AND s.idempotency_key = split_part(r.idempotency_key, ':', 1) || ':settle'
      )
  LOOP
    PERFORM public.settle_credit(lost::uuid, false);
  END LOOP;

  SELECT id INTO batch FROM public.credit_batches
    WHERE owner_id = owner AND remaining > 0 AND expires_at > now()
    ORDER BY expires_at, created_at, id LIMIT 1;
  IF batch IS NULL THEN RETURN false; END IF;
  INSERT INTO public.credit_ledger (owner_id, batch_id, kind, amount, idempotency_key)
    VALUES (owner, batch, 'reserve', -1, reply || ':reserve');
  UPDATE public.credit_batches SET remaining = remaining - 1 WHERE id = batch;
  RETURN true;
END $$;

-- Starts a payment. The price comes from the plans table, never from the request.
CREATE FUNCTION start_payment(wanted_plan text, wanted_provider text)
  RETURNS TABLE (payment_id uuid, price_paise integer, plan_name text)
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  WITH payment AS (
    INSERT INTO public.payments (owner_id, plan_id, provider, price_paise, credits, valid_days)
      SELECT public.required_owner_id(), id, wanted_provider, price_paise, credits, valid_days
      FROM public.plans WHERE id = wanted_plan AND id <> 'free'
      RETURNING id, plan_id, price_paise
  )
  SELECT payment.id, payment.price_paise, plans.name
  FROM payment JOIN public.plans ON plans.id = payment.plan_id
$$;

-- Stores the provider's number for a payment, once.
CREATE FUNCTION set_payment_order(payment uuid, provider_order text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.payments SET order_id = provider_order
    WHERE id = payment AND owner_id = public.required_owner_id() AND order_id IS NULL;
  RETURN FOUND;
END $$;

-- Gives the credits for a payment that the provider confirmed. The API calls this only after it
-- has checked the signature. Repeated messages, unknown orders and wrong amounts give nothing.
CREATE FUNCTION confirm_payment(
  from_provider text, message_id text, provider_order text, paid_paise integer
) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  payment public.payments;
  batch uuid;
BEGIN
  INSERT INTO public.webhook_events (provider, event_id) VALUES (from_provider, message_id)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'repeated'; END IF;
  SELECT * INTO payment FROM public.payments
    WHERE provider = from_provider AND order_id = provider_order FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  -- Two different messages can be about the same payment.
  IF payment.paid_at IS NOT NULL THEN RETURN 'repeated'; END IF;
  IF payment.price_paise <> paid_paise THEN RETURN 'wrong_amount'; END IF;

  UPDATE public.payments SET paid_at = now() WHERE id = payment.id;
  INSERT INTO public.credit_batches (owner_id, source, credits, remaining, expires_at)
    VALUES (
      payment.owner_id, 'purchase', payment.credits, payment.credits,
      now() + make_interval(days => payment.valid_days)
    ) RETURNING id INTO batch;
  INSERT INTO public.credit_ledger (owner_id, batch_id, kind, amount, idempotency_key)
    VALUES (payment.owner_id, batch, 'grant', payment.credits, 'payment:' || payment.id);
  INSERT INTO public.audit_log (owner_id, action, details)
    VALUES (payment.owner_id, 'payment.confirmed', jsonb_build_object('paymentId', payment.id));
  RETURN 'confirmed';
END $$;

-- Deletes old questions and messages of all owners. The worker calls it regularly.
CREATE FUNCTION delete_old_conversations() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  old_replies integer;
  old_messages integer;
BEGIN
  DELETE FROM public.replies WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS old_replies = ROW_COUNT;
  DELETE FROM public.contact_messages WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS old_messages = ROW_COUNT;
  RETURN old_replies + old_messages;
END $$;

DO $$
DECLARE
  signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'required_owner_id()', 'grant_free_credits()', 'settle_credit(uuid, boolean)',
    'reserve_credit(uuid)', 'start_payment(text, text)', 'set_payment_order(uuid, text)',
    'confirm_payment(text, text, text, integer)', 'delete_old_conversations()'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || signature || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || signature || ' TO app_user';
  END LOOP;
END $$;
