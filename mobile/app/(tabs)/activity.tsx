import { useState } from 'react';
import { ScrollView, View, Text, StyleSheet, TouchableOpacity, RefreshControl, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { Colors } from '@/constants/colors';
import TransactionItem from '@/components/TransactionItem';

type Tab = 'transactions' | 'notifications';

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<Tab>('transactions');

  const { data: transactions, isLoading: txLoading, refetch: refetchTxs } = useQuery({
    queryKey: ['/transactions'],
    queryFn: () => api.transactions(50),
  });

  const { data: notifications, isLoading: notifLoading, refetch: refetchNotifs } = useQuery({
    queryKey: ['/notifications'],
    queryFn: api.notifications,
  });

  const markReadMutation = useMutation({
    mutationFn: api.markNotificationsRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/notifications'] }),
  });

  const unreadCount = notifications?.filter(n => n.unread).length ?? 0;

  function onRefresh() {
    refetchTxs(); refetchNotifs();
  }

  const isLoading = txLoading || notifLoading;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 24, paddingHorizontal: 20 }}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={onRefresh} tintColor={Colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>Activity</Text>

        {/* Tabs */}
        <View style={styles.tabs}>
          {(['transactions', 'notifications'] as const).map(tab => (
            <TouchableOpacity
              key={tab}
              style={[styles.tab, activeTab === tab && styles.tabActive]}
              onPress={() => setActiveTab(tab)}
            >
              <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>
                {tab === 'transactions' ? 'Transactions' : 'Notifications'}
              </Text>
              {tab === 'notifications' && unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {/* Transactions */}
        {activeTab === 'transactions' && (
          <View>
            {txLoading && <ActivityIndicator color={Colors.primary} style={{ marginTop: 32 }} />}
            {transactions?.length === 0 && !txLoading && (
              <View style={styles.empty}>
                <Ionicons name="swap-horizontal-outline" size={40} color={Colors.mutedForeground} />
                <Text style={styles.emptyTitle}>No transactions yet</Text>
                <Text style={styles.emptyText}>Your deposits and vault activity will appear here.</Text>
              </View>
            )}
            {transactions && transactions.length > 0 && (
              <View style={styles.list}>
                {transactions.map((tx, i) => (
                  <View key={tx.id}>
                    <TransactionItem tx={tx} />
                    {i < transactions.length - 1 && <View style={styles.divider} />}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Notifications */}
        {activeTab === 'notifications' && (
          <View>
            {notifLoading && <ActivityIndicator color={Colors.primary} style={{ marginTop: 32 }} />}
            {unreadCount > 0 && (
              <TouchableOpacity style={styles.markReadBtn} onPress={() => markReadMutation.mutate()}>
                <Text style={styles.markReadText}>Mark all as read</Text>
              </TouchableOpacity>
            )}
            {notifications?.length === 0 && !notifLoading && (
              <View style={styles.empty}>
                <Ionicons name="notifications-outline" size={40} color={Colors.mutedForeground} />
                <Text style={styles.emptyTitle}>No notifications</Text>
                <Text style={styles.emptyText}>Deposit confirmations and alerts will appear here.</Text>
              </View>
            )}
            {notifications && notifications.length > 0 && (
              <View style={styles.list}>
                {notifications.map((n, i) => (
                  <View key={n.id}>
                    <View style={[styles.notifRow, n.unread && styles.notifRowUnread]}>
                      <View style={[styles.notifIcon, { backgroundColor: n.kind === 'deposit' ? Colors.accent + '22' : Colors.primary + '22' }]}>
                        <Ionicons
                          name={n.kind === 'deposit' ? 'arrow-down-circle-outline' : 'shield-outline'}
                          size={20}
                          color={n.kind === 'deposit' ? Colors.accent : Colors.primary}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.notifTitle}>{n.title}</Text>
                        <Text style={styles.notifBody}>{n.body}</Text>
                        <Text style={styles.notifWhen}>{n.when}</Text>
                      </View>
                      {n.unread && <View style={styles.unreadDot} />}
                    </View>
                    {i < notifications.length - 1 && <View style={styles.divider} />}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: Colors.foreground, fontSize: 28, fontWeight: '800', letterSpacing: -0.8, marginBottom: 16 },
  tabs: { flexDirection: 'row', backgroundColor: Colors.card, borderRadius: 12, padding: 4, marginBottom: 20, borderWidth: 1, borderColor: Colors.border },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 9, borderRadius: 9, gap: 6 },
  tabActive: { backgroundColor: Colors.cardElevated },
  tabText: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: Colors.foreground },
  badge: { backgroundColor: Colors.primary, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
  badgeText: { color: Colors.primaryForeground, fontSize: 10, fontWeight: '800' },
  list: { backgroundColor: Colors.card, borderRadius: Colors.radius, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 16 },
  divider: { height: 1, backgroundColor: Colors.border },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 8 },
  emptyTitle: { color: Colors.foreground, fontSize: 16, fontWeight: '600' },
  emptyText: { color: Colors.mutedForeground, fontSize: 14, textAlign: 'center', maxWidth: 240 },
  markReadBtn: { alignSelf: 'flex-end', marginBottom: 8 },
  markReadText: { color: Colors.primary, fontSize: 14, fontWeight: '600' },
  notifRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 14, gap: 12 },
  notifRowUnread: { opacity: 1 },
  notifIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  notifTitle: { color: Colors.foreground, fontSize: 14, fontWeight: '600' },
  notifBody: { color: Colors.mutedForeground, fontSize: 13, lineHeight: 18 },
  notifWhen: { color: Colors.mutedForeground, fontSize: 11, marginTop: 2 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.primary, marginTop: 4 },
});
