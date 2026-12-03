// Per-tab recovery metadata only: never persist the OTP or an authenticated session.
export const PENDING_LOGIN_KEY = "ustack_pending_login_v1";
// Match the existing server-side email code lifetime.
export const LOGIN_CODE_LIFETIME_MS = 5 * 60 * 1000;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function clearPendingLogin(storage: StorageLike) {
  try { storage.removeItem(PENDING_LOGIN_KEY); } catch { /* Storage may be disabled. */ }
}

export function savePendingLogin(storage: StorageLike, email: string, requestedAt = Date.now()) {
  try {
    storage.setItem(PENDING_LOGIN_KEY, JSON.stringify({ email: email.trim(), requestedAt }));
  } catch { /* App switching still preserves React state when storage is disabled. */ }
}

export function readPendingLogin(storage: StorageLike, now = Date.now()): { email: string } | null {
  try {
    const raw = storage.getItem(PENDING_LOGIN_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (typeof value?.email === "string" && value.email.trim() &&
      typeof value.requestedAt === "number" && Number.isFinite(value.requestedAt) &&
      value.requestedAt > 0 && value.requestedAt <= now &&
      now - value.requestedAt < LOGIN_CODE_LIFETIME_MS) {
      return { email: value.email.trim() };
    }
  } catch { /* Corrupt or unavailable storage must never prevent signing in. */ }
  clearPendingLogin(storage);
  return null;
}
