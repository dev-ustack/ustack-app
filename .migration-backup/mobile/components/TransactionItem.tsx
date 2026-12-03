import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/colors';
import { Transaction, fmtSats } from '@/lib/api';

interface Props { tx: Transaction }

function txIcon(type: string, method: string): { name: keyof typeof Ionicons.glyphMap; color: string } {
  if (type === 'vault_deposit') return { name: 'lock-closed-outline', color: Colors.teal };
  if (type === 'vault_withdraw') return { name: 'lock-open-outline', color: Colors.accent };
  if (method === 'lightning') return { name: 'flash-outline', color: Colors.primary };
  if (method === 'mobile_money') return { name: 'phone-portrait-outline', color: Colors.accent };
  if (type === 'deposit') return { name: 'arrow-down-circle-outline', color: Colors.accent };
  if (type === 'withdrawal') return { name: 'arrow-up-circle-outline', color: Colors.destructive };
  return { name: 'swap-horizontal-outline', color: Colors.mutedForeground };
}

function txLabel(type: string, method: string): string {
  if (type === 'vault_deposit') return 'Vault deposit';
  if (type === 'vault_withdraw') return 'Vault withdraw';
  if (method === 'lightning') return 'Lightning deposit';
  if (method === 'mobile_money') return 'Mobile money';
  if (type === 'deposit') return 'Deposit';
  if (type === 'withdrawal') return 'Withdrawal';
  return type;
}

export default function TransactionItem({ tx }: Props) {
  const icon = txIcon(tx.type, tx.method);
  const isOut = tx.type === 'withdrawal' || tx.type === 'vault_withdraw';

  return (
    <View style={styles.row}>
      <View style={[styles.iconWrap, { backgroundColor: icon.color + '18' }]}>
        <Ionicons name={icon.name} size={18} color={icon.color} />
      </View>
      <View style={styles.info}>
        <Text style={styles.label}>{txLabel(tx.type, tx.method)}</Text>
        <Text style={styles.meta}>
          {tx.vaultName ? `${tx.vaultEmoji ?? ''} ${tx.vaultName} · ` : ''}{tx.when}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, { color: isOut ? Colors.destructive : Colors.success }]}>
          {isOut ? '−' : '+'}{fmtSats(tx.amountSats)}
        </Text>
        <View style={[styles.status, tx.status === 'confirmed' ? styles.confirmed : tx.status === 'pending' ? styles.pending : styles.failed]}>
          <Text style={styles.statusText}>{tx.status}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 },
  iconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1 },
  label: { color: Colors.foreground, fontSize: 14, fontWeight: '500' },
  meta: { color: Colors.mutedForeground, fontSize: 12, marginTop: 2 },
  right: { alignItems: 'flex-end', gap: 4 },
  amount: { fontSize: 14, fontWeight: '700' },
  status: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  confirmed: { backgroundColor: Colors.success + '22' },
  pending: { backgroundColor: Colors.primary + '22' },
  failed: { backgroundColor: Colors.destructive + '22' },
  statusText: { fontSize: 10, color: Colors.mutedForeground, fontWeight: '600' },
});
