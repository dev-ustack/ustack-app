// Web-only platform utilities
// All native (Capacitor) code removed — UStack runs as a web app.

export const isNative = false;
export const platform = "web";

// No-ops retained so call sites compile without changes
export async function setStatusBarDark() {}
export async function hideStatusBar() {}
export async function showStatusBar() {}
export async function hideSplashScreen() {}

export type HapticStyle = "light" | "medium" | "heavy";
export async function haptic(_style: HapticStyle = "light") {}
export async function hapticSuccess() {}
export async function hapticWarning() {}

// ── WebAuthn (web biometric) ──────────────────────────────────────────────────

const BIO_KEY = "ustack_bio_cred";

export async function isWebBiometricAvailable(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  try {
    return await (PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.() ?? Promise.resolve(false));
  } catch {
    return false;
  }
}

export function isWebBiometricRegistered(): boolean {
  try { return !!localStorage.getItem(BIO_KEY); } catch { return false; }
}

export async function registerWebBiometric(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  try {
    const avail = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.();
    if (!avail) return false;

    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));

    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "UStack", id: window.location.hostname },
        user: { id: userId, name: "ustack", displayName: "UStack User" },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" as const },
          { alg: -257, type: "public-key" as const },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform" as const,
          userVerification: "required" as const,
          residentKey: "preferred" as const,
        },
        timeout: 60000,
      },
    }) as PublicKeyCredential | null;

    if (!cred) return false;
    localStorage.setItem(BIO_KEY, btoa(String.fromCharCode(...new Uint8Array(cred.rawId))));
    return true;
  } catch {
    return false;
  }
}

export async function tryWebBiometric(): Promise<boolean> {
  if (typeof window === "undefined" || !window.PublicKeyCredential) return false;
  try {
    const stored = localStorage.getItem(BIO_KEY);
    if (!stored) return false;
    const credId = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
    const result = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ id: credId, type: "public-key" as const }],
        userVerification: "required" as const,
        timeout: 60000,
      },
    });
    return !!result;
  } catch {
    return false;
  }
}

export function clearWebBiometric() {
  try { localStorage.removeItem(BIO_KEY); } catch {}
}

// ── Biometric auth (web only) ─────────────────────────────────────────────────

export async function isBiometricAvailable(): Promise<boolean> {
  return isWebBiometricAvailable();
}

export async function tryBiometricAuth(_reason = "Unlock UStack"): Promise<boolean> {
  return tryWebBiometric();
}
