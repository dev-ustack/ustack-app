import { useRef, useState } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { api, fmtSats, fmtZmw } from '@/lib/api';
import { Colors, vaultAccentColor } from '@/constants/colors';
import TransactionItem from '@/components/TransactionItem';
import { calculateHodlTapOut, formatPenaltyPct } from '@/lib/hodlPenalty';

export default function VaultDetailScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();

  const [depositSats, setDepositSats] = useState('');
  const [withdrawSats, setWithdrawSats] = useState('');
  const [showDeposit, setShowDeposit] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const withdrawRequestId = useRef<string | null>(null);

  const { data: vault, isLoading } = useQuery({
    queryKey: ['/vaults', id],
    queryFn: () => api.vault(id!),
    enabled: !!id,
  });

  const { data: price } = useQuery({ queryKey: ['/price'], queryFn: api.price });
  const { data: wallet } = useQuery({ queryKey: ['/wallet'], queryFn: api.wallet });

  const { data: transactions } = useQuery({
    queryKey: ['/transactions', 'vault', id],
    queryFn: () => api.transactions(20),
    enabled: !!id,
    select: (txs) => txs.filter(t => t.vaultName === vault?.name),
  });

  const depositMutation = useMutation({
    mutationFn: (sats: number) => api.depositToVault(id!, sats),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/vaults'] });
      qc.invalidateQueries({ queryKey: ['/vaults', id] });
      qc.invalidateQueries({ queryKey: ['/wallet'] });
      qc.invalidateQueries({ queryKey: ['/transactions'] });
      setDepositSats('');
      setShowDeposit(false);
    },
    onError: (e: Error) => Alert.alert('Deposit failed', e.message),
  });

  const withdrawMutation = useMutation({
    mutationFn: (sats: number) => api.withdrawFromVault(id!, sats, withdrawRequestId.current ?? undefined),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['/vaults'] });
      qc.invalidateQueries({ queryKey: ['/vaults', id] });
      qc.invalidateQueries({ queryKey: ['/wallet'] });
      setWithdrawSats('');
      setShowWithdraw(false);
      withdrawRequestId.current = null;
      if (res.penalty > 0) {
        Alert.alert('Withdrawal complete', `Net received: ${fmtSats(res.net)}\nEarly penalty: ${fmtSats(res.penalty)}`);
      }
    },
    onError: (e: Error) => Alert.alert('Withdrawal failed', e.message),
  });

  if (isLoading || !vault) {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  const accent = vaultAccentColor(vault.accent);
  const pct = vault.goalSats > 0 ? Math.min(vault.currentSats / vault.goalSats, 1) : 0;
  const parsedWithdrawSats = parseInt(withdrawSats.replace(/\D/g, ''), 10) || 0;
  const hodlCalculation = vault.type === 'hodl' && parsedWithdrawSats > 0
    ? calculateHodlTapOut(parsedWithdrawSats, vault.createdAt, vault.lockedUntil)
    : null;

  const fmtDate = (value: string | null) => value
    ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

  function handleDeposit() {
    const sats = parseInt(depositSats.replace(/\D/g, ''));
    if (!sats || sats < 1) { Alert.alert('Enter a valid amount'); return; }
    if (sats > (wallet?.availableSats ?? 0)) { Alert.alert('Insufficient balance', `Available: ${fmtSats(wallet?.availableSats ?? 0)}`); return; }
    depositMutation.mutate(sats);
  }

  function handleWithdraw() {
    const sats = parsedWithdrawSats;
    if (!sats || sats < 1) { Alert.alert('Enter a valid amount'); return; }
    if (!vault) return;
    if (sats > vault.currentSats) { Alert.alert('Insufficient vault balance'); return; }
    if (!withdrawRequestId.current) {
      withdrawRequestId.current = `mobile-vault-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    if (vault.type === 'hodl' && hodlCalculation) {
      const period = vault.commitmentMonths ? `${vault.commitmentMonths} months` : 'Time lock';
      const confirmation = [
        `Current balance: ${fmtSats(vault.currentSats)}`,
        `Tap-out amount: ${fmtSats(sats)}`,
        `Commitment period: ${period}`,
        `Start date: ${fmtDate(vault.createdAt)}`,
        `Maturity date: ${fmtDate(vault.lockedUntil)}`,
        `Progress: ${Math.round(hodlCalculation.progress * 100)}%`,
        `Penalty: ${formatPenaltyPct(hodlCalculation.penaltyPct)} (${fmtSats(hodlCalculation.penaltySats)})`,
        `Net amount: ${fmtSats(hodlCalculation.netSats)}`,
      ].join('\n');
      Alert.alert('Confirm HODL tap-out', confirmation, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm tap-out', style: 'destructive', onPress: () => withdrawMutation.mutate(sats) },
      ]);
      return;
    }
    withdrawMutation.mutate(sats);
  }

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero header */}
        <LinearGradient colors={[accent + '40', Colors.background]} style={[styles.hero, { paddingTop: insets.top + 16 }]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={22} color={Colors.foreground} />
          </TouchableOpacity>
          <View style={styles.heroContent}>
            <Text style={styles.emoji}>{vault.emoji}</Text>
            <Text style={styles.vaultName}>{vault.name}</Text>
            <Text style={styles.vaultType}>{vault.type === 'hodl' ? 'Hodl Vault' : 'Stack Vault'}</Text>

            <Text style={[styles.balance, { color: accent }]}>{fmtSats(vault.currentSats)}</Text>
            {price && <Text style={styles.balanceZmw}>≈ {fmtZmw(vault.currentSats, price.priceZmw)}</Text>}

            {/* Progress */}
            <View style={styles.progressWrap}>
              <View style={styles.progressBg}>
                <View style={[styles.progressFill, { width: `${pct * 100}%` as `${number}%`, backgroundColor: accent }]} />
              </View>
              <View style={styles.progressLabels}>
                <Text style={styles.progressLabel}>{Math.round(pct * 100)}% of goal</Text>
                <Text style={styles.progressLabel}>{fmtSats(vault.goalSats)}</Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.px}>
          {/* Stats row */}
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Ionicons name="flame-outline" size={16} color={Colors.primary} />
              <Text style={styles.statVal}>{vault.streakDays}</Text>
              <Text style={styles.statLabel}>Day streak</Text>
            </View>
            {vault.daysRemaining > 0 && (
              <View style={styles.statCard}>
                <Ionicons name="lock-closed-outline" size={16} color={Colors.mutedForeground} />
                <Text style={styles.statVal}>{vault.daysRemaining}</Text>
                <Text style={styles.statLabel}>Days left</Text>
              </View>
            )}
            <View style={styles.statCard}>
              <Ionicons name="calendar-outline" size={16} color={Colors.teal} />
              <Text style={styles.statVal}>{vault.daysSinceCreated ?? 0}</Text>
              <Text style={styles.statLabel}>Days active</Text>
            </View>
          </View>

          {/* Actions */}
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.actionBtn, { borderColor: accent }]}
              onPress={() => { setShowDeposit(!showDeposit); setShowWithdraw(false); }}
            >
              <Ionicons name="add-circle-outline" size={18} color={accent} />
              <Text style={[styles.actionBtnText, { color: accent }]}>Add Funds</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionBtn, { borderColor: Colors.mutedForeground }]}
              onPress={() => { setShowWithdraw(!showWithdraw); setShowDeposit(false); }}
            >
              <Ionicons name="arrow-up-outline" size={18} color={Colors.mutedForeground} />
              <Text style={[styles.actionBtnText, { color: Colors.mutedForeground }]}>Withdraw</Text>
            </TouchableOpacity>
          </View>

          {/* Deposit panel */}
          {showDeposit && (
            <View style={styles.panel}>
              <Text style={styles.panelLabel}>Amount to deposit (sats)</Text>
              <Text style={styles.panelSub}>Available: {fmtSats(wallet?.availableSats ?? 0)}</Text>
              <TextInput
                style={styles.panelInput}
                placeholder="e.g. 10000"
                placeholderTextColor={Colors.mutedForeground}
                value={depositSats}
                onChangeText={t => setDepositSats(t.replace(/\D/g, ''))}
                keyboardType="number-pad"
                autoFocus
              />
              <TouchableOpacity
                style={[styles.panelBtn, { backgroundColor: accent }, depositMutation.isPending && styles.btnDisabled]}
                onPress={handleDeposit}
                disabled={depositMutation.isPending}
              >
                {depositMutation.isPending
                  ? <ActivityIndicator color={Colors.primaryForeground} size="small" />
                  : <Text style={styles.panelBtnText}>Deposit</Text>
                }
              </TouchableOpacity>
            </View>
          )}

          {/* Withdraw panel */}
          {showWithdraw && (
            <View style={styles.panel}>
              <Text style={styles.panelLabel}>Amount to withdraw (sats)</Text>
              <Text style={styles.panelSub}>In vault: {fmtSats(vault.currentSats)}</Text>
              {vault.type === 'hodl' && hodlCalculation ? (
                <View style={styles.calculationCard}>
                  <Text style={styles.calculationTitle}>HODL tap-out calculation</Text>
                  <CalculationRow label="Current balance" value={fmtSats(vault.currentSats)} />
                  <CalculationRow label="Tap-out amount" value={fmtSats(parsedWithdrawSats)} />
                  <CalculationRow label="Commitment period" value={vault.commitmentMonths ? `${vault.commitmentMonths} months` : 'Time lock'} />
                  <CalculationRow label="Start date" value={fmtDate(vault.createdAt)} />
                  <CalculationRow label="Maturity date" value={fmtDate(vault.lockedUntil)} />
                  <CalculationRow label="Progress" value={`${Math.round(hodlCalculation.progress * 100)}%`} />
                  <CalculationRow label={`Penalty (${formatPenaltyPct(hodlCalculation.penaltyPct)})`} value={`−${fmtSats(hodlCalculation.penaltySats)}`} warning />
                  <View style={styles.calculationDivider} />
                  <CalculationRow label="Net amount" value={fmtSats(hodlCalculation.netSats)} strong />
                </View>
              ) : vault.penaltyPct > 0 && pct < 1 ? (
                <Text style={styles.penaltyNote}>⚠️ Early withdrawal: {vault.penaltyPct}% penalty applies</Text>
              ) : null}
              {vault.type === 'hodl' && !hodlCalculation && (
                <Text style={styles.panelSub}>Enter a whole-sat amount to see the full tap-out calculation.</Text>
              )}
              <TextInput
                style={styles.panelInput}
                placeholder="e.g. 5000"
                placeholderTextColor={Colors.mutedForeground}
                value={withdrawSats}
                onChangeText={t => setWithdrawSats(t.replace(/\D/g, ''))}
                keyboardType="number-pad"
                autoFocus
              />
              <TouchableOpacity
                style={[styles.panelBtn, { backgroundColor: Colors.cardElevated, borderWidth: 1, borderColor: Colors.border }, withdrawMutation.isPending && styles.btnDisabled]}
                onPress={handleWithdraw}
                disabled={withdrawMutation.isPending}
              >
                {withdrawMutation.isPending
                  ? <ActivityIndicator color={Colors.foreground} size="small" />
                  : <Text style={[styles.panelBtnText, { color: Colors.foreground }]}>Withdraw</Text>
                }
              </TouchableOpacity>
            </View>
          )}

          {/* Transaction history */}
          {transactions && transactions.length > 0 && (
            <View>
              <Text style={styles.sectionTitle}>Vault History</Text>
              <View style={styles.txList}>
                {transactions.map((tx, i) => (
                  <View key={tx.id}>
                    <TransactionItem tx={tx} />
                    {i < transactions.length - 1 && <View style={styles.divider} />}
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function CalculationRow({ label, value, warning, strong }: {
  label: string;
  value: string;
  warning?: boolean;
  strong?: boolean;
}) {
  return (
    <View style={styles.calculationRow}>
      <Text style={styles.calculationLabel}>{label}</Text>
      <Text style={[
        styles.calculationValue,
        warning && styles.calculationWarning,
        strong && styles.calculationStrong,
      ]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { paddingHorizontal: 20, paddingBottom: 24 },
  backBtn: { padding: 4, alignSelf: 'flex-start', marginBottom: 16 },
  heroContent: { alignItems: 'center', gap: 6 },
  emoji: { fontSize: 48 },
  vaultName: { color: Colors.foreground, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 },
  vaultType: { color: Colors.mutedForeground, fontSize: 14 },
  balance: { fontSize: 34, fontWeight: '800', letterSpacing: -1, marginTop: 8 },
  balanceZmw: { color: Colors.mutedForeground, fontSize: 14 },
  progressWrap: { width: '100%', marginTop: 12, gap: 6 },
  progressBg: { height: 6, backgroundColor: Colors.muted, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  progressLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  progressLabel: { color: Colors.mutedForeground, fontSize: 12 },
  px: { paddingHorizontal: 20 },
  statsRow: { flexDirection: 'row', gap: 10, marginTop: 4, marginBottom: 16 },
  statCard: { flex: 1, backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, padding: 12, alignItems: 'center', gap: 4 },
  statVal: { color: Colors.foreground, fontSize: 20, fontWeight: '800' },
  statLabel: { color: Colors.mutedForeground, fontSize: 11 },
  actionRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderRadius: 12, paddingVertical: 12 },
  actionBtnText: { fontSize: 14, fontWeight: '700' },
  panel: { backgroundColor: Colors.card, borderRadius: Colors.radius, borderWidth: 1, borderColor: Colors.border, padding: 16, marginBottom: 16, gap: 10 },
  panelLabel: { color: Colors.foreground, fontSize: 15, fontWeight: '600' },
  panelSub: { color: Colors.mutedForeground, fontSize: 13 },
  penaltyNote: { color: Colors.primary, fontSize: 13 },
  calculationCard: { backgroundColor: Colors.background, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, padding: 12, gap: 7 },
  calculationTitle: { color: Colors.foreground, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  calculationRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  calculationLabel: { color: Colors.mutedForeground, fontSize: 12, flexShrink: 1 },
  calculationValue: { color: Colors.foreground, fontSize: 12, fontWeight: '600', textAlign: 'right' },
  calculationWarning: { color: Colors.primary },
  calculationStrong: { fontSize: 14, fontWeight: '800' },
  calculationDivider: { height: 1, backgroundColor: Colors.border, marginVertical: 2 },
  panelInput: {
    backgroundColor: Colors.muted, borderRadius: 10, borderWidth: 1, borderColor: Colors.border,
    color: Colors.foreground, fontSize: 18, fontWeight: '700', paddingHorizontal: 14, paddingVertical: 12,
  },
  panelBtn: { borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  btnDisabled: { opacity: 0.45 },
  panelBtnText: { color: Colors.primaryForeground, fontWeight: '700', fontSize: 15 },
  sectionTitle: { color: Colors.foreground, fontSize: 17, fontWeight: '700', marginBottom: 10 },
  txList: { backgroundColor: Colors.card, borderRadius: Colors.radius, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 16 },
  divider: { height: 1, backgroundColor: Colors.border },
});
