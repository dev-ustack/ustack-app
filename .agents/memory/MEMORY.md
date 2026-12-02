- [pg client-side shim](pg-client-shim.md) — TanStack Start + Vite doesn't tree-shake Node.js deps (pg, jose) from client bundles; requires a custom Vite plugin to stub them.
- [vault-theme tsx naming](vault-theme-tsx.md) — vault-theme must be .tsx (not .ts) because it exports a JSX VaultIcon component; Vite/esbuild rejects JSX in .ts files.
- [android-apk-build](android-apk-build.md) — Full Android APK build setup on Replit; Java 21 required, SDK Platform 36 required, nohup doesn't work in sandbox.

- [Mobile REST API layer](mobile-rest-api.md) — /api/mobile/* handler in mobile-rest.server.ts; wired into server.ts before TanStack SSR handler.
    - [Expo mobile app](expo-mobile-app.md) — Full Expo SDK 52 app in mobile/ directory; shares backend DB via REST API.
    - [Mobile REST API layer](mobile-rest-api.md) — /api/mobile/* handler in mobile-rest.server.ts; wired into server.ts before TanStack SSR handler.
- [Expo mobile app](expo-mobile-app.md) — Full Expo SDK 52 app in mobile/ directory; shares backend DB via REST API.
- [PriceShield financial safety](price-shield-safety.md) — Alert-only, shared market reference; never substitute a treasury-wide swap for a per-vault conversion.
- [UStack official brand](ustack-brand.md) — Official navy/orange palette, accessible fintech direction, and “USTACK. Because Money Matters.” slogan.
