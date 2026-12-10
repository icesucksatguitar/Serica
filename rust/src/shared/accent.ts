// A picked accent colour turned into the four accent tokens, for light and
// dark mode. The colour keeps its hue and saturation; its lightness moves
// just enough to stand out on the theme's backgrounds (dark mode lifts dark
// picks, light mode deepens pale ones), and the text on it is whichever of
// white or near-black reads better.
import { contrastRatio, hexToHsl, hexToRgb, hslToHex, normalizeHex } from './spaceTheme';

export interface AccentVars {
  accent: string;
  hover: string;
  text: string;
  focusRing: string;
}

/** The colour a custom accent falls back to (Cobalt's). */
export const DEFAULT_CUSTOM_ACCENT = '#3b6fe0';

export function isAccentHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim());
}

export function customAccentVars(hex: string, dark: boolean): AccentVars {
  const base = normalizeHex(hex, DEFAULT_CUSTOM_ACCENT);
  const { h, s, l } = hexToHsl(base);
  // Dark mode: at least 58% light; light mode: at most 46%.
  const lit = dark ? Math.max(l, 58) : Math.min(l, 46);
  const accent = hslToHex(h, s, lit);
  const hover = hslToHex(h, s, dark ? Math.min(92, lit + 8) : Math.max(8, lit - 8));
  const white = '#ffffff';
  const ink = dark ? '#0d1014' : '#111418';
  const text = contrastRatio(accent, white) >= contrastRatio(accent, ink) ? white : ink;
  const { r, g, b } = hexToRgb(accent);
  return { accent, hover, text, focusRing: `rgb(${r} ${g} ${b} / ${dark ? 0.45 : 0.4})` };
}

