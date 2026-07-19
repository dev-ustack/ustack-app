import { useState } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, Switch, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import { Colors } from '@/constants/colors';

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, profile, signOut } = useAuth();
  const qc = useQueryClient();

  const [pinInput, setPinInput] = useState('');
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [pinError, setPinError] = useState('');

  const { data: security } = useQuery({ queryKey: ['/security'], queryFn: api.security });
  const { data: priceProtection, refetch: refetchPP } = useQuery({ queryKey: ['/price-protection'], queryFn: api.priceProtection });

  const setupPinMutation = useMutation({
    mutationFn: (pin: string) => api.setupPin(pin),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/security'] });
      setShowPinSetup(false);
      setPinInput('');
    },
    onError: (e: Error) => setPinError(e.message),
  });

  const togglePPMutation = useMutation({
    mutationFn: (enabled: boolean) => api.updatePriceProtection(enabled, priceProtection?.threshold_pct ?? 5),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/price-protection'] }),
  });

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
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.displayName}>{displayName}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <Text style={styles.username}>@{user?.username}</Text>
        </View>
      </View>

      {/* Security section */}
      <Text style={styles.sectionLabel}>Security</Text>
      <View style={styles.sectionCard}>
        {/* PIN */}
        <TouchableOpacity
          style={styles.settingRow}
          onPress={() => { setShowPinSetup(!showPinSetup); setPinError(''); setPinInput(''); }}
        >
          <View style={styles.settingIcon}>
            <Ionicons name="keypad-outline" size={20} color={Colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>Transaction PIN</Text>
            <Text style={styles.settingDesc}>{security?.pinEnabled ? 'PIN is set up' : 'Not configured'}</Text>
          </View>
          <Ionicons name={showPinSetup ? 'chevron-up' : 'chevron-forward'} size={18} color={Colors.mutedForeground} />
        </TouchableOpacity>

        {showPinSetup && (
          <View style={styles.pinSetupSection}>
            <Text style={styles.pinSetupLabel}>{security?.pinEnabled ? 'Change PIN' : 'Set up PIN'}</Text>
            <TextInput
              style={styles.pinInput}
              placeholder="Enter 6-digit PIN"
              placeholderTextColor={Colors.mutedForeground}
              value={pinInput}
              onChangeText={t => { setPinInput(t.replace(/\D/g, '').slice(0, 6)); setPinError(''); }}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
            />
            {pinError ? <Text style={styles.error}>{pinError}</Text> : null}
            <TouchableOpacity
              style={[styles.pinBtn, (pinInput.length < 6 || setupPinMutation.isPending) && styles.btnDisabled]}
              onPress={handlePinSetup}
              disabled={pinInput.length < 6 || setupPinMutation.isPending}
            >
              {setupPinMutation.isPending
                ? <ActivityIndicator color={Colors.primaryForeground} size="small" />
                : <Text style={styles.pinBtnText}>{security?.pinEnabled ? 'Update PIN' : 'Set PIN'}</Text>
              }
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.settingDivider} />

        {/* Price protection */}
        <View style={styles.settingRow}>
          <View style={styles.settingIcon}>
            <Ionicons name="shield-outline" size={20} color={Colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.settingLabel}>Price Protection</Text>
            <Text style={styles.settingDesc}>Auto-protect savings when BTC drops</Text>
          </View>
          <Switch
            value={priceProtection?.enabled ?? false}
            onValueChange={v => togglePPMutation.mutate(v)}
            trackColor={{ false: Colors.muted, true: Colors.accent + '88' }}
            thumbColor={priceProtection?.enabled ? Colors.accent : Colors.mutedForeground}
          />
        </View>
      </View>

      {/* App section */}
      <Text style={styles.sectionLabel}>App</Text>
      <View style={styles.sectionCard}>
        <View style={styles.settingRow}>
          <View style={styles.settingIcon}>
            <Ionicons name="information-circle-outline" size={20} color={Colors.teal} />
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
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: Colors.primaryForeground, fontSize: 20, fontWeight: '800' },
  displayName: { color: Colors.foreground, fontSize: 18, fontWeight: '700' },
  email: { color: Colors.mutedForeground, fontSize: 13, marginTop: 2 },
  username: { color: Colors.mutedForeground, fontSize: 13 },
  sectionLabel: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8, marginTop: 4 },
  sectionCard: { backgroundColor: Colors.card, borderRadius: Colors.radius, borderWidth: 1, borderColor: Colors.border, marginBottom: 20, overflow: 'hidden' },
  settingRow: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  settingIcon: { width: 36, height: 36, borderRadius: 10, backgroundColor: Colors.muted, alignItems: 'center', justifyContent: 'center' },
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
