---
name: Legacy framework migration
description: Why UStack retains its integrated TanStack transport alongside the REST API service.
---

Preserve the existing TanStack server-function transport rather than converting the web app to generated REST hooks during a structural migration.

**Why:** UStack's web screens depend on TanStack's serialization and error behavior; replacing the transport is a product-level change, not a file move.

**How to apply:** Keep web server functions compatible with the installed framework. Some original framework releases are blocked by the package firewall, so supported replacements may require small API-name adaptations.

Run price monitoring, mobile-money reconciliation, reminders, and withdrawal recovery in only one service.

**Why:** These jobs can affect financial state or send notifications. Starting them in both the SSR service and the REST service would duplicate side effects.

**How to apply:** Keep job startup owned by the API service; do not restart these jobs from the web SSR entry or a future video artifact.

Do not automatically push a scaffold's empty database schema into UStack's existing database during merge setup.

**Why:** UStack retains its legacy SQL migrations and real financial tables. Treating an empty shared schema as authoritative could propose destructive table removal.

**How to apply:** Install dependencies during merge setup, but apply database changes only through the application's explicit migration process after reviewing them.
