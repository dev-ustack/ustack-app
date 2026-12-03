ALTER TABLE price_shield_config
  ADD COLUMN IF NOT EXISTS last_price_error_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_price_error_code TEXT;
