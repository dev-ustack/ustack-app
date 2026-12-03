-- PriceShield V1 stores one market-wide event and one idempotent alert per vault.
-- It never moves or converts funds.
ALTER TABLE vaults
  ADD COLUMN IF NOT EXISTS price_shield_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE btc_prices
  ADD COLUMN IF NOT EXISTS change_24h_pct NUMERIC(9,4),
  ADD COLUMN IF NOT EXISTS reference_price_usd NUMERIC(18,2),
  ADD COLUMN IF NOT EXISTS reference_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS price_shield_config (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  downside_threshold_pct NUMERIC(6,3) NOT NULL DEFAULT 5,
  recovery_threshold_pct NUMERIC(6,3) NOT NULL DEFAULT 4,
  monitoring_interval_seconds INTEGER NOT NULL DEFAULT 60,
  is_armed BOOLEAN NOT NULL DEFAULT TRUE,
  active_event_id UUID,
  last_observed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (downside_threshold_pct > recovery_threshold_pct),
  CHECK (recovery_threshold_pct > 0),
  CHECK (monitoring_interval_seconds >= 30)
);
INSERT INTO price_shield_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS price_shield_market_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_price_usd NUMERIC(18,2) NOT NULL,
  current_price_usd NUMERIC(18,2) NOT NULL,
  change_pct NUMERIC(9,4) NOT NULL,
  reference_at TIMESTAMPTZ NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','recovered')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  recovered_at TIMESTAMPTZ
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'price_shield_config_active_event_fk'
  ) THEN
    ALTER TABLE price_shield_config
      ADD CONSTRAINT price_shield_config_active_event_fk
      FOREIGN KEY (active_event_id) REFERENCES price_shield_market_events(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS price_shield_one_active_event_idx
  ON price_shield_market_events ((status)) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS price_shield_event_vaults (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES price_shield_market_events(id) ON DELETE CASCADE,
  vault_id UUID NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  btc_balance_sats BIGINT NOT NULL CHECK (btc_balance_sats > 0),
  value_zmw NUMERIC(18,2) NOT NULL,
  notification_id UUID,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','acknowledged')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  UNIQUE (event_id, vault_id)
);

CREATE INDEX IF NOT EXISTS price_shield_event_vaults_user_idx
  ON price_shield_event_vaults (user_id, created_at DESC);
