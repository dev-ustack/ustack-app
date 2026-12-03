# PriceShield V1

## Safety boundary

PriceShield only writes market events, per-vault alert associations, and notifications. It never calls a payment or conversion function. The legacy automatic evaluator is an inert compatibility entry point; unrelated treasury functions remain available to their existing callers.

Vaults currently account for BTC sats only. Blink BTC and USD settlement wallets are treasury-wide, not individual vault allocations. Therefore **Review Swap opens the vault for exposure review but cannot quote or execute a per-vault conversion**. Enabling execution requires independent USD allocations, transaction accounting, reconciliation, and enforcement of HODL restrictions. No treasury-wide swap is used as a substitute.

The prerequisite [individually confirmed Vault swap safety design](vault-swap-safety-design.md) specifies the proposed dual-asset allocations, executable-quote contract, reservations and balanced ledger, idempotent confirmation/recovery, reconciliation, migration and launch gates. It blocks pre-maturity HODL swaps in both directions. This is a design only: execution remains unavailable, and provider quote/idempotency capabilities must be verified before implementation.

## Verified Blink behavior

Checked the public GraphQL schema and live responses at https://api.blink.sv/graphql.

- `realtimePrice(currency: "USD")` and `realtimePrice(currency: "ZMW")` return Unix-second timestamps and base/offset prices. Their `btcSatPrice` is display-currency minor units per sat. Both USD and ZMW have two fraction digits: major units/BTC = `base / 10^offset * 100000000 / 100`.
- `btcPriceList(range: ONE_DAY)` returns approximately hourly samples spanning a day. Historical `price.currencyUnit` is `USDCENT`; divide base/offset by 100 for USD/BTC. The nearest sample to the live observation minus 24 hours is accepted only within 90 minutes. Missing/stale history does not trigger an event.
- `currencyConversionEstimation(amount: 1, currency: "ZMW")` returns whole sats for K1. Requested as a public conversion estimate, not a valid executable swap quote; the more precise realtime ZMW rate is used for displayed valuations.
- Current prices older than ten minutes are rejected. BTC/USD movement is not reported as BTC/ZMW movement.
- WebSocket realtime-price subscriptions are documented, but this application retains its existing backend polling architecture.

Sources:

- https://dev.blink.sv/public-api-reference.html
- https://dev.blink.sv/api/websocket
- https://github.com/blinkbitcoin/blink-mobile — price adapter and price conversion hook
- https://github.com/blinkbitcoin/blink-skills — public price and conversion examples
- The supplied `blinkbitcoin/blink` repository link returned 404 during inspection; its implementation and notification thresholds were not verified.

## Trigger and reliability

The singleton config stores downside threshold **5%**, recovery threshold **4%**, and poll interval **60 seconds**. These are temporary configurable defaults, not validated risk-management parameters.

All vaults use the same rolling market reference. Trigger at change <= -5%; re-arm only above -4%. The config row is locked during transitions. One active event is enforced by a database index. Older observations cannot supersede newer ones.

Each active-event scan includes enabled, active vaults with positive BTC balances. Newly enabled or funded vaults can join that event on the next poll. A unique `(event_id, vault_id)` association and transactional notification insertion prevent repeated in-app alerts; failed inserts roll back for retry. A durable push outbox resumes pending sends after connectivity returns or a backend restart; attempts and Expo acceptance/failure are recorded. Provider acceptance is not proof of delivery to a physical device, and an ambiguous provider response during a process crash may require retry. No balances or transaction ledger rows are changed. Keep BTC acknowledges only that owner's association. Review opening/cancellation is audited. Confirmed conversion audit rows require a confirmed per-vault transaction; the current product has no caller because safe per-vault settlement is not implemented.

Price polling failures leave the last stored prices available to the UI with a stale marker. Stale or invalid samples never enter the event evaluator. Polling resumes normally when Blink responds again; pending push delivery is attempted independently of price API availability.

Expo push uses the existing push-token and notification helper. The in-app notification is durable; external push delivery is best-effort and depends on device permissions, a valid Expo token, provider availability, and the backend remaining running. End-to-end device delivery is not established by the server tests.

## Verification

Automated tests cover percentage math, approximate 24-hour reference selection, hysteresis, duplicate ticks, independent Stack/HODL alerts, zero balances, disabled settings, joining an active event, authorization on acknowledgement, unchanged balances, transactional insert failures and retries, and Blink response parsing/staleness. Production build and web/native TypeScript checks are separate verification steps.

Do not run the obsolete live-treasury `scripts/test-protection.ts` as a V1 test. The V1 tests use isolated simulated state and never send money.
