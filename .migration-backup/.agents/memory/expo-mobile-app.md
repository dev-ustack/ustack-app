---
name: Expo mobile app
description: Full Expo SDK 52 React Native app in mobile/ using the /api/mobile/* REST layer
---

## Rule
The mobile app lives in mobile/ and uses EXPO_PUBLIC_API_URL to point at the backend.

**How to apply:** Run with "Start mobile" workflow. For Expo Go on a physical device, set EXPO_PUBLIC_API_URL to the full Replit dev domain (https://xxx.riker.replit.dev) — localhost:5000 only works on emulators.

## Key files
mobile/lib/api.ts — typed REST client, SecureStore token persistence, auto-refresh on 401
mobile/lib/auth-context.tsx — AuthProvider + useAuth hook
mobile/constants/colors.ts — hex palette matching web app oklch tokens
mobile/app/(auth)/ — Welcome, Email, Verify OTP
mobile/app/(tabs)/ — Home, Vaults, Activity, Profile
mobile/app/vault/[id].tsx — detail with deposit/withdraw panels
mobile/app/deposit.tsx — Lightning QR invoice + Mobile Money modal

## Versions (SDK 52)
expo ~52.0.46, expo-router ~4.0.17, react 18.3.1, react-native 0.76.9
