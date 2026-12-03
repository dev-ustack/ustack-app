import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/context/auth-context";
import { getWallet } from "@/lib/api/wallet.functions";
import {
  getVaults,
  createVault,
  depositToVault,
  withdrawFromVault,
  updateStackVault,
  updateVaultPriceShield,
  getStackContributionHistory,
  skipStackContribution,
} from "@/lib/api/vault.functions";
import {
  getActivity, getNotifications, markNotificationsRead, getTransactions,
  keepBitcoinForPriceShieldAlert, recordPriceShieldAction,
} from "@/lib/api/activity.functions";
import { getBtcPrice } from "@/lib/api/price.functions";
import { createInvoice, sendPayment, sendOnChainPayment, estimateOnChainFee, mobileMoneySend, mobileMoneyPayout, checkMomoStatus, checkInvoiceStatus, confirmMockInvoice } from "@/lib/api/lightning.functions";
import { updateProfile } from "@/lib/api/auth.functions";
import { getPriceProtection, updatePriceProtection } from "@/lib/api/priceprotection.functions";
import { getSecurityStatus, setupPin, changePin, verifyPin, unlockWithPin, setBiometric } from "@/lib/api/security.functions";

// ── Wallet ────────────────────────────────────────────────────────────────────

export function useWallet() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["wallet", token],
    queryFn: () => getWallet({ data: { token: token! } }),
    enabled: !!token && isAuthenticated,
    staleTime: 30_000,
  });
}

// ── Vaults ────────────────────────────────────────────────────────────────────

export function useVaults() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["vaults", token],
    queryFn: () => getVaults({ data: { token: token! } }),
    enabled: !!token && isAuthenticated,
    staleTime: 30_000,
  });
}

export function useCreateVault() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      name: string;
      goalSats: number;
      vaultType: "stack" | "hodl";
      accent?: "btc" | "purple" | "teal" | "blue" | "rose" | "gold";
      emoji?: string;
      goalFiat?: number;
      currency?: string;
      lockMonths?: number;
      goalDescription?: string;
      contributionFrequency?: "daily" | "weekly" | "monthly";
      scheduledContributionAmountSats?: number;
      scheduledContributionDay?: number;
      contributionRemindersEnabled?: boolean;
      priceShieldEnabled?: boolean;
    }) => createVault({ data: { ...vars, token: token! } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["vaults"] }),
  });
}

export function useUpdateStackVault() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      vaultId: string;
      name: string;
      goalSats: number;
      goalDescription: string;
      contributionFrequency: "daily" | "weekly" | "monthly";
      scheduledContributionAmountSats: number;
      scheduledContributionDay: number | null;
      contributionRemindersEnabled: boolean;
    }) => updateStackVault({ data: { ...vars, token: token! } }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["vaults"] });
      qc.invalidateQueries({ queryKey: ["stackContributions", vars.vaultId] });
    },
  });
}

export function useStackContributionHistory(vaultId: string | null) {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["stackContributions", vaultId, token],
    queryFn: () => getStackContributionHistory({ data: { token: token!, vaultId: vaultId! } }),
    enabled: !!token && isAuthenticated && !!vaultId,
    staleTime: 15_000,
  });
}

export function useSkipStackContribution() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (contributionId: string) =>
      skipStackContribution({ data: { token: token!, contributionId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["stackContributions"] });
    },
  });
}

export function useDepositToVault() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { vaultId: string; amountSats: number; scheduledContributionId?: string }) =>
      depositToVault({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vaults"] });
      qc.invalidateQueries({ queryKey: ["wallet"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: ["stackContributions"] });
    },
  });
}

export function useWithdrawFromVault() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { vaultId: string; amountSats: number; requestId?: string }) =>
      withdrawFromVault({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vaults"] });
      qc.invalidateQueries({ queryKey: ["wallet"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: ["stackContributions"] });
    },
  });
}

// ── Activity & Notifications ──────────────────────────────────────────────────

export function useActivity() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["activity", token],
    queryFn: () => getActivity({ data: { token: token!, limit: 40 } }),
    enabled: !!token && isAuthenticated,
    staleTime: 30_000,
  });
}

export function useTransactions() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["transactions", token],
    queryFn: () => getTransactions({ data: { token: token!, limit: 50 } }),
    enabled: !!token && isAuthenticated,
    staleTime: 30_000,
  });
}

export function useNotifications() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["notifications", token],
    queryFn: () => getNotifications({ data: { token: token! } }),
    enabled: !!token && isAuthenticated,
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
}

export function useMarkNotificationsRead() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => markNotificationsRead({ data: { token: token! } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useKeepBtcForPriceShieldAlert() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { eventId: string; vaultId: string }) =>
      keepBitcoinForPriceShieldAlert({ data: { ...vars, token: token! } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

export function useRecordPriceShieldAction() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      eventId: string; vaultId: string; action: "review_opened" | "review_cancelled";
    }) => recordPriceShieldAction({ data: { ...vars, token: token! } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

// ── BTC Price ─────────────────────────────────────────────────────────────────

export function useBtcPrice() {
  return useQuery({
    queryKey: ["btcPrice"],
    queryFn: () => getBtcPrice({ data: {} }),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

// ── Lightning / Deposits ──────────────────────────────────────────────────────

export function useCreateInvoice() {
  const { token } = useAuth();
  return useMutation({
    mutationFn: (vars: { amountSats: number; memo?: string; vaultId?: string; scheduledContributionId?: string }) =>
      createInvoice({ data: { ...vars, token: token! } }),
  });
}

export function useSendPayment() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { paymentRequest: string; amountSats: number; requestId: string }) =>
      sendPayment({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wallet"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
    },
  });
}

export function useSendOnChainPayment() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { address: string; amountSats: number; requestId: string }) =>
      sendOnChainPayment({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wallet"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
    },
  });
}

export function useEstimateOnChainFee(address: string, amountSats: number) {
  const { token } = useAuth();
  const valid = /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(address.trim()) && amountSats > 0;
  return useQuery({
    queryKey: ["onchain-fee", address, amountSats],
    queryFn: () => estimateOnChainFee({ data: { token: token!, address: address.trim(), amountSats } }),
    enabled: !!token && valid,
    staleTime: 30_000,
  });
}

export function useMobileMoneyDeposit() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      phone: string; amountSats: number; provider: "airtel" | "mtn" | "zamtel";
      vaultId?: string; scheduledContributionId?: string; requestId: string;
    }) =>
      mobileMoneySend({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wallet"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
      qc.invalidateQueries({ queryKey: ["vaults"] });
    },
  });
}

export function useMobileMoneyPayout() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { phone: string; amountSats: number; provider: "airtel" | "mtn" | "zamtel"; requestId: string }) =>
      mobileMoneyPayout({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wallet"] });
      qc.invalidateQueries({ queryKey: ["activity"] });
    },
  });
}

export function useCheckMomoStatus(lipilaTransactionId: string | null) {
  const { token, isAuthenticated } = useAuth();
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["momoStatus", lipilaTransactionId],
    queryFn: async () => {
      const result = await checkMomoStatus({ data: { token: token!, lipilaTransactionId: lipilaTransactionId! } });
      if (result.status === "SUCCESS") {
        qc.invalidateQueries({ queryKey: ["wallet"] });
        qc.invalidateQueries({ queryKey: ["vaults"] });
        qc.invalidateQueries({ queryKey: ["activity"] });
        qc.invalidateQueries({ queryKey: ["notifications"] });
        qc.invalidateQueries({ queryKey: ["stackContributions"] });
      }
      return result;
    },
    enabled: !!token && isAuthenticated && !!lipilaTransactionId,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "SUCCESS" || status === "FAILED" ? false : 5000;
    },
    gcTime: 0,
  });
}

// ── Profile ───────────────────────────────────────────────────────────────────

export function useUpdateProfile() {
  const { token } = useAuth();
  return useMutation({
    mutationFn: (vars: { displayName?: string; avatarColor?: string }) =>
      updateProfile({ data: { ...vars, token: token! } }),
  });
}

// ── Price Protection ──────────────────────────────────────────────────────────

export function usePriceProtection() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["priceProtection", token],
    queryFn: () => getPriceProtection({ data: { token: token! } }),
    enabled: !!token && isAuthenticated,
    staleTime: 60_000,
  });
}

export function useCheckInvoiceStatus(paymentHash: string | null) {
  const { token, isAuthenticated } = useAuth();
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["invoiceStatus", paymentHash],
    queryFn: async () => {
      const result = await checkInvoiceStatus({ data: { token: token!, paymentHash: paymentHash! } });
      if (result.status === "confirmed") {
        qc.invalidateQueries({ queryKey: ["wallet"] });
        qc.invalidateQueries({ queryKey: ["vaults"] });
        qc.invalidateQueries({ queryKey: ["activity"] });
        qc.invalidateQueries({ queryKey: ["notifications"] });
        qc.invalidateQueries({ queryKey: ["stackContributions"] });
      }
      return result;
    },
    enabled: !!token && isAuthenticated && !!paymentHash,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "confirmed" || status === "failed" ? false : 3000;
    },
  });
}

export function useUpdatePriceProtection() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { enabled: boolean; thresholdPct: number }) =>
      updatePriceProtection({ data: { ...vars, token: token! } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["priceProtection"] }),
  });
}

export function useUpdateVaultPriceShield() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { vaultId: string; enabled: boolean }) =>
      updateVaultPriceShield({ data: { ...vars, token: token! } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vaults"] });
      qc.invalidateQueries({ queryKey: ["wallet"] });
    },
  });
}

// ── Security ──────────────────────────────────────────────────────────────────

export function useSecurityStatus() {
  const { token, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["security", token],
    queryFn: () => getSecurityStatus({ data: { token: token! } }),
    enabled: !!token && isAuthenticated,
    staleTime: 30_000,
  });
}

export function useSetupPin() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { pin: string }) => setupPin({ data: { token: token!, ...vars } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security"] }),
  });
}

export function useChangePin() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { currentPin: string; newPin: string }) => changePin({ data: { token: token!, ...vars } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security"] }),
  });
}

export function useVerifyPin() {
  const { token } = useAuth();
  return useMutation({
    mutationFn: (vars: { pin: string }) => verifyPin({ data: { token: token!, ...vars } }),
  });
}

export function useUnlockWithPin() {
  const { token } = useAuth();
  return useMutation({
    mutationFn: (vars: { pin: string }) => unlockWithPin({ data: { token: token!, ...vars } }),
  });
}

export function useSetBiometric() {
  const { token } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { enabled: boolean }) => setBiometric({ data: { token: token!, ...vars } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security"] }),
  });
}
