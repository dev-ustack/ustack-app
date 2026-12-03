import { Lock, TrendingUp, Calendar, Flame, Zap, ArrowLeftRight, Trophy, Check, Clock, Target, Pencil, ShieldCheck } from "lucide-react";
import { Sheet } from "./Sheet";
import { ProgressRing } from "../ProgressRing";
import type { Vault } from "@/lib/ustack-data";
import { useBtcPrice, useStackContributionHistory, useUpdateVaultPriceShield } from "@/lib/hooks/useAppData";
import { useCurrency } from "@/lib/currency-context";
import { ACCENT_COLORS, VaultIcon } from "@/lib/vault-theme";
import { calculateHodlTapOut, formatHodlPenaltyPct } from "@/lib/hodl-penalty";
import { formatStackFrequency } from "@/lib/stack-schedule";
import { ErrorNotice } from "../ErrorNotice";

export function VaultDetailSheet({ open, vault, onClose, onDeposit, onWithdraw, onEditStack }: {
  open: boolean; vault: Vault | null; onClose: () => void; onDeposit: () => void; onWithdraw: () => void;
  onEditStack: () => void;
}) {
  const { data: btcPrice } = useBtcPrice();
  const { data: contributionHistory = [] } = useStackContributionHistory(
    vault?.type === "stack" ? vault.id : null,
  );
  const updatePriceShield = useUpdateVaultPriceShield();
  const priceZmw = btcPrice?.priceZmw;
  const { fmtValue } = useCurrency();

  if (!vault) return <Sheet open={open} onClose={onClose}><div /></Sheet>;

  const accent = ACCENT_COLORS[vault.accent] ?? ACCENT_COLORS.btc;
  const satsPct = vault.goalSats > 0 ? vault.currentSats / vault.goalSats : 0;
  const remainingSats = Math.max(0, vault.goalSats - vault.currentSats);

  const fmtPct = (p: number) => {
    if (p <= 0) return "0%";
    const r = Math.round(p * 100);
    return r === 0 ? "<1%" : `${r}%`;
  };

  // Hodl → ring tracks time through lock; Stack → ring tracks sats toward goal
  const ringPct = vault.type === "hodl"
    ? (vault.lockProgressPct ?? 0)
    : satsPct;

  // Human-readable lock-end date
  const lockEndDate = vault.lockedUntil
    ? new Date(vault.lockedUntil).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : null;
  const commitmentStartDate = vault.createdAt
    ? new Date(vault.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : null;
  const hodlPenaltyPct = vault.type === "hodl" && vault.currentSats > 0 && vault.createdAt
    ? calculateHodlTapOut(vault.currentSats, vault.createdAt, vault.lockedUntil ?? null).penaltyPct
    : 0;

  // Milestones: hodl → time checkpoints; stack → sats checkpoints
  const milestones = vault.type === "hodl"
    ? [
        { label: "25%", threshold: 0.25, pct: ringPct },
        { label: "50%", threshold: 0.50, pct: ringPct },
        { label: "75%", threshold: 0.75, pct: ringPct },
        { label: "Unlock", threshold: 1.00, pct: ringPct },
      ]
    : [
        { label: "25%", threshold: 0.25, pct: satsPct },
        { label: "50%", threshold: 0.50, pct: satsPct },
        { label: "75%", threshold: 0.75, pct: satsPct },
        { label: "Goal!", threshold: 1.00, pct: satsPct },
      ];

  return (
    <Sheet open={open} onClose={onClose} title={vault.name}>

      {/* Hero card */}
      <div className="relative rounded-3xl p-6 bg-card overflow-hidden shadow-soft border border-white/5">
        <div className="flex items-center gap-5">
          <ProgressRing value={ringPct} size={112} stroke={10} accent={vault.accent}>
            <div className="text-center px-1">
              {vault.type === "hodl" ? (
                <>
                  <div className="text-lg font-semibold tabular-nums leading-none">{vault.daysRemaining}</div>
                  <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">days left</div>
                  <div className="text-[9px] text-muted-foreground/60 mt-0.5">{fmtPct(ringPct)} done</div>
                </>
              ) : (
                <>
                  <div className="text-2xl font-semibold tabular-nums leading-none">{fmtPct(satsPct)}</div>
                  <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">of goal</div>
                </>
              )}
            </div>
          </ProgressRing>

          <div className="flex-1 min-w-0">
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
              {vault.type === "hodl" ? <Lock className="w-3 h-3" /> : <TrendingUp className="w-3 h-3" />}
              {vault.type === "hodl" ? "Hodl Vault" : "Stack Vault"}
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span style={{ color: accent }}><VaultIcon name={vault.emoji} className="w-4 h-4" /></span>
              <div className="text-xl font-semibold tabular-nums">{fmtValue(vault.currentSats, priceZmw)}</div>
            </div>
            <div className="text-xs text-muted-foreground">{vault.currentSats.toLocaleString()} sats</div>
            <div className="text-[10px] text-muted-foreground/60 mt-0.5">
              of {vault.goalSats.toLocaleString()} sats goal
            </div>
          </div>
        </div>

        {/* Sats progress bar (always visible, shows deposit progress toward goal) */}
        <div className="mt-5">
          <div className="flex justify-between text-[10px] text-muted-foreground mb-1.5">
            <span>{vault.type === "hodl" ? "Sats deposited" : "Progress to goal"}</span>
            <span>{fmtPct(satsPct)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ width: `${Math.min(satsPct, 1) * 100}%`, background: accent }}
            />
          </div>
        </div>

        {/* Lock end date for hodl vaults */}
        {vault.type === "hodl" && lockEndDate && (
          <div className="mt-3 flex items-center gap-2 text-[10px] text-muted-foreground">
            <Clock className="w-3 h-3 shrink-0" />
            <span>{vault.commitmentMonths ? `${vault.commitmentMonths}-month commitment · ` : ""}Unlocks {lockEndDate}</span>
          </div>
        )}
      </div>

      {/* Stats tiles */}
      <div className="mt-4 grid grid-cols-3 gap-3">
        {vault.type === "hodl" ? (
          <>
            <Tile icon={Clock}   label="Days left"   value={`${vault.daysRemaining}d`} />
            <Tile icon={Flame}   label="Streak"      value={`${vault.streakDays}d`} />
            <Tile icon={Trophy}  label="Time done"   value={fmtPct(ringPct)} />
          </>
        ) : (
          <>
            <Tile icon={Flame}   label="Streak"      value={`${vault.streakDays}d`} />
            <Tile icon={Target}  label="Goal"        value={fmtPct(satsPct)} />
            <Tile icon={Calendar} label="Days active" value={`${vault.daysSinceCreated ?? 0}d`} />
          </>
        )}
      </div>

      {vault.type === "stack" && (
        <div className="mt-5 rounded-2xl glass p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs uppercase tracking-widest text-muted-foreground">Stack contribution plan</div>
              {vault.goalDescription && <p className="text-sm mt-2">{vault.goalDescription}</p>}
            </div>
            <button onClick={onEditStack} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary shrink-0">
              <Pencil className="w-3.5 h-3.5" /> Edit plan
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-y-3 text-xs">
            <PlanValue label="Remaining" value={`${remainingSats.toLocaleString()} sats`} />
            <PlanValue label="Completed" value={fmtPct(satsPct)} />
            <PlanValue
              label="Contribution plan"
              value={vault.contributionFrequency
                ? formatStackFrequency(vault.contributionFrequency, vault.scheduledContributionDay ?? null)
                : "Not set"}
            />
            <PlanValue
              label="Planned amount"
              value={vault.scheduledContributionAmountSats
                ? `${vault.scheduledContributionAmountSats.toLocaleString()} sats`
                : "Not set"}
            />
            <PlanValue
              label="Next scheduled contribution"
              value={vault.nextContributionDate
                ? new Date(`${vault.nextContributionDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
                : "Not set"}
            />
            <PlanValue label="Reminders" value={vault.contributionRemindersEnabled ? "On" : "Off"} />
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">
            Reminders never move money. You can contribute manually at any time; funds count after a deposit is confirmed.
          </p>
        </div>
      )}

      <div className="mt-5 rounded-2xl glass p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            <span className="text-sm font-semibold">PriceShield alerts</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={vault.priceShieldEnabled ?? false}
            aria-label="Enable PriceShield alerts for this vault"
            disabled={updatePriceShield.isPending}
            onClick={() => updatePriceShield.mutate({
              vaultId: vault.id,
              enabled: !(vault.priceShieldEnabled ?? false),
            })}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${(vault.priceShieldEnabled ?? false) ? "bg-primary text-primary-foreground" : "bg-white/10 text-muted-foreground"} disabled:opacity-50`}
          >
            {updatePriceShield.isPending ? "Saving…" : (vault.priceShieldEnabled ?? false) ? "On" : "Off"}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Shared rolling 24-hour BTC/USD movement. Alerts only—ignoring an alert or keeping BTC never moves funds.
        </p>
        <div className="mt-3 text-xs space-y-1">
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Current BTC balance</span>
            <span>{vault.currentSats.toLocaleString()} sats</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Current BTC exposure</span>
            <span>{priceZmw ? `K${(vault.currentSats * priceZmw / 100_000_000).toFixed(2)}` : "Price unavailable"}</span>
          </div>
        </div>
        <div className="mt-3 rounded-xl bg-white/5 p-3 text-xs text-muted-foreground">
          Per-vault conversion is not available yet: vault balances are BTC-only and Blink settlement is held in shared treasury wallets. PriceShield will not perform a treasury-wide swap or show a fake quote.
        </div>
        {btcPrice?.stale && (
          <p className="mt-2 text-xs text-destructive">
            BTC price data is stale. This exposure uses the last known rate; no new PriceShield triggers are generated from stale data.
          </p>
        )}
        {updatePriceShield.isError && (
          <ErrorNotice message={updatePriceShield.error.message} compact className="mt-2" />
        )}
      </div>

      {vault.type === "stack" && (
        <div className="mt-5">
          <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
            Scheduled contribution history
          </div>
          {contributionHistory.length === 0 ? (
            <div className="rounded-xl glass p-4 text-xs text-muted-foreground">
              No scheduled occurrences yet.
            </div>
          ) : (
            <div className="rounded-2xl glass divide-y divide-white/5 px-4">
              {contributionHistory.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <div className="text-sm font-medium">
                      {new Date(`${item.scheduled_date}T12:00:00`).toLocaleDateString("en-GB", {
                        day: "numeric", month: "short", year: "numeric",
                      })}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {item.status === "completed" && item.actual_amount_sats
                        ? `${Number(item.actual_amount_sats).toLocaleString()} sats contributed`
                        : `${Number(item.planned_amount_sats).toLocaleString()} sats planned`}
                    </div>
                  </div>
                  <span className={`text-xs font-semibold capitalize ${
                    item.status === "completed" ? "text-emerald-400"
                      : item.status === "failed" ? "text-destructive"
                        : item.status === "skipped" ? "text-primary" : "text-muted-foreground"
                  }`}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Milestones */}
      <div className="mt-5">
        <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
          {vault.type === "hodl" ? "Lock milestones" : "Stacking milestones"}
        </div>
        <div className="flex gap-2">
          {milestones.map((m, i) => {
            const hit = m.pct >= m.threshold;
            return (
              <div
                key={i}
                className={`flex-1 rounded-xl p-3 text-center border transition ${hit ? "bg-card border-primary/30" : "bg-card/40 border-transparent"}`}
              >
                <div className="text-xs font-semibold">{m.label}</div>
                <div className="flex justify-center mt-0.5">
                  {hit
                    ? <Check className="w-3 h-3 text-primary" strokeWidth={3} />
                    : <span className="text-[10px] text-muted-foreground/40">–</span>
                  }
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Penalty notice */}
      {vault.locked && (
        <div className="mt-4 rounded-2xl bg-white/5 px-4 py-3 flex items-start gap-2">
          <Lock className="w-3.5 h-3.5 text-muted-foreground mt-0.5 shrink-0" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            {vault.type === "hodl"
              ? `This vault is committed until ${lockEndDate}${commitmentStartDate ? ` (started ${commitmentStartDate})` : ""}. You can tap out part or all of it now, with a ${formatHodlPenaltyPct(hodlPenaltyPct)} penalty on the amount tapped out.`
              : `This vault is still working toward its goal. Withdrawing early carries a ${vault.penaltyPct ?? 45}% penalty.`}
          </p>
        </div>
      )}

      <div className="mt-6 flex gap-3">
        <button onClick={onDeposit} className="flex-1 bg-primary text-primary-foreground font-semibold py-4 rounded-2xl flex items-center justify-center gap-2">
          <Zap className="w-4 h-4" /> Add Sats
        </button>
        {vault.type === "hodl" && vault.locked ? (
          <button onClick={onWithdraw} className="flex-1 bg-primary/15 text-primary border border-primary/25 font-semibold py-4 rounded-2xl flex items-center justify-center gap-2">
            <ArrowLeftRight className="w-4 h-4" /> Tap Out
          </button>
        ) : vault.type === "stack" && satsPct < 1 ? (
          <button onClick={onWithdraw} className="flex-1 bg-primary/15 text-primary border border-primary/25 font-semibold py-4 rounded-2xl flex items-center justify-center gap-2">
            <ArrowLeftRight className="w-4 h-4" /> Tap Out
          </button>
        ) : (
          <button onClick={onWithdraw} className="flex-1 glass font-semibold py-4 rounded-2xl flex items-center justify-center gap-2">
            <ArrowLeftRight className="w-4 h-4" /> Transfer
          </button>
        )}
      </div>
    </Sheet>
  );
}

function PlanValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-semibold mt-0.5">{value}</div>
    </div>
  );
}

function Tile({ icon: Icon, label, value }: { icon: typeof Calendar; label: string; value: string }) {
  return (
    <div className="rounded-2xl glass p-3 flex flex-col items-start gap-1">
      <Icon className="w-4 h-4 text-muted-foreground" />
      <div className="text-base font-semibold tabular-nums">{value}</div>
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
    </div>
  );
}
