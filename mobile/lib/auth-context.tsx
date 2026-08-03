import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, clearTokens, storeTokens, getRefreshToken } from './api';

interface User { id: string; username: string; email: string }
interface Profile { display_name: string; avatar_initials: string; avatar_color: string }

interface AuthCtx {
  user: User | null;
  profile: Profile | null;
  biometricEnabled: boolean;
  pinEnabled: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  signIn: (accessToken: string, refreshToken: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  setProfile: (p: Profile) => void;
  setBiometricEnabled: (enabled: boolean) => void;
  setPinEnabled: (enabled: boolean) => void;
}

const AuthContext = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [biometricEnabled, setBiometricEnabledState] = useState(false);
  const [pinEnabled, setPinEnabledState] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => { boot(); }, []);

  async function boot() {
    try {
      const data = await api.me();
      setUser(data.user);
      setProfile(data.profile);
      try {
        const sec = await api.security();
        setBiometricEnabledState(sec.biometricEnabled);
        setPinEnabledState(sec.pinEnabled);
      } catch { /* non-critical */ }
    } catch {
      await clearTokens();
    } finally {
      setIsLoading(false);
    }
  }

  async function signIn(accessToken: string, refreshToken: string, userData: User) {
    await storeTokens(accessToken, refreshToken);
    setUser(userData);
    try {
      const [meData, secData] = await Promise.all([api.me(), api.security()]);
      setProfile(meData.profile);
      setBiometricEnabledState(secData.biometricEnabled);
      setPinEnabledState(secData.pinEnabled);
    } catch { /* ok */ }
  }

  async function signOut() {
    try {
      const rt = await getRefreshToken();
      if (rt) await api.logout(rt);
    } catch { /* ok */ }
    await clearTokens();
    setUser(null);
    setProfile(null);
    setBiometricEnabledState(false);
    setPinEnabledState(false);
  }

  async function refreshMe() {
    try {
      const [meData, secData] = await Promise.all([api.me(), api.security()]);
      setUser(meData.user);
      setProfile(meData.profile);
      setBiometricEnabledState(secData.biometricEnabled);
      setPinEnabledState(secData.pinEnabled);
    } catch { /* ok */ }
  }

  return (
    <AuthContext.Provider value={{
      user, profile, biometricEnabled, pinEnabled,
      isAuthenticated: !!user, isLoading,
      signIn, signOut, refreshMe, setProfile,
      setBiometricEnabled: setBiometricEnabledState,
      setPinEnabled: setPinEnabledState,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
