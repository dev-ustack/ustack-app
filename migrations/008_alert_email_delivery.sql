-- Extend the existing alert outbox: one independent delivery per channel.
-- The legacy table name is retained for compatibility.
ALTER TABLE price_shield_push_outbox ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'push'
  CHECK (channel IN ('push','email'));
ALTER TABLE price_shield_push_outbox DROP CONSTRAINT IF EXISTS price_shield_push_outbox_pkey;
ALTER TABLE price_shield_push_outbox ADD PRIMARY KEY (notification_id, channel);

CREATE TABLE IF NOT EXISTS notification_delivery_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('push','email')),
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending','accepted','failed')),
  provider_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  UNIQUE(notification_id,channel,attempt_number)
);
