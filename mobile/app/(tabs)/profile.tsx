import { useState, useEffect } from 'react';
import {
  ScrollView, View, Text, StyleSheet, TouchableOpacity,
  Switch, TextInput, ActivityIndicator, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import { Colors } from '@/constants/colors';
import { isBiometricAvailable, getBiometricType, authenticateWithBiometrics } from '@/lib/biometric';

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, profile, signOut, biometricEnabled, setBiometricEnabled, setPinEnabled } = useAuth();
  const qc = useQueryClient();

  // PIN state
  const [pinInput, setPinInput] = useState('');
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [pinError, setPinError] = useState('');

  // Biometric state
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricType, setBiometricTypeStr] = useState<string>('Biometrics');
  const [biometricLoading, setBiometricLoading] = useState(false);

  const { data: security } = useQuery({ queryKey: ['/security'], queryFn: api.security });
  const { data: priceProtection } = useQuery({ queryKey: ['/price-protection'], queryFn: api.priceProtection });

  useEffect(() => {
    (async () => {
      const available = await isBiometricAvailable();
      setBiometricAvailable(available);
      if (available) {
        const t = await getBiometricType();
        if (t) setBiometricTypeStr(t);
      }
    })();
  }, []);

  const setupPinMutation = useMutation({
    mutationFn: (pin: string) => api.setupPin(pin),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/security'] });
      setPinEnabled(true);
      setShowPinSetup(false);
      setPinInput('');
    },
    onError: (e: Error) => setPinError(e.message),
  });

  const togglePPMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      api.updatePriceProtection(enabled, priceProtection?.threshold_pct ?? 5),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/price-protection'] }),
  });

  async function handleToggleBiometric(value: boolean) {
    if (!biometricAvailable) {
      Alert.alert(
        'Not available',
        'Your device does not have biometric hardware or no biometrics are enrolled in Settings.'
      );
      return;
    }

    // When enabling: verify the biometric works first before saving
    if (value) {
      const result = await authenticateWithBiometrics(`Confirm ${biometricType} to enable app lock`);
      if (!result.success) {
        Alert.alert(
          'Could not verify',
          `${biometricType} failed. Make sure your biometrics are enrolled in device Settings.`
        );
        return;
      }
    }

    setBiometricLoading(true);
    try {
      await api.setBiometric(value);
      setBiometricEnabled(value);
      qc.invalidateQueries({ queryKey: ['/security'] });
      if (value) {
        Alert.alert('App lock enabled', `UStack will lock itself after ${'\u200b'}30 seconds in the background. Use ${biometricType} to unlock.`);
      }
    } catch (e: any) {
      Alert.alert('Failed to update setting', e.message);
    } finally {
      setBiometricLoading(false);
    }
  }

  const initials = profile?.avatar_initials ?? user?.username?.slice(0, 2).toUpperCase() ?? 'US';
  const displayName = profile?.display_name ?? user?.username ?? 'User';

  function handleLogout() {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);
  }

  function handlePinSetup() {
    if (pinInput.length !== 6) { setPinError('Enter a 6-digit PIN.'); return; }
    setPinError('');
    setupPinMutation.mutate(pinInput);
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: Colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 40, paddingHorizontal: 20 }}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.title}>Profile</Text>

      {/* User card */}
      <View style={styles.userCard}>
        <View style={[styles.avatar, { backgroundColor: profile?.avatar_color ? Colors[profile.avatar_color as keyof typeof Colors] as string ?? Colors.primary : Colors.primary }]}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.displayName}>{displayName}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <Text style={styles.username}>@{user?.username}</Text>
        </View>
      </View>

      {/* ── Security ─────────────────────────────────────────────── */}
      <Text style={styles.sectionLabel}>Security</Text>
      <View style={styles.sectionCard}>

        {/* Transaction PIN */}
        <TouchableOpacity
          style={styles.settingRow}
          onPress={() => { setShowPinSetup(!showPinSetup); setPinError(''); setPinInput(''); }}
        >
          <View style={styles.settingIcon}>
            <Ionicons name="keypad-outline" size={20} color={Colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>Transaction PIN</Text>
            <Text style={styles.settingDesc}>
              {security?.pinEnabled ? '6-digit PIN is active' : 'Not configured — tap to set up'}
            </Text>
          </View>
          <Ionicons name={showPinSetup ? 'chevron-up' : 'chevron-forward'} size={18} color={Colors.mutedForeground} />
        </TouchableOpacity>

        {showPinSetup && (
          <View style={styles.pinSetupSection}>
            <Text style={styles.pinSetupLabel}>
              {security?.pinEnabled ? 'Change your PIN' : 'Set a 6-digit PIN'}
            </Text>
            <TextInput
              style={styles.pinInput}
              value={pinInput}
              onChangeText={setPinInput}
              keyboardType="numeric"
              secureTextEntry
              maxLength={6}
              placeholder="••••••"
              placeholderTextColor={Colors.mutedForeground}
            />
            {pinError ? <Text style={styles.error}>{pinError}</Text> : null}
            <TouchableOpacity
              style={[styles.pinBtn, (setupPinMutation.isPending || pinInput.length < 6) && styles.btnDisabled]}
              onPress={handlePinSetup}
              disabled={setupPinMutation.isPending || pinInput.length < 6}
            >
              {setupPinMutation.isPending
                ? <ActivityIndicator color={Colors.primaryForeground} />
                : <Text style={styles.pinBtnText}>{security?.pinEnabled ? 'Update PIN' : 'Set PIN'}</Text>
              }
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.settingDivider} />

        {/* Biometric authentication */}
        <View style={styles.settingRow}>
          <View style={[styles.settingIcon, { backgroundColor: Colors.teal + '20' }]}>
            <Ionicons name="finger-print-outline" size={20} color={Colors.teal} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>{biometricType}</Text>
            <Text style={styles.settingDesc}>
              {!biometricAvailable
                ? 'Not available on this device'
                : biometricEnabled
                  ? 'Lock app with biometrics when backgrounded'
                  : 'Enable to lock app when backgrounded'
              }
            </Text>
          </View>
          {biometricLoading ? (
            <ActivityIndicator color={Colors.teal} size="small" />
          ) : (
            <Switch
              value={biometricEnabled}
              onValueChange={handleToggleBiometric}
              disabled={!biometricAvailable}
              trackColor={{ false: Colors.muted, true: Colors.teal + '66' }}
              thumbColor={biometricEnabled ? Colors.teal : Colors.mutedForeground}
            />
          )}
        </View>

        {security?.locked && (
          <>
            <View style={styles.settingDivider} />
            <View style={[styles.settingRow, { backgroundColor: Colors.destructive + '10' }]}>
              <View style={[styles.settingIcon, { backgroundColor: Colors.destructive + '20' }]}>
                <Ionicons name="warning-outline" size={20} color={Colors.destructive} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingLabel, { color: Colors.destructive }]}>Account Locked</Text>
                <Text style={styles.settingDesc}>
                  Too many failed PIN attempts. Wait 30 minutes.
                </Text>
              </View>
            </View>
          </>
        )}
      </View>

      {/* ── Savings ─────────────────────────────────────────────── */}
      <Text style={styles.sectionLabel}>Savings</Text>
      <View style={styles.sectionCard}>
        <View style={styles.settingRow}>
          <View style={[styles.settingIcon, { backgroundColor: Colors.accent + '20' }]}>
            <Ionicons name="shield-checkmark-outline" size={20} color={Colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>Price Protection</Text>
            <Text style={styles.settingDesc}>
              {priceProtection?.enabled
                ? `Auto-shield activated — ${priceProtection.threshold_pct}% threshold`
                : 'Auto-protect savings when BTC drops'}
            </Text>
          </View>
          <Switch
            value={priceProtection?.enabled ?? false}
            onValueChange={(v) => togglePPMutation.mutate(v)}
            trackColor={{ false: Colors.muted, true: Colors.accent + '66' }}
            thumbColor={priceProtection?.enabled ? Colors.accent : Colors.mutedForeground}
          />
        </View>
      </View>

      {/* ── About ─────────────────────────────────────────────── */}
      <Text style={styles.sectionLabel}>About</Text>
      <View style={styles.sectionCard}>
        <View style={styles.settingRow}>
          <View style={styles.settingIcon}>
            <Ionicons name="information-circle-outline" size={20} color={Colors.mutedForeground} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>Version</Text>
            <Text style={styles.settingDesc}>UStack 1.0.0</Text>
          </View>
        </View>

        <View style={styles.settingDivider} />

        <TouchableOpacity style={styles.settingRow} onPress={handleLogout}>
          <View style={[styles.settingIcon, { backgroundColor: Colors.destructive + '18' }]}>
            <Ionicons name="log-out-outline" size={20} color={Colors.destructive} />
          </View>
          <Text style={[styles.settingLabel, { color: Colors.destructive }]}>Sign out</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.destructive + '88'} />
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { color: Colors.foreground, fontSize: 28, fontWeight: '800', letterSpacing: -0.8, marginBottom: 20 },
  userCard: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border, padding: 20, marginBottom: 24,
  },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: Colors.primaryForeground, fontSize: 20, fontWeight: '800' },
  displayName: { color: Colors.foreground, fontSize: 18, fontWeight: '700' },
  email: { color: Colors.mutedForeground, fontSize: 13, marginTop: 2 },
  username: { color: Colors.mutedForeground, fontSize: 13 },
  sectionLabel: {
    color: Colors.mutedForeground, fontSize: 12, fontWeight: '600',
    textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8, marginTop: 4,
  },
  sectionCard: {
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border, marginBottom: 20, overflow: 'hidden',
  },
  settingRow: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  settingIcon: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: Colors.muted, alignItems: 'center', justifyContent: 'center',
  },
  settingLabel: { color: Colors.foreground, fontSize: 15, fontWeight: '600' },
  settingDesc: { color: Colors.mutedForeground, fontSize: 13, marginTop: 1 },
  settingDivider: { height: 1, backgroundColor: Colors.border, marginLeft: 64 },
  pinSetupSection: { paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  pinSetupLabel: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '600' },
  pinInput: {
    backgroundColor: Colors.muted, borderRadius: 12, borderWidth: 1, borderColor: Colors.border,
    color: Colors.foreground, fontSize: 20, fontWeight: '700', textAlign: 'center',
    letterSpacing: 8, paddingVertical: 14,
  },
  error: { color: Colors.destructive, fontSize: 13 },
  pinBtn: { backgroundColor: Colors.primary, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnDisabled: { opacity: 0.45 },
  pinBtnText: { color: Colors.primaryForeground, fontWeight: '700', fontSize: 15 },
});
