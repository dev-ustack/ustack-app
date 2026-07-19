import { useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { Colors } from '@/constants/colors';

export default function EmailScreen() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleContinue() {
    const e = email.trim().toLowerCase();
    if (!e || !e.includes('@')) { setError('Enter a valid email address.'); return; }
    setError('');
    setLoading(true);
    try {
      const res = await api.requestOtp(e);
      router.push({ pathname: '/(auth)/verify', params: { email: e, isNewUser: res.isNewUser ? '1' : '0' } });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to send code.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.container, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32 }]}>
        {/* Back button */}
        <TouchableOpacity style={styles.back} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={Colors.foreground} />
        </TouchableOpacity>

        <View style={styles.content}>
          <View style={styles.iconWrap}>
            <Ionicons name="mail-outline" size={28} color={Colors.teal} />
          </View>
          <Text style={styles.title}>Enter your email</Text>
          <Text style={styles.sub}>We'll send a 6-digit code to sign you in.</Text>

          <View style={styles.inputWrap}>
            <Ionicons name="at-outline" size={18} color={Colors.mutedForeground} style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="you@example.com"
              placeholderTextColor={Colors.mutedForeground}
              value={email}
              onChangeText={t => { setEmail(t); setError(''); }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleContinue}
            />
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>

        <TouchableOpacity
          style={[styles.btn, (!email.trim() || loading) && styles.btnDisabled]}
          onPress={handleContinue}
          disabled={!email.trim() || loading}
          activeOpacity={0.85}
        >
          {loading
            ? <ActivityIndicator color={Colors.primaryForeground} />
            : <>
                <Text style={styles.btnText}>Send code</Text>
                <Ionicons name="arrow-forward" size={18} color={Colors.primaryForeground} />
              </>
          }
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 24 },
  back: { padding: 4, alignSelf: 'flex-start', marginBottom: 32 },
  content: { flex: 1, justifyContent: 'center', gap: 10 },
  iconWrap: {
    width: 60, height: 60, borderRadius: 18,
    backgroundColor: Colors.teal + '20',
    alignItems: 'center', justifyContent: 'center', marginBottom: 8,
  },
  title: { color: Colors.foreground, fontSize: 28, fontWeight: '800', letterSpacing: -0.8 },
  sub: { color: Colors.mutedForeground, fontSize: 15, lineHeight: 22, marginBottom: 16 },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14,
  },
  inputIcon: { marginRight: 8 },
  input: {
    flex: 1, color: Colors.foreground, fontSize: 16,
    paddingVertical: 16, fontWeight: '500',
  },
  error: { color: Colors.destructive, fontSize: 14, marginTop: 4 },
  btn: {
    backgroundColor: Colors.primary, borderRadius: Colors.radius,
    paddingVertical: 16, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: Colors.primaryForeground, fontSize: 17, fontWeight: '700' },
});
