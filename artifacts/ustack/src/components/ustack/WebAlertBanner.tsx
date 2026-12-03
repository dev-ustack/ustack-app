import { useState } from "react";
import { Bell, X } from "lucide-react";
import { useNotifications } from "@/lib/hooks/useAppData";
import { getNextWebAlert } from "@/lib/web-alerts";

export function WebAlertBanner({
  userId, visible, onOpen,
}: {
  userId: string;
  visible: boolean;
  onOpen: () => void;
}) {
  const storageKey = `ustack:web-alerts:${userId}`;
  const { data: notifications = [] } = useNotifications();
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
    } catch { return []; }
  });
  const alert = getNextWebAlert(notifications, dismissed);

  if (!visible || !alert) return null;

  const dismiss = () => {
    const next = [...dismissed, alert.id].slice(-200);
    setDismissed(next);
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session-only state still works. */ }
  };

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="New UStack alert"
      className="absolute top-20 inset-x-4 z-[60] rounded-2xl border border-primary/40 bg-card p-4 shadow-xl"
    >
      <div className="flex items-start gap-3">
        <Bell aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{alert.title}</h2>
          <p className="mt-1 line-clamp-4 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
            {alert.body}
          </p>
          <button
            type="button"
            onClick={() => { dismiss(); onOpen(); }}
            className="mt-3 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
          >
            View alert
          </button>
        </div>
        <button
          type="button"
          aria-label="Dismiss pop-up"
          onClick={dismiss}
          className="rounded-lg p-2 text-muted-foreground hover:text-foreground"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        No funds move automatically. All alerts remain available under the bell.
      </p>
    </section>
  );
}
