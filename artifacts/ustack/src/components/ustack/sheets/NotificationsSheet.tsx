import { useEffect } from "react";
import { Sheet } from "./Sheet";
import { Trophy, ArrowDownToLine, ShieldCheck, Sparkles, AlertTriangle, Loader2, CalendarDays } from "lucide-react";
import {
  useNotifications, useMarkNotificationsRead, useSkipStackContribution,
  useKeepBtcForPriceShieldAlert, useRecordPriceShieldAction,
} from "@/lib/hooks/useAppData";
import { ErrorNotice } from "../ErrorNotice";

const iconMap = {
  milestone: Trophy, deposit: ArrowDownToLine, protection: ShieldCheck,
  summary: Sparkles, warning: AlertTriangle, stack_reminder: CalendarDays, price_shield: ShieldCheck,
} as const;
const colorMap: Record<string, string> = {
  milestone: "oklch(0.86 0.13 160)", deposit: "var(--primary)", protection: "var(--primary)",
  summary: "var(--primary)", warning: "var(--primary)",
  stack_reminder: "var(--primary)",
};

export function NotificationsSheet({
  open,
  onClose,
  onAddStackContribution,
  onReviewPriceShieldVault,
}: {
  open: boolean;
  onClose: () => void;
  onAddStackContribution: (vaultId: string, amountSats: number, contributionId: string) => void;
  onReviewPriceShieldVault: (vaultId: string, eventId: string) => void;
}) {
  const { data: notifications = [], isLoading } = useNotifications();
  const { mutate: markRead } = useMarkNotificationsRead();
  const skipContribution = useSkipStackContribution();
  const keepBtc = useKeepBtcForPriceShieldAlert();
  const recordReview = useRecordPriceShieldAction();

  const openReview = async (eventId: string, vaultId: string) => {
    try {
      await recordReview.mutateAsync({ eventId, vaultId, action: "review_opened" });
      onReviewPriceShieldVault(vaultId, eventId);
    } catch {
      // The error is displayed with this alert's actions.
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => markRead(), 1500);
    return () => clearTimeout(timer);
  }, [open, markRead]);

  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : notifications.length === 0 ? (
        <div className="text-center text-muted-foreground text-sm py-12">All caught up! No notifications yet.</div>
      ) : (
        <div className="flex flex-col gap-2">
          {notifications.map((n) => {
            const Icon = iconMap[n.kind as keyof typeof iconMap] ?? Sparkles;
            const color = colorMap[n.kind] ?? "var(--primary)";
            return (
              <div key={n.id} className="rounded-2xl bg-card/60 p-4 flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-card border border-white/8 flex items-center justify-center shrink-0" style={{ color }}>
                  <Icon className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="text-sm font-semibold">{n.title}</div>
                    {n.unread && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 leading-relaxed whitespace-pre-line">{n.body}</div>
                  {n.kind === "stack_reminder" && n.data?.scheduledContributionId && (
                    n.contributionActionable ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          onClick={() => onAddStackContribution(
                            n.data!.vaultId!,
                            n.data!.amountSats!,
                            n.data!.scheduledContributionId!,
                          )}
                          className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
                        >
                          Add planned amount
                        </button>
                        <button
                          onClick={() => onAddStackContribution(
                            n.data!.vaultId!,
                            0,
                            n.data!.scheduledContributionId!,
                          )}
                          className="rounded-lg glass px-3 py-2 text-xs font-semibold"
                        >
                          Custom Amount
                        </button>
                        <button
                          onClick={() => skipContribution.mutate(n.data!.scheduledContributionId!)}
                          disabled={skipContribution.isPending}
                          className="rounded-lg glass px-3 py-2 text-xs text-muted-foreground disabled:opacity-50"
                        >
                          Not Able Right Now
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2 text-xs font-medium text-muted-foreground">
                        {n.contributionStatus ? `Contribution ${n.contributionStatus}` : "Reminder unavailable"}
                      </div>
                    )
                  )}
                  {n.kind === "price_shield" && n.data?.eventId && n.data?.vaultId && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => void openReview(n.data!.eventId!, n.data!.vaultId!)}
                        disabled={recordReview.isPending}
                        className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground"
                      >
                        Review Swap
                      </button>
                      <button
                        onClick={() => keepBtc.mutate({ eventId: n.data!.eventId!, vaultId: n.data!.vaultId! })}
                        disabled={keepBtc.isPending}
                        className="rounded-lg glass px-3 py-2 text-xs font-semibold disabled:opacity-50"
                      >
                        Keep BTC
                      </button>
                    </div>
                  )}
                  {n.kind === "price_shield" && recordReview.isError
                    && recordReview.variables?.eventId === n.data?.eventId && (
                    <ErrorNotice message={recordReview.error.message} compact className="mt-2" />
                  )}
                  {n.kind === "price_shield" && keepBtc.isSuccess
                    && keepBtc.variables?.eventId === n.data?.eventId
                    && keepBtc.variables?.vaultId === n.data?.vaultId && (
                    <p className="text-xs text-muted-foreground mt-2">BTC kept. Funds unchanged; future alerts remain enabled.</p>
                  )}
                  {n.kind === "price_shield" && keepBtc.isError && (
                    <ErrorNotice message={keepBtc.error.message} compact className="mt-2" />
                  )}
                  <div className="text-[10px] text-muted-foreground/70 mt-1">{n.when}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}
