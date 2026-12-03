---
name: Mobile REST API layer
description: /api/mobile/* REST handler that mirrors all TanStack server functions for the native mobile app
---

## Rule
All /api/mobile/* routes are handled by src/lib/api/mobile-rest.server.ts via handleMobileApi(), wired into src/server.ts before the TanStack SSR handler.

**Why:** TanStack Start server functions cannot be called cross-origin from a native app; a plain REST layer using the same underlying DB utilities avoids that coupling.

**How to apply:** When adding new backend features, add the corresponding REST route to mobile-rest.server.ts alongside the TanStack server function.

## CORS
OPTIONS preflight returns 204 with Access-Control-Allow-Origin: * so Expo Go can reach the API.

## Inline wallet helpers
creditWallet() and creditVault() are re-implemented inline (not imported from wallet.functions.ts) to avoid pulling in createServerFn-wrapped exports.
