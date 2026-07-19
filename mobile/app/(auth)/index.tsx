import { View, Text, StyleSheet, TouchableOpacity, Dimensions } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Logo from '@/components/Logo';
import { Colors } from '@/constants/colors';

const { height } = Dimensions.get('window');

const BADGES = [
  { icon: 'shield-checkmark-outline' as const, label: 'Safe' },
  { icon: 'logo-bitcoin' as const, label: 'Bitcoin only' },
  { icon: 'lock-closed-outline' as const, label: 'Secure' },
];

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 32 }]}>
      {/* Background glow */}
      <View style={styles.glow} />

      {/* Hero section */}
      <View style={styles.hero}>
        <Logo size={80} />
        <Text style={styles.brand}>UStack</Text>
        <Text style={styles.tagline}>Stack Bitcoin safely.</Text>
        <Text style={styles.sub}>Your personal Bitcoin savings vault.{'\n'}Safe, private, yours.</Text>

        {/* Feature badges */}
        <View style={styles.badges}>
          {BADGES.map(({ icon, label }) => (
            <View key={label} style={styles.badge}>
              <Ionicons name={icon} size={16} color={Colors.teal} />
              <Text style={styles.badgeText}>{label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* CTA buttons */}
      <View style={styles.ctas}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => router.push('/(auth)/email')}
          activeOpacity={0.85}
        >
          <Text style={styles.primaryBtnText}>Get Started</Text>
          <Ionicons name="arrow-forward" size={18} color={Colors.primaryForeground} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.ghostBtn}
          onPress={() => router.push('/(auth)/email')}
          activeOpacity={0.7}
        >
          <Text style={styles.ghostBtnText}>I already have an account</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 28 },
  glow: {
    position: 'absolute', top: 0, left: '20%', right: '20%',
    height: height * 0.4,
    backgroundColor: Colors.primary,
    opacity: 0.04,
    borderRadius: 999,
    transform: [{ scaleX: 2 }],
  },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  brand: {
    color: Colors.foreground, fontSize: 36, fontWeight: '800',
    letterSpacing: -1.5, marginTop: 4,
  },
  tagline: {
    color: Colors.foreground, fontSize: 22, fontWeight: '600',
    textAlign: 'center', letterSpacing: -0.5,
  },
  sub: {
    color: Colors.mutedForeground, fontSize: 15, textAlign: 'center',
    lineHeight: 22, marginTop: -4,
  },
  badges: { flexDirection: 'row', gap: 10, marginTop: 8 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 24,
  },
  badgeText: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '500' },
  ctas: { gap: 12 },
  primaryBtn: {
    backgroundColor: Colors.primary, borderRadius: Colors.radius,
    paddingVertical: 16, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  primaryBtnText: { color: Colors.primaryForeground, fontSize: 17, fontWeight: '700' },
  ghostBtn: { paddingVertical: 14, alignItems: 'center' },
  ghostBtnText: { color: Colors.mutedForeground, fontSize: 15, fontWeight: '500' },
});
