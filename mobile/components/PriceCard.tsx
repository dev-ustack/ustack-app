import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/colors';

interface Props { priceUsd: number; priceZmw: number; change30m: number }

export default function PriceCard({ priceUsd, priceZmw, change30m }: Props) {
  const up = change30m >= 0;
  const changeColor = up ? Colors.accent : Colors.destructive;

  return (
    <LinearGradient
      colors={['#1D2235', '#161B27']}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={styles.card}
    >
      <View style={styles.row}>
        <View style={styles.btcBadge}>
          <Text style={styles.btcSymbol}>₿</Text>
        </View>
        <Text style={styles.label}>Bitcoin</Text>
        <View style={[styles.changeBadge, { backgroundColor: changeColor + '22' }]}>
          <Ionicons
            name={up ? 'trending-up-outline' : 'trending-down-outline'}
            size={12} color={changeColor}
          />
          <Text style={[styles.changeText, { color: changeColor }]}>
            {Math.abs(change30m).toFixed(2)}%
          </Text>
        </View>
      </View>
      <Text style={styles.price}>${priceUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}</Text>
      <Text style={styles.zmw}>K{priceZmw.toLocaleString('en-US', { maximumFractionDigits: 0 })} ZMW</Text>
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
});
