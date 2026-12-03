# UStack workspace migration

The existing UI, styles, brand assets, route tree, custom authentication, SQL data access, and business logic were retained.

- `artifacts/ustack` serves the original TanStack Start website at `/`. It is registered as a web artifact, but remains server-rendered rather than being converted into a static SPA.
- `artifacts/api-server` serves `/api`, adapting the original Fetch-based REST handlers to Express. Its `src/legacy` directory contains the copied business modules used by those handlers.
- The website retains its original server functions and Fetch transport. The REST service retains the corresponding legacy business modules; future business changes must keep these copies consistent.
- Financial background jobs start only in the API service, not in the website's SSR entry.
- The existing database already contained the application's tables. No schema push or database conversion was performed. The unused scaffold Drizzle schema must not be pushed over the existing SQL schema.
- The original framework releases could not all be installed through the package security firewall. Supported Vite, TanStack, and framework-config releases were installed, with `inputValidator` adapted to the supported `validator` API.
- The web artifact uses Nitro's Node server output for production; it must not be served as static files alone.

## Verification

All 42 copied regression tests passed. Public routes, brand assets, API health, protected REST responses, treasury reads, webhook signature rejection, and rejection of an invalid session through the actual TanStack server-function transport were checked through the shared proxy. The welcome screen was visually inspected at a phone viewport. Signed-in browser screens and real payments were not exercised.

Lipila status requests returned HTTP 502 during checks. The same provider failure was present in the original application's logs; provider behavior was not changed as part of this port.
