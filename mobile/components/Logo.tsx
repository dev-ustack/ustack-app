import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { Colors } from '@/constants/colors';

interface LogoProps { size?: number; showText?: boolean }

export default function Logo({ size = 56, showText = false }: LogoProps) {
  return (
    <View style={styles.row}>
      <Image
        source={require('../assets/ustack-mark.jpg')}
        style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}
        resizeMode="cover"
        accessible
        accessibilityLabel="UStack logo"
      />
      {showText && <Text style={styles.brand}>UStack</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: {
    color: Colors.foreground,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
});
