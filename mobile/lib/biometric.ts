import * as LocalAuthentication from 'expo-local-authentication';

export async function isBiometricAvailable(): Promise<boolean> {
  try {
    const compatible = await LocalAuthentication.hasHardwareAsync();
    if (!compatible) return false;
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    return enrolled;
  } catch {
    return false;
  }
}

export async function authenticateWithBiometrics(
  promptMessage = 'Authenticate to access UStack'
): Promise<{ success: boolean; error?: string }> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      fallbackLabel: 'Use PIN instead',
      disableDeviceFallback: false,
      cancelLabel: 'Cancel',
    });
    return { success: result.success, error: result.success ? undefined : (result as { error?: string }).error };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

export async function getBiometricType(): Promise<'Face ID' | 'Fingerprint' | 'Biometrics' | null> {
  try {
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'Face ID';
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'Fingerprint';
    if (types.length > 0) return 'Biometrics';
    return null;
  } catch {
    return null;
  }
}

export async function getBiometricIconName(): Promise<'finger-print-outline' | 'scan-outline' | 'lock-closed-outline'> {
  const type = await getBiometricType();
  if (type === 'Face ID') return 'scan-outline';
  if (type === 'Fingerprint') return 'finger-print-outline';
  return 'lock-closed-outline';
}
