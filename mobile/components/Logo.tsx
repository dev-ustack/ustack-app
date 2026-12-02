import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '@/constants/colors';

interface LogoProps { size?: number; showText?: boolean }

export default function Logo({ size = 56, showText = false }: LogoProps) {
  const fontSize = Math.round(size * 0.52);
  const borderRadius = Math.round(size * 0.28);

  return (
    <View style={styles.row}>
      <View style={[styles.icon, { width: size, height: size, borderRadius }]}>
        <Text style={[styles.letter, { fontSize }]}>U</Text>
      </View>
      {showText && <Text style={styles.brand}>UStack</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: {
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: {
    color: Colors.primaryForeground,
    fontWeight: '800',
    letterSpacing: -1,
  },
  brand: {
    color: Colors.foreground,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
});
