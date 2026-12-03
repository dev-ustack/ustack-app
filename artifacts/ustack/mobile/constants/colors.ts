// Official UStack palette shared with the web theme.

export const Colors = {
  // Backgrounds
  background:    '#102040',
  card:          '#0B2945',
  cardElevated:  '#173753',
  muted:         '#16324F',

  // Text
  foreground:       '#F5F7FB',
  mutedForeground:  '#B9C7D9',

  // Official UStack oranges
  primary:            '#F36C00',
  brightOrange:       '#F57400',
  primaryForeground:  '#102040',

  // Brand highlight and semantic status colors
  accent:  '#F57400',
  success: '#6FD37E',

  // Secondary brand highlight
  teal:  '#F57400',

  // Semantic
  destructive:  '#E5484D',

  // Vault accent palette
  btc:    '#F57400',
  gold:   '#F5C842',
  purple: '#9B5FE8',
  rose:   '#E85F9A',
  blue:   '#5B8CE8',

  // Borders / overlays
  border:  'rgba(255, 255, 255, 0.10)',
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
