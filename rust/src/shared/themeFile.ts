// §5.9 themes as files: a .serica-theme.json (version 1) holds the look —
// light/dark, accent, background, glass, corners and fonts — and the five
// built-in presets are the same shape. Imported files are untrusted: every
// field is checked, and anything unknown is dropped.
import { DEFAULT_HOME_BACKGROUND, normalizeHomeBackground, type HomeBackground } from './settings';
import { parseColor, type MonoFont, type UiFont } from './theme';
import type { BrowserSettings } from '../types';

export interface ThemeFile {
  'serica-theme': 1;
  name: string;
  mode: 'light' | 'dark' | 'auto';
  accent: string;
  background: HomeBackground;
  glass: number;
  radius: number;
  uiFont: UiFont;
  monoFont: MonoFont;
}

/** A preset background: its solid colour and gradient both come from its own colours, so switching mode never shows the app default. */
const bg = (mode: 'theme' | 'solid' | 'gradient', angle: number, ...colors: string[]): HomeBackground =>
  normalizeHomeBackground({
    ...DEFAULT_HOME_BACKGROUND,
    mode,
    solid: colors[0],
    gradient: { type: 'linear', angle, stops: colors.map((color, i) => ({ color, at: Math.round((i / (colors.length - 1)) * 100) })) },
  });

/** Built-in presets. No purple or indigo. */
export const THEME_PRESETS: readonly ThemeFile[] = [
  { 'serica-theme': 1, name: 'Ember', mode: 'dark', accent: '#c2410c', background: bg('gradient', 150, '#1c120d', '#3a1d10', '#5c2a12'), glass: 58, radius: 10, uiFont: 'geist', monoFont: 'geist' },
  { 'serica-theme': 1, name: 'Paper', mode: 'light', accent: '#8a4b1f', background: bg('solid', 160, '#f3eee4', '#e6dccb'), glass: 20, radius: 6, uiFont: 'fira', monoFont: 'geist' },
  { 'serica-theme': 1, name: 'Midnight', mode: 'dark', accent: '#3b6fe0', background: bg('gradient', 170, '#0a0f1a', '#111c2e'), glass: 58, radius: 12, uiFont: 'geist', monoFont: 'geist' },
  { 'serica-theme': 1, name: 'Sage', mode: 'light', accent: '#2f7556', background: bg('gradient', 140, '#eef2ec', '#d8e3d4'), glass: 58, radius: 12, uiFont: 'outfit', monoFont: 'geist' },
  { 'serica-theme': 1, name: 'Mono', mode: 'dark', accent: '#8a8f98', background: bg('theme', 160, '#1f2024', '#2a2c31'), glass: 0, radius: 4, uiFont: 'system', monoFont: 'system' },
];

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback;

/** A theme file's text: a ThemeFile, or null when it is not a version-1 Serica theme. */
export function parseThemeFile(text: string): ThemeFile | null {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return null; // not JSON: the caller says the file is not a theme
  }
  if (o === null || typeof o !== 'object' || (o as Record<string, unknown>)['serica-theme'] !== 1) return null;
  const r = o as Record<string, unknown>;
  const accent = typeof r.accent === 'string' ? parseColor(r.accent) : null;
  if (!accent) return null;
  const background = normalizeHomeBackground(r.background);
  return {
    'serica-theme': 1,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : 'Imported theme',
    mode: r.mode === 'light' || r.mode === 'dark' ? r.mode : 'auto',
    accent,
    // A picture lives in this PC's app data, so a file never carries one.
    background: background.mode === 'image' || background.mode === 'special' ? { ...background, mode: 'theme' } : background,
    glass: clamp(r.glass, 0, 100, 58),
    radius: clamp(r.radius, 0, 20, 10),
    uiFont: r.uiFont === 'system' || r.uiFont === 'fira' || r.uiFont === 'outfit' ? r.uiFont : 'geist',
    monoFont: r.monoFont === 'system' ? 'system' : 'geist',
  };
}

/** The current look as a theme file. */
export function themeFromSettings(s: BrowserSettings, accent: string, name: string): ThemeFile {
  return parseThemeFile(
    JSON.stringify({
      'serica-theme': 1,
      name,
      mode: s.themeMode === 'light' || s.themeMode === 'dark' ? s.themeMode : 'auto',
      accent,
      background: s.homeBackground,
      glass: s.glassIntensity,
      radius: s.cornerRadius,
      uiFont: s.uiFont,
      monoFont: s.monoFont,
    }),
  )!;
}

/** The settings patch that applies a theme (to every space: space backgrounds are left as they are). */
export function themePatch(t: ThemeFile, recent: string[]): Partial<BrowserSettings> {
  return {
    themeMode: t.mode,
    accentPreset: 'custom',
    accentCustom: t.accent,
    accentRecent: [t.accent, ...recent.filter((c) => c !== t.accent)].slice(0, 8),
    homeBackground: t.background,
    glassIntensity: t.glass,
    cornerRadius: t.radius,
    uiFont: t.uiFont,
    monoFont: t.monoFont,
  };
}
