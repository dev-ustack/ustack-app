---
name: PriceShield financial safety
description: Alert-only scope and the accounting boundary required before any future per-vault conversion.
---

PriceShield V1 must never automatically convert or move funds on a price change, alert, notification opening, acknowledgement, ignored alert, or recovery. Each Stack and Vault has independent opt-in; all use a shared rolling BTC/USD reference, never their creation or funding price.

**Why:** The user explicitly required alert-only behavior. Earlier PriceShield behavior swept shared treasury wallets, which cannot safely represent an individual vault conversion.

**How to apply:** Preserve this boundary in future strategy work. Do not enable a vault conversion by calling a treasury-wide swap. First establish independent BTC/USD allocations and ledger settlement with existing HODL restrictions. No fake executable quote should be shown when that accounting is unavailable.

Blink public price units were verified against live schema and responses rather than inferred from mobile UI. Public API prices can use different units between realtime and historical operations.

**Why:** Comparing prices with incompatible units would trigger false financial alerts.

**How to apply:** Re-verify operation semantics if Blink changes its schema. Inspection sources and conversion details are in the project's PriceShield V1 documentation.

PriceShield push delivery is a durable, at-least-once outbox. A single notification record and event/vault association are idempotent, but an ambiguous provider response during a process crash cannot prove whether an OS push was delivered.

**Why:** Expo acceptance is not device delivery, and no provider-side idempotency guarantee is available in this integration.

**How to apply:** Keep database records and notification actions deduplicated, record each delivery attempt, and describe the delivery ambiguity rather than claiming exactly-once push delivery.
