// §5.2: the interface palette, generated from the accent in OKLCH.
//
// The grey ramp keeps the lightness steps of tokens.css (so a grey accent
// looks exactly like the defaults) and takes a faint tint of the accent's
// hue. The accent is moved in lightness only as far as it takes to read at
// WCAG AA (4.5:1) on the app background and the raised surfaces, with its
// own text on it at 4.5:1 too; `adjusted` says when that happened.
import { IS_MAC } from './platform';
import { contrastRatio } from './spaceTheme';

/** The colour each named accent starts from (tokens.css's light values); theme.ts fits it to the mode. */
export const ACCENT_PRESET_HEX: Readonly<Record<string, string>> = Object.freeze({
  cobalt: '#3b6fe0',
  slate: '#4d5b6f',
  sage: '#2f7556',
  amber: '#9a5b13',
  rose: '#9e4156',
});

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

// ---------------------------------------------------------------- :root

/** What the interface needs to paint one look. */
export interface Appearance {
  accent: string;
  dark: boolean;
  /** CSS background-image layers for the window ('none' for the plain ground). */
  background: string;
  /** Background picture blur in px (0 when there is no picture). */
  backgroundBlur: number;
  /** Representative colours of the background, for glows and tints. */
  backgroundColors: string[];
  /** §5.4 radius of the large surfaces in px; the smaller ones follow it. */
  radius: number;
  /** §5.5 interface and code fonts (all bundled, or the OS's own). */
  uiFont: UiFont;
  monoFont: MonoFont;
}

export type UiFont = 'system' | 'geist' | 'fira' | 'outfit';
export type MonoFont = 'geist' | 'system';
const SYSTEM_SANS = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
const UI_FONT_STACK: Record<UiFont, string> = {
  system: SYSTEM_SANS,
  geist: `'Geist', ${SYSTEM_SANS}`,
  fira: `'Fira Sans', ${SYSTEM_SANS}`,
  outfit: `'Outfit', ${SYSTEM_SANS}`,
};
const MONO_FONT_STACK: Record<MonoFont, string> = {
  geist: "'Geist Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace",
  system: "'Cascadia Mono', Consolas, ui-monospace, monospace",
};

const alpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
};

/** Every custom property one look sets on :root (see applyAppearance). */
export function appearanceVars(a: Appearance): { vars: Record<string, string>; adjusted: boolean } {
  const { vars: palette, adjusted } = buildPalette(a.accent, a.dark);
  const d = a.dark;
  const r = Math.max(0, Math.min(20, a.radius));
  const [c1, c2 = c1, c3 = c2] = a.backgroundColors.length ? a.backgroundColors : [palette['--accent']];
  const vars: Record<string, string> = {
    ...palette,
    // The older stylesheets' names, pointed at the same palette.
    '--bg': 'var(--bg-app)',
    '--bg-card': 'var(--bg-elevated)',
    '--bg-sidebar': 'var(--bg-elevated)',
    '--bg-sidebar-hover': `var(--gray-${d ? 4 : 3})`,
    '--bg-input': d ? 'rgb(255 255 255 / 0.07)' : 'rgb(29 29 31 / 0.055)',
    '--surface': 'var(--bg-elevated)',
    '--surface-solid': 'var(--bg-elevated)',
    '--surface-hover': `var(--gray-${d ? 4 : 3})`,
    '--text': 'var(--text-primary)',
    '--text-main': 'var(--text-primary)',
    '--text-muted': 'var(--text-secondary)',
    '--text-faint': 'var(--text-tertiary)',
    '--border': 'var(--border-subtle)',
    '--border-focus': 'var(--text-primary)',
    '--theme-fg': 'var(--text-primary)',
    '--theme-fg-muted': 'var(--text-secondary)',
    '--theme-fg-faint': 'var(--text-tertiary)',
    '--theme-fg-shadow': d ? '0 4px 28px rgba(0, 0, 0, 0.48)' : '0 1px 12px rgba(255, 255, 255, 0.28)',
    '--theme-surface': 'var(--bg-elevated)',
    '--theme-surface-solid': 'var(--bg-elevated)',
    '--theme-surface-hover': `var(--gray-${d ? 4 : 3})`,
    '--theme-bg-canvas': 'var(--bg-app)',
    '--theme-border': 'var(--border-subtle)',
    '--theme-border-strong': 'var(--border-default)',
    '--theme-border-subtle': 'var(--border-subtle)',
    '--theme-accent': 'var(--accent)',
    '--theme-accent-soft': alpha(palette['--accent'], d ? 0.2 : 0.14),
    '--theme-accent-glow': alpha(palette['--accent'], d ? 0.32 : 0.22),
    '--workspace-accent': 'var(--accent)',
    '--theme-c1': c1,
    '--theme-c2': c2,
    '--theme-c3': c3,
    '--theme-backdrop-c1': c1,
    '--radius-sm': `${Math.round(r * 0.4)}px`,
    '--radius-md': `${Math.round(r * 0.6)}px`,
    '--radius-lg': `${r}px`,
    '--radius-xl': `${Math.round(r * 1.4)}px`,
    '--font-sans-stack': UI_FONT_STACK[a.uiFont],
    '--font-mono-stack': MONO_FONT_STACK[a.monoFont],
    '--app-bg': a.background,
    '--app-bg-blur': `${a.backgroundBlur}px`,
    // Over a picture, text needs a ground; colours are already fitted to the mode.
    '--app-veil': a.background.includes('url(') ? 'color-mix(in srgb, var(--bg-app) 62%, transparent)' : 'transparent',
  };
  return { vars, adjusted };
}

/** A backdrop colour on the mode's own side: one picked in dark mode turns pale in light mode, and back, in the same hue. */
function backdropColor(hex: string, dark: boolean): string {
  const { l, c, h } = hexToOklch(hex);
  if (dark ? l <= 0.45 : l >= 0.88) return hex;
  return oklchToHex({ l: dark ? Math.max(0.16, Math.min(0.4, 1 - l)) : Math.max(0.9, 1 - l * 0.4), c: Math.min(c, 0.05), h });
}

/** The window's backdrop as CSS image layers, from a background setting; `dark` fits its colours to that mode. */
export function backgroundLayers(saved: {
  mode: string;
  solid: string;
  gradient: { type: 'linear' | 'radial'; angle: number; stops: { color: string; at: number }[] };
  image: { file: string; dim: number; blur: number };
}, dark?: boolean): { css: string; blur: number; colors: string[] } {
  const fit = (hex: string) => (dark === undefined ? hex : backdropColor(hex, dark));
  const bg = { ...saved, solid: fit(saved.solid), gradient: { ...saved.gradient, stops: saved.gradient.stops.map((s) => ({ ...s, color: fit(s.color) })) } };
  if (bg.mode === 'solid') return { css: `linear-gradient(${bg.solid}, ${bg.solid})`, blur: 0, colors: [bg.solid] };
  if (bg.mode === 'gradient') {
    const stops = bg.gradient.stops.map((s) => `${s.color} ${s.at}%`).join(', ');
    const css = bg.gradient.type === 'radial' ? `radial-gradient(circle at 50% 40%, ${stops})` : `linear-gradient(${bg.gradient.angle}deg, ${stops})`;
    return { css, blur: 0, colors: bg.gradient.stops.map((s) => s.color) };
  }
  if (bg.mode === 'image' && bg.image.file) {
    const dim = `rgb(0 0 0 / ${bg.image.dim})`;
    return { css: `linear-gradient(${dim}, ${dim}), url("${IS_MAC ? 'sericabg://localhost' : 'http://sericabg.localhost'}/${bg.image.file}")`, blur: bg.image.blur, colors: [] };
  }
  return { css: 'none', blur: 0, colors: [] };
}

let lastVars: Record<string, string> = {};

/**
 * Writes one look to :root: the palette, the older names, the backdrop and
 * `data-theme`, and caches them for index.html's first paint of the next
 * start. Returns whether the accent was adjusted for readability.
 */
export function applyAppearance(a: Appearance): boolean {
  const { vars, adjusted } = appearanceVars(a);
  const root = document.documentElement;
  for (const k of Object.keys(lastVars)) if (!(k in vars)) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) if (lastVars[k] !== v) root.style.setProperty(k, v);
  lastVars = vars;
  const mode = a.dark ? 'dark' : 'light';
  root.setAttribute('data-theme', mode);
  root.classList.toggle('dark-mode', a.dark);
  document.body?.classList.toggle('dark-mode', a.dark);
  root.style.backgroundColor = vars['--gray-' + (a.dark ? 1 : 2)];
  try {
    localStorage.setItem('serica_theme_mode', mode);
    localStorage.setItem('serica_theme_vars', JSON.stringify(vars));
  } catch {
    // Storage unavailable: the next start paints the defaults first.
  }
  return adjusted;
}

// ---------------------------------------------------------------- §5.1 schedule

/** Fixed switch times, "HH:MM" local time. */
export interface ThemeSchedule {
  light: string;
  dark: string;
}

export const DEFAULT_THEME_SCHEDULE: Readonly<ThemeSchedule> = Object.freeze({ light: '07:00', dark: '19:00' });

const minutes = (hhmm: string) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export const isScheduleTime = (v: unknown): v is string => typeof v === 'string' && minutes(v) !== null;

/** Dark between the dark time and the light time (across midnight when needed). */
export function scheduledDark(schedule: ThemeSchedule, now: Date): boolean {
  const light = minutes(schedule.light) ?? 420;
  const dark = minutes(schedule.dark) ?? 1140;
  const t = now.getHours() * 60 + now.getMinutes();
  if (light === dark) return false;
  return dark > light ? t >= dark || t < light : t >= dark && t < light;
}

/** Milliseconds until the next switch time (at least a second). */
export function msToNextSwitch(schedule: ThemeSchedule, now: Date): number {
  const t = now.getHours() * 60 + now.getMinutes();
  const next = [minutes(schedule.light) ?? 420, minutes(schedule.dark) ?? 1140]
    .map((m) => (m > t ? m - t : m - t + 1440))
    .reduce((a, b) => Math.min(a, b));
  return Math.max(1000, next * 60_000 - now.getSeconds() * 1000 - now.getMilliseconds());
}

// ---------------------------------------------------------------- §5.2 colour text

export type ColorFormat = 'hex' | 'rgb' | 'oklch';

/** #rgb, #rrggbb, rgb(r g b) / rgb(r, g, b), or oklch(L C H) (L as 0-1 or %): #rrggbb, or null. */
export function parseColor(text: string): string | null {
  const t = text.trim().toLowerCase();
  let m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(t);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    return `#${h}`;
  }
  m = /^rgb\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)$/.exec(t);
  if (m) {
    const v = m.slice(1, 4).map(Number);
    return v.every((n) => n <= 255) ? `#${v.map((n) => n.toString(16).padStart(2, '0')).join('')}` : null;
  }
  m = /^oklch\(\s*([\d.]+)(%?)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:deg)?\s*\)$/.exec(t);
  if (m) {
    const l = Number(m[1]) / (m[2] ? 100 : 1);
    const c = Number(m[3]);
    const h = Number(m[4]);
    if (![l, c, h].every(Number.isFinite) || l > 1 || c > 0.5) return null;
    return oklchToHex({ l, c, h: h % 360 });
  }
  return null;
}

export function formatColor(hex: string, format: ColorFormat): string {
  if (format === 'hex') return hex.toUpperCase();
  if (format === 'rgb') {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255})`;
  }
  const o = hexToOklch(hex);
  return `oklch(${(o.l * 100).toFixed(1)}% ${o.c.toFixed(3)} ${Math.round(o.h)})`;
}

/** §5.2: twelve curated accents (the five named ones first), none of them a purple-indigo default. */
export const ACCENT_SWATCHES: readonly string[] = Object.freeze([
  '#3b6fe0', '#4d5b6f', '#2f7556', '#9a5b13', '#9e4156', '#0f7c86',
  '#c2410c', '#5b7a1f', '#b3263c', '#a1700d', '#7e4a8c', '#2f3a4a',
]);

/** The twelve colours first-run setup offers. `fill` is the swatch when it isn't the colour itself. */
export const SETUP_COLORS: readonly { name: string; hex: string; fill?: string }[] = Object.freeze([
  { name: 'Graphite', hex: '#7d8595' },
  { name: 'Slate', hex: '#6e8ba6' },
  { name: 'Moss', hex: '#8db060' },
  { name: 'Jade', hex: '#4fb38a' },
  { name: 'Lagoon', hex: '#3fb3c2' },
  { name: 'Cobalt', hex: '#3a74d8' },
  { name: 'Iris', hex: '#6b4fc6' },
  { name: 'Orchid', hex: '#b06db8' },
  { name: 'Rose', hex: '#c94e6b' },
  { name: 'Clay', hex: '#c9734f' },
  { name: 'Saffron', hex: '#d4a53a' },
  { name: 'Spectrum', hex: '#8f7cff', fill: 'conic-gradient(from 200deg, #ff7a7a, #ffd36e, #6ee7a8, #6ec8ff, #b18cff, #ff7a7a)' },
]);

/** Whether a theme mode is dark right now. */
export function resolveDark(mode: 'auto' | 'light' | 'dark' | 'scheduled', schedule: ThemeSchedule, osDark: boolean, now: Date): boolean {
  if (mode === 'auto') return osDark;
  if (mode === 'scheduled') return scheduledDark(schedule, now);
  return mode === 'dark';
}
