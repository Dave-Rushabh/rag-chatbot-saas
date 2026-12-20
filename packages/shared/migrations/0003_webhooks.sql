-- Stage 2: messages from other services, and deleting an owner with all their data.

-- Each message id is stored once, so a repeated message changes nothing. It holds no customer
-- data, so it has no owner.
CREATE TABLE webhook_events (
  provider text NOT NULL CHECK (provider IN ('clerk')),
  event_id text NOT NULL CHECK (char_length(event_id) BETWEEN 1 AND 200),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);
GRANT SELECT, INSERT ON webhook_events TO app_user;

-- Deleting an owner also deletes every row that belongs to them (ON DELETE CASCADE).
-- Row-level security still allows only the owner that the transaction names.
GRANT DELETE ON owners TO app_user;
