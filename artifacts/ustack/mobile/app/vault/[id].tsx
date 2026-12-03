import { useCallback, useRef, useState } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Alert, Modal } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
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
  const { id, priceShieldEventId } = useLocalSearchParams<{ id: string; priceShieldEventId?: string }>();
  const qc = useQueryClient();

  const [depositSats, setDepositSats] = useState('');
  const [withdrawSats, setWithdrawSats] = useState('');
  const [showDeposit, setShowDeposit] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [showEditPlan, setShowEditPlan] = useState(false);
  const [editName, setEditName] = useState('');
  const [editGoalSats, setEditGoalSats] = useState('');
  const [editGoalDescription, setEditGoalDescription] = useState('');
  const [editFrequency, setEditFrequency] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [editScheduledAmount, setEditScheduledAmount] = useState('');
  const [editScheduledDay, setEditScheduledDay] = useState(1);
  const [editRemindersEnabled, setEditRemindersEnabled] = useState(true);
  const withdrawRequestId = useRef<string | null>(null);

  const { data: vault, isLoading } = useQuery({
    queryKey: ['/vaults', id],
    queryFn: () => api.vault(id!),
    enabled: !!id,
  });

  useFocusEffect(useCallback(() => {
    if (!id || !priceShieldEventId) return;
    return () => {
      void api.recordPriceShieldAction(priceShieldEventId, id, 'review_cancelled').catch(() => {});
    };
  }, [id, priceShieldEventId]));

  const { data: price } = useQuery({ queryKey: ['/price'], queryFn: api.price });
  const { data: wallet } = useQuery({ queryKey: ['/wallet'], queryFn: api.wallet });

  const { data: transactions } = useQuery({
    queryKey: ['/transactions', 'vault', id],
    queryFn: () => api.transactions(20),
    enabled: !!id,
    select: (txs) => txs.filter(t => t.vaultName === vault?.name),
  });

  const { data: contributionHistory = [] } = useQuery({
    queryKey: ['/stack-contributions', id],
    queryFn: () => api.stackContributionHistory(id!),
    enabled: !!id && vault?.type === 'stack',
  });

  const updateStackMutation = useMutation({
    mutationFn: () => api.updateStackVault(id!, {
      name: editName.trim(),
      goalSats: parseInt(editGoalSats.replace(/\D/g, ''), 10) || 0,
      goalDescription: editGoalDescription.trim(),
      contributionFrequency: editFrequency,
      scheduledContributionAmountSats: parseInt(editScheduledAmount.replace(/\D/g, ''), 10) || 0,
      scheduledContributionDay: editFrequency === 'daily' ? null : editScheduledDay,
      contributionRemindersEnabled: editRemindersEnabled,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/vaults'] });
      qc.invalidateQueries({ queryKey: ['/vaults', id] });
      setShowEditPlan(false);
    },
    onError: (e: Error) => Alert.alert('Unable to update Stack', e.message),
  });

  const priceShieldMutation = useMutation({
    mutationFn: (enabled: boolean) => api.updateVaultPriceShield(id!, enabled),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['/vaults'] });
      qc.invalidateQueries({ queryKey: ['/vaults', id] });
    },
    onError: (e: Error) => Alert.alert('Unable to update PriceShield', e.message),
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
  const remainingSats = Math.max(0, vault.goalSats - vault.currentSats);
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

  function openEditPlan() {
    if (!vault) return;
    setEditName(vault.name);
    setEditGoalSats(String(vault.goalSats));
    setEditGoalDescription(vault.goalDescription ?? '');
    setEditFrequency(vault.contributionFrequency ?? 'weekly');
    setEditScheduledAmount(String(vault.scheduledContributionAmountSats ?? 10000));
    setEditScheduledDay(vault.scheduledContributionDay ?? 1);
    setEditRemindersEnabled(vault.contributionRemindersEnabled);
    setShowEditPlan(true);
  }

  function saveEditPlan() {
    const target = parseInt(editGoalSats.replace(/\D/g, ''), 10) || 0;
    const planned = parseInt(editScheduledAmount.replace(/\D/g, ''), 10) || 0;
    if (!editName.trim() || target < 1 || planned < 1) {
      Alert.alert('Check the plan', 'Enter a Stack name, a positive goal, and a positive planned contribution.');
      return;
    }
    updateStackMutation.mutate();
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

          {vault.type === 'stack' && (
            <View style={styles.planCard}>
              <View style={styles.planHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.planTitle}>Stack contribution plan</Text>
                  {!!vault.goalDescription && <Text style={styles.planDescription}>{vault.goalDescription}</Text>}
                </View>
                <TouchableOpacity style={styles.editPlanBtn} onPress={openEditPlan}>
                  <Ionicons name="create-outline" size={16} color={Colors.primary} />
                  <Text style={styles.editPlanText}>Edit</Text>
                </TouchableOpacity>
              </View>
              <CalculationRow label="Goal amount" value={fmtSats(vault.goalSats)} />
              <CalculationRow label="Completed" value={`${Math.round(pct * 100)}%`} />
              <CalculationRow label="Remaining" value={fmtSats(remainingSats)} />
              <CalculationRow
                label="Contribution plan"
                value={vault.contributionFrequency
                  ? formatMobileStackFrequency(vault.contributionFrequency, vault.scheduledContributionDay)
                  : 'Not set'}
              />
              <CalculationRow
                label="Planned contribution"
                value={vault.scheduledContributionAmountSats ? fmtSats(vault.scheduledContributionAmountSats) : 'Not set'}
              />
              <CalculationRow label="Next scheduled contribution" value={fmtDate(vault.nextContributionDate)} />
              <CalculationRow label="Reminders" value={vault.contributionRemindersEnabled ? 'On' : 'Off'} />
              <Text style={styles.planNote}>
                Reminders never move money. You can contribute manually at any time; funds count after a deposit is confirmed.
              </Text>
            </View>
          )}

          <View style={styles.planCard}>
            <View style={styles.planHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.planTitle}>PriceShield alerts</Text>
                <Text style={styles.planDescription}>Shared rolling 24-hour BTC/USD movement. Alerts only.</Text>
              </View>
              <TouchableOpacity
                style={styles.editPlanBtn}
                disabled={priceShieldMutation.isPending}
                onPress={() => priceShieldMutation.mutate(!(vault.priceShieldEnabled ?? false))}
              >
                <Text style={styles.editPlanText}>
                  {priceShieldMutation.isPending ? 'Saving…' : (vault.priceShieldEnabled ? 'On' : 'Off')}
                </Text>
              </TouchableOpacity>
            </View>
            <CalculationRow label="Current BTC balance" value={fmtSats(vault.currentSats)} />
            <CalculationRow
              label="Current BTC exposure"
              value={price?.priceZmw ? `K${(vault.currentSats * price.priceZmw / 100_000_000).toFixed(2)}` : 'Price unavailable'}
            />
            <Text style={styles.planNote}>
              No automatic conversion or fund movement. Per-vault swaps are not available because vault accounting is BTC-only and Blink settlement uses shared treasury wallets.
            </Text>
            {price?.stale && (
              <Text style={[styles.planNote, { color: Colors.destructive, marginTop: 8 }]}>
                BTC price data is stale. This uses the last known rate; stale data cannot trigger new PriceShield events.
              </Text>
            )}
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
          {vault.type === 'stack' && (
            <View style={{ marginBottom: 18 }}>
              <Text style={styles.sectionTitle}>Scheduled contribution history</Text>
              {contributionHistory.length === 0 ? (
                <Text style={styles.emptyHistory}>No scheduled occurrences yet.</Text>
              ) : (
                <View style={styles.txList}>
                  {contributionHistory.map((entry, index) => (
                    <View key={entry.id}>
                      <View style={styles.contributionRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.contributionDate}>{fmtDate(entry.scheduled_date)}</Text>
                          <Text style={styles.contributionAmount}>
                            {entry.status === 'completed' && entry.actual_amount_sats
                              ? `${fmtSats(Number(entry.actual_amount_sats))} contributed`
                              : `${fmtSats(Number(entry.planned_amount_sats))} planned`}
                          </Text>
                        </View>
                        <Text style={[
                          styles.contributionStatus,
                          entry.status === 'completed' && styles.statusCompleted,
                          entry.status === 'skipped' && styles.statusSkipped,
                          entry.status === 'failed' && styles.statusFailed,
                        ]}>{entry.status[0].toUpperCase() + entry.status.slice(1)}</Text>
                      </View>
                      {index < contributionHistory.length - 1 && <View style={styles.divider} />}
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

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

      {vault.type === 'stack' && (
        <Modal visible={showEditPlan} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowEditPlan(false)}>
          <View style={[styles.editModal, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.sectionTitle}>Edit Stack plan</Text>
              <TouchableOpacity onPress={() => setShowEditPlan(false)}>
                <Ionicons name="close" size={24} color={Colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.fieldLabel}>Vault name</Text>
              <TextInput style={styles.panelInput} value={editName} onChangeText={setEditName} maxLength={50} />
              <Text style={styles.fieldLabel}>Goal amount (sats)</Text>
              <TextInput style={styles.panelInput} value={editGoalSats} onChangeText={value => setEditGoalSats(value.replace(/\D/g, ''))} keyboardType="number-pad" />
              <Text style={styles.fieldLabel}>Goal purpose</Text>
              <TextInput style={[styles.panelInput, styles.multilineInput]} value={editGoalDescription} onChangeText={setEditGoalDescription} maxLength={240} multiline placeholder="What are you saving for?" placeholderTextColor={Colors.mutedForeground} />
              <Text style={styles.fieldLabel}>Contribution frequency</Text>
              <View style={styles.frequencyRow}>
                {(['daily', 'weekly', 'monthly'] as const).map(value => (
                  <TouchableOpacity key={value} style={[styles.frequencyBtn, editFrequency === value && styles.frequencyBtnActive]} onPress={() => { setEditFrequency(value); if (value !== 'daily') setEditScheduledDay(1); }}>
                    <Text style={[styles.frequencyText, editFrequency === value && styles.frequencyTextActive]}>{value}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {editFrequency !== 'daily' && (
                <>
                  <Text style={styles.fieldLabel}>{editFrequency === 'weekly' ? 'Day of the week' : 'Day of the month'}</Text>
                  {editFrequency === 'weekly' ? (
                    <View style={styles.weekdayRow}>
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
                        <TouchableOpacity key={day} style={[styles.weekdayBtn, editScheduledDay === index && styles.weekdayBtnActive]} onPress={() => setEditScheduledDay(index)}>
                          <Text style={[styles.weekdayText, editScheduledDay === index && styles.frequencyTextActive]}>{day}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : (
                    <TextInput style={styles.panelInput} value={String(editScheduledDay)} onChangeText={value => setEditScheduledDay(Math.min(31, Math.max(1, parseInt(value, 10) || 1)))} keyboardType="number-pad" />
                  )}
                </>
              )}
              <Text style={styles.fieldLabel}>Planned contribution (sats)</Text>
              <TextInput style={styles.panelInput} value={editScheduledAmount} onChangeText={value => setEditScheduledAmount(value.replace(/\D/g, ''))} keyboardType="number-pad" />
              <TouchableOpacity style={styles.reminderToggle} onPress={() => setEditRemindersEnabled(value => !value)}>
                <Ionicons name={editRemindersEnabled ? 'checkbox' : 'square-outline'} size={21} color={editRemindersEnabled ? Colors.primary : Colors.mutedForeground} />
                <Text style={styles.reminderToggleText}>Enable scheduled reminders</Text>
              </TouchableOpacity>
              <Text style={styles.planNote}>Reminders only. UStack never pulls funds automatically, and disabling reminders does not change your balance.</Text>
            </ScrollView>
            <TouchableOpacity style={[styles.panelBtn, { backgroundColor: Colors.primary, marginTop: 12 }, updateStackMutation.isPending && styles.btnDisabled]} onPress={saveEditPlan} disabled={updateStackMutation.isPending}>
              {updateStackMutation.isPending
                ? <ActivityIndicator color={Colors.primaryForeground} />
                : <Text style={styles.panelBtnText}>Save Stack plan</Text>}
            </TouchableOpacity>
          </View>
        </Modal>
      )}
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

function formatMobileStackFrequency(frequency: 'daily' | 'weekly' | 'monthly', day: number | null) {
  if (frequency === 'daily') return 'Daily';
  if (frequency === 'weekly') {
    const weekday = day === null
      ? 'day not set'
      : new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' })
          .format(new Date(Date.UTC(2024, 0, 7 + day)));
    return `Weekly · ${weekday}`;
  }
  return `Monthly · day ${day ?? 'not set'}`;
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
  planCard: { backgroundColor: Colors.card, borderRadius: Colors.radius, borderWidth: 1, borderColor: Colors.border, padding: 16, marginBottom: 16, gap: 10 },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 },
  planTitle: { color: Colors.foreground, fontSize: 15, fontWeight: '700' },
  planDescription: { color: Colors.mutedForeground, fontSize: 13, marginTop: 5, lineHeight: 18 },
  editPlanBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 },
  editPlanText: { color: Colors.primary, fontSize: 12, fontWeight: '700' },
  planNote: { color: Colors.mutedForeground, fontSize: 12, lineHeight: 17, marginTop: 4 },
  emptyHistory: { color: Colors.mutedForeground, fontSize: 13, padding: 14, backgroundColor: Colors.card, borderRadius: 10 },
  contributionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, gap: 12 },
  contributionDate: { color: Colors.foreground, fontSize: 13, fontWeight: '600' },
  contributionAmount: { color: Colors.mutedForeground, fontSize: 12, marginTop: 3 },
  contributionStatus: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  statusCompleted: { color: Colors.teal },
  statusSkipped: { color: Colors.primary },
  statusFailed: { color: Colors.destructive },
  editModal: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 20 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10 },
  fieldLabel: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8, marginTop: 16 },
  frequencyRow: { flexDirection: 'row', gap: 8 },
  frequencyBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card },
  frequencyBtnActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  frequencyTextActive: { color: Colors.primaryForeground, fontSize: 12, fontWeight: '700' },
  frequencyText: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '600', textTransform: 'capitalize' },
  weekdayRow: { flexDirection: 'row', gap: 5 },
  weekdayBtn: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.card },
  weekdayBtnActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  weekdayText: { color: Colors.mutedForeground, fontSize: 10, fontWeight: '700' },
  reminderToggle: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16 },
  reminderToggleText: { color: Colors.foreground, fontSize: 14, fontWeight: '600' },
  multilineInput: { minHeight: 72, textAlignVertical: 'top' },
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
