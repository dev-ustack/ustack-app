import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getMe, logout as revokeSession } from "@/lib/api/auth.functions";
import { clearStoredSession, readStoredSession, SESSION_HEARTBEAT_MS, SESSION_KEYS } from "@/lib/web-session";

export interface AuthUser {
  id: string;
  username: string;
  email: string;
}

export interface AuthProfile {
  display_name: string;
  avatar_initials: string;
  avatar_color: string;
  profile_picture_url: string | null;
  biometric_enabled: boolean;
  notification_preferences: Record<string, boolean>;
}

interface AuthState {
  user: AuthUser | null;
  profile: AuthProfile | null;
  token: string | null;
  refreshToken: string | null;
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  login: (accessToken: string, refreshToken: string, user: AuthUser) => void;
  logout: () => void;
  refreshProfile: () => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null, profile: null, token: null, refreshToken: null, loading: true,
  login: () => {}, logout: () => {}, refreshProfile: async () => {},
  isAuthenticated: false,
});

const SIGNED_OUT: AuthState = {
  user: null, profile: null, token: null, refreshToken: null, loading: false,
};

function getLocalStorageSafely(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Some mobile browsers deny storage access in private or restricted modes.
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const generation = useRef(0);
  const activeSession = useRef<{ token: string; refreshToken: string } | null>(null);
  const sessionIsMemoryOnly = useRef(false);
  const [state, setState] = useState<AuthState>({ ...SIGNED_OUT, loading: true });

  const logout = useCallback(() => {
    const storage = getLocalStorageSafely();
    let refreshToken: string | null = null;
    try {
      refreshToken = storage?.getItem(SESSION_KEYS.refresh) ?? null;
    } catch {
      // Logout must still clear in-memory credentials if storage is restricted.
    }
    generation.current++;
    activeSession.current = null;
    sessionIsMemoryOnly.current = false;
    try {
      if (storage) clearStoredSession(storage);
    } catch {
      // Storage may be read-only; the in-memory session is still revoked.
    }
    queryClient.clear();
    setState(SIGNED_OUT);
    // Clearing this browser's credentials must work even when it is offline.
    if (refreshToken) void revokeSession({ data: { refreshToken } }).catch(() => {});
  }, [queryClient]);

  const isCurrentSession = useCallback((version: number, token: string, refreshToken: string) => {
    if (sessionIsMemoryOnly.current) {
      return generation.current === version &&
        activeSession.current?.token === token &&
        activeSession.current.refreshToken === refreshToken;
    }
    const storage = getLocalStorageSafely();
    if (!storage) return false;
    let stored;
    try {
      stored = readStoredSession(storage);
    } catch {
      return false;
    }
    return generation.current === version && stored.status === "valid" &&
      stored.token === token && stored.refreshToken === refreshToken;
  }, []);

  const applyToken = useCallback(async (token: string, refreshToken: string) => {
    const version = ++generation.current;
    activeSession.current = { token, refreshToken };
    queryClient.clear();
    setState({ ...SIGNED_OUT, loading: true });
    try {
      const data = await getMe({ data: { token } });
      // A late request must not restore an expired/logged-out/replaced account.
      if (!isCurrentSession(version, token, refreshToken)) {
        if (generation.current === version) logout();
        return;
      }
      setState({
        user: data.user as AuthUser,
        profile: data.profile as AuthProfile,
        token,
        refreshToken,
        loading: false,
      });
    } catch {
      if (generation.current === version) logout();
    }
  }, [isCurrentSession, logout, queryClient]);

  useEffect(() => {
    const checkSession = () => {
      const storage = getLocalStorageSafely();
      if (!storage) {
        if (!activeSession.current) setState(SIGNED_OUT);
        return;
      }
      let stored;
      try {
        stored = readStoredSession(storage);
      } catch {
        if (!activeSession.current) setState(SIGNED_OUT);
        return;
      }
      if (stored.status !== "valid") {
        if (sessionIsMemoryOnly.current && activeSession.current) return;
        let hasSavedCredentials = false;
        try {
          hasSavedCredentials = !!storage.getItem(SESSION_KEYS.token) ||
            !!storage.getItem(SESSION_KEYS.refresh);
        } catch {
          // Treat inaccessible storage as unavailable, not as a render crash.
        }
        if (activeSession.current || hasSavedCredentials) logout();
        else setState(SIGNED_OUT);
        return;
      }
      if (activeSession.current?.token !== stored.token ||
        activeSession.current.refreshToken !== stored.refreshToken) {
        void applyToken(stored.token, stored.refreshToken);
      }
      // Never refresh the timestamp before checking it, or returning would
      // silently revive an expired session. Hidden tabs cannot keep it alive.
      if (document.visibilityState !== "hidden") {
        try { storage.setItem(SESSION_KEYS.lastSeen, String(Date.now())); } catch {
          sessionIsMemoryOnly.current = true;
        }
      }
    };
    const rememberDeparture = () => {
      const storage = getLocalStorageSafely();
      if (!storage) return;
      try {
        if (readStoredSession(storage).status === "valid") {
          storage.setItem(SESSION_KEYS.lastSeen, String(Date.now()));
        }
      } catch {
        // Leaving the page must not throw if browser storage is unavailable.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") rememberDeparture();
      else checkSession();
    };
    const onStorage = (event: StorageEvent) => {
      const storage = getLocalStorageSafely();
      if (storage && event.storageArea === storage &&
        (event.key === null || event.key === SESSION_KEYS.refresh ||
          (event.key === SESSION_KEYS.token && event.newValue === null))) {
        // Login writes refresh last. Do not read the half-written credential
        // pair when another tab receives the access-token write first.
        checkSession();
      }
    };
    checkSession();
    const heartbeat = window.setInterval(checkSession, SESSION_HEARTBEAT_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", rememberDeparture);
    window.addEventListener("pageshow", checkSession);
    window.addEventListener("focus", checkSession);
    window.addEventListener("storage", onStorage);
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", rememberDeparture);
      window.removeEventListener("pageshow", checkSession);
      window.removeEventListener("focus", checkSession);
      window.removeEventListener("storage", onStorage);
      generation.current++;
      activeSession.current = null;
    };
  }, [applyToken, logout]);

  const login = useCallback((accessToken: string, refreshToken: string, user: AuthUser) => {
    const version = ++generation.current;
    let persisted = false;
    const storage = getLocalStorageSafely();
    try {
      if (storage) {
        storage.setItem(SESSION_KEYS.lastSeen, String(Date.now()));
        storage.setItem(SESSION_KEYS.token, accessToken);
        storage.setItem(SESSION_KEYS.refresh, refreshToken);
        persisted = true;
      }
    } catch {
      // Keep the current tab usable; this browser session won't survive reload.
    }
    activeSession.current = { token: accessToken, refreshToken };
    sessionIsMemoryOnly.current = !persisted;
    queryClient.clear();
    setState({ ...SIGNED_OUT, user, token: accessToken, refreshToken, loading: false });
    getMe({ data: { token: accessToken } }).then((data) => {
      if (isCurrentSession(version, accessToken, refreshToken)) {
        setState((s) => ({ ...s, profile: data.profile as AuthProfile }));
      }
    }).catch(() => {});
  }, [isCurrentSession, queryClient]);

  const refreshProfile = useCallback(async () => {
    if (!state.token) return;
    const version = generation.current;
    const data = await getMe({ data: { token: state.token } });
    if (state.refreshToken && isCurrentSession(version, state.token, state.refreshToken)) {
      setState((s) => ({ ...s, profile: data.profile as AuthProfile }));
    }
  }, [state.token, state.refreshToken, isCurrentSession]);

  return (
    <AuthContext.Provider value={{
      ...state,
      login, logout, refreshProfile,
      isAuthenticated: !!state.user && !!state.token,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
