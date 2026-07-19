import { ScrollView, View, Text, StyleSheet, TouchableOpacity, RefreshControl } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/lib/auth-context';
import { api, fmtSats, fmtZmw } from '@/lib/api';
import { Colors } from '@/constants/colors';
import PriceCard from '@/components/PriceCard';
import TransactionItem from '@/components/TransactionItem';

const QUICK_ACTIONS = [
  { label: 'Add Funds', icon: 'add-circle-outline' as const, color: Colors.primary, onPress: () => router.push('/deposit') },
  { label: 'My Vaults', icon: 'wallet-outline' as const, color: Colors.teal, onPress: () => router.push('/(tabs)/vaults') },
  { label: 'Activity', icon: 'time-outline' as const, color: Colors.accent, onPress: () => router.push('/(tabs)/activity') },
];

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();

  const { data: price, refetch: refetchPrice, isLoading: priceLoading } = useQuery({
    queryKey: ['/price'],
    queryFn: api.price,
    refetchInterval: 60_000,
  });

  const { data: wallet, refetch: refetchWallet, isLoading: walletLoading } = useQuery({
    queryKey: ['/wallet'],
    queryFn: api.wallet,
  });

  const { data: transactions, refetch: refetchTxs } = useQuery({
    queryKey: ['/transactions', 5],
    queryFn: () => api.transactions(5),
  });

  const isRefreshing = priceLoading && walletLoading;

  function onRefresh() {
    refetchPrice(); refetchWallet(); refetchTxs();
  }

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const displayName = profile?.display_name || user?.username || 'Stacker';
  const initials = profile?.avatar_initials || displayName.slice(0, 2).toUpperCase();

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 24 }}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.px}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={styles.greeting}>{greeting},</Text>
            <Text style={styles.name}>{displayName} 👋</Text>
          </View>
          <TouchableOpacity onPress={() => router.push('/(tabs)/profile')} style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </TouchableOpacity>
        </View>

        {/* BTC Price */}
        <PriceCard
          priceUsd={price?.priceUsd ?? 0}
          priceZmw={price?.priceZmw ?? 0}
          change30m={price?.change30m ?? 0}
        />

        {/* Wallet balance */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>Total Balance</Text>
          <Text style={styles.balanceSats}>{fmtSats(wallet?.totalSats ?? 0)}</Text>
          {price && wallet && (
            <Text style={styles.balanceZmw}>
              ≈ {fmtZmw(wallet.totalSats, price.priceZmw)}
            </Text>
          )}
          <View style={styles.balanceRow}>
            <View style={styles.balanceSub}>
              <Text style={styles.balanceSubLabel}>Available</Text>
              <Text style={styles.balanceSubVal}>{fmtSats(wallet?.availableSats ?? 0)}</Text>
            </View>
            <View style={styles.balanceDivider} />
            <View style={styles.balanceSub}>
              <Text style={styles.balanceSubLabel}>In Vaults</Text>
              <Text style={styles.balanceSubVal}>{fmtSats(wallet?.vaultSats ?? 0)}</Text>
            </View>
          </View>
        </View>

        {/* Quick actions */}
        <View style={styles.actionsRow}>
          {QUICK_ACTIONS.map(a => (
            <TouchableOpacity key={a.label} style={styles.actionBtn} onPress={a.onPress} activeOpacity={0.75}>
              <View style={[styles.actionIcon, { backgroundColor: a.color + '22' }]}>
                <Ionicons name={a.icon} size={22} color={a.color} />
              </View>
              <Text style={styles.actionLabel}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Recent transactions */}
        {transactions && transactions.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Recent Activity</Text>
              <TouchableOpacity onPress={() => router.push('/(tabs)/activity')}>
                <Text style={styles.sectionLink}>See all</Text>
              </TouchableOpacity>
            </View>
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

        {!transactions?.length && !walletLoading && (
          <View style={styles.empty}>
            <Ionicons name="flash-outline" size={40} color={Colors.mutedForeground} />
            <Text style={styles.emptyTitle}>No transactions yet</Text>
            <Text style={styles.emptyText}>Tap Add Funds to make your first deposit.</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: Colors.background },
  px: { paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  greeting: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '500' },
  name: { color: Colors.foreground, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  avatar: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: Colors.primaryForeground, fontSize: 15, fontWeight: '800' },
  balanceCard: {
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border,
    padding: 20, marginBottom: 12, gap: 4,
  },
  balanceLabel: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '500' },
  balanceSats: { color: Colors.foreground, fontSize: 30, fontWeight: '800', letterSpacing: -1 },
  balanceZmw: { color: Colors.mutedForeground, fontSize: 14, marginBottom: 12 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, paddingTop: 14, borderTopWidth: 1, borderTopColor: Colors.border },
  balanceSub: { flex: 1, alignItems: 'center' },
  balanceSubLabel: { color: Colors.mutedForeground, fontSize: 12 },
  balanceSubVal: { color: Colors.foreground, fontSize: 14, fontWeight: '700', marginTop: 2 },
  balanceDivider: { width: 1, height: 30, backgroundColor: Colors.border },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 24 },
  actionBtn: { flex: 1, alignItems: 'center', gap: 8 },
  actionIcon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  section: { marginBottom: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  sectionTitle: { color: Colors.foreground, fontSize: 17, fontWeight: '700' },
  sectionLink: { color: Colors.primary, fontSize: 14, fontWeight: '600' },
  txList: { backgroundColor: Colors.card, borderRadius: Colors.radius, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 16 },
  divider: { height: 1, backgroundColor: Colors.border },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyTitle: { color: Colors.foreground, fontSize: 16, fontWeight: '600' },
  emptyText: { color: Colors.mutedForeground, fontSize: 14, textAlign: 'center' },
});
