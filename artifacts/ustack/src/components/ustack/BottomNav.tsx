import { Home, Vault, History, User } from "lucide-react";

export type Tab = "home" | "vaults" | "activity" | "profile";

const left:  { id: Tab; Icon: typeof Home; label: string }[] = [
  { id: "home",   Icon: Home,   label: "Home" },
  { id: "vaults", Icon: Vault, label: "Vaults" },
];
const right: { id: Tab; Icon: typeof Home; label: string }[] = [
  { id: "activity", Icon: History, label: "Activity" },
  { id: "profile",  Icon: User,     label: "Profile" },
];

function NavBtn({ id, Icon, label, active, onClick }: { id: Tab; Icon: typeof Home; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      data-active={active}
      className="ustack-dock-item relative isolate flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-[10px] font-medium"
    >
      <span aria-hidden className="ustack-dock-highlight pointer-events-none absolute inset-1 -z-10 rounded-xl" />
      <Icon aria-hidden className="ustack-dock-icon h-5 w-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
      <span className="font-semibold leading-tight">{label}</span>
    </button>
  );
}

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav aria-label="Main navigation" className="absolute bottom-[max(env(safe-area-inset-bottom),0.75rem)] left-1/2 -translate-x-1/2 z-30 w-[min(42rem,calc(100%-1.25rem))]">
      <div
        className="glass-strong relative flex h-[76px] items-center rounded-full px-2 sm:px-3"
        style={{ boxShadow: "var(--shadow-float)" }}
      >
        {/* Left side */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {left.map(({ id, Icon, label }) => (
            <NavBtn key={id} id={id} Icon={Icon} label={label} active={tab === id} onClick={() => onChange(id)} />
          ))}
        </div>

        {/* Centre gap for FAB — wide enough so neither side touches the button */}
        <div className="w-20 shrink-0" aria-hidden />

        {/* Right side */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {right.map(({ id, Icon, label }) => (
            <NavBtn key={id} id={id} Icon={Icon} label={label} active={tab === id} onClick={() => onChange(id)} />
          ))}
        </div>
      </div>
    </nav>
  );
}
