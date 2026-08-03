import { useEffect, useRef, useState } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppState, AppStateStatus, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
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
import * as Notifications from 'expo-notifications';

SplashScreen.preventAutoHideAsync();

// Grace period before lock triggers (ms)
const LOCK_AFTER_BACKGROUND_MS = 30_000;

// ── App lock wrapper (must be inside AuthProvider) ────────────────────────────

function AppLockWrapper({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, biometricEnabled } = useAuth();
  const [locked, setLocked] = useState(false);
  const appState = useRef<AppStateStatus>(AppState.currentState);
  const backgroundedAt = useRef<number | null>(null);
  const lockCheckDone = useRef(false);

  // Trigger lock on resume if user has been away long enough
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      const prev = appState.current;
      appState.current = nextState;

      if (prev === 'active' && (nextState === 'background' || nextState === 'inactive')) {
        backgroundedAt.current = Date.now();
      }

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

  // Setup push notifications once authenticated
  useEffect(() => {
    if (!isAuthenticated) return;
    (async () => {
      try {
        const granted = await requestNotificationPermission();
        if (granted) {
          const token = await getExpoPushToken();
          if (token) {
            await api.savePushToken(token).catch(() => { /* non-critical */ });
          }
        }
      } catch { /* non-critical */ }
    })();
  }, [isAuthenticated]);

  // Listen to incoming notifications while app is active
  useEffect(() => {
    const notifSub = addNotificationListener((notification) => {
      // Refresh notification queries when a push arrives
      queryClient.invalidateQueries({ queryKey: ['/notifications'] });
    });

    const responseSub = addResponseListener((response) => {
      // On tap: navigate to activity tab
      // Router navigation is handled naturally by expo-router
      queryClient.invalidateQueries({ queryKey: ['/notifications'] });
    });

    return () => {
      notifSub.remove();
      responseSub.remove();
    };
  }, []);

  function handleUnlock() {
    setLocked(false);
  }

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {children}
      {locked && isAuthenticated && biometricEnabled && (
        <LockScreen onUnlock={handleUnlock} />
      )}
    </View>
  );
}

// ── Root layout ───────────────────────────────────────────────────────────────

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold,
  });

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(Colors.background);
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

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
