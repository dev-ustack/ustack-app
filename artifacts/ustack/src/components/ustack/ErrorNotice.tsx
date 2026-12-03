import { AlertCircle } from "lucide-react";
import { getFriendlyError } from "@/lib/friendly-errors";

export function ErrorNotice({
  message,
  className = "",
  compact = false,
}: {
  message: string;
  className?: string;
  compact?: boolean;
}) {
  if (!message) return null;
  const friendly = getFriendlyError(message);

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`flex min-w-0 items-start gap-2 overflow-hidden rounded-xl border border-destructive/25 bg-destructive/10 text-destructive ${compact ? "px-3 py-2 text-xs" : "px-4 py-3 text-sm"} ${className}`}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        <span className="block font-semibold">{friendly.title}</span>
        <span className="block leading-relaxed">{friendly.description}</span>
      </span>
    </div>
  );
}
