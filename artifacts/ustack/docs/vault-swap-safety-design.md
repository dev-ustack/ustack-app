# Individually confirmed Vault swaps: safety design

## Status and scope

This is a **design prerequisite, not an enabled conversion feature**. Review Swap remains exposure review only. No migrations, provider mutations, automatic conversions, or treasury sweeps are authorized by this document. The proposed first release supports individually confirmed BTC→USD and USD→BTC conversions inside one eligible Vault; every direction requires a new executable quote and explicit confirmation.

PriceShield remains alert-only. Receiving, opening, acknowledging, ignoring, or recovering from an alert never creates a quote reservation, submits a swap, or moves funds. A confirmed swap neither opts another Vault in nor schedules its reversal. Shared custody is acceptable only with independent, reconciled customer entitlements; a shared treasury mode is not an entitlement.

## 1. Findings from the current implementation

| Inspected code | Current behavior | Consequence |
| --- | --- | --- |
| `src/lib/api/treasury.server.ts` | `swapBtcToUsd` and `swapUsdToBtc` sweep entire shared wallet balances. Partial conversion has no Vault ownership input. Some helpers accept anything other than `FAILURE` and return synthetic/no-op identifiers. | Never reuse these as a Vault execution adapter or evidence of settlement. A pending response, `noop`, `unknown-tx`, `recovered`, or timestamp-based identifier cannot confirm a conversion. |
| `src/lib/api/vault.functions.ts` | Vault balances and normalized responses contain sats only. Deposits move aggregate wallet funds, update the Vault, and insert a transaction in separate steps. | Adding a USD field alone is insufficient. All writers and readers need a common atomic accounting boundary before swaps can launch. |
| `src/lib/api/vault-withdrawal.server.ts` | Withdrawal locks Vault then user wallet in a database transaction, calculates penalties, and optionally deduplicates using a request ID. | Preserve this atomicity and penalty behavior, but extend checks to reservations and both assets. The optional withdrawal key and stored-result lookup are not sufficient for swap confirmation: swaps need mandatory keys bound to immutable request contents. |
| `src/lib/api/withdrawal.service.ts` | Withdrawal preparation uses global treasury mode, an estimated price and buffer, and partial treasury conversion. | This cannot determine an individual Vault's asset holdings or be a hidden USD exit path. Replace this decision for allocation-aware funds before launch; do not use its price fallback as a quote. |
| `scripts/setup-db.ts`, `src/lib/db/index.server.ts` | BTC-only balances, a transactions table with a sats field and metadata, unique non-null external IDs, and single-connection transactions. | Existing transaction metadata is not a balanced multi-asset ledger. Add dedicated records and constraints; preserve compatibility deliberately. |
| `src/lib/api/price-shield.server.ts`, `docs/price-shield-v1.md` | Alert/audit flow is independent of payments. Confirmation audit requires a confirmed Vault transaction. | Preserve the boundary. Future settlement must atomically create its transaction and durable audit/outbox evidence, not just call a post-commit audit helper and hope it succeeds. |

No executable quote or provider idempotency guarantee has been established by this inspection. The existing price API verification concerns display/reference prices, **not** execution guarantees.

## 2. Non-negotiable invariants

1. Each Vault owns explicit BTC sats and USD cents. No user can spend another user's, another Vault's, or reserved funds. USD is not ZMW; `currency`/`goal_fiat` remain display/goal settings.
2. All amounts are nonnegative integer minor units. Store `BIGINT`; use bigint/decimal arithmetic on the server and decimal integer strings in API payloads. Reject fractional, overflowing, negative, zero, or unsupported-asset input. Never use floating-point BTC prices to settle balances.
3. Available balance equals owned balance minus active reservations. Reservations remain part of owned liabilities, not an additional liability. Never credit estimated destination funds.
4. Every posted journal balances **separately in BTC and USD**. A BTC debit cannot be balanced with a USD credit. Posted records are immutable; corrections use linked compensating journals.
5. One quote can produce at most one operation; one provider settlement can be posted at most once. Authentication and ownership are checked even when returning a replayed result.
6. Only independently verified provider success with exact amounts and durable IDs permits `confirmed`. An HTTP 200, accepted/pending response, timeout, or missing transaction is not success.
7. External payment and PostgreSQL commit are not one atomic transaction. Ambiguity freezes the affected funds for investigation; it never triggers a fresh payment or a fabricated success.
8. Neither global `treasury_state.current_mode` nor a market movement may change individual allocations.

## 3. Proposed persistent model

Names below are proposed contracts, not existing tables or applied SQL.

| Record | Required fields and database guarantees |
| --- | --- |
| `vault_asset_balances` | `(vault_id, asset)` primary key, asset `BTC`/`USD`, `owned_minor`, `reserved_minor`, monotonic version. Checks `0 <= reserved <= owned`. Composite ownership FK to the Vault where owner is stored. BTC/USD rows created together; missing rows fail closed. |
| `ledger_accounts` | Unique account identity for asset, custody wallet or customer/Vault owner, and purpose: custody asset, customer liability, reserved liability, provider clearing, platform fee/revenue, or suspense. User-level available balances also have accounts. |
| `ledger_journals`, `ledger_postings` | Immutable header with operation/origin ID and timestamp; signed debit/credit postings in integer minor units with account/asset FK consistency. Unique `(origin_type, origin_id, posting_stage)`. Posting service plus deferred database constraint/trigger requires at least two postings and zero debit-minus-credit sum per asset at commit. |
| `vault_swap_quotes` | Owner, Vault, direction, input amount, total source debit, net destination credit, itemized fee amounts/assets, spread disclosure, rounding policy, provider quote ID, provider wallet IDs, issued/expiry times, allocation/policy versions, terms hash, status. Quotes immutable after issue except lifecycle status; unique provider quote identity within provider account. |
| `vault_swap_operations` | Owner/Vault/quote FKs, mandatory client key, canonical request hash, durable provider idempotency key, status/version, deadline, actual amounts, error code, reconciliation state. Unique `(user_id, client_key)`, unique `quote_id`, unique provider key scoped to provider account. |
| `vault_swap_reservations` | Operation, asset, source debit, held/released/consumed lifecycle. Unique operation/asset; enforce reservations and aggregate balance updates in the same transaction. Quoting alone never reserves. |
| `vault_swap_attempts`, `provider_settlements` | Append-only attempt timestamps, sanitized responses, provider account and transaction IDs, status evidence and observed amounts; unique `(provider_account, provider_transaction_id)`. Link both legs of a conversion and enforce unique use of each leg across operations. No secrets in logs/evidence. |
| `settlement_outbox`, `reconciliation_runs` | Durable jobs with leases/retry state, unique operation/job purpose; reconciliation watermark, per-asset totals, unmatched items and operator resolution evidence. Leases coordinate work, not proof a payment did not happen. |

Quote and operation FKs must prevent cross-owner/cross-Vault associations; enforce non-null fields, enumerated states, and allowed transitions in the settlement service and guarded database writes. Provider IDs and uniqueness alone do not verify the amounts or beneficial owner.

`transactions` remains a user activity projection, not the authoritative ledger. Extend its explicit asset/amount support so USD→BTC is not mislabeled as a zero-sat transaction. Use a unique namespaced operation external ID and a journal link. `current_sats` and `wallets.vault_sats`, if retained, are atomic projections of BTC owned balance, not BTC-equivalent valuations and not balances with reservations subtracted. Readers display owned, reserved, and available separately. Add explicit USD aggregates; never put USD purchasing power in a sats column.

## 4. Ledger and fee semantics

First release: exact-input conversions; provider fees only, no undisclosed UStack fee. `sourceDebitMinor` includes all source fees and is the amount reserved. `destinationCreditMinor` is net of all destination fees. The quote must state whether spread is embedded. Do not deduct a fee twice; do not advertise an unknown fee as zero. Dust/amounts below provider minimum are rejected, not marked converted.

For a confirmed BTC→USD conversion with total debit `D` sats and net credit `C` cents:

| Asset | Debit | Credit |
| --- | --- | --- |
| BTC | This Vault's reserved customer liability: `D` | BTC custody asset: `D` |
| USD | USD custody asset: `C` | This Vault's available customer liability: `C` |

Reservation first reclassifies `D` from available customer liability to reserved customer liability (debit available, credit reserved); release reverses that reclassification. It does not move custody. Settlement consumes the hold, reduces owned BTC by `D`, and increases owned USD by `C` atomically. USD→BTC reverses the asset roles with its own quote. Itemized provider fees remain journal metadata when already included in custody deltas; separate fee postings are required if the provider actually books separate debits.

Example: Vault A owns 100,000 sats, Vault B owns 200,000. A confirms a quote debiting 40,000 sats total and crediting 3,500 cents net. While pending, A owns 100,000 sats with 40,000 reserved (60,000 available), no new USD; B is unchanged. After verified settlement A owns 60,000 sats and 3,500 cents, B still owns 200,000 sats. Available user-wallet sats do not increase. Neither quote valuation nor USD balance is counted toward `current_sats`.

If provider evidence shows different amounts, record actual custody movement in a uniquely keyed custody-to-suspense journal and quarantine the operation; do not silently give the user less or take more. Resolution journals must clear suspense once, consume/release the original hold correctly, and explicitly account for any platform-funded difference. Never edit the original quote or replay the custody journal. A mismatch requires investigation, not an automatic reverse conversion.

## 5. Executable quote and API contract

Proposed shared service used by authenticated web server functions and `/api/mobile/*`; neither client calls Blink directly.

- **Create quote:** `{ vaultId, sourceAsset, destinationAsset, sourceDebitMinor }`. Server derives owner, provider accounts, policy and balances. Requires an active owned Vault, eligible commitment, supported pair, positive available funds, healthy reconciliation, and verified provider capability. Rate-limit requests. Return an immutable `quoteId`, exact debit/net credit strings, fee breakdown with asset/amount, spread/rounding disclosure, provider expiry, `confirmBefore`, and terms hash. Do not return provider secrets.
- **Confirm:** `{ vaultId, quoteId, termsHash, idempotencyKey }`. No client rate, destination wallet, fee, owner, or replacement amount is accepted. Require a fresh authenticated explicit user action under the app's session/PIN policy. Bind the key to the canonical Vault/quote/terms tuple. Same key and tuple returns the existing operation; a different tuple yields `IDEMPOTENCY_CONFLICT`, not an old success.
- **Read status:** authenticated owner-only operation lookup, returning `pending`, `confirmed`, `failed`, or `needs_review`, amounts, reservation status and receipt when known. Refresh after reload, reconnect and navigation; never prompt a new payment solely because a request timed out.
- **Cancel quote:** only unconsumed quotes may be cancelled. Closing review before confirmation has no balance effect. After confirmation, closing the screen cannot cancel or release submitted funds.

Use server/database time. Set `confirmBefore = providerExpiresAt - configured safety margin`; document and test the margin against measured provider latency before release. Check it at reservation **and immediately before submission**. Missing/expired/unverifiable provider quotes are unavailable. UI countdown is informational. An expired quote requires new terms and another explicit confirmation, never a silent reprice.

The provider adapter must be proven to support all of the following before execution is built or enabled:

1. Exact-amount BTC/USD quotes, minor-unit semantics, complete fees/spread, durable quote identity, and a binding expiry.
2. Execution bound to that quote and its limits, with documented expiry/slippage behavior; ordinary market-price estimates or unbounded intra-ledger transfers do not qualify.
3. Durable provider idempotency, with retry retention/semantics, or an equally strong documented means of proving an attempt was never executed before sending again.
4. Authenticated lookup/history of final state, both asset deltas, wallet pair, fees, and unique transaction identities; authenticated callbacks if used, with replay protection and polling recovery.

If Blink cannot supply these guarantees, leave the feature unavailable and evaluate an alternative settlement design separately. Do not invent GraphQL operations or treat the existing intraledger helpers as proof. This document makes no claim those capabilities exist.

Stable failure codes include `SWAP_UNAVAILABLE`, `QUOTE_EXPIRED`, `QUOTE_CHANGED`, `HODL_LOCKED`, `INSUFFICIENT_AVAILABLE`, `IDEMPOTENCY_CONFLICT`, `RECONCILIATION_HOLD`. Return sanitized messages, not provider internals.

## 6. Confirmation and recovery protocol

Internal operation states: `reserved → submitting → pending_provider | needs_review | confirmed | failed`. `pending_provider → needs_review | confirmed | failed`; `needs_review → confirmed | failed` only with definitive evidence and audited resolution. Terminal states cannot be reopened; subsequent correction is a separate linked accounting operation.

1. In one short database transaction, authenticate/authorize, claim or replay the client key, lock the Vault and balances, lock the quote, and recheck active status, policy, versions, expiry, reconciliation and available funds. Create the operation, exact source reservation/journal and outbox job; consume the quote. Return the operation ID once committed. Any error rolls everything back.
2. All allocation writers use the same lock order: Vault IDs sorted, user-wallet/account IDs sorted, balance assets sorted, then quote/operation rows. Worker job claims commit before taking these locks. Never lock an operation and then wait for its Vault while another path takes the opposite order. Retry database deadlocks only before an external side effect.
3. Worker locks/leases the job, rechecks eligibility and expiry, commits `submitting` plus the durable provider key/attempt **before** the HTTP request. Do not hold database locks across a network call. A known pre-submit rejection/expiry releases the reservation and records `failed` atomically.
4. Submit only the immutable quoted amount, wallets and provider quote with the same provider key. Accepted or pending status retains the reservation. Timeout, lost connection, crash in `submitting`, malformed response, missing ID or uncertain failure becomes `needs_review`; no release, new quote or blind resend.
5. Poll/verify provider status by durable identity. Retry execution only if verified provider idempotency makes it safe (and the quote permits it), or definitive provider evidence proves no execution. A local lease expiry or empty eventually consistent history is not that proof. Definitive failure with no financial effect releases once. Expiry after submission does not prove failure.
6. On verified exact success, one database transaction locks the same accounts/operation, deduplicates settlement identities, posts the balanced journal, consumes the reservation, updates allocation/projections, marks the operation and user transaction confirmed, and writes conversion audit plus notification outbox. Commit failure leaves the operation recoverable by provider lookup, not by resending payment.
7. A repeated callback, status poll, confirmation request or worker run returns the same receipt without extra postings. Notification failure cannot undo a settled conversion. Notify success only from committed confirmed state.

Disabling new swaps must not disable lookup, reconciliation or settlement of existing operations. No automated compensating trade is permitted. Operator resolution requires recorded provider evidence and an authorized, audited procedure; it cannot be a manual status toggle.

## 7. HODL and other spending restrictions

Conservative first-release rule: **no swaps in either direction in a HODL Vault before maturity**, even after user confirmation. Conversion is not a tap-out, and no penalty-free early exit is created. Validate type, commitment dates and active status server-side at quote, reservation and pre-submit stages. Missing or invalid HODL dates fail closed; maturity is inclusive at server time (`now >= locked_until`), with a valid start before maturity.

After maturity, use the same allocation/reservation checks as Stack Vaults. Never reset `created_at`, commitment months, or maturity by swapping. Preserve ordinary HODL withdrawal/tap-out behavior in `calculateHodlTapOut` (declining penalty with upward sat rounding) and Stack withdrawal penalties; a swap does not place funds into the available spending wallet.

Every withdrawal, transfer, deletion/closure and deposit path, including mobile routes, must share the accounting service. BTC withdrawal can spend only unreserved BTC; USD holdings cannot become withdrawable sats through the legacy global-mode preparation helper. First release may block USD withdrawals with a clear instruction to request and confirm a separate eligible USD→BTC swap; never hide it in withdrawal. Restrict closure while either asset or a reservation is nonzero. Deposits add BTC only and either invalidate outstanding quote versions or require a new quote; never overwrite USD.

If a later product decision permits locked-HODL conversions, it needs a separate reviewed policy for preserving commitment and charging any exit penalty across both assets. That policy is not implied here.

## 8. Reconciliation and migration before launch

Reconcile both provider wallets against the entire ledger, not just PriceShield Vaults. Include user available balances, every Vault, platform balances, fees/penalties, pending deposits/withdrawals, reservations and conversion clearing/suspense.

- Ledger check: postings balance per asset; balance projections equal account totals; reservations equal held operations; user aggregate Vault BTC equals summed Vault BTC. Never subtract reserved funds twice.
- Custody check: compare authenticated provider snapshots and history at a documented watermark with posted custody totals, matching every intervening movement exactly once. Snapshots spanning active settlements need a consistent cut or explicit in-flight adjustment, not a guessed equality.
- Solvency check: customer owned liabilities (including reservations) plus other recognized obligations must be covered per asset by verified custody, with separately justified clearing items. Positive unexplained surplus is not freely spendable; negative differences are never covered by another customer's allocation.
- Scheduling: run before initial enablement, periodically during operation, after recovery, and on every suspicious/unmatched settlement. Release configuration must specify maximum snapshot age, polling cadence and alert routing. Missing/stale reconciliation blocks new confirmations.
- Mismatch: hold new swaps for the affected asset/provider account, retain ambiguous reservations, alert operators, and record run/evidence. Existing in-flight operations still reconcile. Resume only after documented resolution and a clean fresh run.

Migration sequence:

1. Inventory **all** writers to Vaults, wallets, transactions and provider wallets, including deposit/webhook, contribution, withdrawal and admin paths. Freeze or gate financial writes during backfill; do not dual-write through independent transactions.
2. Snapshot and reconcile existing balances and legacy treasury state/history. If funds were historically swept to USD, do not assign USD pro rata or pretend BTC liabilities are funded. Resolve ownership/backing first; insolvency or ambiguous history blocks rollout.
3. Create ledger/accounts and per-Vault balances. Backfill existing sats as BTC liabilities only where reconciled; initial USD is zero unless evidenced ownership is established. Opening journals include all user/platform custody and liabilities and must balance; no unexplained balancing plug.
4. Move every financial writer to one atomic ledger/reservation service; maintain legacy projections in that same transaction. Make deposit completion idempotent and atomic, not the current multi-step wallet/Vault update. Test crashes and conflicts before traffic resumes.
5. Shadow-reconcile totals without provider mutations; verify web/mobile owned/reserved/available balances, dual-asset receipts, goal displays and transaction history. BTC goals stay BTC-denominated; any fiat estimate is labeled and timestamped, not a spendable balance.
6. Only after the gates below pass, separately authorize limited explicit-confirmation rollout. Before any execution, rollback may restore the old read path. After execution, never drop USD allocations or undo ledger history; disable new swaps and keep settlement/status/reconciliation running.

## 9. Required acceptance evidence

Implementation is not launch-ready until these checks pass with an isolated provider simulator and real PostgreSQL transactions/constraints; live-money scripts are prohibited:

| Scenario | Required result |
| --- | --- |
| Two Vaults, including different owners, share custody | Only the explicitly selected eligible Vault changes. No full-wallet sweep or unrelated allocation change. |
| Wrong owner, forged amount/fees/wallet, cross-Vault quote | Server rejects, no reservation/provider call. Replayed keys do not reveal another owner's receipt. |
| Same confirmation duplicated concurrently or under different keys | Same operation/quote consumption, at most one provider execution and one journal. Conflicting key content rejects. |
| Withdrawal/deposit/another swap races confirmation | Nonnegative available balances and correct aggregates; all writers obey locks and version policy. |
| Fractional, unsafe-large, below-minimum or dusty amounts | Reject without rounding into a different trade. Exact fee/net minor units shown and posted in both directions. |
| Expiry at quote, reservation, worker delay or provider boundary | Reject/requote before submission; submitted ambiguity holds funds; no silent price change. |
| Locked HODL, malformed dates, maturity boundary | Both directions blocked before maturity, eligible only at valid maturity; original dates and ordinary tap-out penalties unchanged. |
| Crash before request, after provider accept, before/after DB commit | Durable recovery, no blind resend/release, verified settlement posted once and visible after reload. |
| Provider pending, HTTP error, missing ID, duplicate/out-of-order callback | Never false confirmation; hold or safely resolve using authenticated authoritative evidence. |
| Provider settles unexpected amounts or wallets | Quarantine, record actual custody/suspense once, block new swaps as needed, no silent user repricing. |
| Database error during final postings/audit/outbox | Entire local settlement rolls back; retry lookup/posting without repeating provider execution. |
| Ledger/custody mismatch, stale snapshot, legacy USD backing | New confirmations blocked; explicit resolution, no invented customer allocations. |
| Keep BTC, alert open/cancel/recovery, scheduler tick | No quote confirmation, reservation, balance mutation or provider payment. |
| Feature disabled with pending operation | New swaps rejected; pending recovery and receipts continue across web/mobile sessions. |

Launch gates: verified provider guarantees; reviewed migrations and complete writer inventory; clean opening reconciliation; passing concurrency/crash tests; owner-only API contracts wired to web/mobile; clear expiry/fee/hold/receipt UI; HODL enforcement; monitored reconciliation and incident procedure. Until then, retain the existing unavailable state. None of these future implementation gates is claimed as delivered by this design document.
