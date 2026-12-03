import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { ReactNode } from "react";

export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  return (
    <AnimatePresence>
      {open && (
        <div className="visual-viewport-overlay fixed inset-x-0 top-0 z-50 flex items-end justify-center md:items-center md:px-6 md:py-6">
          <motion.button
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            aria-label="Close dialog"
            type="button"
          />
          <motion.div
            initial={{ y: 56, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 56, opacity: 0 }}
            transition={{ type: "spring", stiffness: 280, damping: 30 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? "ustack-sheet-title" : undefined}
            className="visual-viewport-sheet relative w-full max-w-xl min-h-0 rounded-t-[1.5rem] md:rounded-3xl glass-strong shadow-float flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
          >
            <div className="flex shrink-0 justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
              <div className="w-12 h-1.5 rounded-full bg-white/15" />
            </div>
            <div className="flex shrink-0 items-center justify-between px-5 md:px-7 pt-2 pb-3">
                {title ? <h2 id="ustack-sheet-title" className="text-lg font-semibold">{title}</h2> : <span />}
                <button onClick={onClose} aria-label="Close dialog" className="w-10 h-10 rounded-full glass flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                  <X className="w-4 h-4" />
                </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain no-scrollbar px-5 md:px-7 pb-5">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
