export const AWAY_TIMEOUT_MS = 15 * 60 * 1000;
export const SESSION_HEARTBEAT_MS = 15 * 1000;
export const SESSION_KEYS = {
  token: "ustack_token",
  refresh: "ustack_refresh",
  lastSeen: "ustack_session_last_seen",
} as const;

type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type StoredSession =
  | { status: "valid"; token: string; refreshToken: string }
  | { status: "missing" | "expired" };

export function isAwaySessionExpired(lastSeen: string | null, now = Date.now()): boolean {
  const timestamp = lastSeen ? Number(lastSeen) : NaN;
  return !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > now ||
    now - timestamp >= AWAY_TIMEOUT_MS;
}

export function readStoredSession(storage: SessionStorage, now = Date.now()): StoredSession {
  try {
    const token = storage.getItem(SESSION_KEYS.token);
    const refreshToken = storage.getItem(SESSION_KEYS.refresh);
    if (!token || !refreshToken) return { status: "missing" };
    if (isAwaySessionExpired(storage.getItem(SESSION_KEYS.lastSeen), now)) return { status: "expired" };
    return { status: "valid", token, refreshToken };
  } catch {
    // Blocked browser storage must behave like a signed-out session, not crash the app.
    return { status: "missing" };
  }
}

export function clearStoredSession(storage: SessionStorage) {
  Object.values(SESSION_KEYS).forEach((key) => storage.removeItem(key));
}

/** Guest routes must never mount for an authenticated user, including on Back. */
export function getAuthRouteRedirect(pathname: string, authenticated: boolean): "/app" | "/auth" | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  const guestRoutes = ["/", "/auth", "/signup", "/welcome", "/onboarding"];
  if (authenticated && guestRoutes.includes(path)) return "/app";
  if (!authenticated && (path === "/app" || path.startsWith("/app/"))) return "/auth";
  return null;
}

export function getAuthGateDecision(pathname: string, renderedPathname: string, authenticated: boolean) {
  const redirect = getAuthRouteRedirect(pathname, authenticated);
  return {
    redirect,
    // The router can change its location before committing the next Outlet.
    // Do not reveal an old, now-forbidden page during that loading interval.
    hold: redirect === null && getAuthRouteRedirect(renderedPathname, authenticated) !== null,
  };
}
