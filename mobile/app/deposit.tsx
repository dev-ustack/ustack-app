import { useState, useEffect, useRef } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import QRCode from 'react-native-qrcode-svg';
import { api, fmtSats, LightningInvoice } from '@/lib/api';
import { Colors } from '@/constants/colors';

type Tab = 'lightning' | 'mobile_money';
type LnStep = 'input' | 'invoice';
type MomoStep = 'input' | 'waiting' | 'confirmed' | 'failed';

const PROVIDERS = [
  { key: 'airtel', label: 'Airtel Money' },
  { key: 'mtn',   label: 'MTN Mobile Money' },
  { key: 'zamtel', label: 'Zamtel Kwacha' },
];

// Poll interval for MoMo confirmation (ms)
const MOMO_POLL_MS = 5_000;

export default function DepositScreen() {
  const insets = useSafeAreaInsets();
  const { vaultId, amountSats, scheduledContributionId } = useLocalSearchParams<{
    vaultId?: string;
    amountSats?: string;
    scheduledContributionId?: string;
  }>();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('lightning');

  // ── Lightning state ─────────────────────────────────────────────────────
  const [lnStep, setLnStep] = useState<LnStep>('input');
  const [lnSats, setLnSats] = useState('');
  const [lnLoading, setLnLoading] = useState(false);
  const [lnInvoice, setLnInvoice] = useState<LightningInvoice | null>(null);
  const [lnStatus, setLnStatus] = useState<'pending' | 'confirmed' | 'failed'>('pending');

  // ── Mobile Money state ──────────────────────────────────────────────────
  const [momoPhone, setMomoPhone] = useState('');
  const [momoSats, setMomoSats] = useState('');
  const [momoProvider, setMomoProvider] = useState('airtel');
  const [momoLoading, setMomoLoading] = useState(false);
  const [momoStep, setMomoStep] = useState<MomoStep>('input');
  const [momoTxId, setMomoTxId] = useState<string | null>(null);
  const [momoAmountSats, setMomoAmountSats] = useState(0);
  const [momoAmountZmw, setMomoAmountZmw] = useState(0);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { data: price } = useQuery({ queryKey: ['/price'], queryFn: api.price });

  useEffect(() => {
    const prefill = Array.isArray(amountSats) ? amountSats[0] : amountSats;
    if (prefill === undefined) return;
    const normalized = prefill === '0' ? '' : prefill.replace(/\D/g, '');
    setLnSats(normalized);
    setMomoSats(normalized);
  }, [amountSats]);

  // ── Poll Lightning invoice status ───────────────────────────────────────
  useEffect(() => {
    if (!lnInvoice || lnStatus !== 'pending') return;
    const interval = setInterval(async () => {
      try {
        const res = await api.invoiceStatus(lnInvoice.paymentHash);
        if (res.status === 'confirmed') {
          setLnStatus('confirmed');
          clearInterval(interval);
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          qc.invalidateQueries({ queryKey: ['/wallet'] });
          qc.invalidateQueries({ queryKey: ['/activity'] });
          qc.invalidateQueries({ queryKey: ['/vaults'] });
          if (vaultId) qc.invalidateQueries({ queryKey: ['/stack-contributions', vaultId] });
        }
        if (res.status === 'failed') { setLnStatus('failed'); clearInterval(interval); }
      } catch { /* ignore */ }
    }, 5000);
    return () => clearInterval(interval);
  }, [lnInvoice, lnStatus]);

  // ── Poll MoMo deposit status ────────────────────────────────────────────
  useEffect(() => {
    if (momoStep !== 'waiting' || !momoTxId) return;
    pollRef.current = setInterval(async () => {
      try {
        const res = await api.momoDepositStatus(momoTxId);
        if (res.status === 'confirmed') {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          setMomoStep('confirmed');
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          // Refresh wallet, vault, activity so balance updates instantly
          qc.invalidateQueries({ queryKey: ['/wallet'] });
          qc.invalidateQueries({ queryKey: ['/activity'] });
          qc.invalidateQueries({ queryKey: ['/notifications'] });
          qc.invalidateQueries({ queryKey: ['/vaults'] });
          if (vaultId) qc.invalidateQueries({ queryKey: ['/stack-contributions', vaultId] });
          if (vaultId) qc.invalidateQueries({ queryKey: [`/vault/${vaultId}`] });
        } else if (res.status === 'failed') {
          clearInterval(pollRef.current!);
          pollRef.current = null;
          setMomoStep('failed');
        }
      } catch { /* network hiccup — keep polling */ }
    }, MOMO_POLL_MS);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [momoStep, momoTxId]);

  // ── Handlers ────────────────────────────────────────────────────────────
  async function handleCreateInvoice() {
    const sats = parseInt(lnSats.replace(/\D/g, ''));
    if (!sats || sats < 1) { Alert.alert('Enter amount in sats'); return; }
    setLnLoading(true);
    try {
      const invoice = await api.createInvoice(
        sats,
        vaultId,
        `UStack deposit${vaultId ? ' to Stack Vault' : ''}`,
        scheduledContributionId,
      );
      setLnInvoice(invoice);
      setLnStep('invoice');
      setLnStatus('pending');
    } catch (e: unknown) {
      Alert.alert('Failed to create invoice', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setLnLoading(false);
    }
  }

  async function copyInvoice() {
    if (!lnInvoice) return;
    await Clipboard.setStringAsync(lnInvoice.paymentRequest);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('Copied!', 'Lightning invoice copied to clipboard.');
  }

  async function handleMomoDeposit() {
    const sats = parseInt(momoSats.replace(/\D/g, ''));
    if (!momoPhone.trim()) { Alert.alert('Enter your phone number'); return; }
    if (!sats || sats < 1) { Alert.alert('Enter amount in sats'); return; }
    setMomoLoading(true);
    try {
      const res = await api.momoDeposit(momoPhone, sats, momoProvider, vaultId, scheduledContributionId);
      setMomoTxId(res.txId);
      setMomoAmountSats(sats);
      setMomoAmountZmw(res.amountZmw);
      setMomoStep('waiting');
    } catch (e: unknown) {
      Alert.alert('Deposit failed', e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setMomoLoading(false);
    }
  }

  function resetMomo() {
    setMomoStep('input');
    setMomoTxId(null);
    setMomoPhone('');
    setMomoSats('');
    setMomoAmountSats(0);
    setMomoAmountZmw(0);
  }

  // ── Estimates ───────────────────────────────────────────────────────────
  const zmwEstimate = price && lnSats
    ? ((parseInt(lnSats.replace(/\D/g, '')) || 0) / 100_000_000 * price.priceZmw).toFixed(2)
    : null;

  const momoZmwEstimate = price && momoSats
    ? ((parseInt(momoSats.replace(/\D/g, '')) || 0) / 100_000_000 * price.priceZmw).toFixed(2)
    : null;

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom + 24 }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Text style={styles.title}>Add Funds</Text>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="close" size={24} color={Colors.mutedForeground} />
        </TouchableOpacity>
      </View>

      {/* Tab switcher */}
      <View style={styles.tabs}>
        {(['lightning', 'mobile_money'] as const).map(t => (
          <TouchableOpacity
            key={t}
            style={[styles.tab, tab === t && styles.tabActive]}
            onPress={() => setTab(t)}
          >
            <Ionicons
              name={t === 'lightning' ? 'flash-outline' : 'phone-portrait-outline'}
              size={16}
              color={tab === t ? Colors.primaryForeground : Colors.mutedForeground}
            />
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'lightning' ? 'Lightning' : 'Mobile Money'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>

        {/* ── Lightning tab ────────────────────────────────────────────────── */}
        {tab === 'lightning' && (
          <>
            {lnStep === 'input' && (
              <View style={styles.section}>
                <View style={styles.iconRow}>
                  <View style={styles.iconWrap}>
                    <Ionicons name="flash-outline" size={28} color={Colors.primary} />
                  </View>
                  <View>
                    <Text style={styles.sectionTitle}>Lightning Network</Text>
                    <Text style={styles.sectionSub}>Instant, low-fee Bitcoin deposits</Text>
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Amount (sats)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 10000"
                  placeholderTextColor={Colors.mutedForeground}
                  value={lnSats}
                  onChangeText={t => setLnSats(t.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                  autoFocus
                />
                {zmwEstimate && <Text style={styles.estimate}>≈ K{zmwEstimate} ZMW</Text>}

                <View style={styles.quickSats}>
                  {[1000, 5000, 10000, 50000].map(s => (
                    <TouchableOpacity key={s} style={styles.quickBtn} onPress={() => setLnSats(String(s))}>
                      <Text style={styles.quickBtnText}>{s >= 1000 ? `${s / 1000}k` : s}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity
                  style={[styles.primaryBtn, (!lnSats || lnLoading) && styles.btnDisabled]}
                  onPress={handleCreateInvoice}
                  disabled={!lnSats || lnLoading}
                >
                  {lnLoading
                    ? <ActivityIndicator color={Colors.primaryForeground} />
                    : <>
                        <Ionicons name="qr-code-outline" size={18} color={Colors.primaryForeground} />
                        <Text style={styles.primaryBtnText}>Generate Invoice</Text>
                      </>
                  }
                </TouchableOpacity>
              </View>
            )}

            {lnStep === 'invoice' && lnInvoice && (
              <View style={styles.section}>
                {lnStatus === 'confirmed' ? (
                  <View style={styles.successWrap}>
                    <View style={styles.successIcon}>
                      <Ionicons name="checkmark-circle-outline" size={56} color={Colors.accent} />
                    </View>
                    <Text style={styles.successTitle}>Payment received!</Text>
                    <Text style={styles.successSub}>
                      {fmtSats(lnInvoice.amountSats)} {vaultId ? 'has been credited to your Stack.' : 'has been credited to your wallet.'}
                    </Text>
                    <TouchableOpacity style={styles.doneBtn} onPress={() => router.back()}>
                      <Text style={styles.doneBtnText}>Done</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <View style={styles.qrWrap}>
                      <QRCode
                        value={lnInvoice.paymentRequest.toUpperCase()}
                        size={220}
                        color={Colors.foreground}
                        backgroundColor={Colors.card}
                      />
                    </View>

                    <View style={styles.invoiceInfo}>
                      <Text style={styles.invoiceAmount}>{fmtSats(lnInvoice.amountSats)}</Text>
                      <View style={styles.statusRow}>
                        <ActivityIndicator size="small" color={Colors.primary} />
                        <Text style={styles.statusText}>Waiting for payment…</Text>
                      </View>
                    </View>

                    <TouchableOpacity style={styles.copyBtn} onPress={copyInvoice}>
                      <Ionicons name="copy-outline" size={16} color={Colors.primary} />
                      <Text style={styles.copyBtnText}>Copy invoice</Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.ghostBtn} onPress={() => { setLnStep('input'); setLnInvoice(null); }}>
                      <Text style={styles.ghostBtnText}>Create new invoice</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}
          </>
        )}

        {/* ── Mobile Money tab ─────────────────────────────────────────────── */}
        {tab === 'mobile_money' && (
          <View style={styles.section}>

            {/* Input */}
            {momoStep === 'input' && (
              <>
                <View style={styles.iconRow}>
                  <View style={[styles.iconWrap, { backgroundColor: Colors.accent + '20' }]}>
                    <Ionicons name="phone-portrait-outline" size={28} color={Colors.accent} />
                  </View>
                  <View>
                    <Text style={styles.sectionTitle}>Mobile Money</Text>
                    <Text style={styles.sectionSub}>Pay with Airtel, MTN, or Zamtel</Text>
                  </View>
                </View>

                <Text style={styles.fieldLabel}>Provider</Text>
                <View style={styles.providerRow}>
                  {PROVIDERS.map(p => (
                    <TouchableOpacity
                      key={p.key}
                      style={[styles.providerBtn, momoProvider === p.key && styles.providerBtnActive]}
                      onPress={() => setMomoProvider(p.key)}
                    >
                      <Text style={[styles.providerBtnText, momoProvider === p.key && styles.providerBtnTextActive]}>
                        {p.label.split(' ')[0]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Phone number</Text>
                <TextInput
                  style={styles.input}
                  placeholder="+260 7XX XXX XXX"
                  placeholderTextColor={Colors.mutedForeground}
                  value={momoPhone}
                  onChangeText={setMomoPhone}
                  keyboardType="phone-pad"
                />

                <Text style={styles.fieldLabel}>Amount (sats)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 5000"
                  placeholderTextColor={Colors.mutedForeground}
                  value={momoSats}
                  onChangeText={t => setMomoSats(t.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                />
                {momoZmwEstimate && (
                  <Text style={styles.estimate}>≈ K{momoZmwEstimate} ZMW</Text>
                )}

                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: Colors.accent },
                    (!momoPhone || !momoSats || momoLoading) && styles.btnDisabled,
                  ]}
                  onPress={handleMomoDeposit}
                  disabled={!momoPhone || !momoSats || momoLoading}
                >
                  {momoLoading
                    ? <ActivityIndicator color={Colors.primaryForeground} />
                    : <>
                        <Ionicons name="send-outline" size={18} color={Colors.primaryForeground} />
                        <Text style={styles.primaryBtnText}>Request Payment</Text>
                      </>
                  }
                </TouchableOpacity>
              </>
            )}

            {/* Waiting for user to approve USSD prompt */}
            {momoStep === 'waiting' && (
              <View style={styles.successWrap}>
                <View style={[styles.successIcon, { backgroundColor: Colors.primary + '20' }]}>
                  <ActivityIndicator size="large" color={Colors.primary} />
                </View>
                <Text style={styles.successTitle}>Check your phone</Text>
                <Text style={styles.successSub}>
                  Approve the payment prompt on {momoPhone} to deposit{'\n'}
                  <Text style={{ color: Colors.accent, fontWeight: '700' }}>
                    ≈ K{momoAmountZmw.toFixed(2)} ZMW
                  </Text>
                  {' '}→{' '}
                  <Text style={{ color: Colors.primary, fontWeight: '700' }}>
                    {fmtSats(momoAmountSats)}
                  </Text>
                </Text>
                <View style={styles.waitingNote}>
                  <Ionicons name="time-outline" size={14} color={Colors.mutedForeground} />
                  <Text style={styles.waitingNoteText}>Checking for confirmation every 5 seconds…</Text>
                </View>
                <TouchableOpacity style={styles.ghostBtn} onPress={resetMomo}>
                  <Text style={styles.ghostBtnText}>Cancel &amp; start over</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Confirmed — sats credited */}
            {momoStep === 'confirmed' && (
              <View style={styles.successWrap}>
                <View style={styles.successIcon}>
                  <Ionicons name="checkmark-circle-outline" size={56} color={Colors.accent} />
                </View>
                <Text style={styles.successTitle}>Deposit confirmed!</Text>
                <Text style={styles.successSub}>
                  <Text style={{ color: Colors.primary, fontWeight: '700' }}>
                    {fmtSats(momoAmountSats)}
                  </Text>
                  {' '}has been credited to your {vaultId ? 'vault' : 'wallet'}.
                </Text>
                <TouchableOpacity style={styles.doneBtn} onPress={() => router.back()}>
                  <Text style={styles.doneBtnText}>Done</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Failed */}
            {momoStep === 'failed' && (
              <View style={styles.successWrap}>
                <View style={[styles.successIcon, { backgroundColor: Colors.destructive + '20' }]}>
                  <Ionicons name="close-circle-outline" size={56} color={Colors.destructive} />
                </View>
                <Text style={[styles.successTitle, { color: Colors.destructive }]}>Payment failed</Text>
                <Text style={styles.successSub}>
                  The payment was declined or cancelled. No funds were taken from your account.
                </Text>
                <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: Colors.accent, width: '100%' }]} onPress={resetMomo}>
                  <Text style={styles.primaryBtnText}>Try Again</Text>
                </TouchableOpacity>
              </View>
            )}

          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 16 },
  title: { color: Colors.foreground, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  tabs: { flexDirection: 'row', marginHorizontal: 20, backgroundColor: Colors.card, borderRadius: 12, padding: 4, marginBottom: 8, borderWidth: 1, borderColor: Colors.border },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: 9, gap: 6 },
  tabActive: { backgroundColor: Colors.primary },
  tabText: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: Colors.primaryForeground },
  body: { paddingHorizontal: 20, paddingBottom: 32 },
  section: { gap: 14, paddingTop: 8 },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  iconWrap: { width: 52, height: 52, borderRadius: 16, backgroundColor: Colors.primary + '20', alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { color: Colors.foreground, fontSize: 18, fontWeight: '700' },
  sectionSub: { color: Colors.mutedForeground, fontSize: 13 },
  fieldLabel: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8 },
  input: {
    backgroundColor: Colors.card, borderRadius: 12, borderWidth: 1, borderColor: Colors.border,
    color: Colors.foreground, fontSize: 18, fontWeight: '600', paddingHorizontal: 14, paddingVertical: 14,
  },
  estimate: { color: Colors.mutedForeground, fontSize: 13 },
  quickSats: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  quickBtn: { backgroundColor: Colors.card, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 8, borderWidth: 1, borderColor: Colors.border },
  quickBtnText: { color: Colors.foreground, fontSize: 13, fontWeight: '600' },
  primaryBtn: {
    backgroundColor: Colors.primary, borderRadius: Colors.radius, paddingVertical: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4,
  },
  btnDisabled: { opacity: 0.45 },
  primaryBtnText: { color: Colors.primaryForeground, fontSize: 17, fontWeight: '700' },
  qrWrap: {
    alignSelf: 'center', backgroundColor: Colors.card, padding: 20,
    borderRadius: 20, borderWidth: 1, borderColor: Colors.border,
  },
  invoiceInfo: { alignItems: 'center', gap: 8 },
  invoiceAmount: { color: Colors.primary, fontSize: 28, fontWeight: '800', letterSpacing: -1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { color: Colors.mutedForeground, fontSize: 14 },
  copyBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: Colors.primary + '18', borderRadius: 12,
    paddingVertical: 12, borderWidth: 1, borderColor: Colors.primary + '44',
  },
  copyBtnText: { color: Colors.primary, fontWeight: '600', fontSize: 15 },
  ghostBtn: { alignItems: 'center', paddingVertical: 8 },
  ghostBtnText: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '500' },
  successWrap: { alignItems: 'center', paddingTop: 40, gap: 12 },
  successIcon: { width: 80, height: 80, borderRadius: 40, backgroundColor: Colors.accent + '20', alignItems: 'center', justifyContent: 'center' },
  successTitle: { color: Colors.foreground, fontSize: 24, fontWeight: '800' },
  successSub: { color: Colors.mutedForeground, fontSize: 15, textAlign: 'center', maxWidth: 280 },
  doneBtn: { backgroundColor: Colors.primary, borderRadius: Colors.radius, paddingVertical: 14, paddingHorizontal: 40, marginTop: 8 },
  doneBtnText: { color: Colors.primaryForeground, fontSize: 16, fontWeight: '700' },
  providerRow: { flexDirection: 'row', gap: 8 },
  providerBtn: { flex: 1, backgroundColor: Colors.card, borderRadius: 10, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  providerBtnActive: { backgroundColor: Colors.accent + '22', borderColor: Colors.accent },
  providerBtnText: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '600' },
  providerBtnTextActive: { color: Colors.accent },
  waitingNote: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  waitingNoteText: { color: Colors.mutedForeground, fontSize: 12 },
});
