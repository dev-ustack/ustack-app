import { useState } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, TextInput, Modal, RefreshControl, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { Colors, vaultAccentColor } from '@/constants/colors';
import VaultCard from '@/components/VaultCard';

const VAULT_EMOJIS = ['💰', '🚀', '🏠', '📱', '✈️', '🎓', '🏖️', '💎', '🌍', '🔒'];
const VAULT_ACCENTS = [
  { key: 'btc', label: 'BTC Orange' },
  { key: 'teal', label: 'Teal' },
  { key: 'purple', label: 'Purple' },
  { key: 'gold', label: 'Gold' },
  { key: 'rose', label: 'Rose' },
  { key: 'blue', label: 'Blue' },
] as const;

export default function VaultsScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const { data: vaults, isLoading, refetch } = useQuery({
    queryKey: ['/vaults'],
    queryFn: api.vaults,
  });

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('💰');
  const [accent, setAccent] = useState<string>('btc');
  const [vaultType, setVaultType] = useState<'stack' | 'hodl'>('stack');
  const [goalSats, setGoalSats] = useState('');
  const [lockMonths, setLockMonths] = useState(6);
  const [error, setError] = useState('');

  const createMutation = useMutation({
    mutationFn: () => api.createVault({
      name, emoji, accent, vaultType,
      goalSats: parseInt(goalSats.replace(/,/g, '')) || 0,
      lockMonths: vaultType === 'hodl' ? lockMonths : 0,
      currency: 'ZMW',
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/vaults'] });
      setShowCreate(false);
      resetForm();
    },
    onError: (e: Error) => setError(e.message),
  });

  function resetForm() {
    setName(''); setEmoji('💰'); setAccent('btc');
    setVaultType('stack'); setGoalSats(''); setLockMonths(6); setError('');
  }

  function handleCreate() {
    if (!name.trim()) { setError('Give your vault a name.'); return; }
    if (!goalSats || parseInt(goalSats.replace(/,/g, '')) < 1) { setError('Set a savings goal (in sats).'); return; }
    setError('');
    createMutation.mutate();
  }

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 100, paddingHorizontal: 20 }}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={refetch} tintColor={Colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.title}>My Vaults</Text>
          <TouchableOpacity style={styles.addBtn} onPress={() => setShowCreate(true)}>
            <Ionicons name="add" size={22} color={Colors.primaryForeground} />
          </TouchableOpacity>
        </View>

        {isLoading && (
          <View style={styles.loading}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        )}

        {vaults?.map(v => (
          <VaultCard key={v.id} vault={v} onPress={() => router.push({ pathname: '/vault/[id]', params: { id: v.id } })} />
        ))}

        {!isLoading && vaults?.length === 0 && (
          <View style={styles.empty}>
            <Ionicons name="wallet-outline" size={48} color={Colors.mutedForeground} />
            <Text style={styles.emptyTitle}>No vaults yet</Text>
            <Text style={styles.emptyText}>Create a vault to start saving Bitcoin for a goal.</Text>
            <TouchableOpacity style={styles.createBtn} onPress={() => setShowCreate(true)}>
              <Text style={styles.createBtnText}>Create your first vault</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Create Vault Modal */}
      <Modal visible={showCreate} animationType="slide" presentationStyle="pageSheet">
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modal, { paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>New Vault</Text>
              <TouchableOpacity onPress={() => { setShowCreate(false); resetForm(); }}>
                <Ionicons name="close" size={24} color={Colors.mutedForeground} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
              {/* Vault type */}
              <Text style={styles.fieldLabel}>Type</Text>
              <View style={styles.typeRow}>
                {(['stack', 'hodl'] as const).map(t => (
                  <TouchableOpacity
                    key={t}
                    style={[styles.typeBtn, vaultType === t && styles.typeBtnActive]}
                    onPress={() => setVaultType(t)}
                  >
                    <Ionicons
                      name={t === 'stack' ? 'layers-outline' : 'lock-closed-outline'}
                      size={18}
                      color={vaultType === t ? Colors.primaryForeground : Colors.mutedForeground}
                    />
                    <Text style={[styles.typeBtnText, vaultType === t && styles.typeBtnTextActive]}>
                      {t === 'stack' ? 'Stack (flexible)' : 'Hodl (time-lock)'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Emoji picker */}
              <Text style={styles.fieldLabel}>Emoji</Text>
              <View style={styles.emojiRow}>
                {VAULT_EMOJIS.map(e => (
                  <TouchableOpacity
                    key={e}
                    style={[styles.emojiBtn, emoji === e && styles.emojiBtnActive]}
                    onPress={() => setEmoji(e)}
                  >
                    <Text style={styles.emojiText}>{e}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Accent color */}
              <Text style={styles.fieldLabel}>Color</Text>
              <View style={styles.accentRow}>
                {VAULT_ACCENTS.map(a => (
                  <TouchableOpacity
                    key={a.key}
                    style={[styles.accentDot, { backgroundColor: vaultAccentColor(a.key) }, accent === a.key && styles.accentDotActive]}
                    onPress={() => setAccent(a.key)}
                  />
                ))}
              </View>

              {/* Name */}
              <Text style={styles.fieldLabel}>Name</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Emergency Fund"
                placeholderTextColor={Colors.mutedForeground}
                value={name}
                onChangeText={t => { setName(t); setError(''); }}
              />

              {/* Goal */}
              <Text style={styles.fieldLabel}>Goal (sats)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 100000"
                placeholderTextColor={Colors.mutedForeground}
                value={goalSats}
                onChangeText={t => { setGoalSats(t.replace(/\D/g, '')); setError(''); }}
                keyboardType="number-pad"
              />

              {vaultType === 'hodl' && (
                <>
                  <Text style={styles.fieldLabel}>Commitment period</Text>
                  <View style={styles.durationGrid}>
                    {[3, 6, 12, 18, 24].map(months => (
                      <TouchableOpacity
                        key={months}
                        style={[styles.durationBtn, lockMonths === months && styles.durationBtnActive]}
                        onPress={() => setLockMonths(months)}
                      >
                        <Text style={[styles.durationText, lockMonths === months && styles.durationTextActive]}>
                          {months === 12 ? '1 year' : `${months} months`}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={styles.durationHint}>Tap out is available before maturity with a time-based penalty.</Text>
                </>
              )}

              {error ? <Text style={styles.error}>{error}</Text> : null}
            </ScrollView>

            <TouchableOpacity
              style={[styles.createMutBtn, createMutation.isPending && styles.btnDisabled]}
              onPress={handleCreate}
              disabled={createMutation.isPending}
            >
              {createMutation.isPending
                ? <ActivityIndicator color={Colors.primaryForeground} />
                : <Text style={styles.createMutBtnText}>Create Vault</Text>
              }
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  title: { color: Colors.foreground, fontSize: 28, fontWeight: '800', letterSpacing: -0.8 },
  addBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  loading: { paddingVertical: 40, alignItems: 'center' },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 10 },
  emptyTitle: { color: Colors.foreground, fontSize: 18, fontWeight: '700' },
  emptyText: { color: Colors.mutedForeground, fontSize: 14, textAlign: 'center', maxWidth: 240 },
  createBtn: { backgroundColor: Colors.primary, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24, marginTop: 8 },
  createBtnText: { color: Colors.primaryForeground, fontWeight: '700', fontSize: 15 },
  modal: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 24, paddingTop: 24 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  modalTitle: { color: Colors.foreground, fontSize: 22, fontWeight: '800' },
  fieldLabel: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8, marginTop: 16 },
  typeRow: { flexDirection: 'row', gap: 10 },
  typeBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: Colors.card, borderRadius: 12,
    borderWidth: 1, borderColor: Colors.border,
    padding: 12,
  },
  typeBtnActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  typeBtnText: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '600', flex: 1 },
  typeBtnTextActive: { color: Colors.primaryForeground },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emojiBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: Colors.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  emojiBtnActive: { borderColor: Colors.primary, backgroundColor: Colors.primary + '22' },
  emojiText: { fontSize: 22 },
  accentRow: { flexDirection: 'row', gap: 10 },
  accentDot: { width: 32, height: 32, borderRadius: 16, opacity: 0.7 },
  accentDotActive: { opacity: 1, borderWidth: 2, borderColor: Colors.foreground },
  input: {
    backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.border,
    color: Colors.foreground, fontSize: 16, paddingHorizontal: 14, paddingVertical: 14,
  },
  durationGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  durationBtn: { width: '31%', minHeight: 42, backgroundColor: Colors.card, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  durationBtnActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  durationText: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600' },
  durationTextActive: { color: Colors.primaryForeground },
  durationHint: { color: Colors.mutedForeground, fontSize: 12, lineHeight: 17, marginTop: 8 },
  error: { color: Colors.destructive, fontSize: 14, marginTop: 4 },
  createMutBtn: { backgroundColor: Colors.primary, borderRadius: Colors.radius, paddingVertical: 16, alignItems: 'center', marginTop: 16 },
  btnDisabled: { opacity: 0.45 },
  createMutBtnText: { color: Colors.primaryForeground, fontSize: 17, fontWeight: '700' },
});
