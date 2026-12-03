import { useState, useRef, useEffect } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Colors } from '@/constants/colors';

export default function VerifyScreen() {
  const insets = useSafeAreaInsets();
  const { email, isNewUser } = useLocalSearchParams<{ email: string; isNewUser: string }>();
  const { signIn } = useAuth();

  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const codeRef = useRef<TextInput>(null);

  const needUsername = isNewUser === '1';

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  useEffect(() => {
    if (resendCooldown > 0) {
      const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendCooldown]);

  async function handleVerify() {
    if (code.length !== 6) { setError('Enter the 6-digit code.'); return; }
    if (needUsername && !username.trim()) { setError('Choose a username.'); return; }
    setError('');
    setLoading(true);
    try {
      const res = await api.verifyOtp(email!, code, needUsername ? username.trim() : undefined);
      await signIn(res.accessToken, res.refreshToken, res.user);
      router.replace('/(tabs)');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
      setCode('');
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setResending(true);
    try {
      await api.requestOtp(email!);
      setCode('');
      setError('');
      setResendCooldown(60);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not resend.');
    } finally {
      setResending(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.container, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 32 }]}>
        <TouchableOpacity style={styles.back} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={22} color={Colors.foreground} />
        </TouchableOpacity>

        <View style={styles.content}>
          <View style={styles.iconWrap}>
            <Ionicons name="keypad-outline" size={28} color={Colors.primary} />
          </View>
          <Text style={styles.title}>Enter the code</Text>
          <Text style={styles.sub}>
            We sent a 6-digit code to{'\n'}
            <Text style={styles.emailHighlight}>{email}</Text>
          </Text>

          {/* OTP input */}
          <TextInput
            ref={codeRef}
            style={styles.otpInput}
            value={code}
            onChangeText={t => { setCode(t.replace(/\D/g, '').slice(0, 6)); setError(''); }}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="000000"
            placeholderTextColor={Colors.mutedForeground}
            textContentType="oneTimeCode"
            returnKeyType="done"
            onSubmitEditing={handleVerify}
          />

          {/* Username (new users only) */}
          {needUsername && (
            <View style={styles.usernameSection}>
              <Text style={styles.usernameLabel}>Choose a username</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="person-outline" size={18} color={Colors.mutedForeground} style={{ marginRight: 8 }} />
                <TextInput
                  style={styles.input}
                  placeholder="satoshi"
                  placeholderTextColor={Colors.mutedForeground}
                  value={username}
                  onChangeText={t => { setUsername(t.toLowerCase().replace(/\s/g, '')); setError(''); }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  onSubmitEditing={handleVerify}
                />
              </View>
            </View>
          )}

          {error ? <Text style={styles.error}>{error}</Text> : null}

          {/* Resend */}
          <TouchableOpacity
            onPress={handleResend}
            disabled={resending || resendCooldown > 0}
            style={styles.resend}
          >
            {resending
              ? <ActivityIndicator size="small" color={Colors.mutedForeground} />
              : <Text style={styles.resendText}>
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                </Text>
            }
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.btn, (code.length < 6 || loading) && styles.btnDisabled]}
          onPress={handleVerify}
          disabled={code.length < 6 || loading}
          activeOpacity={0.85}
        >
          {loading
            ? <ActivityIndicator color={Colors.primaryForeground} />
            : <Text style={styles.btnText}>{needUsername ? 'Create account' : 'Sign in'}</Text>
          }
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: 24 },
  back: { padding: 4, alignSelf: 'flex-start', marginBottom: 32 },
  content: { flex: 1, justifyContent: 'center', gap: 12 },
  iconWrap: {
    width: 60, height: 60, borderRadius: 18,
    backgroundColor: Colors.primary + '20',
    alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  title: { color: Colors.foreground, fontSize: 28, fontWeight: '800', letterSpacing: -0.8 },
  sub: { color: Colors.mutedForeground, fontSize: 15, lineHeight: 22, marginBottom: 8 },
  emailHighlight: { color: Colors.foreground, fontWeight: '600' },
  otpInput: {
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border,
    color: Colors.foreground, fontSize: 28, fontWeight: '700',
    textAlign: 'center', letterSpacing: 12, paddingVertical: 18,
  },
  usernameSection: { gap: 8 },
  usernameLabel: { color: Colors.mutedForeground, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8 },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.card, borderRadius: Colors.radius,
    borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14,
  },
  input: { flex: 1, color: Colors.foreground, fontSize: 16, paddingVertical: 14, fontWeight: '500' },
  error: { color: Colors.destructive, fontSize: 14 },
  resend: { alignSelf: 'flex-start', paddingVertical: 4 },
  resendText: { color: Colors.mutedForeground, fontSize: 14, fontWeight: '500' },
  btn: {
    backgroundColor: Colors.primary, borderRadius: Colors.radius,
    paddingVertical: 16, alignItems: 'center',
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: Colors.primaryForeground, fontSize: 17, fontWeight: '700' },
});
