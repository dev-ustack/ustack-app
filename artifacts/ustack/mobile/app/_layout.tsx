import { useEffect, useRef, useState } from 'react';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppState, AppStateStatus, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  useFonts,
  Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
} from '@expo-google-fonts/inter';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';

import { AuthProvider, useAuth } from '@/lib/auth-context';
import { queryClient } from '@/lib/query-client';
import { Colors } from '@/constants/colors';
import LockScreen from '@/components/LockScreen';
import { isBiometricAvailable } from '@/lib/biometric';
import {
  requestNotificationPermission,
  getExpoPushToken,
  addNotificationListener,
  addResponseListener,
  setBadgeCount,
} from '@/lib/notifications';
import { api } from '@/lib/api';

SplashScreen.preventAutoHideAsync();

// How long the app must be in the background before requiring re-auth (ms)
const LOCK_AFTER_BACKGROUND_MS = 30_000;

// ── App lock + notification wrapper (must sit inside AuthProvider) ────────────

function AppLockWrapper({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, biometricEnabled, pinEnabled, isLoading } = useAuth();
  const [locked, setLocked] = useState(false);

  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const backgroundedAt = useRef<number | null>(null);
  // Prevents triggering the launch-lock more than once per session
  const launchLockChecked = useRef(false);

  // ── Lock on initial launch when biometric is already enabled ─────────────
  useEffect(() => {
    if (isLoading || launchLockChecked.current) return;
    if (!isAuthenticated || !biometricEnabled) { launchLockChecked.current = true; return; }
    launchLockChecked.current = true;

    isBiometricAvailable().then((available) => {
      if (available) setLocked(true);
    });
  }, [isLoading, isAuthenticated, biometricEnabled]);

  // ── Lock when returning from background ──────────────────────────────────
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      const prev = appStateRef.current;
      appStateRef.current = nextState;

      // Record when we went to background
      if (prev === 'active' && (nextState === 'background' || nextState === 'inactive')) {
        backgroundedAt.current = Date.now();
      }

      // On returning to foreground, check if we need to lock
      if (nextState === 'active' && backgroundedAt.current !== null) {
        const gap = Date.now() - backgroundedAt.current;
        backgroundedAt.current = null;
        if (gap >= LOCK_AFTER_BACKGROUND_MS && isAuthenticated && biometricEnabled) {
          const available = await isBiometricAvailable();
          if (available) setLocked(true);
        }
      }
    });

    return () => sub.remove();
  }, [isAuthenticated, biometricEnabled]);

  // ── Push notification setup (once, after login) ──────────────────────────
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    let registering = false;
    const register = async () => {
      if (cancelled || registering) return;
      registering = true;
      try {
        const granted = await requestNotificationPermission();
        if (granted && !cancelled) {
          const token = await getExpoPushToken();
          if (token && !cancelled) await api.savePushToken(token);
        }
      } catch {
        console.warn('[notifications] Could not register push; will retry on returning to the app.');
      } finally {
        registering = false;
      }
    };
    void register();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void register();
    });
    return () => { cancelled = true; subscription.remove(); };
  }, [isAuthenticated]);

  // ── Foreground notification listener ─────────────────────────────────────
  useEffect(() => {
    const notifSub = addNotificationListener(() => {
      queryClient.invalidateQueries({ queryKey: ['/notifications'] });
    });
    const responseSub = addResponseListener((response) => {
      queryClient.invalidateQueries({ queryKey: ['/notifications'] });
      const data = response.notification.request.content.data as { type?: string } | undefined;
      if (data?.type === 'stack_reminder' || data?.type === 'price_shield_alert') router.push('/(tabs)/activity');
    });
    return () => { notifSub.remove(); responseSub.remove(); };
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {children}
      {locked && isAuthenticated && biometricEnabled && (
        <LockScreen
          onUnlock={() => setLocked(false)}
          pinEnabled={pinEnabled}
        />
      )}
    </View>
  );
}

// ── Root layout ───────────────────────────────────────────────────────────────

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
  });

  useEffect(() => { SystemUI.setBackgroundColorAsync(Colors.background); }, []);
  useEffect(() => { if (fontsLoaded || fontError) SplashScreen.hideAsync(); }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.background }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <AppLockWrapper>
              <StatusBar style="light" backgroundColor={Colors.background} />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: Colors.background },
                  animation: 'slide_from_right',
                }}
              >
                <Stack.Screen name="index" />
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="vault/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="deposit" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
              </Stack>
            </AppLockWrapper>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
