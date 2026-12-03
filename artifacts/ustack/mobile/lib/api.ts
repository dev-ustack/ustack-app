import * as SecureStore from 'expo-secure-store';

const BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5000') + '/api/mobile';

export function getApiBaseUrl() { return BASE_URL; }

// ── Token storage ─────────────────────────────────────────────────────────────

export async function getAccessToken() { return SecureStore.getItemAsync('ustack_access_token'); }
export async function getRefreshToken() { return SecureStore.getItemAsync('ustack_refresh_token'); }

export async function storeTokens(access: string, refresh: string) {
  await SecureStore.setItemAsync('ustack_access_token', access);
  await SecureStore.setItemAsync('ustack_refresh_token', refresh);
}

export async function clearTokens() {
  await SecureStore.deleteItemAsync('ustack_access_token');
  await SecureStore.deleteItemAsync('ustack_refresh_token');
}

// ── Token refresh ─────────────────────────────────────────────────────────────

async function refreshAccessToken(): Promise<string> {
  const refresh = await getRefreshToken();
  if (!refresh) throw new Error('No session. Please log in again.');
  const res = await fetch(`${BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: refresh }),
  });
  if (!res.ok) { await clearTokens(); throw new Error('Session expired.'); }
  const { accessToken } = await res.json();
  await SecureStore.setItemAsync('ustack_access_token', accessToken);
  return accessToken;
}

// ── Core request ──────────────────────────────────────────────────────────────

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit = {},
  retry = true
): Promise<T> {
  const token = await getAccessToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });

  if (res.status === 401 && retry) {
    await refreshAccessToken();
    return apiRequest<T>(path, options, false);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

// ── Typed helpers ─────────────────────────────────────────────────────────────

export const api = {
  // Auth
  requestOtp: (email: string) =>
    apiRequest<{ sent: boolean; isNewUser: boolean }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ email }) }),

  verifyOtp: (email: string, code: string, username?: string) =>
    apiRequest<{ accessToken: string; refreshToken: string; user: { id: string; username: string; email: string } }>(
      '/auth/otp/verify', { method: 'POST', body: JSON.stringify({ email, code, username }) }
    ),

  me: () => apiRequest<{ user: { id: string; username: string; email: string }; profile: { display_name: string; avatar_initials: string; avatar_color: string } }>('/auth/me'),

  logout: (refreshToken: string) =>
    apiRequest('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }),

  updateProfile: (data: { displayName?: string; avatarColor?: string }) =>
    apiRequest('/profile', { method: 'PUT', body: JSON.stringify(data) }),

  // Wallet
  wallet: () => apiRequest<{ availableSats: number; vaultSats: number; totalSats: number; totalDeposited: number }>('/wallet'),

  // Vaults
  vaults: () => apiRequest<Vault[]>('/vaults'),
  vault: (id: string) => apiRequest<Vault>(`/vaults/${id}`),
  createVault: (data: CreateVaultInput) =>
    apiRequest<Vault>('/vaults', { method: 'POST', body: JSON.stringify(data) }),
  updateVaultPriceShield: (id: string, enabled: boolean) =>
    apiRequest<{ ok: boolean; priceShieldEnabled: boolean }>(`/vaults/${encodeURIComponent(id)}/price-shield`, {
      method: 'PUT', body: JSON.stringify({ enabled }),
    }),
  updateStackVault: (id: string, data: StackPlanInput) =>
    apiRequest<Vault>(`/vaults/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  depositToVault: (id: string, amountSats: number, scheduledContributionId?: string) =>
    apiRequest<{ ok: boolean; newBalance: number }>(`/vaults/${id}/deposit`, { method: 'POST', body: JSON.stringify({ amountSats, scheduledContributionId }) }),
  withdrawFromVault: (id: string, amountSats: number, requestId?: string) =>
    apiRequest<{ ok: boolean; net: number; penalty: number; penaltyPct: number; progress: number }>(
      `/vaults/${id}/withdraw`, { method: 'POST', body: JSON.stringify({ amountSats, requestId }) }
    ),

  // Lightning
  createInvoice: (amountSats: number, vaultId?: string, memo?: string, scheduledContributionId?: string) =>
    apiRequest<LightningInvoice>('/lightning/invoice', { method: 'POST', body: JSON.stringify({ amountSats, vaultId, memo, scheduledContributionId }) }),
  invoiceStatus: (paymentHash: string) =>
    apiRequest<{ status: string; amountSats: number }>(`/lightning/status/${paymentHash}`),

  // Mobile money
  momoDeposit: (phone: string, amountSats: number, provider: string, vaultId?: string, scheduledContributionId?: string) =>
    apiRequest<{ ok: boolean; pending: boolean; amountZmw: number; transactionId?: string; txId: string }>(
      '/mobile-money/deposit', { method: 'POST', body: JSON.stringify({ phone, amountSats, provider, vaultId, scheduledContributionId }) }
    ),
  momoDepositStatus: (txId: string) =>
    apiRequest<{ status: string; amountSats: number }>(`/mobile-money/deposit/status?txId=${encodeURIComponent(txId)}`),

  // Activity
  activity: (limit = 30) => apiRequest<Activity[]>(`/activity?limit=${limit}`),
  transactions: (limit = 30) => apiRequest<Transaction[]>(`/transactions?limit=${limit}`),
  notifications: () => apiRequest<Notif[]>('/notifications'),
  markNotificationsRead: () => apiRequest('/notifications/read', { method: 'POST' }),
  keepBtcForPriceShieldAlert: (eventId: string, vaultId: string) =>
    apiRequest<{ ok: boolean; fundsChanged: false }>('/price-shield/ack', {
      method: 'POST', body: JSON.stringify({ eventId, vaultId }),
    }),
  recordPriceShieldAction: (eventId: string, vaultId: string, action: 'review_opened' | 'review_cancelled') =>
    apiRequest<{ ok: boolean }>('/price-shield/action', {
      method: 'POST', body: JSON.stringify({ eventId, vaultId, action }),
    }),
  stackContributionHistory: (vaultId: string) =>
    apiRequest<ScheduledContribution[]>(`/stack-contributions?vaultId=${encodeURIComponent(vaultId)}`),
  skipStackContribution: (contributionId: string) =>
    apiRequest<{ ok: boolean; status: string }>(`/stack-contributions/${encodeURIComponent(contributionId)}/skip`, { method: 'POST' }),

  // Price
  price: () => apiRequest<{
    priceUsd: number; priceZmw: number; change24hPct: number | null;
    referencePriceUsd: number | null; referenceAt: string | null; cachedAt: string | null;
    stale: boolean;
  }>('/price'),

  // Security
  security: () => apiRequest<SecurityStatus>('/security'),
  setupPin: (pin: string) => apiRequest('/security/pin/setup', { method: 'POST', body: JSON.stringify({ pin }) }),
  verifyPin: (pin: string) => apiRequest<{ ok: boolean; txAuthToken: string }>('/security/pin/verify', { method: 'POST', body: JSON.stringify({ pin }) }),
  setBiometric: (enabled: boolean) => apiRequest('/security/biometric', { method: 'PUT', body: JSON.stringify({ enabled }) }),

  // Price protection
  priceProtection: () => apiRequest<{ enabled: boolean; threshold_pct: number }>('/price-protection'),
  updatePriceProtection: (enabled: boolean, thresholdPct: number) =>
    apiRequest('/price-protection', { method: 'PUT', body: JSON.stringify({ enabled, thresholdPct }) }),

  // Push notifications
  savePushToken: (token: string) =>
    apiRequest('/notifications/push-token', { method: 'POST', body: JSON.stringify({ token }) }),
};

// ── Shared types ──────────────────────────────────────────────────────────────

export interface Vault {
  id: string; name: string; type: 'stack' | 'hodl'; emoji: string;
  accent: string; goalSats: number; currentSats: number; goalFiat: number;
  currency: string; daysRemaining: number; daysSinceCreated: number; streakDays: number;
  lockProgressPct: number; locked: boolean; lockedUntil: string | null;
  commitmentMonths: number | null; penaltyPct: number; status: string; createdAt: string;
  goalDescription: string; contributionFrequency: 'daily' | 'weekly' | 'monthly' | null;
  scheduledContributionAmountSats: number | null; scheduledContributionDay: number | null;
  contributionRemindersEnabled: boolean; nextContributionDate: string | null;
  priceShieldEnabled: boolean;
}

export interface CreateVaultInput {
  name: string; vaultType: 'stack' | 'hodl'; emoji?: string; accent?: string;
  goalSats: number; goalFiat?: number; currency?: string; lockMonths?: number;
  goalDescription?: string; contributionFrequency?: 'daily' | 'weekly' | 'monthly';
  scheduledContributionAmountSats?: number; scheduledContributionDay?: number;
  contributionRemindersEnabled?: boolean;
  priceShieldEnabled?: boolean;
}

export interface StackPlanInput {
  name: string;
  goalSats: number;
  goalDescription: string;
  contributionFrequency: 'daily' | 'weekly' | 'monthly';
  scheduledContributionAmountSats: number;
  scheduledContributionDay: number | null;
  contributionRemindersEnabled: boolean;
}

export interface ScheduledContribution {
  id: string; vault_id: string; scheduled_date: string;
  planned_amount_sats: number; actual_amount_sats: number | null;
  status: 'pending' | 'completed' | 'skipped' | 'failed';
  created_at: string; updated_at: string;
}

export interface LightningInvoice {
  paymentRequest: string; paymentHash: string; amountSats: number;
}

export interface Activity {
  id: string; kind: string; title: string; meta: string; when: string; createdAt: string;
}

export interface Transaction {
  id: string; type: string; amountSats: number; status: string; method: string;
  vaultName?: string; vaultEmoji?: string; when: string; createdAt: string;
}

export interface Notif {
  id: string; kind: string; title: string; body: string; unread: boolean; when: string;
  data?: {
    type?: string; scheduledContributionId?: string; vaultId?: string; amountSats?: number;
    eventId?: string; valueZmw?: number; change24hPct?: number;
  };
  contributionStatus?: 'pending' | 'completed' | 'skipped' | 'failed' | null;
  contributionActionable?: boolean;
}

export interface SecurityStatus {
  pinEnabled: boolean; biometricEnabled: boolean; locked: boolean;
  lockSecondsRemaining: number; failedAttempts: number;
}

// ── Formatters ────────────────────────────────────────────────────────────────

export function fmtSats(sats: number): string {
  if (sats >= 100_000_000) return `${(sats / 100_000_000).toFixed(4)} BTC`;
  return `${sats.toLocaleString()} sats`;
}

export function fmtZmw(sats: number, priceZmw: number): string {
  const zmw = (sats / 100_000_000) * priceZmw;
  return `K${zmw.toFixed(2)}`;
}
