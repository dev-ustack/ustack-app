-- Stack contribution reminders are planning-only. These records and reminders
-- never move, debit, or withdraw funds by themselves.

ALTER TABLE vaults
  ADD COLUMN IF NOT EXISTS goal_description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS contribution_frequency TEXT,
  ADD COLUMN IF NOT EXISTS scheduled_contribution_amount_sats BIGINT,
  ADD COLUMN IF NOT EXISTS scheduled_contribution_day SMALLINT,
  ADD COLUMN IF NOT EXISTS contribution_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='vaults_contribution_frequency_check'
  ) THEN
    ALTER TABLE vaults
      ADD CONSTRAINT vaults_contribution_frequency_check
      CHECK (
        contribution_frequency IS NULL
        OR contribution_frequency IN ('daily', 'weekly', 'monthly')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='vaults_scheduled_contribution_amount_check'
  ) THEN
    ALTER TABLE vaults
      ADD CONSTRAINT vaults_scheduled_contribution_amount_check
      CHECK (
        scheduled_contribution_amount_sats IS NULL
        OR scheduled_contribution_amount_sats > 0
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='vaults_scheduled_contribution_day_check'
  ) THEN
    ALTER TABLE vaults
      ADD CONSTRAINT vaults_scheduled_contribution_day_check
      CHECK (
        scheduled_contribution_day IS NULL
        OR scheduled_contribution_day BETWEEN 0 AND 31
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='vaults_contribution_schedule_consistency_check'
  ) THEN
    ALTER TABLE vaults
      ADD CONSTRAINT vaults_contribution_schedule_consistency_check
      CHECK (
        (
          contribution_frequency IS NULL
          AND scheduled_contribution_amount_sats IS NULL
          AND scheduled_contribution_day IS NULL
        )
        OR (
          contribution_frequency IS NOT NULL
          AND scheduled_contribution_amount_sats IS NOT NULL
          AND (
            (contribution_frequency='daily' AND scheduled_contribution_day IS NULL)
            OR (contribution_frequency='weekly' AND scheduled_contribution_day IS NOT NULL AND scheduled_contribution_day BETWEEN 0 AND 6)
            OR (contribution_frequency='monthly' AND scheduled_contribution_day IS NOT NULL AND scheduled_contribution_day BETWEEN 1 AND 31)
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='vaults_enabled_reminders_require_plan_check'
  ) THEN
    ALTER TABLE vaults
      ADD CONSTRAINT vaults_enabled_reminders_require_plan_check
      CHECK (
        NOT contribution_reminders_enabled
        OR (
          contribution_frequency IS NOT NULL
          AND scheduled_contribution_amount_sats IS NOT NULL
          AND (
            (contribution_frequency='daily' AND scheduled_contribution_day IS NULL)
            OR (contribution_frequency='weekly' AND scheduled_contribution_day IS NOT NULL AND scheduled_contribution_day BETWEEN 0 AND 6)
            OR (contribution_frequency='monthly' AND scheduled_contribution_day IS NOT NULL AND scheduled_contribution_day BETWEEN 1 AND 31)
          )
        )
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS scheduled_contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vault_id UUID NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_date DATE NOT NULL,
  planned_amount_sats BIGINT NOT NULL CHECK (planned_amount_sats > 0),
  actual_amount_sats BIGINT CHECK (actual_amount_sats IS NULL OR actual_amount_sats > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'skipped', 'failed')),
  notification_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (vault_id, scheduled_date)
);

ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS scheduled_contribution_id UUID
    REFERENCES scheduled_contributions(id) ON DELETE SET NULL;

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS push_token TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='scheduled_contributions_notification_id_fkey'
  ) THEN
    ALTER TABLE scheduled_contributions
      ADD CONSTRAINT scheduled_contributions_notification_id_fkey
      FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS transactions_scheduled_contribution_idx
  ON transactions(scheduled_contribution_id)
  WHERE scheduled_contribution_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS scheduled_contributions_user_vault_date_idx
  ON scheduled_contributions(user_id, vault_id, scheduled_date DESC);
