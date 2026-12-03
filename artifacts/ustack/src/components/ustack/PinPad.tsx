import { motion } from "framer-motion";
import { Delete, Fingerprint, CornerDownLeft } from "lucide-react";
import { ErrorNotice } from "./ErrorNotice";

interface PinPadProps {
  pin: string;
  onChange: (pin: string) => void;
  onComplete?: (pin: string) => void;
  onBiometric?: () => void;
  length?: number;
  error?: string;
  disabled?: boolean;
}

export function PinPad({ pin, onChange, onComplete, onBiometric, length = 4, error, disabled }: PinPadProps) {
  const handleKey = (k: number | "del") => {
    if (disabled) return;
    if (k === "del") {
      onChange(pin.slice(0, -1));
      return;
    }
    const next = pin + k;
    if (next.length > length) return;
    onChange(next);
  };

  return (
    <div className="flex w-full flex-col items-center gap-3 sm:gap-3.5">
      {/* Dots */}
      <div className="flex gap-4" aria-label={`${pin.length} of ${length} PIN digits entered`}>
        {Array.from({ length }).map((_, i) => (
          <motion.div
            key={i}
            animate={{
              scale: pin.length === i + 1 ? [1, 1.4, 1] : 1,
              backgroundColor:
                i < pin.length
                  ? "var(--primary)"
                  : error
                  ? "oklch(0.55 0.2 25)"
                  : "oklch(0.28 0.01 260)",
            }}
            transition={{ duration: 0.16 }}
            className="w-4 h-4 rounded-full"
          />
        ))}
      </div>

      {/* Error */}
      <div className="w-full min-h-9 -mt-1 flex items-center justify-center">
        {error && <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="w-full"><ErrorNotice message={error} compact className="justify-center text-center" /></motion.div>}
      </div>

      {/* Keypad */}
      <div className="grid grid-cols-3 gap-2 w-full">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, "del" as const, 0, "enter" as const].map((k, i) => (
          <button
            key={i}
            onClick={() => {
              if (k === "enter") { if (pin.length === length) onComplete?.(pin); }
              else handleKey(k as number | "del");
            }}
            disabled={disabled || (k === "enter" && pin.length < length)}
            aria-label={k === "del" ? "Delete last PIN digit" : k === "enter" ? `Submit ${length}-digit PIN` : `Enter digit ${k}`}
          className="h-[clamp(3.75rem,8.5dvh,4.5rem)] touch-manipulation rounded-2xl glass text-lg font-semibold flex items-center justify-center transition active:scale-[0.97] active:bg-white/10 disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            {k === "del" ? <Delete className="w-5 h-5" /> : k === "enter" ? <CornerDownLeft className="w-5 h-5" /> : k}
          </button>
        ))}
      </div>

      {/* Fingerprint */}
      {onBiometric && (
        <button
          onClick={onBiometric}
          aria-label="Use fingerprint instead"
          className="flex items-center gap-2 text-sm text-muted-foreground py-1.5 px-4 rounded-xl glass active:scale-95 transition"
        >
          <Fingerprint className="w-4 h-4" style={{ color: "oklch(0.82 0.17 140)" }} />
          Use fingerprint instead
        </button>
      )}
    </div>
  );
}
