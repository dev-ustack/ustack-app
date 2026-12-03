---
name: Dual-channel UStack alerts
description: User requirement for mobile push and email on Stack reminders and PriceShield alerts.
---

Both Stack contribution reminders and PriceShield alerts must send mobile pop-up push notifications and email.

**Why:** The user explicitly requested both delivery channels for both alert types.

**How to apply:** Use the existing notification identity for each alert and retry channels independently. Permission denial or unavailable push must not prevent email. Alerts never authorize fund movement.

An Expo integration connection does not necessarily expose project discovery, project creation, or Android push-credential management, and does not authenticate a separate dashboard browser session.

**Why:** The connected integration exposed build/log operations but not those setup operations; dashboard inspection still required independent sign-in.

**How to apply:** Re-check the currently exposed integration operations before promising automated setup. Use a user-provided project URL or an explicitly authorized dashboard session when discovery is unavailable. Never request account passwords or FCM private keys in chat.
