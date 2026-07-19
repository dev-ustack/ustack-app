// UStack color palette — synced with the web app's oklch design tokens
// (converted to hex for React Native compatibility)

export const Colors = {
  // Backgrounds
  background:    '#0E1117',   // oklch(0.28 0.015 268) — near-black navy
  card:          '#161B27',   // oklch(0.33 0.016 268)
  cardElevated:  '#1D2235',   // oklch(0.38 0.017 268)
  muted:         '#1A1F30',   // oklch(0.35 0.014 268)

  // Text
  foreground:       '#F2F3F8',  // oklch(0.97 0.005 250) — near white
  mutedForeground:  '#9DA2B8',  // oklch(0.72 0.02 260)

  // Primary — Bitcoin orange
  primary:            '#E8921A',  // oklch(0.73 0.19 55)
  primaryForeground:  '#0E1117',

  // Accent — lime / teal green
  accent:  '#6FD37E',  // oklch(0.82 0.17 140)

  // Teal — used for badge icons
  teal:  '#4CC9D6',  // oklch(0.78 0.14 190)

  // Semantic
  destructive:  '#E5413A',  // oklch(0.65 0.22 15)
  success:      '#6FD37E',

  // Vault accent palette
  btc:    '#E8921A',
  gold:   '#F5C842',
  purple: '#9B5FE8',
  rose:   '#E85F9A',
  blue:   '#5B8CE8',

  // Borders / overlays
  border:  'rgba(255, 255, 255, 0.08)',
  overlay: 'rgba(0, 0, 0, 0.6)',

  // Shared radius
  radius: 16,
} as const;

export type ColorKey = keyof typeof Colors;

/** Return the hex color for a vault accent string */
export function vaultAccentColor(accent: string): string {
  const map: Record<string, string> = {
    btc: Colors.btc, gold: Colors.gold, purple: Colors.purple,
    rose: Colors.rose, blue: Colors.blue, teal: Colors.teal,
  };
  return map[accent] ?? Colors.primary;
}
