// §5.2: the interface palette, generated from the accent in OKLCH.
//
// The grey ramp keeps the lightness steps of tokens.css (so a grey accent
// looks exactly like the defaults) and takes a faint tint of the accent's
// hue. The accent is moved in lightness only as far as it takes to read at
// WCAG AA (4.5:1) on the app background and the raised surfaces, with its
// own text on it at 4.5:1 too; `adjusted` says when that happened.
import { contrastRatio } from './spaceTheme';

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Oklch {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255));
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.hypot(A, B);
  return { l: L, c, h: c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

/** Linear sRGB of an OKLCH colour (may fall outside 0..1). */
function oklchToLinear({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLCH to #rrggbb; out-of-gamut colours lose chroma (hue and lightness kept). */
export function oklchToHex(color: Oklch): string {
  let lo = 0;
  let hi = color.c;
  let rgb = oklchToLinear(color);
  if (!inGamut(rgb)) {
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear({ ...color, c: mid }))) lo = mid;
      else hi = mid;
    }
    rgb = oklchToLinear({ ...color, c: lo });
  }
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, fromLinear(v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** tokens.css grey ramps (gray-1..12), the lightness each step keeps. */
const RAMP = {
  light: ['#fcfcfd', '#f8f9fa', '#f0f1f3', '#e8eaed', '#e1e3e7', '#d9dce1', '#cdd1d7', '#b8bdc5', '#8a9099', '#6b717a', '#5d636c', '#1c2024'],
  dark: ['#111214', '#18191b', '#212225', '#27292d', '#2e3035', '#363a3f', '#43474e', '#5a6069', '#696f78', '#8b9099', '#b0b4ba', '#edeef0'],
};
const RAMP_L = { light: RAMP.light.map((h) => hexToOklch(h).l), dark: RAMP.dark.map((h) => hexToOklch(h).l) };

/** How much of the accent's chroma tints the greys (capped: a hint, not a colour). */
const TINT = 0.12;
const MAX_TINT = 0.014;
const AA = 4.5;

export interface ThemePaletteVars {
  vars: Record<string, string>;
  /** The accent (or its text) was moved to reach 4.5:1. */
  adjusted: boolean;
}

/** The palette for one mode from a picked accent (#rrggbb). */
export function buildPalette(accentHex: string, dark: boolean): ThemePaletteVars {
  const pick = hexToOklch(accentHex);
  const tint = Math.min(pick.c * TINT, MAX_TINT);
  const gray = (RAMP_L[dark ? 'dark' : 'light']).map((l, i) =>
    oklchToHex({ l, c: i >= 10 ? tint * 0.5 : tint, h: pick.h }),
  );
  const elevated = dark ? gray[2] : '#ffffff';
  const grounds = [dark ? gray[0] : gray[1], dark ? gray[1] : gray[0], elevated];
  const worst = (hex: string) => Math.min(...grounds.map((g) => contrastRatio(hex, g)));

  // Text: the ramp's text steps, nudged away from the ground until AA holds.
  const readable = (hex: string) => {
    let c = hexToOklch(hex);
    for (let i = 0; i < 40 && worst(oklchToHex(c)) < AA; i++) c = { ...c, l: c.l + (dark ? 0.01 : -0.01) };
    return oklchToHex(c);
  };
  const textPrimary = readable(gray[11]);
  const textSecondary = readable(gray[10]);
  const textTertiary = readable(gray[9]);

  // Accent: lighter in dark mode, deeper in light mode, until it and its text read.
  const white = '#ffffff';
  const ink = dark ? '#0d1014' : '#111418';
  const onAccent = (hex: string) => (contrastRatio(hex, white) >= contrastRatio(hex, ink) ? white : ink);
  const ok = (hex: string) => worst(hex) >= AA && contrastRatio(hex, onAccent(hex)) >= AA;
  let a = { ...pick };
  let accent = oklchToHex(a);
  for (let i = 0; i < 100 && !ok(accent); i++) {
    a = { ...a, l: Math.min(0.98, Math.max(0.02, a.l + (dark ? 0.01 : -0.01))) };
    accent = oklchToHex(a);
  }
  const adjusted = Math.abs(a.l - pick.l) > 0.005;
  const step = (d: number) => oklchToHex({ ...a, l: Math.min(0.98, Math.max(0.02, a.l + (dark ? d : -d))) });
  const n = parseInt(accent.slice(1), 16);
  const rgb = `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;

  const vars: Record<string, string> = {
    ...Object.fromEntries(gray.map((g, i) => [`--gray-${i + 1}`, g])),
    '--bg-elevated': elevated,
    '--text-primary': textPrimary,
    '--text-secondary': textSecondary,
    '--text-tertiary': textTertiary,
    '--accent': accent,
    '--accent-hover': step(0.05),
    '--accent-pressed': step(0.1),
    '--accent-text': onAccent(accent),
    '--focus-ring': `rgb(${rgb} / ${dark ? 0.45 : 0.4})`,
  };
  return { vars, adjusted };
}
