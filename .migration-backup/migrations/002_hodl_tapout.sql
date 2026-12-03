-- HODL tap-out metadata.
-- The penalty formula remains application-owned and is shared by web and mobile:
-- 50% * (1 - progress)^1.5, where progress is exact elapsed time / duration.

ALTER TABLE vaults
  ADD COLUMN IF NOT EXISTS commitment_months INTEGER;

-- Existing HODL rows were created using 30-day month increments. Backfill the
-- nearest supported commitment period without changing their timestamps.
UPDATE vaults
SET commitment_months = CASE
  WHEN vault_type <> 'hodl' THEN NULL
  WHEN locked_until IS NULL THEN NULL
  WHEN EXTRACT(EPOCH FROM (locked_until - created_at)) / 86400 <= 105 THEN 3
  WHEN EXTRACT(EPOCH FROM (locked_until - created_at)) / 86400 <= 270 THEN 6
  WHEN EXTRACT(EPOCH FROM (locked_until - created_at)) / 86400 <= 450 THEN 12
  WHEN EXTRACT(EPOCH FROM (locked_until - created_at)) / 86400 <= 630 THEN 18
  ELSE 24
END
WHERE commitment_months IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'vaults_hodl_commitment_months_check'
  ) THEN
    ALTER TABLE vaults
      ADD CONSTRAINT vaults_hodl_commitment_months_check
      CHECK (
        vault_type <> 'hodl'
        OR commitment_months IN (3, 6, 12, 18, 24)
        OR commitment_months IS NULL
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_vaults_hodl_maturity
  ON vaults (locked_until)
  WHERE vault_type = 'hodl' AND status = 'active';