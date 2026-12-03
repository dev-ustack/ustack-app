---
name: Dual-channel UStack alerts
description: User requirement for mobile push and email on Stack reminders and PriceShield alerts.
---

Both Stack contribution reminders and PriceShield alerts must send mobile pop-up push notifications and email.

**Why:** The user explicitly requested both delivery channels for both alert types.

**How to apply:** Use the existing notification identity for each alert and retry channels independently. Permission denial or unavailable push must not prevent email. Alerts never authorize fund movement.
