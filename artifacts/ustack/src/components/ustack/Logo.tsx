interface LogoProps {
  size?: number;
  showText?: boolean;
  glow?: boolean;
}

export function Logo({ size = 56, showText = false }: LogoProps) {
  return (
    <div
      className="inline-flex shrink-0 items-center gap-2.5"
      style={{ minHeight: size }}
      role="img"
      aria-label="UStack"
    >
      <img
        src="/brand/ustack-mark.jpg"
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-xl object-cover"
      />
      {showText && (
        <img
          src="/brand/ustack-wordmark.png"
          alt=""
          width={Math.round(size * 2.75)}
          height={Math.round(size * 0.66)}
          className="object-contain brightness-0 invert"
        />
      )}
    </div>
  );
}
