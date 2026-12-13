import { PREFERRED_AIS, type PageSummaryMode, type PreferredAi } from './pageSummary';
import { normalizePinnedTools, type ToolKey } from './tools';
// Pure browser-settings rules shared by the main process and the renderer.
// No Electron import: the renderer imports this module too (Vite resolves it), and tests run it directly.

import {
  type CustomSpaceThemePreset,
  type SpaceTheme,
  type SpaceThemesMap,
  computeThemePalette,
  getDefaultSpaceTheme,
  normalizeCustomThemePresets,
  normalizeSpaceThemesMap,
  validateAndClampSpaceTheme,
} from './spaceTheme';
import { DEFAULT_THEME_SCHEDULE, hexToOklch, isScheduleTime, type MonoFont, type ThemeSchedule, type UiFont } from './theme';

export type { CustomSpaceThemePreset, SpaceTheme, SpaceThemesMap };

export type SearchEngineId =
  | 'google'
  | 'perplexity'
  | 'kagi'
  | 'duckduckgo'
  | 'brave'
  | 'bing'
  | 'ecosia'
  | 'startpage'
  | 'qwant'
  | 'yahoo';

export const SEARCH_ENGINES: Readonly<Record<SearchEngineId, { readonly label: string; readonly prefix: string }>> =
  Object.freeze({
    google: Object.freeze({ label: 'Google', prefix: 'https://www.google.com/search?q=' }),
    perplexity: Object.freeze({ label: 'Perplexity', prefix: 'https://www.perplexity.ai/search?q=' }),
    kagi: Object.freeze({ label: 'Kagi', prefix: 'https://kagi.com/search?q=' }),
    duckduckgo: Object.freeze({ label: 'DuckDuckGo', prefix: 'https://duckduckgo.com/?q=' }),
    brave: Object.freeze({ label: 'Brave Search', prefix: 'https://search.brave.com/search?q=' }),
    bing: Object.freeze({ label: 'Bing', prefix: 'https://www.bing.com/search?q=' }),
    ecosia: Object.freeze({ label: 'Ecosia', prefix: 'https://www.ecosia.org/search?q=' }),
    startpage: Object.freeze({ label: 'Startpage', prefix: 'https://www.startpage.com/do/search?query=' }),
    qwant: Object.freeze({ label: 'Qwant', prefix: 'https://www.qwant.com/?q=' }),
    yahoo: Object.freeze({ label: 'Yahoo', prefix: 'https://search.yahoo.com/search?p=' }),
  });

export type ReducedEffectsMode = 'auto' | 'on' | 'off';

export interface PerformanceStatus {
  hardwareAcceleration: boolean;
  gpuDisabledFlag: boolean;
  softwareRasterized: boolean;
  reducedEffectsMode: ReducedEffectsMode;
  reducedEffectsActive: boolean;
  gpuFeatureStatus: Record<string, string>;
  /** 4 or fewer cores, 8 GB or less, or software rendering: low. */
  perfTier: PerfTier;
}

export type PerfTier = 'high' | 'low';

export function normalizeReducedEffectsMode(value: unknown): ReducedEffectsMode {
  return value === 'on' || value === 'off' || value === 'auto' ? value : 'auto';
}

/** Reduce effects: On and Off are the user's; Auto follows the machine's
 *  performance tier (detected once at startup by the backend). */
export function resolveReducedEffectsActive(mode: unknown, perfTier: PerfTier | null | undefined): boolean {
  const normalized = normalizeReducedEffectsMode(mode);
  if (normalized === 'on') return true;
  if (normalized === 'off') return false;
  return perfTier === 'low';
}

export type TabLayout = 'sidebar' | 'top';

/** Look of the top bar's controls: rounded bordered pills, or flat borderless buttons. */
export type TopBarStyle = 'pill' | 'flat';

export interface SearchQolSettings {
  recentlyClosed: boolean;
  clipboardUrl: boolean;
  inlineAnswers: boolean;
  tabSearch: boolean;
  commands: boolean;
  siteShortcuts: boolean;
  typoFix: boolean;
  scratchNotes: boolean;
}

export interface CustomSearchShortcut {
  keyword: string;
  name: string;
  urlTemplate: string;
}

export const DEFAULT_SEARCH_QOL: Readonly<SearchQolSettings> = Object.freeze({
  recentlyClosed: true,
  clipboardUrl: true,
  inlineAnswers: true,
  tabSearch: true,
  commands: true,
  siteShortcuts: true,
  typoFix: true,
  scratchNotes: true,
});

export function normalizeSearchQol(raw: unknown): SearchQolSettings {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const b = (k: keyof SearchQolSettings) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : DEFAULT_SEARCH_QOL[k]);
  return {
    recentlyClosed: b('recentlyClosed'),
    clipboardUrl: b('clipboardUrl'),
    inlineAnswers: b('inlineAnswers'),
    tabSearch: b('tabSearch'),
    commands: b('commands'),
    siteShortcuts: b('siteShortcuts'),
    typoFix: b('typoFix'),
    scratchNotes: b('scratchNotes'),
  };
}

export function normalizeCustomSearchShortcuts(raw: unknown): CustomSearchShortcut[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomSearchShortcut[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const keyword = typeof o.keyword === 'string' ? o.keyword.trim().toLowerCase() : '';
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const urlTemplate = typeof o.urlTemplate === 'string' ? o.urlTemplate.trim() : '';
    if (!keyword || !name || !/^https?:\/\/.+%s/i.test(urlTemplate) || seen.has(keyword)) continue;
    seen.add(keyword);
    out.push({ keyword: keyword.slice(0, 32), name: name.slice(0, 40), urlTemplate });
    if (out.length >= 24) break;
  }
  return out;
}

/** Ctrl+T: the floating address bar, or a real tab at once showing the new tab page. */
export type NewTabStyle = 'floating' | 'page';

/** Text size in CSS px (12–24, default 16). Saved as `textScale` = px / 16: it scales the interface and is the default zoom for new pages. */
export const TEXT_SIZE_PX = Object.freeze({ min: 12, max: 24, default: 16 });

export function textScaleToPx(scale: unknown): number {
  const v = typeof scale === 'number' && Number.isFinite(scale) ? scale : 1;
  return Math.min(TEXT_SIZE_PX.max, Math.max(TEXT_SIZE_PX.min, Math.round(v * 16)));
}

function normalizeTextScale(value: unknown): number {
  return textScaleToPx(value) / 16;
}

export interface BrowserSettings {
  adblockEnabled: boolean;
  zenSleepEnabled: boolean;
  /** Minutes a background tab stays unused before it is put to sleep. */
  tabSleepMinutes: TabSleepMinutes;
  /** Pop a playing video into picture-in-picture when switching away from its tab. */
  autoPictureInPicture: boolean;
  /** Show PDFs with black pages and white text. */
  pdfDarkMode: boolean;
  /** Vertical sidebar with hover previews, or a horizontal strip of tabs under the top bar. */
  tabLayout: TabLayout;
  topBarStyle: TopBarStyle;
  newTabStyle: NewTabStyle;
  /** 0.5.9 and before: hide the top bar on websites. Read once into topBarMode. */
  topBarAutoHide: boolean;
  /** The top bar: full (40px), slim (32px) or hidden. Ctrl+Shift+B cycles. */
  topBarMode: 'full' | 'slim' | 'hidden';
  /** The full sidebar was left open (docked). */
  sidebarOpen: boolean;
  /** Block cookies from sites other than the one in the address bar. */
  blockThirdPartyCookies: boolean;
  /** Delete cookies when Serica closes, except for `cookieKeepSites`. */
  clearCookiesOnExit: boolean;
  /** Sites (with their subdomains) whose cookies are always kept. */
  cookieKeepSites: string[];
  /** Tools shown in the top bar's menu besides light/dark and Settings. */
  pinnedTools: ToolKey[];
  searchEngine: SearchEngineId;
  reducedEffectsMode?: ReducedEffectsMode;
  spaceThemes?: SpaceThemesMap;
  customThemePresets?: CustomSpaceThemePreset[];
  shieldWhitelist?: string[];
  archiveIntervalHours: ArchiveIntervalHours;
  sidebarExpanded: boolean;
  sidebarAutoHide: boolean;
  sidebarWidth?: number;
  textScale: number;
  /** Widgets and clock on the new-tab page. */
  homeWidgets: HomeWidgets;
  /** Whether the homepage greeting headline is shown above search. */
  homeGreeting: boolean;
  /** What fills the new-tab page. */
  homeBackground: HomeBackground;
  /** Version of the setup screen last completed (0: never). */
  setupVersion: number;
  /** The first-run tour was played or dismissed. */
  tourDone: boolean;
  /** §5.4 corner radius of the large surfaces in px (0-20); the smaller radii follow it. */
  cornerRadius: number;
  /** §5.5 interface font. */
  uiFont: UiFont;
  /** §5.5 font for code and addresses. */
  monoFont: MonoFont;
  /** Reduces UI motion to short opacity fades. */
  reduceMotion?: boolean;
  /** §5.7 Full, Reduced (quick fades) or Off (nothing moves). reduceMotion is true unless Full. */
  motionMode: MotionMode;
  /** §5.8 the new tab shows the time. */
  homeClock: boolean;
  /** §5.8 the new tab shows the Shields line. */
  homeShieldsLine: boolean;
  /** The new tab shows the Solaris planet backdrop (when WebGL works). */
  homeSolar: boolean;
  /** Domains that Memory Saver will never put to sleep. */
  neverSleepSites?: string[];
  /** Enable hardware GPU acceleration (requires relaunch on change). */
  hardwareAcceleration?: boolean;
  /** Enable smooth scrolling in webviews (requires relaunch on change). */
  smoothScrolling?: boolean;
  /** Page preloading mode ('off' | 'hover' | 'aggressive'). */
  preloadMode?: PreloadMode;
  /** Developer HUD showing FPS and long task counter. */
  /** What tabs open on startup. */
  startupBehavior?: StartupBehavior;
  /** Custom downloads folder path (null uses system Downloads). */
  downloadsPath?: string | null;
  /** Ask where to save each download. */
  askWhereToSave?: boolean;
  /** Global accent preset. */
  accentPreset?: AccentPreset;
  /** The picked colour when `accentPreset` is 'custom' (#rrggbb). */
  accentCustom?: string;
  /** Which side the docked sidebar attaches to. */
  sidebarPosition?: SidebarPosition;
  /** Chrome row/spacing density. */
  interfaceDensity?: InterfaceDensity;
  /** Show thumbnail preview cards when hovering tabs. */
  tabHoverPreviews?: boolean;
  /** The holiday look (snow, the hat, sounds) from 1 December to 6 January. */
  /** Show URL & search suggestions when typing. */
  searchSuggestions?: boolean;
  /** Which tab receives focus when closing the active tab. */
  closeTabFocus?: CloseTabFocus;
  /** User-rebound keyboard shortcuts keyed by ShortcutDef.id. */
  customShortcuts?: Record<string, string>;
  /** Item 17 search-bar QOL features on the homescreen (each toggleable in Settings > Search). */
  searchBarQol?: SearchQolSettings;
  /** User-defined site search shortcuts for Tab-to-search (e.g. yt -> YouTube). */
  customSearchShortcuts?: CustomSearchShortcut[];
  /** Separate sizes for the sidebar, dock and new-tab parts. */
  uiScale: UiScale;
  /** Extension ids pinned to the top bar, in their order there. */
  pinnedExtensions: string[];
  /** Settings › AI: the assistant the AI panel opens and page summaries go to. */
  preferredAi: PreferredAi;
  /** The assistant's address when preferredAi is 'custom' (http(s) only). */
  preferredAiUrl: string;
  /** Send page summary: never, on Ctrl+Shift+S / the panel's button, or on each page load. */
  pageSummaryMode: PageSummaryMode;
  /** Light / dark for the whole browser (§5.1). */
  themeMode: ThemeMode;
  /** Switch times for themeMode 'scheduled' (fixed times: sunrise/sunset would need a location). */
  themeSchedule: ThemeSchedule;
  /** Accent colours used lately, newest first (#rrggbb, up to 8). */
  accentRecent: string[];
  /** Backgrounds that replace `homeBackground` in one space, by space id (§5.3). */
  spaceBackgrounds: Record<string, HomeBackground>;
  /** Accent, mode, corners and fonts a space has of its own, by space id. */
  spaceLooks: Record<string, SpaceLook>;
  [unknownKey: string]: unknown; // kept as saved, e.g. the legacy `theme` key
}

/** Widget kinds: built-in ones, and app widgets (`app:<id>`, see home/apps.ts). */
export type WidgetKind =
  | 'github'
  | 'weather'
  | 'notes'
  | 'calendar'
  | 'topsites'
  | 'worldclock'
  | 'countdown'
  | 'downloads'
  | `app:${string}`;
/** Grid sizes in cells (columns x rows): s 2x2, m 4x2, l 4x4, w 8x2. */
export type WidgetSize = 's' | 'm' | 'l' | 'w';

export const WIDGET_SPAN: Readonly<Record<WidgetSize, readonly [number, number]>> = Object.freeze({
  s: [2, 2] as const,
  m: [4, 2] as const,
  l: [4, 4] as const,
  w: [8, 2] as const,
});

/** Columns of the new-tab grid (rows follow the window's height). */
export const WIDGET_COLS = 12;

export interface WidgetItem {
  id: string;
  kind: WidgetKind;
  size: WidgetSize;
  /** Top-left cell (column, row). */
  x: number;
  y: number;
  /** The widget's own settings: what it shows and how. */
  config: Record<string, unknown>;
}

/** The new-tab page: placed widgets, the clock, and widget data. */
export interface HomeWidgets {
  /** Widgets show on the new tab at all (Settings › Appearance › New tab). */
  enabled: boolean;
  items: WidgetItem[];
  /** Text of each notes widget, by widget id. */
  notes: Record<string, string>;
  /** The widget guide was shown (it can be replayed from the edit bar). */
  guideSeen: boolean;
  /** `side`: the bottom corner the clock sits in; `greeting`: "Good evening, <name>" above it. */
  clock: { hour12: boolean; seconds: boolean; side: 'left' | 'right'; greeting: boolean };
}

export const DEFAULT_HOME_WIDGETS: Readonly<HomeWidgets> = Object.freeze({
  enabled: false,
  items: [],
  notes: {},
  guideSeen: false,
  clock: { hour12: false, seconds: true, side: 'right' as const, greeting: false },
});

const WIDGET_SIZES: readonly WidgetSize[] = ['s', 'm', 'l', 'w'];
const KNOWN_KINDS = ['github', 'weather', 'notes', 'calendar', 'topsites', 'worldclock', 'countdown', 'downloads'];

export interface CellRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether cell rectangles overlap. */
export function rectsOverlap(a: CellRect, b: CellRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** First free top-left cell (row by row) for a `w` x `h` widget, or null. */
export function firstFreeCell(placed: CellRect[], w: number, h: number, cols: number, rows: number): { x: number; y: number } | null {
  for (let y = 0; y + h <= rows; y++) {
    for (let x = 0; x + w <= cols; x++) {
      const r = { x, y, w, h };
      if (!placed.some((p) => rectsOverlap(p, r))) return { x, y };
    }
  }
  return null;
}

function normalizeHomeWidgets(raw: unknown): HomeWidgets {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const g = o.github && typeof o.github === 'object' ? o.github : {};
  const w = o.weather && typeof o.weather === 'object' ? o.weather : {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const notes: Record<string, string> = {};
  const loose: { id: string; kind: WidgetKind; size: WidgetSize; x: number | null; y: number | null; config: Record<string, unknown> }[] = [];
  const legacyConfig = (kind: string): Record<string, unknown> => {
    // 0.4.x kept one GitHub user and one place for every widget of the kind.
    if (kind === 'github' && typeof g.user === 'string' && g.user) return { user: g.user.slice(0, 39) };
    if (kind === 'weather' && num(w.lat) !== null && num(w.lon) !== null) {
      return { place: typeof w.place === 'string' ? w.place.slice(0, 80) : '', lat: num(w.lat), lon: num(w.lon), fahrenheit: w.fahrenheit === true };
    }
    return {};
  };
  if (Array.isArray(o.items)) {
    const seen = new Set<string>();
    for (const it of o.items) {
      if (!it || typeof it.id !== 'string' || typeof it.kind !== 'string' || seen.has(it.id)) continue;
      if (!KNOWN_KINDS.includes(it.kind) && !it.kind.startsWith('app:')) continue;
      seen.add(it.id);
      const config = it.config && typeof it.config === 'object' && !Array.isArray(it.config) ? { ...it.config } : legacyConfig(it.kind);
      loose.push({
        id: it.id,
        kind: it.kind as WidgetKind,
        size: WIDGET_SIZES.includes(it.size) ? it.size : 'm',
        x: Number.isInteger(it.x) ? it.x : null,
        y: Number.isInteger(it.y) ? it.y : null,
        config,
      });
    }
    if (o.notes && typeof o.notes === 'object' && !('text' in o.notes)) {
      for (const [k, v] of Object.entries(o.notes)) if (typeof v === 'string') notes[k] = v.slice(0, 4000);
    }
  } else {
    // 0.4.6 kept one flag per widget; turn the enabled ones into placed widgets.
    if (w.enabled === true) loose.push({ id: 'weather-1', kind: 'weather', size: 'm', x: null, y: null, config: legacyConfig('weather') });
    if (o.notes?.enabled === true) {
      loose.push({ id: 'notes-1', kind: 'notes', size: 'm', x: null, y: null, config: {} });
      if (typeof o.notes.text === 'string') notes['notes-1'] = o.notes.text.slice(0, 4000);
    }
    if (g.enabled === true) loose.push({ id: 'github-1', kind: 'github', size: 'w', x: null, y: null, config: legacyConfig('github') });
  }
  // Widgets from before positions existed (0.4.7: an ordered list) are laid
  // out in their order, row by row; positioned ones keep their cells unless
  // they overlap an earlier one or run off the grid.
  const placed: CellRect[] = [];
  const items: WidgetItem[] = [];
  for (const it of loose.slice(0, 24)) {
    const [cw, ch] = WIDGET_SPAN[it.size];
    let pos: { x: number; y: number } | null = null;
    if (it.x !== null && it.y !== null && it.x >= 0 && it.y >= 0 && it.x + cw <= WIDGET_COLS && it.y < 64) {
      const r = { x: it.x, y: it.y, w: cw, h: ch };
      if (!placed.some((p) => rectsOverlap(p, r))) pos = { x: it.x, y: it.y };
    }
    pos ??= firstFreeCell(placed, cw, ch, WIDGET_COLS, 64);
    if (!pos) continue;
    placed.push({ ...pos, w: cw, h: ch });
    items.push({ id: it.id, kind: it.kind, size: it.size, x: pos.x, y: pos.y, config: it.config });
  }
  const c = o.clock && typeof o.clock === 'object' ? o.clock : {};
  return {
    // Off for new installs; people who already placed widgets keep seeing them.
    enabled: typeof o.enabled === 'boolean' ? o.enabled : items.length > 0,
    items,
    notes,
    guideSeen: o.guideSeen === true,
    clock: { hour12: c.hour12 === true, seconds: c.seconds !== false, side: c.side === 'left' ? 'left' : 'right', greeting: c.greeting === true },
  };
}

/**
 * The new tab shows widgets in one row of HOME_SLOTS slots: a standard
 * widget takes one, a wide one two, so turning widgets wide leaves fewer of
 * them and the page keeps its space.
 */
export const HOME_SLOTS = 4;

/** Slots a widget of this size takes: small is standard, every other size is wide. */
export function widgetSlots(size: WidgetSize): number {
  return size === 's' ? 1 : 2;
}

/** The widgets that fit the row, in their saved order (row, then column), and the ones that don't. */
export function homeRow(items: readonly WidgetItem[]): { shown: WidgetItem[]; hidden: WidgetItem[] } {
  const ordered = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const shown: WidgetItem[] = [];
  const hidden: WidgetItem[] = [];
  let used = 0;
  for (const it of ordered) {
    const n = widgetSlots(it.size);
    if (used + n <= HOME_SLOTS) {
      shown.push(it);
      used += n;
    } else hidden.push(it);
  }
  return { shown, hidden };
}

/** Slots left in the row. */
export function freeSlots(items: readonly WidgetItem[]): number {
  return HOME_SLOTS - homeRow(items).shown.reduce((n, it) => n + widgetSlots(it.size), 0);
}

/** Rewrites saved positions to follow `ids` (the row order set in Settings). */
export function withOrder(items: readonly WidgetItem[], ids: readonly string[]): WidgetItem[] {
  const pos = new Map(ids.map((id, i) => [id, i]));
  return items.map((it) => ({ ...it, x: (pos.get(it.id) ?? ids.length) * 2, y: 0 }));
}

/** What fills the new-tab page behind the widgets. */
export type HomeBackgroundMode = 'theme' | 'solid' | 'gradient' | 'image' | 'special';

export interface GradientStop {
  color: string;
  /** 0..100 */
  at: number;
}

export interface HomeBackground {
  mode: HomeBackgroundMode;
  solid: string;
  gradient: { type: 'linear' | 'radial'; angle: number; stops: GradientStop[] };
  /** blur: px (0-40), dim: 0-0.6 of black over it. */
  image: { file: string; fit: 'cover' | 'contain' | 'center'; dim: number; blur: number };
  /** Serica Special: seconds each artwork stays before cross-fading to the next. */
  special: { seconds: number };
}

export const DEFAULT_HOME_BACKGROUND: Readonly<HomeBackground> = Object.freeze({
  mode: 'theme' as HomeBackgroundMode,
  solid: '#1F2024',
  gradient: {
    type: 'linear' as const,
    angle: 160,
    stops: [
      { color: '#283C63', at: 0 },
      { color: '#B06A6A', at: 55 },
      { color: '#F0B27A', at: 100 },
    ],
  },
  image: { file: '', fit: 'cover' as const, dim: 0.15, blur: 0 },
  special: { seconds: 45 },
});

const HEX = /^#[0-9a-f]{6}$/i;

export function normalizeHomeBackground(raw: unknown): HomeBackground {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const d = DEFAULT_HOME_BACKGROUND;
  const mode: HomeBackgroundMode = ['theme', 'solid', 'gradient', 'image', 'special'].includes(o.mode) ? o.mode : d.mode;
  const g = o.gradient && typeof o.gradient === 'object' ? o.gradient : {};
  const stops: GradientStop[] = Array.isArray(g.stops)
    ? g.stops
        .filter((s: any) => s && typeof s.color === 'string' && HEX.test(s.color))
        .map((s: any) => ({ color: s.color.toUpperCase(), at: Math.max(0, Math.min(100, Number(s.at) || 0)) }))
        .slice(0, 5)
    : [];
  const img = o.image && typeof o.image === 'object' ? o.image : {};
  const file = typeof img.file === 'string' && /^[A-Za-z0-9._-]{1,99}$/.test(img.file) ? img.file : '';
  const sp = o.special && typeof o.special === 'object' ? o.special : {};
  const seconds = Number(sp.seconds);
  return {
    mode: mode === 'image' && !file ? 'theme' : mode,
    solid: typeof o.solid === 'string' && HEX.test(o.solid) ? o.solid.toUpperCase() : d.solid,
    gradient: {
      type: g.type === 'radial' ? 'radial' : 'linear',
      angle: Number.isFinite(Number(g.angle)) && g.angle !== undefined ? ((Math.round(Number(g.angle)) % 360) + 360) % 360 : d.gradient.angle,
      stops: stops.length >= 2 ? stops.sort((a, b) => a.at - b.at) : d.gradient.stops.map((s) => ({ ...s })),
    },
    image: {
      file,
      fit: img.fit === 'contain' || img.fit === 'center' ? img.fit : 'cover',
      dim: Math.max(0, Math.min(0.6, Number.isFinite(Number(img.dim)) && img.dim !== undefined ? Number(img.dim) : d.image.dim)),
      blur: Math.max(0, Math.min(40, Math.round(Number(img.blur)) || 0)),
    },
    special: { seconds: Number.isFinite(seconds) && sp.seconds !== undefined ? Math.max(15, Math.min(600, Math.round(seconds))) : d.special.seconds },
  };
}

/** CSS `background` for solid and gradient modes. */
export function homeBackgroundCss(bg: HomeBackground): string | null {
  if (bg.mode === 'solid') return bg.solid;
  if (bg.mode === 'gradient') {
    const stops = bg.gradient.stops.map((s) => `${s.color} ${s.at}%`).join(', ');
    return bg.gradient.type === 'radial' ? `radial-gradient(circle at 50% 40%, ${stops})` : `linear-gradient(${bg.gradient.angle}deg, ${stops})`;
  }
  return null;
}

export type ThemeMode = 'auto' | 'light' | 'dark' | 'scheduled';
const isThemeMode = (v: unknown): v is ThemeMode => v === 'auto' || v === 'light' || v === 'dark' || v === 'scheduled';

/** A whole number in min..max, else the fallback. */
function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback;
}

function normalizeThemeSchedule(raw: unknown): ThemeSchedule {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    light: isScheduleTime(o.light) ? o.light : DEFAULT_THEME_SCHEDULE.light,
    dark: isScheduleTime(o.dark) ? o.dark : DEFAULT_THEME_SCHEDULE.dark,
  };
}

function normalizeSpaceBackgrounds(raw: unknown): Record<string, HomeBackground> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([id]) => id.length > 0 && id.length < 100).map(([id, bg]) => [id, normalizeHomeBackground(bg)]));
}

const LOOK_KEYS = ['themeMode', 'accentPreset', 'accentCustom', 'cornerRadius', 'uiFont', 'monoFont'] as const;
export type SpaceLook = Partial<Pick<BrowserSettings, (typeof LOOK_KEYS)[number]>>;

function normalizeSpaceLooks(raw: unknown): Record<string, SpaceLook> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([id, look]) => id.length > 0 && id.length < 100 && look !== null && typeof look === 'object')
      .map(([id, look]) => {
        const has = LOOK_KEYS.filter((k) => k in look);
        const n = normalizeSettings(Object.fromEntries(has.map((k) => [k, look[k]])));
        return [id, Object.fromEntries(has.filter((k) => n[k] !== undefined).map((k) => [k, n[k]]))];
      }),
  );
}

/** The settings as the open space shows them: its own look over the shared one. */
export const withSpaceLook = (s: BrowserSettings, spaceId: string): BrowserSettings => (s.spaceLooks[spaceId] ? { ...s, ...s.spaceLooks[spaceId] } : s);

/**
 * Where a change is saved. With several spaces, an accent or a whole theme
 * belongs to the open one; the others keep theirs. Any other look setting
 * (light/dark, corners, fonts) stays shared unless the space already has its own.
 */
export function spaceLookPatch(s: BrowserSettings, spaceId: string, several: boolean, patch: Partial<BrowserSettings>): Partial<BrowserSettings> {
  const look = s.spaceLooks[spaceId] ?? {};
  const own = several && 'accentPreset' in patch;
  const keys = LOOK_KEYS.filter((k) => k in patch && (own || k in look));
  if (!spaceId || keys.length === 0) return patch;
  const shared: Partial<BrowserSettings> = { ...patch };
  for (const k of keys) delete shared[k];
  shared.spaceLooks = { ...s.spaceLooks, [spaceId]: { ...look, ...Object.fromEntries(keys.map((k) => [k, patch[k]])) } };
  if (own && patch.homeBackground) {
    delete shared.homeBackground;
    shared.spaceBackgrounds = { ...s.spaceBackgrounds, [spaceId]: patch.homeBackground };
  }
  return shared;
}

/**
 * §5 migration. Space palettes (each space colouring the whole interface,
 * with its own light/dark) become per-space backgrounds: the gradient the
 * space shows now. Grey (Graphite-like) palettes become no override. Light
 * and dark becomes one setting, taken from the active space. Null when
 * there is nothing to migrate.
 */
export function migrateSpacePalettes(
  raw: Record<string, unknown>,
  activeSpaceId: string,
  osDark: boolean,
): { spaceBackgrounds: Record<string, HomeBackground>; themeMode: ThemeMode } | null {
  const themes = normalizeSpaceThemesMap(raw.spaceThemes);
  const ids = Object.keys(themes);
  if (ids.length === 0) return null;
  const spaceBackgrounds = normalizeSpaceBackgrounds(raw.spaceBackgrounds);
  for (const id of ids) {
    if (spaceBackgrounds[id]) continue;
    const p = computeThemePalette(themes[id], osDark);
    const colors = p.hasThirdPoint ? [p.backdropC1, p.backdropC3, p.backdropC2] : [p.backdropC1, p.backdropC2];
    // Graphite tops out at 0.008 chroma, the faintest coloured preset reaches 0.012.
    if (Math.max(...colors.map((c) => hexToOklch(c).c)) < 0.01) continue;
    spaceBackgrounds[id] = normalizeHomeBackground({
      mode: 'gradient',
      gradient: { type: 'linear', angle: 135, stops: colors.map((color, i) => ({ color, at: Math.round((i / (colors.length - 1)) * 100) })) },
    });
  }
  const themeMode = isThemeMode(raw.themeMode) ? raw.themeMode : (themes[activeSpaceId] ?? themes[ids[0]]).mode;
  return { spaceBackgrounds, themeMode };
}

/** Sizes of separate parts of the interface, relative to their default (1). */
export interface UiScale {
  sidebar: number;
  dock: number;
  /** Greeting and clock on the new tab. */
  hero: number;
  search: number;
  widgets: number;
}

export const DEFAULT_UI_SCALE: Readonly<UiScale> = Object.freeze({ sidebar: 1, dock: 1, hero: 1, search: 1, widgets: 1 });
export const UI_SCALE_MIN = 0.8;
export const UI_SCALE_MAX = 1.4;

function normalizeUiScale(raw: unknown): UiScale {
  const o = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const v = (x: unknown) =>
    typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, x)) * 100) / 100 : 1;
  return { sidebar: v(o.sidebar), dock: v(o.dock), hero: v(o.hero), search: v(o.search), widgets: v(o.widgets) };
}

/** How long an unused Today tab lives before it is archived. */
export type ArchiveIntervalHours = 12 | 24 | 168 | 720 | 'never';

export const ARCHIVE_INTERVAL_OPTIONS: readonly ArchiveIntervalHours[] = Object.freeze([12, 24, 168, 720, 'never']);

export type PreloadMode = 'off' | 'hover' | 'aggressive';
export type StartupBehavior = 'restore' | 'newtab';
export type AccentPreset = 'system' | 'cobalt' | 'slate' | 'sage' | 'amber' | 'rose' | 'custom';
export type SidebarPosition = 'left' | 'right';
export type MotionMode = 'full' | 'reduced' | 'off';

/** The patch that sets the motion mode; reduceMotion goes with it so both stay in step. */
export const motionPatch = (motionMode: MotionMode) => ({ motionMode, reduceMotion: motionMode !== 'full' });

export type InterfaceDensity = 'comfortable' | 'compact' | 'spacious';
export type CloseTabFocus = 'adjacent' | 'recent';

export const ACCENT_PRESETS: Readonly<Record<AccentPreset, { readonly label: string }>> = Object.freeze({
  system: { label: 'System' },
  cobalt: { label: 'Cobalt' },
  slate: { label: 'Slate' },
  sage: { label: 'Sage' },
  amber: { label: 'Amber' },
  rose: { label: 'Rose' },
  /** The colour in `accentCustom`, picked in the accent window. */
  custom: { label: 'Custom' },
});

/** How long an unused background tab stays awake (minutes). Mirrors `TAB_SLEEP_MINUTES` in settings.rs. */
export type TabSleepMinutes = 5 | 15 | 30 | 60 | 120 | 240 | 720;

export const TAB_SLEEP_OPTIONS: readonly TabSleepMinutes[] = Object.freeze([5, 15, 30, 60, 120, 240, 720]);

export const DEFAULT_SETTINGS: Readonly<BrowserSettings> = Object.freeze({
  adblockEnabled: true,
  zenSleepEnabled: true,
  tabSleepMinutes: 60 as TabSleepMinutes,
  autoPictureInPicture: true,
  pdfDarkMode: true,
  tabLayout: 'sidebar' as TabLayout,
  topBarStyle: 'flat' as TopBarStyle,
  newTabStyle: 'page' as NewTabStyle,
  topBarAutoHide: false,
  topBarMode: 'full' as 'full' | 'slim' | 'hidden',
  sidebarOpen: false,
  blockThirdPartyCookies: false,
  clearCookiesOnExit: false,
  cookieKeepSites: [] as string[],
  pinnedTools: [] as ToolKey[],
  searchEngine: 'google' as SearchEngineId,
  reducedEffectsMode: 'auto' as ReducedEffectsMode,
  archiveIntervalHours: 12 as ArchiveIntervalHours,
  sidebarExpanded: true,
  sidebarAutoHide: false,
  sidebarWidth: 240,
  textScale: 1,
  homeWidgets: DEFAULT_HOME_WIDGETS,
  homeGreeting: true,
  homeBackground: DEFAULT_HOME_BACKGROUND,
  setupVersion: 0,
  tourDone: false,
  cornerRadius: 10,
  uiFont: 'geist' as UiFont,
  monoFont: 'geist' as MonoFont,
  reduceMotion: false,
  motionMode: 'full' as MotionMode,
  homeClock: false,
  homeShieldsLine: false,
  homeSolar: false,
  neverSleepSites: [] as string[],
  hardwareAcceleration: true,
  smoothScrolling: true,
  preloadMode: 'hover' as PreloadMode,
  startupBehavior: 'restore' as StartupBehavior,
  downloadsPath: null as string | null,
  askWhereToSave: false,
  accentPreset: 'cobalt' as AccentPreset,
  sidebarPosition: 'left' as SidebarPosition,
  interfaceDensity: 'comfortable' as InterfaceDensity,
  tabHoverPreviews: true,
  searchSuggestions: true,
  closeTabFocus: 'adjacent' as CloseTabFocus,
  customShortcuts: {} as Record<string, string>,
  searchBarQol: DEFAULT_SEARCH_QOL,
  customSearchShortcuts: [] as CustomSearchShortcut[],
  uiScale: DEFAULT_UI_SCALE,
  pinnedExtensions: [] as string[],
  preferredAi: 'claude' as PreferredAi,
  preferredAiUrl: '',
  pageSummaryMode: 'click' as PageSummaryMode,
  themeMode: 'auto' as ThemeMode,
  themeSchedule: DEFAULT_THEME_SCHEDULE,
  accentRecent: [] as string[],
  spaceBackgrounds: {} as Record<string, HomeBackground>,
  spaceLooks: {} as Record<string, SpaceLook>,
});

/** The setup screen this build shows to anyone who hasn't completed it. */
/** Matches SETUP_VERSION in src-tauri/src/onboarding.rs. */
export const SETUP_VERSION = 3;

function isArchiveIntervalHours(value: unknown): value is ArchiveIntervalHours {
  return (ARCHIVE_INTERVAL_OPTIONS as readonly unknown[]).includes(value);
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === 'string' && hasOwn(SEARCH_ENGINES, value);
}

function encodeQuery(query: string): string {
  try {
    return encodeURIComponent(query);
  } catch {
    // Lone surrogates cannot be percent-encoded; replace them so the URL is still valid.
    return encodeURIComponent(query.replace(/[\uD800-\uDFFF]/g, '\uFFFD'));
  }
}

export function buildSearchUrl(engine: SearchEngineId, query: string): string {
  const id: SearchEngineId = isSearchEngineId(engine) ? engine : DEFAULT_SETTINGS.searchEngine;
  return SEARCH_ENGINES[id].prefix + encodeQuery(query);
}

const MEDIA_SITE_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'twitch.tv',
  'netflix.com',
  'primevideo.com',
  'disneyplus.com',
  'hulu.com',
  'max.com',
  'hbomax.com',
  'crunchyroll.com',
  'vimeo.com',
  'dailymotion.com',
  'bilibili.com',
  'kick.com',
  'rumble.com',
  'nebula.tv',
  'floatplane.com',
  'plex.tv',
  'spotify.com',
  'soundcloud.com',
  'hotstar.com',
  'jiocinema.com',
  'sonyliv.com',
  'zee5.com',
  'peacocktv.com',
  'paramountplus.com',
  'mubi.com',
  'criterionchannel.com',
  'dropout.tv',
  'curiositystream.com',
  'ted.com',
  'loom.com',
  'streamable.com',
  'odysee.com',
  'tubitv.com',
  'pluto.tv',
  'fubo.tv',
  'sling.com',
  'tv.apple.com',
  'music.apple.com',
];

export function isMediaSiteUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (MEDIA_SITE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return true;
    if (host.startsWith('amazon.') || host.includes('.amazon.')) {
      const p = parsed.pathname.toLowerCase();
      return p.startsWith('/gp/video') || p.startsWith('/prime-video');
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeSearchEngine(value: unknown): SearchEngineId {
  if (isSearchEngineId(value)) return value;
  if (typeof value === 'string') {
    // Legacy saved value: the full URL prefix (the old default was the Google prefix).
    const match = (Object.keys(SEARCH_ENGINES) as SearchEngineId[]).find((id) => SEARCH_ENGINES[id].prefix === value);
    if (match) return match;
  }
  return DEFAULT_SETTINGS.searchEngine;
}

export function resolveSpaceTheme(settings: BrowserSettings | Record<string, unknown>, spaceId: string): SpaceTheme {
  const src = settings as Record<string, unknown>;
  const hasExplicitLegacyOverride =
    src.theme === 'light' ||
    (src.customTheme !== null && typeof src.customTheme === 'object' && !Array.isArray(src.customTheme));
  const fallback = getDefaultSpaceTheme(spaceId, hasExplicitLegacyOverride ? src : undefined);
  const map = src.spaceThemes as Record<string, unknown> | undefined;
  if (map && typeof map === 'object' && !Array.isArray(map) && hasOwn(map, spaceId)) {
    return validateAndClampSpaceTheme(map[spaceId], fallback);
  }
  return fallback;
}

function normalizeShieldDomain(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const parsed = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`);
    return parsed.hostname.replace(/\.$/, '');
  } catch {
    return trimmed.replace(/^\.+|\.+$/g, '');
  }
}

function normalizeShieldWhitelist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    const host = normalizeShieldDomain(item);
    if (host) seen.add(host);
  }
  return Array.from(seen).sort();
}

/** Match BrowserSettings::apply_patch. Clearing a map replaces all its old entries. */
export function applySettingsPatch(prev: BrowserSettings, patch: Partial<BrowserSettings>): BrowserSettings {
  return normalizeSettings({ ...prev, ...patch });
}

/** Fills missing or invalid fields with defaults, keeps unknown keys. Idempotent. */
export function normalizeSettings(raw: unknown): BrowserSettings {
  const source: Record<string, unknown> =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    ...source,
    adblockEnabled: typeof source.adblockEnabled === 'boolean' ? source.adblockEnabled : DEFAULT_SETTINGS.adblockEnabled,
    zenSleepEnabled:
      typeof source.zenSleepEnabled === 'boolean' ? source.zenSleepEnabled : DEFAULT_SETTINGS.zenSleepEnabled,
    tabSleepMinutes: (TAB_SLEEP_OPTIONS as readonly unknown[]).includes(source.tabSleepMinutes)
      ? (source.tabSleepMinutes as TabSleepMinutes)
      : DEFAULT_SETTINGS.tabSleepMinutes,
    autoPictureInPicture:
      typeof source.autoPictureInPicture === 'boolean'
        ? source.autoPictureInPicture
        : DEFAULT_SETTINGS.autoPictureInPicture,
    pdfDarkMode:
      typeof source.pdfDarkMode === 'boolean' ? source.pdfDarkMode : DEFAULT_SETTINGS.pdfDarkMode,
    tabLayout: source.tabLayout === 'top' ? 'top' : 'sidebar',
    topBarStyle: source.topBarStyle === 'pill' ? 'pill' : 'flat',
    newTabStyle: source.newTabStyle === 'floating' ? 'floating' : 'page',
    topBarAutoHide:
      typeof source.topBarAutoHide === 'boolean' ? source.topBarAutoHide : DEFAULT_SETTINGS.topBarAutoHide,
    topBarMode:
      source.topBarMode === 'full' || source.topBarMode === 'slim' || source.topBarMode === 'hidden'
        ? source.topBarMode
        : source.topBarAutoHide === true
          ? 'hidden'
          : 'full',
    sidebarOpen: source.sidebarOpen === true,
    blockThirdPartyCookies: source.blockThirdPartyCookies === true,
    clearCookiesOnExit: source.clearCookiesOnExit === true,
    cookieKeepSites: Array.isArray(source.cookieKeepSites)
      ? source.cookieKeepSites.filter((v): v is string => typeof v === 'string')
      : [],
    pinnedTools: normalizePinnedTools(source.pinnedTools),
    searchEngine: normalizeSearchEngine(source.searchEngine),
    reducedEffectsMode: normalizeReducedEffectsMode(source.reducedEffectsMode),
    spaceThemes: normalizeSpaceThemesMap(source.spaceThemes),
    customThemePresets: normalizeCustomThemePresets(source.customThemePresets),
    shieldWhitelist: normalizeShieldWhitelist(source.shieldWhitelist),
    archiveIntervalHours: isArchiveIntervalHours(source.archiveIntervalHours)
      ? source.archiveIntervalHours
      : DEFAULT_SETTINGS.archiveIntervalHours,
    sidebarExpanded: boolOr(source.sidebarExpanded, DEFAULT_SETTINGS.sidebarExpanded),
    sidebarAutoHide: boolOr(source.sidebarAutoHide, DEFAULT_SETTINGS.sidebarAutoHide),
    textScale: normalizeTextScale(source.textScale),
    homeWidgets: normalizeHomeWidgets(source.homeWidgets),
    homeGreeting: boolOr(source.homeGreeting, DEFAULT_SETTINGS.homeGreeting),
    homeBackground: normalizeHomeBackground(source.homeBackground),
    setupVersion: typeof source.setupVersion === 'number' && Number.isFinite(source.setupVersion) ? Math.max(0, Math.floor(source.setupVersion)) : 0,
    tourDone: source.tourDone === true,
    cornerRadius: clampInt(source.cornerRadius, 0, 20, DEFAULT_SETTINGS.cornerRadius),
    uiFont: source.uiFont === 'system' || source.uiFont === 'fira' || source.uiFont === 'outfit' ? source.uiFont : 'geist',
    monoFont: source.monoFont === 'system' ? 'system' : 'geist',
    // Older profiles only have reduceMotion; a saved motionMode wins.
    motionMode: source.motionMode === 'full' || source.motionMode === 'reduced' || source.motionMode === 'off' ? source.motionMode : source.reduceMotion === true ? 'reduced' : 'full',
    homeClock: boolOr(source.homeClock, DEFAULT_SETTINGS.homeClock),
    homeShieldsLine: boolOr(source.homeShieldsLine, DEFAULT_SETTINGS.homeShieldsLine),
    homeSolar: boolOr(source.homeSolar, DEFAULT_SETTINGS.homeSolar),
    reduceMotion: source.motionMode === 'reduced' || source.motionMode === 'off' || (source.motionMode !== 'full' && source.reduceMotion === true),
    neverSleepSites: normalizeShieldWhitelist(source.neverSleepSites),
    hardwareAcceleration: source.hardwareAcceleration !== false,
    smoothScrolling: source.smoothScrolling !== false,
    preloadMode: source.preloadMode === 'off' || source.preloadMode === 'aggressive' ? source.preloadMode : 'hover',
    startupBehavior: source.startupBehavior === 'newtab' ? 'newtab' : 'restore',
    downloadsPath: typeof source.downloadsPath === 'string' && source.downloadsPath.trim() ? source.downloadsPath.trim() : null,
    askWhereToSave: source.askWhereToSave === true,
    accentPreset:
      typeof source.accentPreset === 'string' && hasOwn(ACCENT_PRESETS, source.accentPreset)
        ? (source.accentPreset as AccentPreset)
        : 'cobalt',
    accentCustom:
      typeof source.accentCustom === 'string' && /^#[0-9a-f]{6}$/i.test(source.accentCustom.trim())
        ? source.accentCustom.trim().toLowerCase()
        : undefined,
    sidebarPosition: source.sidebarPosition === 'right' ? 'right' : 'left',
    interfaceDensity: source.interfaceDensity === 'compact' || source.interfaceDensity === 'spacious' ? source.interfaceDensity : 'comfortable',
    tabHoverPreviews: source.tabHoverPreviews !== false,
    searchSuggestions: source.searchSuggestions !== false,
    closeTabFocus: source.closeTabFocus === 'recent' ? 'recent' : 'adjacent',
    customShortcuts:
      source.customShortcuts && typeof source.customShortcuts === 'object' && !Array.isArray(source.customShortcuts)
        ? Object.fromEntries(
            Object.entries(source.customShortcuts as Record<string, unknown>).filter(
              ([k, v]) => typeof k === 'string' && typeof v === 'string' && v.trim().length > 0
            ) as [string, string][]
          )
        : {},
    searchBarQol: normalizeSearchQol(source.searchBarQol),
    customSearchShortcuts: normalizeCustomSearchShortcuts(source.customSearchShortcuts),
    uiScale: normalizeUiScale(source.uiScale),
    pinnedExtensions: Array.isArray(source.pinnedExtensions)
      ? [...new Set(source.pinnedExtensions.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64))]
      : [],
    preferredAi: (PREFERRED_AIS as readonly unknown[]).includes(source.preferredAi) ? (source.preferredAi as PreferredAi) : 'claude',
    preferredAiUrl: typeof source.preferredAiUrl === 'string' && /^https?:\/\/[^\s]+$/i.test(source.preferredAiUrl.trim()) ? source.preferredAiUrl.trim() : '',
    pageSummaryMode: source.pageSummaryMode === 'off' || source.pageSummaryMode === 'auto' ? source.pageSummaryMode : 'click',
    themeMode: isThemeMode(source.themeMode) ? source.themeMode : DEFAULT_SETTINGS.themeMode,
    themeSchedule: normalizeThemeSchedule(source.themeSchedule),
    accentRecent: Array.isArray(source.accentRecent)
      ? [...new Set(source.accentRecent.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).map((c) => c.toLowerCase()))].slice(0, 8)
      : [],
    spaceBackgrounds: normalizeSpaceBackgrounds(source.spaceBackgrounds),
    spaceLooks: normalizeSpaceLooks(source.spaceLooks),
  };
}
