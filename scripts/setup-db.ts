/**
 * Database setup script — idempotent, safe to re-run.
 * Creates all tables, sequences, constraints, indexes, and foreign keys,
 * then applies migrations in order.
 *
 * Usage:
 *   npx tsx scripts/setup-db.ts
 */

import pg from "pg";
import { readFile } from "node:fs/promises";

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 3,
  idleTimeoutMillis: 5_000,
  connectionTimeoutMillis: 5_000,
});

async function run(sql: string, label: string) {
  try {
    await pool.query(sql);
    console.log(`✓ ${label}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`✗ ${label}: ${msg}`);
    throw err;
  }
}

async function main() {
  console.log("Setting up UStack database…\n");

  // ── Extensions ────────────────────────────────────────────────────────────
  await run(`CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;`, "pgcrypto extension");

  // ── Tables (in dependency order) ─────────────────────────────────────────
  await run(`
    CREATE TABLE IF NOT EXISTS public.users (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      username character varying(50) NOT NULL,
      email character varying(255),
      account_status character varying(20) DEFAULT 'active'::character varying,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );
  `, "users table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.activity_logs (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid,
      action character varying(50) NOT NULL,
      title text,
      meta text,
      created_at timestamptz DEFAULT now()
    );
  `, "activity_logs table");

  await run(`CREATE SEQUENCE IF NOT EXISTS public.btc_prices_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;`, "btc_prices_id_seq");

  await run(`
    CREATE TABLE IF NOT EXISTS public.btc_prices (
      id integer NOT NULL DEFAULT nextval('public.btc_prices_id_seq'::regclass),
      price_usd numeric(18,2),
      price_zmw numeric(18,2),
      fetched_at timestamptz DEFAULT now()
    );
    ALTER SEQUENCE public.btc_prices_id_seq OWNED BY public.btc_prices.id;
  `, "btc_prices table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.notifications (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      kind character varying(30) NOT NULL,
      title text NOT NULL,
      body text,
      unread boolean DEFAULT true,
      created_at timestamptz DEFAULT now()
    );
  `, "notifications table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.otp_codes (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      code character varying(6) NOT NULL,
      expires_at timestamptz NOT NULL,
      used boolean DEFAULT false,
      created_at timestamptz DEFAULT now(),
      email character varying(255)
    );
  `, "otp_codes table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.price_protection (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      enabled boolean DEFAULT false,
      threshold_pct integer DEFAULT 20,
      asset_state character varying(20) DEFAULT 'btc'::character varying,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );
  `, "price_protection table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.profiles (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      display_name character varying(100),
      avatar_initials character varying(5),
      avatar_color character varying(20) DEFAULT 'btc'::character varying,
      profile_picture_url text,
      biometric_enabled boolean DEFAULT false,
      notification_preferences jsonb DEFAULT '{}'::jsonb,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now(),
      transaction_pin_hash text,
      transaction_pin_enabled boolean DEFAULT false NOT NULL,
      transaction_pin_created_at timestamptz,
      transaction_pin_updated_at timestamptz,
      failed_pin_attempts integer DEFAULT 0 NOT NULL,
      transaction_lock_until timestamptz
    );
  `, "profiles table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.sessions (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      refresh_token text NOT NULL,
      expires_at timestamptz NOT NULL,
      created_at timestamptz DEFAULT now()
    );
  `, "sessions table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.transactions (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      vault_id uuid,
      type character varying(30) NOT NULL,
      amount_sats bigint DEFAULT 0 NOT NULL,
      status character varying(20) DEFAULT 'pending'::character varying,
      method character varying(30),
      metadata jsonb DEFAULT '{}'::jsonb,
      external_id text,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now(),
      lightning_invoice text,
      lightning_payment_hash text
    );
  `, "transactions table");

  await run(`CREATE SEQUENCE IF NOT EXISTS public.treasury_state_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;`, "treasury_state_id_seq");

  await run(`
    CREATE TABLE IF NOT EXISTS public.treasury_state (
      id integer NOT NULL DEFAULT nextval('public.treasury_state_id_seq'::regclass),
      current_mode text DEFAULT 'btc'::text NOT NULL,
      reference_price_usd numeric NOT NULL,
      protection_price_usd numeric NOT NULL,
      pending_action text,
      pending_started_at timestamptz,
      last_transition_at timestamptz,
      last_transition_price numeric,
      btc_wallet_id text,
      usd_wallet_id text,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );
    ALTER SEQUENCE public.treasury_state_id_seq OWNED BY public.treasury_state.id;
  `, "treasury_state table");

  await run(`CREATE SEQUENCE IF NOT EXISTS public.treasury_transitions_id_seq AS integer START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;`, "treasury_transitions_id_seq");

  await run(`
    CREATE TABLE IF NOT EXISTS public.treasury_transitions (
      id integer NOT NULL DEFAULT nextval('public.treasury_transitions_id_seq'::regclass),
      from_mode text NOT NULL,
      to_mode text NOT NULL,
      trigger_price numeric NOT NULL,
      reference_price numeric NOT NULL,
      blink_tx_id text,
      created_at timestamptz DEFAULT now()
    );
    ALTER SEQUENCE public.treasury_transitions_id_seq OWNED BY public.treasury_transitions.id;
  `, "treasury_transitions table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.vaults (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      name character varying(50) NOT NULL,
      vault_type character varying(10) NOT NULL,
      emoji character varying(10) DEFAULT '💰'::character varying,
      accent character varying(10) DEFAULT 'btc'::character varying,
      goal_sats bigint DEFAULT 0 NOT NULL,
      current_sats bigint DEFAULT 0 NOT NULL,
      goal_fiat numeric(18,2) DEFAULT 0,
      currency character varying(10) DEFAULT 'ZMW'::character varying,
      locked_until timestamptz,
      withdrawal_penalty_pct integer DEFAULT 0,
      status character varying(20) DEFAULT 'active'::character varying,
      streak_days integer DEFAULT 0,
      last_deposit_at timestamptz,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now(),
      CONSTRAINT vaults_vault_type_check CHECK (vault_type = ANY (ARRAY['stack','hodl']))
    );
  `, "vaults table");

  await run(`
    CREATE TABLE IF NOT EXISTS public.wallets (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      user_id uuid NOT NULL,
      available_sats bigint DEFAULT 0,
      vault_sats bigint DEFAULT 0,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );
  `, "wallets table");

  // ── Primary keys & unique constraints ────────────────────────────────────
  const constraints: Array<[string, string]> = [
    ["users_pkey", "ALTER TABLE ONLY public.users ADD CONSTRAINT users_pkey PRIMARY KEY (id)"],
    ["users_username_key", "ALTER TABLE ONLY public.users ADD CONSTRAINT users_username_key UNIQUE (username)"],
    ["activity_logs_pkey", "ALTER TABLE ONLY public.activity_logs ADD CONSTRAINT activity_logs_pkey PRIMARY KEY (id)"],
    ["btc_prices_pkey", "ALTER TABLE ONLY public.btc_prices ADD CONSTRAINT btc_prices_pkey PRIMARY KEY (id)"],
    ["notifications_pkey", "ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_pkey PRIMARY KEY (id)"],
    ["otp_codes_pkey", "ALTER TABLE ONLY public.otp_codes ADD CONSTRAINT otp_codes_pkey PRIMARY KEY (id)"],
    ["price_protection_pkey", "ALTER TABLE ONLY public.price_protection ADD CONSTRAINT price_protection_pkey PRIMARY KEY (id)"],
    ["profiles_pkey", "ALTER TABLE ONLY public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id)"],
    ["profiles_user_id_key", "ALTER TABLE ONLY public.profiles ADD CONSTRAINT profiles_user_id_key UNIQUE (user_id)"],
    ["sessions_pkey", "ALTER TABLE ONLY public.sessions ADD CONSTRAINT sessions_pkey PRIMARY KEY (id)"],
    ["sessions_refresh_token_key", "ALTER TABLE ONLY public.sessions ADD CONSTRAINT sessions_refresh_token_key UNIQUE (refresh_token)"],
    ["transactions_pkey", "ALTER TABLE ONLY public.transactions ADD CONSTRAINT transactions_pkey PRIMARY KEY (id)"],
    ["treasury_state_pkey", "ALTER TABLE ONLY public.treasury_state ADD CONSTRAINT treasury_state_pkey PRIMARY KEY (id)"],
    ["treasury_transitions_pkey", "ALTER TABLE ONLY public.treasury_transitions ADD CONSTRAINT treasury_transitions_pkey PRIMARY KEY (id)"],
    ["vaults_pkey", "ALTER TABLE ONLY public.vaults ADD CONSTRAINT vaults_pkey PRIMARY KEY (id)"],
    ["wallets_pkey", "ALTER TABLE ONLY public.wallets ADD CONSTRAINT wallets_pkey PRIMARY KEY (id)"],
    ["wallets_user_id_key", "ALTER TABLE ONLY public.wallets ADD CONSTRAINT wallets_user_id_key UNIQUE (user_id)"],
  ];

  for (const [name, sql] of constraints) {
    try {
      await pool.query(sql);
      console.log(`✓ constraint ${name}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("already exists")) {
        console.log(`  (skip) constraint ${name} — already exists`);
      } else {
        throw err;
      }
    }
  }

  // ── Indexes ───────────────────────────────────────────────────────────────
  await run(`CREATE INDEX IF NOT EXISTS idx_activity_user ON public.activity_logs USING btree (user_id);`, "idx_activity_user");
  await run(`CREATE INDEX IF NOT EXISTS idx_btc_prices_fetched ON public.btc_prices USING btree (fetched_at DESC);`, "idx_btc_prices_fetched");
  await run(`CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications USING btree (user_id);`, "idx_notifications_user");
  await run(`CREATE INDEX IF NOT EXISTS idx_otp_email ON public.otp_codes USING btree (email);`, "idx_otp_email");
  await run(`CREATE INDEX IF NOT EXISTS idx_sessions_refresh ON public.sessions USING btree (refresh_token);`, "idx_sessions_refresh");
  await run(`CREATE INDEX IF NOT EXISTS idx_transactions_user ON public.transactions USING btree (user_id);`, "idx_transactions_user");
  await run(`CREATE INDEX IF NOT EXISTS idx_txn_payment_hash ON public.transactions USING btree (lightning_payment_hash);`, "idx_txn_payment_hash");
  await run(`CREATE INDEX IF NOT EXISTS idx_vaults_user ON public.vaults USING btree (user_id);`, "idx_vaults_user");
  await run(`CREATE INDEX IF NOT EXISTS idx_wallets_user ON public.wallets USING btree (user_id);`, "idx_wallets_user");

  // ── Foreign keys ──────────────────────────────────────────────────────────
  const fkeys: Array<[string, string]> = [
    ["activity_logs_user_id_fkey", "ALTER TABLE ONLY public.activity_logs ADD CONSTRAINT activity_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["notifications_user_id_fkey", "ALTER TABLE ONLY public.notifications ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["price_protection_user_id_fkey", "ALTER TABLE ONLY public.price_protection ADD CONSTRAINT price_protection_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["profiles_user_id_fkey", "ALTER TABLE ONLY public.profiles ADD CONSTRAINT profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["sessions_user_id_fkey", "ALTER TABLE ONLY public.sessions ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["transactions_user_id_fkey", "ALTER TABLE ONLY public.transactions ADD CONSTRAINT transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["transactions_vault_id_fkey", "ALTER TABLE ONLY public.transactions ADD CONSTRAINT transactions_vault_id_fkey FOREIGN KEY (vault_id) REFERENCES public.vaults(id) ON DELETE SET NULL"],
    ["vaults_user_id_fkey", "ALTER TABLE ONLY public.vaults ADD CONSTRAINT vaults_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
    ["wallets_user_id_fkey", "ALTER TABLE ONLY public.wallets ADD CONSTRAINT wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE"],
  ];

  for (const [name, sql] of fkeys) {
    try {
      await pool.query(sql);
      console.log(`✓ fkey ${name}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("already exists")) {
        console.log(`  (skip) fkey ${name} — already exists`);
      } else {
        throw err;
      }
    }
  }

  // ── Migration 001: Dual-wallet treasury support ───────────────────────────
  console.log("\nApplying migrations…");

  await run(`
    ALTER TABLE transactions
      ADD COLUMN IF NOT EXISTS source_wallet TEXT,
      ADD COLUMN IF NOT EXISTS destination_wallet TEXT,
      ADD COLUMN IF NOT EXISTS exchange_rate_zmw NUMERIC,
      ADD COLUMN IF NOT EXISTS exchange_rate_usd NUMERIC,
      ADD COLUMN IF NOT EXISTS external_id TEXT;
  `, "migration 001 — columns");

  await run(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name='transactions' AND constraint_name='chk_source_wallet') THEN
        ALTER TABLE transactions ADD CONSTRAINT chk_source_wallet CHECK (source_wallet IS NULL OR source_wallet IN ('main','reserve','external'));
      END IF;
    END $$;
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_name='transactions' AND constraint_name='chk_destination_wallet') THEN
        ALTER TABLE transactions ADD CONSTRAINT chk_destination_wallet CHECK (destination_wallet IS NULL OR destination_wallet IN ('main','reserve','external'));
      END IF;
    END $$;
    CREATE UNIQUE INDEX IF NOT EXISTS transactions_external_id_idx ON transactions(external_id) WHERE external_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS wallet_transfers (
      id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      from_wallet    TEXT NOT NULL CHECK (from_wallet IN ('main','reserve','external')),
      to_wallet      TEXT NOT NULL CHECK (to_wallet IN ('main','reserve','external')),
      amount_sats    BIGINT NOT NULL,
      reason         TEXT,
      blink_tx_id    TEXT,
      transaction_id UUID REFERENCES transactions(id),
      UNIQUE (transaction_id, from_wallet, to_wallet),
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `, "migration 001 — wallet_transfers + constraints");

  const stackReminderMigration = await readFile(
    new URL("../migrations/003_stack_contribution_reminders.sql", import.meta.url),
    "utf8",
  );
  await run(stackReminderMigration, "migration 003 — Stack contribution reminders");

  console.log("\n✅ Database setup complete.");
  await pool.end();
}

main().catch((err) => {
  console.error("Setup failed:", err);
  process.exit(1);
});
