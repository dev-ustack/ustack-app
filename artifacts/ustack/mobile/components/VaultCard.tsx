import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors, vaultAccentColor } from '@/constants/colors';
import { Vault, fmtSats } from '@/lib/api';

interface VaultCardProps {
  vault: Vault;
  onPress: () => void;
}

export default function VaultCard({ vault, onPress }: VaultCardProps) {
  const accent = vaultAccentColor(vault.accent);
  const pct = vault.goalSats > 0 ? Math.min(vault.currentSats / vault.goalSats, 1) : 0;

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      {/* Left accent bar */}
      <View style={[styles.accentBar, { backgroundColor: accent }]} />

      <View style={styles.content}>
        <View style={styles.header}>
          <View style={[styles.emojiWrap, { backgroundColor: accent + '22' }]}>
            <Text style={styles.emoji}>{vault.emoji}</Text>
          </View>
          <View style={styles.headerText}>
            <Text style={styles.name} numberOfLines={1}>{vault.name}</Text>
            <Text style={styles.type}>{vault.type === 'hodl' ? 'Hodl Vault' : 'Stack Vault'}</Text>
          </View>
          <View style={styles.balanceRight}>
            <Text style={[styles.balance, { color: accent }]}>{fmtSats(vault.currentSats)}</Text>
            <Text style={styles.goal}>of {fmtSats(vault.goalSats)}</Text>
          </View>
        </View>

        {/* Progress bar */}
        <View style={styles.progressBg}>
          <View style={[styles.progressFill, { width: `${pct * 100}%` as `${number}%`, backgroundColor: accent }]} />
        </View>
        <View style={styles.footer}>
          <Text style={styles.footerText}>{Math.round(pct * 100)}% complete</Text>
          {vault.streakDays > 0 && (
            <Text style={styles.streak}>🔥 {vault.streakDays} day streak</Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: Colors.card,
    borderRadius: Colors.radius,
    overflow: 'hidden',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  accentBar: { width: 4 },
  content: { flex: 1, padding: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  emojiWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 20 },
  headerText: { flex: 1 },
  name: { color: Colors.foreground, fontSize: 15, fontWeight: '600' },
  type: { color: Colors.mutedForeground, fontSize: 12, marginTop: 1 },
  balanceRight: { alignItems: 'flex-end' },
  balance: { fontSize: 14, fontWeight: '700' },
  goal: { color: Colors.mutedForeground, fontSize: 11, marginTop: 1 },
  progressBg: { height: 4, backgroundColor: Colors.muted, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: 4, borderRadius: 2 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  footerText: { color: Colors.mutedForeground, fontSize: 11 },
  streak: { color: Colors.mutedForeground, fontSize: 11 },
});
