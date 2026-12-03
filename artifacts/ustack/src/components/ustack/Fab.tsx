import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Plus, Vault, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const actions = [
  {
    label: "New Vault",
    Icon: Vault,
    bg: "var(--card-elev)",
    shadow: "rgb(11 41 69 / 45%)",
  },
  {
    label: "Add Sats",
    Icon: ArrowDownToLine,
    bg: "var(--primary)",
    shadow: "rgb(243 108 0 / 35%)",
  },
  {
    label: "Withdraw",
    Icon: ArrowUpFromLine,
    bg: "var(--card-elev)",
    shadow: "rgb(11 41 69 / 45%)",
  },
] as const;

export function Fab({ onCreateVault, onAddFunds, onWithdraw }: {
  onCreateVault: () => void;
  onAddFunds: () => void;
  onWithdraw: () => void;
}) {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const trigger = useRef<HTMLButtonElement>(null);
  const actionGroup = useRef<HTMLDivElement>(null);

  const handlers = [onCreateVault, onAddFunds, onWithdraw];

  useEffect(() => {
    if (!open) return;
    actionGroup.current?.querySelector("button")?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom),0.75rem)+0.375rem)] z-50 flex justify-center">
      <div className="pointer-events-auto relative">

        <AnimatePresence>
          {open && (
            <motion.button
              type="button"
              aria-label="Dismiss quick actions"
              key="scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => { setOpen(false); trigger.current?.focus(); }}
              className="fixed inset-0 -z-10 cursor-default"
              style={{ background: "oklch(0.08 0.01 260 / 0.60)", backdropFilter: "blur(8px)" }}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {open && (
            <motion.div
              id="ustack-quick-actions"
              ref={actionGroup}
              role="group"
              aria-label="Quick actions"
              initial={{ opacity: 0, y: reduceMotion ? 0 : 10, scale: reduceMotion ? 1 : 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: reduceMotion ? 0 : 6, scale: reduceMotion ? 1 : 0.98 }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="glass-strong absolute bottom-[calc(100%+1rem)] left-1/2 flex w-56 -translate-x-1/2 flex-col gap-2 rounded-3xl p-3 shadow-float"
            >
              {actions.map((a, i) => (
                <motion.button
                  key={a.label}
                  type="button"
                  onClick={() => { setOpen(false); handlers[i](); }}
                  className="ustack-action flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm font-semibold text-foreground"
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: a.bg }}>
                    <a.Icon aria-hidden className="h-5 w-5" strokeWidth={2} />
                  </span>
                  {a.label}
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          ref={trigger}
          type="button"
          onClick={() => setOpen((v) => !v)}
          whileTap={reduceMotion ? undefined : { scale: 0.96 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="ustack-action relative grid h-16 w-16 place-items-center rounded-full bg-primary text-primary-foreground"
          style={{ boxShadow: "0 4px 12px -6px rgb(243 108 0 / 45%)" }}
          aria-label={open ? "Close actions" : "Open actions"}
          aria-expanded={open}
          aria-controls={open ? "ustack-quick-actions" : undefined}
        >
          <motion.span animate={{ rotate: open ? 45 : 0 }} transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}>
            <Plus aria-hidden className="h-7 w-7" strokeWidth={2.5} />
          </motion.span>
        </motion.button>

      </div>
    </div>
  );
}
