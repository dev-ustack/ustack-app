import { useState, useCallback } from 'react';
import {
  ScrollView, View, Text, StyleSheet, TouchableOpacity,
  RefreshControl, Pressable,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '@/lib/auth-context';
import { api, fmtSats, fmtZmw } from '@/lib/api';
import { Colors } from '@/constants/colors';
import PriceCard from '@/components/PriceCard';
import TransactionItem from '@/components/TransactionItem';
import Logo from '@/components/Logo';
import { useEffect } from 'react';

const QUICK_ACTIONS = [
  { label: 'Add Funds', icon: 'add-circle-outline' as const, color: Colors.primary, onPress: () => router.push('/deposit') },
  { label: 'My Vaults', icon: 'wallet-outline' as const, color: Colors.teal, onPress: () => router.push('/(tabs)/vaults') },
  { label: 'Activity', icon: 'time-outline' as const, color: Colors.accent, onPress: () => router.push('/(tabs)/activity') },
];

const PRIVACY_KEY = 'ustack_privacy_mode';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const [balanceHidden, setBalanceHidden] = useState(false);

  // Persist privacy toggle
  useEffect(() => {
    SecureStore.getItemAsync(PRIVACY_KEY).then(v => {
      if (v === 'true') setBalanceHidden(true);
    });
  }, []);

  function togglePrivacy() {
    const next = !balanceHidden;
    setBalanceHidden(next);
    SecureStore.setItemAsync(PRIVACY_KEY, String(next));
  }

  const { data: price, refetch: refetchPrice, isLoading: priceLoading } = useQuery({
    queryKey: ['/price'],
    queryFn: api.price,
    refetchInterval: 60_000,
  });

  const { data: wallet, refetch: refetchWallet, isLoading: walletLoading } = useQuery({
    queryKey: ['/wallet'],
    queryFn: api.wallet,
  });

  const { data: notifications } = useQuery({
    queryKey: ['/notifications'],
    queryFn: api.notifications,
    refetchInterval: 30_000,
  });

  const { data: transactions, refetch: refetchTxs } = useQuery({
    queryKey: ['/transactions', 5],
    queryFn: () => api.transactions(5),
  });

  const unreadCount = notifications?.filter(n => n.unread).length ?? 0;
  const isRefreshing = priceLoading || walletLoading;

  const onRefresh = useCallback(() => {
    refetchPrice(); refetchWallet(); refetchTxs();
  }, [refetchPrice, refetchWallet, refetchTxs]);

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  })();

  const displayName = profile?.display_name || user?.username || 'Stacker';
  const initials = profile?.avatar_initials || displayName.slice(0, 2).toUpperCase();

  // Growth calculation
  const growthPct = wallet && wallet.totalDeposited > 0
    ? ((wallet.totalSats - wallet.totalDeposited) / wallet.totalDeposited) * 100
    : null;

  function mask(s: string) {
    return balanceHidden ? '••••••' : s;
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.px}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerIdentity}>
            <Logo size={30} />
            <View>
              <Text style={styles.greeting}>{greeting},</Text>
              <Text style={styles.name}>{displayName} 👋</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            {/* Notifications bell */}
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => router.push('/(tabs)/activity')}
            >
              <Ionicons name="notifications-outline" size={22} color={Colors.foreground} />
              {unreadCount > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Privacy toggle */}
            <TouchableOpacity style={styles.iconBtn} onPress={togglePrivacy}>
              <Ionicons
                name={balanceHidden ? 'eye-off-outline' : 'eye-outline'}
                size={22}
                color={Colors.foreground}
              />
            </TouchableOpacity>

            {/* Avatar */}
            <TouchableOpacity onPress={() => router.push('/(tabs)/profile')} style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* BTC Price */}
        <PriceCard
          priceUsd={price?.priceUsd ?? 0}
          priceZmw={price?.priceZmw ?? 0}
          change24hPct={price?.change24hPct ?? null}
          updatedAt={price?.cachedAt ?? null}
          stale={price?.stale ?? true}
        />

        {/* Wallet balance card */}
        <View style={styles.balanceCard}>
          <View style={styles.balanceLabelRow}>
            <Text style={styles.balanceLabel}>Total Stack</Text>
            {growthPct !== null && (
              <View style={[styles.growthBadge, { backgroundColor: growthPct >= 0 ? Colors.accent + '22' : Colors.destructive + '22' }]}>
                <Ionicons
                  name={growthPct >= 0 ? 'trending-up-outline' : 'trending-down-outline'}
                  size={12}
                  color={growthPct >= 0 ? Colors.accent : Colors.destructive}
                />
                <Text style={[styles.growthText, { color: growthPct >= 0 ? Colors.accent : Colors.destructive }]}>
                  {growthPct >= 0 ? '+' : ''}{growthPct.toFixed(2)}%
                </Text>
              </View>
            )}
          </View>

          <Text style={styles.balanceSats}>{mask(fmtSats(wallet?.totalSats ?? 0))}</Text>

          {price && wallet && !balanceHidden && (
            <Text style={styles.balanceZmw}>
              ≈ {fmtZmw(wallet.totalSats, price.priceZmw)}
            </Text>
          )}

          <View style={styles.balanceRow}>
            <View style={styles.balanceSub}>
              <Ionicons name="flash-outline" size={12} color={Colors.primary} style={{ marginBottom: 2 }} />
              <Text style={styles.balanceSubLabel}>Available</Text>
              <Text style={styles.balanceSubVal}>{mask(fmtSats(wallet?.availableSats ?? 0))}</Text>
            </View>
            <View style={styles.balanceDivider} />
            <View style={styles.balanceSub}>
              <Ionicons name="lock-closed-outline" size={12} color={Colors.teal} style={{ marginBottom: 2 }} />
              <Text style={styles.balanceSubLabel}>In Vaults</Text>
              <Text style={styles.balanceSubVal}>{mask(fmtSats(wallet?.vaultSats ?? 0))}</Text>
            </View>
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.actionsRow}>
          {QUICK_ACTIONS.map(({ label, icon, color, onPress }) => (
            <TouchableOpacity key={label} style={styles.actionBtn} onPress={onPress} activeOpacity={0.7}>
              <View style={[styles.actionIcon, { backgroundColor: color + '20' }]}>
                <Ionicons name={icon} size={26} color={color} />
              </View>
              <Text style={styles.actionLabel}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Recent Transactions */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recent Activity</Text>
            <TouchableOpacity onPress={() => router.push('/(tabs)/activity')}>
              <Text style={styles.sectionLink}>See all</Text>
            </TouchableOpacity>
          </View>

          {transactions && transactions.length > 0 ? (
            <View style={styles.txList}>
              {transactions.map((tx, i) => (
                <View key={tx.id}>
                  <TransactionItem tx={tx} />
                  {i < transactions.length - 1 && <View style={styles.divider} />}
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.empty}>
              <Ionicons name="flash-outline" size={40} color={Colors.mutedForeground} />
              <Text style={styles.emptyTitle}>No transactions yet</Text>
              <Text style={styles.emptyText}>Tap Add Funds to make your first deposit.</Text>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: Colors.background },
  px: { paddingHorizontal: 20 },
  header: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 20,
  },
  headerIdentity: { flexDirection: 'row', alignItems: 'center', gap: 9, flexShrink: 1 },
  greeting: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '500' },
  name: { color: Colors.foreground, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 40, height: 40, borderRadius: 12,
    backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border,
    alignItems: 'center', justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute', top: -4, right: -4,
    backgroundColor: Colors.primary,
    borderRadius: 8, minWidth: 16, height: 16,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: { color: Colors.primaryForeground, fontSize: 9, fontWeight: '800' },
  avatar: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { color: Colors.primaryForeground, fontSize: 14, fontWeight: '800' },
  balanceCard: {
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border,
    padding: 20, marginBottom: 12, gap: 4,
  },
  balanceLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  balanceLabel: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '500' },
  growthBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2,
  },
  growthText: { fontSize: 11, fontWeight: '700' },
  balanceSats: { color: Colors.foreground, fontSize: 30, fontWeight: '800', letterSpacing: -1 },
  balanceZmw: { color: Colors.mutedForeground, fontSize: 14, marginBottom: 8 },
  balanceRow: {
    flexDirection: 'row', alignItems: 'center',
    marginTop: 12, paddingTop: 14,
    borderTopWidth: 1, borderTopColor: Colors.border,
  },
  balanceSub: { flex: 1, alignItems: 'center', gap: 2 },
  balanceSubLabel: { color: Colors.mutedForeground, fontSize: 12 },
  balanceSubVal: { color: Colors.foreground, fontSize: 14, fontWeight: '700' },
  balanceDivider: { width: 1, height: 36, backgroundColor: Colors.border },
  actionsRow: { flexDirection: 'row', gap: 10, marginBottom: 28 },
  actionBtn: { flex: 1, alignItems: 'center', gap: 8 },
  actionIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { color: Colors.mutedForeground, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  section: { marginBottom: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  sectionTitle: { color: Colors.foreground, fontSize: 17, fontWeight: '700' },
  sectionLink: { color: Colors.primary, fontSize: 14, fontWeight: '600' },
  txList: {
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 16,
  },
  divider: { height: 1, backgroundColor: Colors.border },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 8 },
  emptyTitle: { color: Colors.foreground, fontSize: 16, fontWeight: '600' },
  emptyText: { color: Colors.mutedForeground, fontSize: 14, textAlign: 'center' },
});
