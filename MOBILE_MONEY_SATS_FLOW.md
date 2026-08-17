# UStack Mobile Money → Bitcoin Deposit Flow

This document explains the mobile application, the Lipila mobile-money collection flow, and how a confirmed ZMW payment becomes sats in a user's UStack wallet or vault.

It also documents the reliability fixes added after the first implementation, including the fallback settlement path used when Lipila does not deliver a webhook.

## 1. Product behavior

When a user deposits through Mobile Money:

1. The user enters:
   - Mobile-money provider: Airtel, MTN, or Zamtel
   - Phone number
   - Amount in sats
2. UStack calculates the equivalent ZMW amount using the latest BTC/ZMW price.
3. UStack creates a pending transaction in PostgreSQL.
4. UStack calls Lipila's collection API.
5. Lipila sends a USSD/mobile-money approval prompt to the user's phone.
6. The user approves the payment.
7. UStack confirms that Lipila succeeded.
8. UStack transfers the same amount of sats from the reserve Blink wallet to the main Blink wallet.
9. UStack credits the user's UStack balance:
   - `available_sats` when depositing to the normal wallet
   - `vault_sats` and the selected vault's `current_sats` when depositing to a vault
10. UStack marks the transaction as confirmed and creates activity and notification records.

The reserve transfer happens **only after Lipila reports a successful customer payment**. A pending or failed Lipila payment must not credit sats.

## 2. Architecture

There are two applications:

```text
mobile/
  Expo React Native app

src/
  TanStack Start web app
  Node/API server
  PostgreSQL database
  Lipila and Blink integrations
```

The native mobile app does not call server functions directly. It calls the standard REST API:

```text
Mobile app
    ↓
/api/mobile/*
    ↓
mobile-rest.server.ts
    ↓
PostgreSQL + Lipila + Blink
```

This keeps the mobile app independent from browser-specific TanStack server-function behavior.

## 3. Important files

### Mobile application

| File | Purpose |
| --- | --- |
| `mobile/app/deposit.tsx` | Add Funds screen, Lightning flow, Mobile Money flow, status polling, success/failure UI |
| `mobile/lib/api.ts` | Typed REST client used by the Expo app |
| `mobile/lib/auth-context.tsx` | Stores the logged-in user and security settings |
| `mobile/app/_layout.tsx` | App routing, biometric lock, notifications, query client |
| `mobile/components/LockScreen.tsx` | Biometric lock screen with PIN fallback |
| `mobile/app/(tabs)/profile.tsx` | Biometric and PIN settings |
| `mobile/app/(tabs)/activity.tsx` | Transaction and notification display |
| `mobile/app/(tabs)/index.tsx` | Wallet balance and quick actions |
| `mobile/app/vault/[id].tsx` | Vault balance and vault actions |

### Backend

| File | Purpose |
| --- | --- |
| `src/server.ts` | Routes `/api/mobile/*` and `/api/lipila-webhook` before the TanStack SSR handler |
| `src/lib/api/mobile-rest.server.ts` | Authenticated REST endpoints for the mobile app |
| `src/lib/api/lipila.server.ts` | Lipila collection, disbursement, and status API client |
| `src/lib/api/reserve.server.ts` | Reserve/Main Blink wallet transfers |
| `src/lib/api/webhook-handlers.server.ts` | Lipila and Blink webhook processing |
| `src/lib/api/blink.server.ts` | Main Blink wallet invoices and payments |
| `src/lib/config.server.ts` | Server configuration and environment variable mapping |
| `src/lib/db/index.server.ts` | PostgreSQL queries and database transactions |

## 4. REST API endpoints

### Create a Mobile Money deposit

```http
POST /api/mobile/mobile-money/deposit
Authorization: Bearer <UStack access token>
Content-Type: application/json
```

Request body:

```json
{
  "phone": "+2607XXXXXXXX",
  "amountSats": 5000,
  "provider": "airtel",
  "vaultId": "optional-vault-id"
}
```

Supported provider keys:

```text
airtel
mtn
zamtel
```

Response:

```json
{
  "ok": true,
  "pending": true,
  "amountSats": 5000,
  "amountZmw": 123.45,
  "transactionId": "lipila-identifier",
  "txId": "ustack-transaction-id"
}
```

The mobile app uses `txId` for status polling. `transactionId` is Lipila's identifier.

### Check deposit status

```http
GET /api/mobile/mobile-money/deposit/status?txId=<ustack-transaction-id>
Authorization: Bearer <UStack access token>
```

Response while waiting:

```json
{
  "status": "pending",
  "amountSats": 5000
}
```

Response after successful settlement:

```json
{
  "status": "confirmed",
  "amountSats": 5000
}
```

Response after a rejected or cancelled payment:

```json
{
  "status": "failed",
  "amountSats": 5000
}
```

## 5. Backend Mobile Money flow

The create endpoint is in:

```text
src/lib/api/mobile-rest.server.ts
```

The endpoint performs these actions:

### 5.1 Authenticate the user

The endpoint reads the Bearer token and verifies it. The transaction is always associated with the authenticated user's ID.

### 5.2 Calculate ZMW

The server reads the latest row from `btc_prices`:

```sql
SELECT price_zmw
FROM btc_prices
ORDER BY fetched_at DESC
LIMIT 1
```

The conversion is:

```text
amountZmw = amountSats / 100,000,000 × btcPriceZmw
```

The amount is rounded to two decimal places before it is sent to Lipila.

### 5.3 Create the pending transaction

The transaction is inserted before calling Lipila:

```text
type:        deposit
status:      pending
method:      mobile_money
vault_id:    selected vault or NULL
metadata:    phone, provider, amountZmw, externalId
```

The `vault_id` is stored as a real transaction column, not only inside metadata. This is important because the settlement handler uses it to decide whether to credit the main wallet or a vault.

The generated external reference looks like:

```text
ustack-deposit-<timestamp>-<user-prefix>
```

### 5.4 Request payment from Lipila

The server calls:

```ts
requestPayment({
  phone,
  amountZmw,
  externalId,
  narration: `UStack Bitcoin deposit via ${provider}`,
})
```

The Lipila client sends:

```http
POST https://blz.lipila.io/api/v1/collections/mobile-money
X-API-Key: <LIPILA_API_KEY>
```

Request body:

```json
{
  "amount": 123.45,
  "currency": "ZMW",
  "phoneNumber": "2607XXXXXXXX",
  "accountNumber": "2607XXXXXXXX",
  "narration": "UStack Bitcoin deposit via airtel",
  "referenceId": "ustack-deposit-..."
}
```

The leading `+` is removed from the phone number before sending it to Lipila.

After Lipila accepts the request, UStack stores Lipila's transaction identifier in:

```text
transactions.metadata.lipilaTransactionId
```

This gives the webhook and polling paths two ways to find the transaction:

```text
transactions.external_id
transactions.metadata->>'lipilaTransactionId'
```

## 6. How settlement moves sats from Reserve to Main

The reserve implementation is in:

```text
src/lib/api/reserve.server.ts
```

The function used for deposits is:

```ts
transferReserveToMain(
  amountSats,
  reason,
  transactionId,
  exchangeRateZmw,
  exchangeRateUsd
)
```

### Real Blink transfer

The function sends a Blink `IntraLedgerPaymentSend` mutation using:

```json
{
  "walletId": "<reserve Blink wallet ID>",
  "recipientWalletId": "<main Blink wallet ID>",
  "amount": 5000,
  "memo": "UStack MoMo deposit: ..."
}
```

The request is sent to:

```text
https://api.blink.sv/graphql
```

The request uses `RESERVE_BLINK_API_KEY`, because the reserve wallet is the sending wallet.

### Transfer records

After Blink confirms the transfer, UStack records it in `wallet_transfers`:

```text
from_wallet:  reserve
to_wallet:    main
amount_sats:  amount deposited
blink_tx_id:  Blink transaction ID
transaction_id: UStack deposit transaction ID
```

An `activity_logs` entry is also written.

The function has idempotency protection. If a Reserve → Main transfer already exists for the same UStack transaction, it does not send the Blink transfer again.

### Mock mode

If the reserve API key is not configured, configuration enables reserve mock mode. In mock mode:

- No real Blink transfer is sent.
- A `wallet_transfers` record is created with `mock-reserve-to-main`.
- An activity record is created.
- The user ledger can still be credited.

For real money and real sats, `RESERVE_BLINK_API_KEY`, `RESERVE_BLINK_WALLET_ID`, and the main Blink configuration must be present and valid.

## 7. How the user's UStack balance is credited

After Reserve → Main succeeds, the settlement code updates the transaction and user balance in a database transaction.

### Normal wallet deposit

```sql
UPDATE transactions
SET status = 'confirmed',
    source_wallet = 'reserve',
    destination_wallet = 'main'
WHERE id = $1;
```

Then:

```sql
UPDATE wallets
SET available_sats = available_sats + $amountSats
WHERE user_id = $userId;
```

The server also creates:

- A `deposit` activity log
- A `deposit` notification

### Vault deposit

If `vault_id` is present:

```sql
UPDATE wallets
SET vault_sats = vault_sats + $amountSats
WHERE user_id = $userId;
```

And:

```sql
UPDATE vaults
SET current_sats = current_sats + $amountSats,
    last_deposit_at = NOW()
WHERE id = $vaultId
  AND user_id = $userId
  AND status = 'active';
```

The server also creates:

- A `vault_deposit` activity log
- A vault deposit notification

The transaction is marked confirmed only after the reserve transfer succeeds.

## 8. Two settlement paths

UStack supports two ways to learn that Lipila succeeded.

### Path A: Lipila webhook

Lipila can call:

```http
POST /api/lipila-webhook
```

The route is registered directly in `src/server.ts`.

The webhook must include one of these headers:

```text
x-lipila-signature
x-webhook-secret
```

The header value must match `LIPILA_WEBHOOK_SECRET`.

The handler accepts both current and legacy Lipila field names:

```json
{
  "identifier": "...",
  "referenceId": "...",
  "transactionStatus": "SUCCESS"
}
```

It also accepts:

```json
{
  "transactionId": "...",
  "externalId": "...",
  "status": "SUCCESS"
}
```

The webhook handler:

1. Finds a pending transaction.
2. Atomically changes `pending` → `processing`.
3. Calls `transferReserveToMain`.
4. Credits the wallet or vault.
5. Marks the transaction `confirmed`.
6. Creates activity and notification records.

Duplicate webhook calls are safe because an already processed transaction is ignored.

### Path B: Mobile status polling

The first implementation depended on Lipila's webhook. During testing, the app logs showed no Lipila webhook requests, so the status endpoint was upgraded to actively settle transactions.

Every five seconds, the mobile app calls:

```text
GET /api/mobile/mobile-money/deposit/status?txId=...
```

The server:

1. Reads the UStack transaction.
2. Reads `lipilaTransactionId` from metadata.
3. Calls Lipila's reporting API:

   ```http
   GET https://api.lipila.io/transactions?pageSize=1&search=<lipila-id>
   Authorization: Bearer <LIPILA_API_KEY>
   ```

4. If Lipila is still pending, returns `pending`.
5. If Lipila failed or cancelled, marks the UStack transaction `failed`.
6. If Lipila succeeded:
   - Claims the transaction with `pending` → `processing`
   - Transfers sats Reserve → Main
   - Credits the wallet or vault
   - Marks the transaction confirmed
   - Creates activity and notification records

The claim is atomic, so a simultaneous webhook and mobile poll cannot credit the user twice.

## 9. Mobile app user experience

The Mobile Money UI is in:

```text
mobile/app/deposit.tsx
```

### Input screen

The user selects:

- Airtel
- MTN
- Zamtel

Then enters a phone number and sats amount. A live estimated ZMW amount is displayed using the current BTC/ZMW price.

### Waiting screen

After UStack sends the request to Lipila, the screen changes to:

```text
Check your phone
Approve the payment prompt to deposit
Checking for confirmation every 5 seconds…
```

The screen shows the estimated ZMW amount and the sats amount.

### Confirmed screen

When the REST status endpoint returns `confirmed`, the app:

- Shows `Deposit confirmed!`
- Shows the credited sats
- Invalidates wallet, vault, activity, and notification queries
- Refreshes the balance shown in the app

### Failed screen

When the endpoint returns `failed`, the app shows:

```text
Payment failed
The payment was declined or cancelled. No funds were taken from your account.
```

The user can retry.

## 10. Earlier fixes that were required

### Lipila amount field

The original mobile REST code called `requestPayment` with:

```ts
{ phone, amount: amountZmw, provider, ... }
```

The Lipila client expects:

```ts
{ phone, amountZmw, externalId, ... }
```

The incorrect field caused the amount sent to Lipila to be undefined/invalid. This was corrected.

### Vault ID storage

The original mobile REST insert put `vaultId` only inside JSON metadata. The webhook handler reads the actual `transactions.vault_id` column, so vault deposits were not routed correctly.

The insert now writes:

```text
transactions.vault_id = vaultId
```

### Lipila transaction ID storage

The Lipila identifier returned by the collection request is now stored in metadata as:

```text
lipilaTransactionId
```

This allows status polling and webhook matching.

### Webhook fallback

Because the server logs showed no incoming Lipila webhook, settlement was added to the authenticated status endpoint. The webhook remains enabled as a backup.

## 11. Required configuration

These values are read by the server. Their actual secret values must never be committed to source control or placed in this document.

### Lipila

```text
LIPILA_API_KEY
LIPILA_WEBHOOK_SECRET
```

### Main Blink wallet

The existing main Blink configuration is used for the destination wallet:

```text
BLINK_API_KEY
```

The configured main wallet ID is read by the server configuration.

### Reserve Blink wallet

```text
RESERVE_BLINK_API_KEY
RESERVE_BLINK_WALLET_ID
```

The reserve wallet must:

- Exist in the Blink account
- Be a BTC wallet
- Have enough sats to cover deposits
- Be accessible using the reserve API key

The main wallet must be the recipient wallet configured by UStack.

## 12. Webhook configuration in Lipila

If using webhook settlement, Lipila must be configured with a publicly reachable URL:

```text
https://<public-ustack-domain>/api/lipila-webhook
```

The URL must not be:

- `localhost`
- An Expo device URL
- A private LAN address
- A temporary URL that Lipila cannot resolve

The webhook secret configured in Lipila must match `LIPILA_WEBHOOK_SECRET`.

The GET health check is:

```http
GET /api/lipila-webhook
```

Expected response:

```json
{
  "ok": true,
  "service": "UStack Lipila webhook"
}
```

## 13. Database states

The important transaction status sequence is:

```text
pending
   ↓
processing
   ↓
confirmed
```

Failure path:

```text
pending
   ↓
failed
```

If a reserve transfer or database credit fails after the transaction is claimed, the handler returns it to `pending` so a later webhook or status poll can retry.

Important records:

| Table | Purpose |
| --- | --- |
| `transactions` | User deposit and payment lifecycle |
| `wallets` | User `available_sats` and `vault_sats` balances |
| `vaults` | Individual vault balances |
| `wallet_transfers` | Reserve ↔ Main Blink treasury movement |
| `activity_logs` | User and treasury activity history |
| `notifications` | In-app deposit confirmation/failure messages |
| `btc_prices` | BTC/ZMW and BTC/USD rates |

## 14. Troubleshooting checklist

If Lipila receives the money but UStack does not show sats:

### Check 1: Was the transaction created?

Look in `transactions` for:

```text
method = 'mobile_money'
type = 'deposit'
status = 'pending'
```

Confirm that:

- `external_id` or `metadata.externalId` exists
- `metadata.lipilaTransactionId` exists
- `amount_sats` is greater than zero
- `vault_id` is correct when depositing to a vault

### Check 2: Did UStack poll Lipila?

Look for logs containing:

```text
[momo-status]
```

If there are no logs, the mobile app may not be polling, may have closed the deposit screen, or may not have received `txId`.

### Check 3: Does Lipila status lookup find the transaction?

The reporting API search must return the Lipila transaction created by the collection request.

If it returns no matching transaction, verify that the stored `lipilaTransactionId` is the Lipila `identifier`, not the UStack `txId`.

### Check 4: Is reserve mode accidentally enabled?

If `RESERVE_BLINK_API_KEY` is missing, UStack uses mock reserve mode. Logs will contain:

```text
[reserve] MOCK: transferReserveToMain ...
```

Mock mode does not move real sats.

### Check 5: Are the reserve credentials and wallet IDs correct?

The real transfer requires:

- Valid `RESERVE_BLINK_API_KEY`
- Valid `RESERVE_BLINK_WALLET_ID`
- Valid main Blink wallet ID
- Enough reserve balance

A real transfer should log:

```text
[reserve] Transferring ... sats Reserve→Main
[reserve] ✅ Reserve→Main complete. Blink TX: ...
```

### Check 6: Did the webhook arrive?

Look for:

```text
[lipila-webhook]
```

If no webhook logs appear, configure Lipila with the public webhook URL or rely on the mobile status-polling path.

### Check 7: Did the user close the app?

The current polling runs while the deposit screen is open. If the user closes the screen or app before confirmation, the next implementation should add a server-side scheduled reconciliation job so pending deposits are settled even without an active mobile client.

## 15. Security and idempotency

The flow includes several protections:

- Mobile REST endpoints require a valid UStack access token.
- A user can only poll their own transaction by `txId`.
- Lipila webhooks require `LIPILA_WEBHOOK_SECRET`.
- Webhook processing uses an atomic `pending` → `processing` claim.
- Status polling uses the same atomic claim.
- Reserve transfers use transaction-level idempotency through `wallet_transfers`.
- A duplicate webhook or duplicate status poll does not credit the same transaction twice.
- Wallet and activity updates are grouped in a database transaction.
- Secrets are read from environment configuration and are not stored in the mobile app.

## 16. Mobile security work completed

The mobile app also includes app-access protection:

- Biometric authentication through `expo-local-authentication`
- iOS Face ID permission configuration
- Android biometric permissions
- Biometric verification before enabling app lock
- Lock on first launch when biometric protection is enabled
- Lock after 30 seconds in the background
- PIN fallback on the lock screen
- Notification permission and push-token registration

Relevant files:

```text
mobile/app.json
mobile/lib/biometric.ts
mobile/lib/auth-context.tsx
mobile/components/LockScreen.tsx
mobile/app/_layout.tsx
mobile/app/(tabs)/profile.tsx
mobile/lib/notifications.ts
```

## 17. Verification completed

The following checks were performed during implementation:

- Mobile TypeScript compilation completed successfully with:

  ```bash
  cd mobile
  npx tsc --noEmit
  ```

- The web application workflow was running.
- The mobile Expo workflow was configured and used on port `8081`.
- The mobile REST route was hot-reloaded by the web workflow.
- Unauthorized requests to protected mobile endpoints were rejected.
- The BTC price endpoint returned live price data.
- The reserve transfer code was traced to the Blink `IntraLedgerPaymentSend` mutation.
- The Lipila webhook route was traced to `/api/lipila-webhook`.

The full live-money path still requires a real Lipila approval and valid non-mock reserve Blink configuration to verify the actual sats movement end to end.

## 18. Background reconciliation worker

The server-side reconciliation worker is implemented in:

```text
src/lib/api/mobile-money-reconciliation.server.ts
```

It starts automatically from:

```text
src/server.ts
```

The worker runs once immediately and then every 60 seconds by default:

```text
[momo-reconciliation] Starting — checking pending deposits every 60000ms
```

Each pass:

1. Reads a bounded batch of pending Mobile Money deposits.
2. Includes stale `processing` deposits so a crash cannot leave a user stuck forever.
3. Reads the stored Lipila transaction identifier.
4. Queries Lipila's reporting API.
5. Leaves pending payments untouched while Lipila still reports `PENDING`.
6. Marks rejected or cancelled payments as `failed` and sends a failure notification.
7. Claims successful payments atomically with `pending` → `processing`.
8. Transfers sats Reserve → Main through the existing idempotent Blink function.
9. Credits the user's wallet or vault.
10. Marks the transaction `confirmed`.

The mobile status endpoint and the worker now share the same function:

```text
settleMobileMoneyDeposit(...)
```

This prevents the foreground and background paths from having different balance-crediting behavior.

### Retry behavior

Temporary errors are not marked as failed. If Lipila's reporting API, Blink, or the database has a temporary problem:

- The status lookup leaves the transaction pending.
- A settlement failure returns `processing` to `pending`.
- The next worker interval tries again.
- Reserve → Main is protected by the transaction ID in `wallet_transfers`, so a retry cannot send the same transfer twice.

Environment variables can tune the worker without code changes:

```text
MOMO_RECONCILIATION_INTERVAL_MS=60000
MOMO_RECONCILIATION_BATCH_SIZE=25
MOMO_RECONCILIATION_STALE_MINUTES=10
```

### Important deployment requirement

The worker runs inside the application server process. The production deployment must keep at least one application instance running continuously. If all instances are stopped, no background reconciliation can run.

If multiple application instances are used, each instance may poll the same rows, but the atomic transaction claim and Reserve transfer idempotency prevent duplicate wallet credits and duplicate Reserve → Main transfers.

### Worker logs

Useful log messages are:

```text
[momo-reconciliation] Starting ...
[momo-reconciliation] Checking N pending deposit(s)
[momo-reconciliation] Settled <tx-id>: <amount> sats → user <user-prefix>
[momo-reconciliation] Marked <tx-id> failed
[momo-reconciliation] Lipila status failed ... will retry
```

The mobile app no longer needs to stay open after the user approves the Lipila prompt. The worker will continue the status lookup and settlement automatically.

## 19. Remaining production verification

The code path is wired and the worker starts successfully, but the full live-money path still requires:

1. A real Lipila customer approval.
2. A valid, non-mock `RESERVE_BLINK_API_KEY`.
3. A valid `RESERVE_BLINK_WALLET_ID`.
4. A valid main Blink wallet configuration.
5. Enough sats in the reserve wallet.

The expected successful log sequence is:

```text
[momo-reconciliation] Checking ... pending deposit(s)
[reserve] Transferring ... sats Reserve→Main
[reserve] ✅ Reserve→Main complete. Blink TX: ...
[momo-reconciliation] Settled ... sats → user ...
```

During verification, the worker reached the real Blink transfer and received this
reserve-balance error:

```text
Payment amount '187' sats exceeds balance '2'
```

This confirms the reconciliation path is active, but the current reserve wallet
does not have enough liquidity for that pending deposit. The transaction is left
`pending` and will be retried automatically after the reserve wallet is topped
up. No user balance is credited when the Reserve → Main transfer fails.