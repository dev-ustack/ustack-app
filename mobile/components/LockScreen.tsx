import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator,
  StatusBar, Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '@/constants/colors';
import Logo from '@/components/Logo';
import { authenticateWithBiometrics, getBiometricType, getBiometricIconName } from '@/lib/biometric';

const { height } = Dimensions.get('window');

interface Props {
  onUnlock: () => void;
}

export default function LockScreen({ onUnlock }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [biometricType, setBiometricType] = useState<string>('Biometrics');
  const [iconName, setIconName] = useState<'finger-print-outline' | 'scan-outline' | 'lock-closed-outline'>('finger-print-outline');

  useEffect(() => {
    (async () => {
      const type = await getBiometricType();
      if (type) setBiometricType(type);
      const icon = await getBiometricIconName();
      setIconName(icon);
    })();
    // Trigger biometric automatically on mount
    triggerBiometric();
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
        setError('Authentication failed. Try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.background} />

      {/* Glow */}
      <View style={styles.glow} />

      <View style={styles.content}>
        <Logo size={72} />
        <Text style={styles.appName}>UStack</Text>
        <Text style={styles.subtitle}>Unlock to continue</Text>
      </View>

      <View style={styles.actions}>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TouchableOpacity
          style={[styles.biometricBtn, loading && styles.btnDisabled]}
          onPress={triggerBiometric}
          disabled={loading}
          activeOpacity={0.75}
        >
          {loading ? (
            <ActivityIndicator color={Colors.primaryForeground} />
          ) : (
            <>
              <Ionicons name={iconName} size={24} color={Colors.primaryForeground} />
              <Text style={styles.biometricBtnText}>
                {error ? 'Try Again' : `Use ${biometricType}`}
              </Text>
            </>
          )}
        </TouchableOpacity>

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
    gap: 16,
    alignItems: 'center',
  },
  error: {
    color: Colors.destructive,
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  biometricBtn: {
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
  biometricBtnText: {
    color: Colors.primaryForeground,
    fontSize: 17,
    fontWeight: '700',
  },
  hint: {
    color: Colors.mutedForeground,
    fontSize: 13,
    fontWeight: '500',
  },
});
