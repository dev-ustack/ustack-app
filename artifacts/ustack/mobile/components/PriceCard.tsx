import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/colors';

interface Props { priceUsd: number; priceZmw: number; change24hPct: number | null; updatedAt: string | null; stale: boolean }

export default function PriceCard({ priceUsd, priceZmw, change24hPct, updatedAt, stale }: Props) {
  const neutral = change24hPct == null || Math.abs(change24hPct) < 0.05;
  const up = (change24hPct ?? 0) > 0;
  const changeColor = neutral ? Colors.mutedForeground : up ? Colors.success : Colors.destructive;
  const updated = updatedAt && Number.isFinite(new Date(updatedAt).getTime())
    ? new Date(updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  return (
    <LinearGradient
      colors={[Colors.cardElevated, Colors.card]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={styles.card}
    >
      <View style={styles.row}>
        <View style={styles.btcBadge}>
          <Text style={styles.btcSymbol}>₿</Text>
        </View>
        <Text style={styles.label}>Bitcoin{stale ? ' · STALE' : ''}</Text>
        <View style={[styles.changeBadge, { backgroundColor: changeColor + '22' }]}>
          <Ionicons
            name={neutral ? 'remove-outline' : up ? 'trending-up-outline' : 'trending-down-outline'}
            size={12} color={changeColor}
          />
          <Text style={[styles.changeText, { color: changeColor }]}>
            {change24hPct == null ? '—' : `${change24hPct > 0 ? '+' : ''}${change24hPct.toFixed(2)}%`}
          </Text>
        </View>
      </View>
      <Text style={styles.price}>${priceUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}</Text>
      <Text style={styles.zmw}>K{priceZmw.toLocaleString('en-US', { maximumFractionDigits: 0 })} ZMW</Text>
      <Text style={[styles.updated, stale && { color: Colors.destructive }]}>
        {stale ? 'Stale data' : '24h BTC/USD'}{updated ? ` · Last updated ${updated}` : ''}
      </Text>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Colors.radius,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  btcBadge: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  btcSymbol: { color: Colors.primaryForeground, fontSize: 16, fontWeight: '800' },
  label: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '500', flex: 1 },
  changeBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  changeText: { fontSize: 12, fontWeight: '700' },
  price: { color: Colors.foreground, fontSize: 32, fontWeight: '800', letterSpacing: -1 },
  zmw: { color: Colors.mutedForeground, fontSize: 13, marginTop: 2 },
  updated: { color: Colors.mutedForeground, fontSize: 11, marginTop: 8 },
});
