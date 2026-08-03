import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator,
  TextInput, KeyboardAvoidingView, Platform, Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '@/constants/colors';
import Logo from '@/components/Logo';
import { authenticateWithBiometrics, getBiometricType, getBiometricIconName } from '@/lib/biometric';
import { api } from '@/lib/api';

const { height } = Dimensions.get('window');

interface Props {
  onUnlock: () => void;
  pinEnabled?: boolean;
}

type ActiveView = 'biometric' | 'pin';

export default function LockScreen({ onUnlock, pinEnabled = false }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [biometricType, setBiometricType] = useState<string>('Biometrics');
  const [iconName, setIconName] = useState<'finger-print-outline' | 'scan-outline' | 'lock-closed-outline'>('finger-print-outline');
  const [activeView, setActiveView] = useState<ActiveView>('biometric');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const didAutoTrigger = useRef(false);

  useEffect(() => {
    // Load biometric label/icon first, then auto-trigger after a short delay
    // (expo-local-authentication needs the component to be fully mounted)
    (async () => {
      const type = await getBiometricType();
      if (type) setBiometricType(type);
      const icon = await getBiometricIconName();
      setIconName(icon);
    })();

    // Small delay ensures the native biometric dialog doesn't compete with
    // React Native's own render cycle — fixes a known timing issue on iOS
    const timer = setTimeout(() => {
      if (!didAutoTrigger.current) {
        didAutoTrigger.current = true;
        triggerBiometric();
      }
    }, 350);

    return () => clearTimeout(timer);
  }, []);

  async function triggerBiometric() {
    setLoading(true);
    setError('');
    try {
      const result = await authenticateWithBiometrics('Unlock UStack');
      if (result.success) {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onUnlock();
      } else {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        // 'UserCancel' means they dismissed — give them the option to try again or use PIN
        // Any other error is a real failure
        const cancelled = result.error === 'UserCancel' || result.error === 'SystemCancel';
        setError(cancelled ? 'Tap to try again.' : 'Biometric failed. Try again or use your PIN.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handlePinVerify() {
    if (pin.length !== 6) { setPinError('Enter your 6-digit PIN.'); return; }
    setPinLoading(true);
    setPinError('');
    try {
      const res = await api.verifyPin(pin);
      if (res.ok) {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onUnlock();
      }
    } catch (e: any) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setPinError(e.message ?? 'Incorrect PIN.');
      setPin('');
    } finally {
      setPinLoading(false);
    }
  }

  // ── PIN view ──────────────────────────────────────────────────────────────

  if (activeView === 'pin') {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.glow} />

        <View style={styles.content}>
          <Logo size={60} />
          <Text style={styles.appName}>UStack</Text>
          <Text style={styles.subtitle}>Enter your PIN</Text>
        </View>

        <View style={styles.pinSection}>
          <TextInput
            style={styles.pinInput}
            value={pin}
            onChangeText={setPin}
            keyboardType="numeric"
            secureTextEntry
            maxLength={6}
            placeholder="••••••"
            placeholderTextColor={Colors.mutedForeground}
            autoFocus
          />
          {pinError ? <Text style={styles.error}>{pinError}</Text> : null}

          <TouchableOpacity
            style={[styles.primaryBtn, (pinLoading || pin.length < 6) && styles.btnDisabled]}
            onPress={handlePinVerify}
            disabled={pinLoading || pin.length < 6}
          >
            {pinLoading
              ? <ActivityIndicator color={Colors.primaryForeground} />
              : <Text style={styles.primaryBtnText}>Unlock</Text>
            }
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.switchBtn}
            onPress={() => { setActiveView('biometric'); setPin(''); setPinError(''); }}
          >
            <Ionicons name={iconName} size={16} color={Colors.primary} />
            <Text style={styles.switchBtnText}>Use {biometricType} instead</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    );
  }

  // ── Biometric view ────────────────────────────────────────────────────────

  return (
    <View style={styles.container}>
      <View style={styles.glow} />

      <View style={styles.content}>
        <Logo size={72} />
        <Text style={styles.appName}>UStack</Text>
        <Text style={styles.subtitle}>Unlock to continue</Text>
      </View>

      <View style={styles.actions}>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TouchableOpacity
          style={[styles.primaryBtn, loading && styles.btnDisabled]}
          onPress={() => { didAutoTrigger.current = true; triggerBiometric(); }}
          disabled={loading}
          activeOpacity={0.75}
        >
          {loading ? (
            <ActivityIndicator color={Colors.primaryForeground} />
          ) : (
            <>
              <Ionicons name={iconName} size={24} color={Colors.primaryForeground} />
              <Text style={styles.primaryBtnText}>
                {error ? `Try ${biometricType} Again` : `Use ${biometricType}`}
              </Text>
            </>
          )}
        </TouchableOpacity>

        {pinEnabled && (
          <TouchableOpacity
            style={styles.switchBtn}
            onPress={() => { setActiveView('pin'); setError(''); }}
          >
            <Ionicons name="keypad-outline" size={16} color={Colors.mutedForeground} />
            <Text style={styles.switchBtnText}>Use PIN instead</Text>
          </TouchableOpacity>
        )}

        <Text style={styles.hint}>Secured by {biometricType}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Colors.background,
    zIndex: 9999,
    elevation: 9999,
    justifyContent: 'space-between',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
  glow: {
    position: 'absolute',
    top: -60,
    left: '10%',
    right: '10%',
    height: height * 0.5,
    backgroundColor: Colors.primary,
    opacity: 0.05,
    borderRadius: 999,
    transform: [{ scaleX: 2 }],
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  appName: {
    color: Colors.foreground,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    marginTop: 8,
  },
  subtitle: {
    color: Colors.mutedForeground,
    fontSize: 16,
    fontWeight: '500',
  },
  actions: {
    gap: 14,
    alignItems: 'center',
  },
  pinSection: {
    gap: 14,
    paddingBottom: 16,
  },
  error: {
    color: Colors.destructive,
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: Colors.radius,
    paddingVertical: 16,
    paddingHorizontal: 40,
    width: '100%',
  },
  btnDisabled: { opacity: 0.5 },
  primaryBtnText: {
    color: Colors.primaryForeground,
    fontSize: 17,
    fontWeight: '700',
  },
  pinInput: {
    backgroundColor: Colors.card,
    borderRadius: Colors.radius,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.foreground,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 12,
    paddingVertical: 18,
  },
  switchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  switchBtnText: {
    color: Colors.mutedForeground,
    fontSize: 14,
    fontWeight: '500',
  },
  hint: {
    color: Colors.mutedForeground,
    fontSize: 13,
    fontWeight: '500',
  },
});
