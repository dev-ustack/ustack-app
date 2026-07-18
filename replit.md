# UStack

Bitcoin savings vault app — web (TanStack Start + Vite SSR) + native mobile (Capacitor iOS/Android).

## Stack

- **Frontend/SSR**: TanStack Start (React + Vite), TailwindCSS, shadcn/ui
- **Mobile**: Capacitor (iOS + Android WebView wrapper)
- **Database**: Replit PostgreSQL (via `pg` pool, `DATABASE_URL`)
- **Auth**: JWT sessions + OTP email verification
- **Email**: Resend (`RESEND_API_KEY`)
- **Bitcoin**: Blink API (`BLINK_WALLET_ID`)

## Running the app

```bash
npm install && npm run dev
```

Serves on port 5000. The `Start application` workflow handles this automatically.

## Environment variables / secrets

| Key | Type | Notes |
|-----|------|-------|
| `DATABASE_URL` | auto | Replit-managed PostgreSQL — do not set manually |
| `BLINK_WALLET_ID` | env var | Blink wallet ID (non-sensitive) |
| `RESEND_API_KEY` | secret | Email delivery via Resend |
| `JWT_SECRET` | secret | Signs auth tokens — keep secret, rotate if exposed |
| `SESSION_SECRET` | secret | Server session signing |

> ⚠️ `RESEND_API_KEY` and `JWT_SECRET` are currently stored in `.replit` as plain env vars.
> Move them to Replit Secrets for proper security.

## Database

Replit's built-in PostgreSQL. Schema is in `exports/ustack_database_full.sql`.
One migration applied: `migrations/001_dual_wallet_treasury.sql` (dual-wallet treasury support).

Tables: `users`, `vaults`, `wallets`, `transactions`, `wallet_transfers`, `sessions`,
`profiles`, `btc_prices`, `notifications`, `otp_codes`, `price_protection`,
`treasury_state`, `treasury_transitions`, `activity_logs`.

## Mobile build

See `MOBILE.md` for Capacitor setup. Mobile commands (`cap:*`) must run locally — not on Replit.

## User preferences

- Keep the existing project structure and stack.
