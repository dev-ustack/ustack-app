-- Durable push outbox and user/delivery audit trail. No financial action is executed here.
CREATE TABLE IF NOT EXISTS price_shield_push_outbox (
  notification_id UUID PRIMARY KEY REFERENCES notifications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sending','accepted','failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_until TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS price_shield_push_due_idx
  ON price_shield_push_outbox (next_attempt_at, created_at)
  WHERE status IN ('pending','failed');

CREATE TABLE IF NOT EXISTS price_shield_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID REFERENCES price_shield_market_events(id) ON DELETE SET NULL,
  vault_id UUID REFERENCES vaults(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  notification_id UUID REFERENCES notifications(id) ON DELETE SET NULL,
  transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
  attempt_id UUID,
  action TEXT NOT NULL CHECK (action IN (
    'notification_created',
    'push_attempted',
    'push_accepted',
    'push_failed',
    'review_opened',
    'review_cancelled',
    'keep_btc',
    'conversion_confirmed',
    'conversion_failed'
  )),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (action <> 'conversion_confirmed' OR transaction_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS price_shield_audit_push_attempt_idx
  ON price_shield_audit (attempt_id, action)
  WHERE attempt_id IS NOT NULL AND action IN ('push_attempted','push_accepted','push_failed');
CREATE UNIQUE INDEX IF NOT EXISTS price_shield_audit_keep_once_idx
  ON price_shield_audit (event_id, vault_id, user_id)
  WHERE action='keep_btc';
CREATE UNIQUE INDEX IF NOT EXISTS price_shield_audit_conversion_once_idx
  ON price_shield_audit (transaction_id)
  WHERE action='conversion_confirmed';
CREATE UNIQUE INDEX IF NOT EXISTS price_shield_audit_conversion_attempt_idx
  ON price_shield_audit (attempt_id, action)
  WHERE attempt_id IS NOT NULL AND action='conversion_failed';
