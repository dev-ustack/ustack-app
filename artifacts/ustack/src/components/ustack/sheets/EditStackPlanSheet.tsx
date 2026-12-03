import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Sheet } from "./Sheet";
import { ErrorNotice } from "../ErrorNotice";
import { useUpdateStackVault } from "@/lib/hooks/useAppData";
import type { Vault } from "@/lib/ustack-data";
import { formatStackFrequency, type StackContributionFrequency } from "@/lib/stack-schedule";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function EditStackPlanSheet({
  open,
  vault,
  onClose,
  onSaved,
}: {
  open: boolean;
  vault: Vault | null;
  onClose: () => void;
  onSaved: (vault: Vault) => void;
}) {
  const [name, setName] = useState("");
  const [goalSats, setGoalSats] = useState(1);
  const [goalDescription, setGoalDescription] = useState("");
  const [frequency, setFrequency] = useState<StackContributionFrequency>("weekly");
  const [scheduledAmount, setScheduledAmount] = useState(1);
  const [scheduledDay, setScheduledDay] = useState(1);
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [error, setError] = useState("");
  const updateVault = useUpdateStackVault();

  useEffect(() => {
    if (!open || !vault) return;
    setName(vault.name);
    setGoalSats(vault.goalSats);
    setGoalDescription(vault.goalDescription ?? "");
    setFrequency(vault.contributionFrequency ?? "weekly");
    setScheduledAmount(vault.scheduledContributionAmountSats ?? 10_000);
    setScheduledDay(vault.scheduledContributionDay ?? 1);
    setRemindersEnabled(vault.contributionRemindersEnabled ?? false);
    setError("");
  }, [open, vault]);

  async function save() {
    if (!vault) return;
    if (!name.trim()) { setError("Enter a Stack name."); return; }
    if (!Number.isInteger(goalSats) || goalSats < 1) { setError("Enter a valid goal amount."); return; }
    if (!Number.isInteger(scheduledAmount) || scheduledAmount < 1) { setError("Enter a positive whole-sat contribution."); return; }
    if (frequency === "weekly" && (scheduledDay < 0 || scheduledDay > 6)) {
      setError("Choose a weekday for the weekly plan.");
      return;
    }
    if (frequency === "monthly" && (scheduledDay < 1 || scheduledDay > 31)) {
      setError("Choose a day from 1 to 31 for the monthly plan.");
      return;
    }
    try {
      const updated = await updateVault.mutateAsync({
        vaultId: vault.id,
        name: name.trim(),
        goalSats,
        goalDescription: goalDescription.trim(),
        contributionFrequency: frequency,
        scheduledContributionAmountSats: scheduledAmount,
        scheduledContributionDay: frequency === "daily" ? null : scheduledDay,
        contributionRemindersEnabled: remindersEnabled,
      });
      onSaved(updated as Vault);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update Stack plan.");
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Edit Stack plan">
      <div className="flex flex-col gap-4">
        <Field label="Vault name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={50} />
        </Field>
        <Field label="Goal amount (sats)">
          <input className={inputClass} type="number" min={1} step={1} value={goalSats} onChange={(e) => setGoalSats(Number(e.target.value))} />
        </Field>
        <Field label="Goal purpose">
          <textarea className={`${inputClass} resize-none`} rows={2} maxLength={240} value={goalDescription} onChange={(e) => setGoalDescription(e.target.value)} placeholder="What are you saving for?" />
        </Field>
        <Field label="Contribution frequency">
          <div className="grid grid-cols-3 gap-2">
            {(["daily", "weekly", "monthly"] as const).map((value) => (
              <button
                key={value}
                onClick={() => setFrequency(value)}
                className={`rounded-xl py-3 border text-sm capitalize ${frequency === value ? "bg-primary text-primary-foreground border-primary" : "glass border-white/10 text-muted-foreground"}`}
              >
                {value}
              </button>
            ))}
          </div>
        </Field>
        {frequency !== "daily" && (
          <Field label={frequency === "weekly" ? "Scheduled weekday" : "Scheduled day of month"}>
            {frequency === "weekly" ? (
              <select className={inputClass} value={scheduledDay} onChange={(e) => setScheduledDay(Number(e.target.value))}>
                {WEEKDAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}
              </select>
            ) : (
              <input className={inputClass} type="number" min={1} max={31} value={scheduledDay} onChange={(e) => setScheduledDay(Math.min(31, Math.max(1, Number(e.target.value) || 1)))} />
            )}
          </Field>
        )}
        <Field label="Planned contribution (sats)">
          <input className={inputClass} type="number" min={1} step={1} value={scheduledAmount} onChange={(e) => setScheduledAmount(Number(e.target.value))} />
        </Field>
        <label className="flex items-center gap-3 rounded-xl glass p-4 text-sm">
          <input type="checkbox" checked={remindersEnabled} onChange={(e) => setRemindersEnabled(e.target.checked)} />
          Scheduled reminders {remindersEnabled ? "enabled" : "disabled"}
        </label>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {formatStackFrequency(frequency, frequency === "daily" ? null : scheduledDay)} reminders only notify you. UStack never automatically pulls funds.
        </p>
        {error && <ErrorNotice message={error} />}
        <button
          onClick={save}
          disabled={updateVault.isPending}
          className="sticky bottom-0 w-full bg-primary text-primary-foreground rounded-2xl py-4 font-semibold disabled:opacity-60"
        >
          {updateVault.isPending ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : "Save Stack plan"}
        </button>
      </div>
    </Sheet>
  );
}

const inputClass = "w-full bg-card border border-border rounded-xl px-4 py-3 text-sm focus:border-primary focus:outline-none";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-xs uppercase tracking-widest text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
