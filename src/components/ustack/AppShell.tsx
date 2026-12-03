import { useState, useEffect, useRef, useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "@tanstack/react-router";
import { TopBar } from "./TopBar";
import { BottomNav, type Tab } from "./BottomNav";
import { SideDrawer } from "./SideDrawer";
import { Fab } from "./Fab";
import { HomeScreen } from "./screens/HomeScreen";
import { VaultsScreen } from "./screens/VaultsScreen";
import { ActivityScreen } from "./screens/ActivityScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { NotificationsSheet } from "./sheets/NotificationsSheet";
import { CreateVaultSheet } from "./sheets/CreateVaultSheet";
import { DepositSheet } from "./sheets/DepositSheet";
import { WithdrawSheet } from "./sheets/WithdrawSheet";
import { VaultDetailSheet } from "./sheets/VaultDetailSheet";
import { SettingsSheet } from "./sheets/SettingsSheet";
import { SecuritySetupSheet } from "./sheets/SecuritySetupSheet";
import { HelpSheet } from "./sheets/HelpSheet";
import { EditProfileSheet } from "./sheets/EditProfileSheet";
import { EditStackPlanSheet } from "./sheets/EditStackPlanSheet";
import { AppLock } from "./AppLock";
import { WebAlertBanner } from "./WebAlertBanner";
import { useAuth } from "@/lib/context/auth-context";
import { useBtcPrice, useSecurityStatus, useVaults, useRecordPriceShieldAction } from "@/lib/hooks/useAppData";
import type { Vault } from "@/lib/ustack-data";

const INACTIVITY_MS = 3 * 60 * 1000;

export type SheetKind =
  | null
  | "notifications"
  | "createVault"
  | "deposit"
  | "withdraw"
  | "vaultDetail"
  | "settings"
  | "security"
  | "help"
  | "editProfile"
  | "editStackPlan";


export function AppShell() {
  const nav = useNavigate();
  const { isAuthenticated, loading, logout: authLogout, user } = useAuth();
  const [tab, setTab] = useState<Tab>("home");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [activeVault, setActiveVault] = useState<Vault | null>(null);
  const [depositVault, setDepositVault] = useState<Vault | null>(null);
  const [depositInitialAmountSats, setDepositInitialAmountSats] = useState<number | undefined>();
  const [scheduledContributionId, setScheduledContributionId] = useState<string | undefined>();
  const [withdrawVault, setWithdrawVault] = useState<Vault | null>(null);
  const [securityStartAt, setSecurityStartAt] = useState<"pin" | "biometric">("pin");
  const [locked, setLocked] = useState(true);

  const { data: btcPrice } = useBtcPrice();
  const priceShieldAction = useRecordPriceShieldAction();
  const [activePriceShieldReview, setActivePriceShieldReview] = useState<{ eventId: string; vaultId: string } | null>(null);
  const { data: security } = useSecurityStatus();
  const { data: vaults = [] } = useVaults();

  const finishPriceShieldReview = () => {
    if (activePriceShieldReview) {
      void priceShieldAction.mutateAsync({ ...activePriceShieldReview, action: "review_cancelled" }).catch(() => {});
      setActivePriceShieldReview(null);
    }
  };

  const inactivityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lock = useCallback(() => setLocked(true), []);
  const unlock = useCallback(() => setLocked(false), []);

  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    inactivityTimer.current = setTimeout(lock, INACTIVITY_MS);
  }, [lock]);

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      nav({ to: "/auth" });
    }
  }, [loading, isAuthenticated, nav]);

  useEffect(() => {
    if (!security) return;
    if (!security.pinEnabled && !security.biometricEnabled) {
      setLocked(false);
    }
  }, [security]);

  useEffect(() => {
    if (locked) return;

    resetInactivityTimer();
    const events = ["touchstart", "mousedown", "keydown", "scroll"] as const;
    events.forEach(e => document.addEventListener(e, resetInactivityTimer, { passive: true }));

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") lock();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
      events.forEach(e => document.removeEventListener(e, resetInactivityTimer));
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [locked, lock, resetInactivityTimer]);

  const openVault = (v: Vault) => { setActiveVault(v); setSheet("vaultDetail"); };
  const logout = () => { authLogout(); nav({ to: "/welcome" }); };

  if (loading || !isAuthenticated) return null;

  if (locked && security && (security.pinEnabled || security.biometricEnabled)) {
    return (
      <div className="min-h-screen w-full bg-background flex items-center justify-center md:p-8">
        <div className="relative w-full md:w-[420px] md:h-[860px] h-screen md:rounded-[3rem] overflow-hidden md:border md:border-white/10 md:shadow-float bg-background">
          <AppLock onUnlocked={unlock} />
        </div>
      </div>
    );
  }

  const openDeposit = (vault?: Vault) => {
    setDepositVault(vault ?? null);
    setDepositInitialAmountSats(undefined);
    setScheduledContributionId(undefined);
    setSheet("deposit");
  };
  const openScheduledDeposit = (vaultId: string, amountSats: number, contributionId: string) => {
    const vault = vaults.find((item) => item.id === vaultId);
    if (!vault || vault.type !== "stack") return;
    setDepositVault(vault);
    setDepositInitialAmountSats(amountSats);
    setScheduledContributionId(contributionId);
    setSheet("deposit");
  };
  const openWithdraw = (vault?: Vault) => {
    setWithdrawVault(vault ?? null);
    setSheet("withdraw");
  };

  return (
    <div className="min-h-screen w-full bg-background flex items-center justify-center md:p-8 relative overflow-hidden">

      {/* phone container */}
      <div className="relative w-full md:w-[420px] md:h-[860px] h-[100dvh] md:rounded-[3rem] overflow-hidden md:border md:border-white/10 md:shadow-float bg-background">
        {user && (
          <WebAlertBanner
            key={user.id}
            userId={user.id}
            visible={!sheet && !drawerOpen}
            onOpen={() => setSheet("notifications")}
          />
        )}
        <SideDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          onSelect={(t) => { setTab(t); setDrawerOpen(false); }}
          onSettings={() => { setDrawerOpen(false); setSheet("settings"); }}
          onHelp={() => { setDrawerOpen(false); setSheet("help"); }}
          onLogout={logout}
        />

        <motion.div
          animate={drawerOpen ? { scale: 0.86, x: "62%", borderRadius: 32 } : { scale: 1, x: 0, borderRadius: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 30 }}
          className="absolute inset-0 bg-background overflow-hidden origin-left"
          style={{ boxShadow: drawerOpen ? "0 32px 64px -16px rgba(0,0,0,0.6)" : "none" }}
        >
          {drawerOpen && (
            <button aria-label="Close menu" onClick={() => setDrawerOpen(false)} className="absolute inset-0 z-50" />
          )}

          <div className="relative h-full flex flex-col">
            <TopBar onMenu={() => setDrawerOpen(true)} onBell={() => setSheet("notifications")} />

            <div className="flex-1 overflow-y-auto no-scrollbar pb-32">
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -24 }}
                  transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                >
                  {tab === "home" && (
                    <HomeScreen
                      onOpenVault={openVault}
                      onDeposit={() => openDeposit()}
                      onWithdraw={() => openWithdraw()}
                      onCreateVault={() => setSheet("createVault")}
                    />
                  )}
                  {tab === "vaults" && <VaultsScreen onOpenVault={openVault} onCreateVault={() => setSheet("createVault")} />}
                  {tab === "activity" && <ActivityScreen />}
                  {tab === "profile" && (
                    <ProfileScreen
                      onEdit={() => setSheet("editProfile")}
                      onSettings={() => setSheet("settings")}
                      onHelp={() => setSheet("help")}
                      onLogout={logout}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            <BottomNav tab={tab} onChange={setTab} />
            <Fab
              onCreateVault={() => setSheet("createVault")}
              onAddFunds={() => openDeposit()}
              onWithdraw={() => openWithdraw()}
            />
          </div>
        </motion.div>

        {/* Sheets */}
        <NotificationsSheet
          open={sheet === "notifications"}
          onClose={() => setSheet(null)}
          onAddStackContribution={openScheduledDeposit}
          onReviewPriceShieldVault={(vaultId, eventId) => {
            const vault = vaults.find((candidate) => candidate.id === vaultId);
            if (vault) {
              setActivePriceShieldReview({ eventId, vaultId });
              openVault(vault);
            }
          }}
        />
        <CreateVaultSheet open={sheet === "createVault"} onClose={() => setSheet(null)} onDeposit={(vault) => openDeposit(vault)} />
        <DepositSheet
          open={sheet === "deposit"}
          onClose={() => {
            setSheet(null);
            setDepositVault(null);
            setDepositInitialAmountSats(undefined);
            setScheduledContributionId(undefined);
          }}
          vaultContext={depositVault}
          initialAmountSats={depositInitialAmountSats}
          scheduledContributionId={scheduledContributionId}
        />
        <WithdrawSheet
          open={sheet === "withdraw"}
          onClose={() => { setSheet(null); setWithdrawVault(null); }}
          vaultContext={withdrawVault}
        />
        <VaultDetailSheet
          open={sheet === "vaultDetail"}
          vault={vaults.find((v) => v.id === activeVault?.id) ?? activeVault}
          onClose={() => { finishPriceShieldReview(); setSheet(null); }}
          onDeposit={() => { finishPriceShieldReview(); setSheet(null); setTimeout(() => openDeposit(activeVault!), 120); }}
          onWithdraw={() => { finishPriceShieldReview(); setSheet(null); setTimeout(() => openWithdraw(activeVault!), 120); }}
          onEditStack={() => setSheet("editStackPlan")}
        />
        <EditStackPlanSheet
          open={sheet === "editStackPlan"}
          vault={activeVault}
          onClose={() => setSheet("vaultDetail")}
          onSaved={(updated) => setActiveVault(updated)}
        />
        <SettingsSheet
          open={sheet === "settings"}
          onClose={() => setSheet(null)}
          onOpenSecurity={(startAt = "pin") => {
            setSecurityStartAt(startAt);
            setSheet("security");
          }}
        />
        <SecuritySetupSheet
          open={sheet === "security"}
          onClose={() => setSheet("settings")}
          startAt={securityStartAt}
        />
        <HelpSheet open={sheet === "help"} onClose={() => setSheet(null)} />
        <EditProfileSheet open={sheet === "editProfile"} onClose={() => setSheet(null)} />
      </div>
    </div>
  );
}
