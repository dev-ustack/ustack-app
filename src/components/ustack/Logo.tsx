import logoMarkUrl from "../../../mobile/assets/ustack-mark.jpg?url";

export function Logo({ size = 56, glow: _glow = false }: { size?: number; glow?: boolean }) {
  return (
    <img
      src={logoMarkUrl}
      alt="UStack logo"
      width={size}
      height={size}
      className="rounded-[28%] object-cover"
      style={{ width: size, height: size }}
    />
  );
}
