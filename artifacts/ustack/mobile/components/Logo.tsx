import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import { Colors } from '@/constants/colors';

interface LogoProps { size?: number; showText?: boolean }

export default function Logo({ size = 56, showText = false }: LogoProps) {
  return (
    <View style={[styles.row, { minHeight: size }]}>
      <Image
        source={require('../assets/ustack-mark.png')}
        style={{ width: size, height: size, borderRadius: Math.round(size * 0.18) }}
        resizeMode="cover"
        accessible={!showText}
        accessibilityLabel="UStack logo"
      />
      {showText && (
        <Image
          source={require('../assets/ustack-wordmark.png')}
          style={[styles.wordmark, { width: Math.round(size * 2.75), height: Math.round(size * 0.66), tintColor: Colors.foreground }]}
          resizeMode="contain"
          accessible
          accessibilityLabel="UStack"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wordmark: { resizeMode: 'contain' },
});
