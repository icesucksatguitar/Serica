import type { CustomSearchShortcut, SearchEngineId, Space, TabState } from '../types';
import { buildSearchUrl } from '../shared/settings';

export interface SiteShortcut {
  keyword: string;
  aliases?: string[];
  name: string;
  urlTemplate: string;
  domain: string;
}

export interface ScratchNote {
  id: string;
  text: string;
  createdAt: number;
}

export interface SericaCommandDef {
  id:
    | 'clear-history-hour'
    | 'settings-performance'
    | 'settings'
    | 'toggle-sidebar'
    | 'cycle-topbar'
    | 'new-private-window'
    | 'reopen-closed-tab'
    | 'new-tab'
    | 'history'
    | 'downloads'
    | 'extensions'
    | 'shields'
    | 'ai-assistant'
    | 'export-notes';
  label: string;
  keywords: string;
  shortcut?: string;
}

export const BUILTIN_SITE_SHORTCUTS: readonly SiteShortcut[] = Object.freeze([
  { keyword: 'yt', aliases: ['youtube', 'youtube.com', 'www.youtube.com'], name: 'YouTube', domain: 'youtube.com', urlTemplate: 'https://www.youtube.com/results?search_query=%s' },
  { keyword: 'g', aliases: ['google', 'google.com', 'www.google.com'], name: 'Google', domain: 'google.com', urlTemplate: 'https://www.google.com/search?q=%s' },
  { keyword: 'gh', aliases: ['github', 'github.com'], name: 'GitHub', domain: 'github.com', urlTemplate: 'https://github.com/search?q=%s' },
  { keyword: 'w', aliases: ['wiki', 'wikipedia', 'wikipedia.org', 'en.wikipedia.org'], name: 'Wikipedia', domain: 'wikipedia.org', urlTemplate: 'https://en.wikipedia.org/wiki/Special:Search?search=%s' },
  { keyword: 'r', aliases: ['reddit', 'reddit.com', 'www.reddit.com'], name: 'Reddit', domain: 'reddit.com', urlTemplate: 'https://www.reddit.com/search/?q=%s' },
  { keyword: 'ddg', aliases: ['duckduckgo', 'duckduckgo.com'], name: 'DuckDuckGo', domain: 'duckduckgo.com', urlTemplate: 'https://duckduckgo.com/?q=%s' },
  { keyword: 'mdn', aliases: ['developer.mozilla.org'], name: 'MDN', domain: 'developer.mozilla.org', urlTemplate: 'https://developer.mozilla.org/en-US/search?q=%s' },
  { keyword: 'npm', aliases: ['npmjs.com', 'www.npmjs.com'], name: 'npm', domain: 'npmjs.com', urlTemplate: 'https://www.npmjs.com/search?q=%s' },
  { keyword: 'amz', aliases: ['amazon', 'amazon.com', 'www.amazon.com'], name: 'Amazon', domain: 'amazon.com', urlTemplate: 'https://www.amazon.com/s?k=%s' },
  { keyword: 'x', aliases: ['x.com', 'twitter.com'], name: 'X', domain: 'x.com', urlTemplate: 'https://x.com/search?q=%s' },
  { keyword: 'so', aliases: ['stackoverflow', 'stackoverflow.com'], name: 'Stack Overflow', domain: 'stackoverflow.com', urlTemplate: 'https://stackoverflow.com/search?q=%s' },
  { keyword: 'px', aliases: ['perplexity', 'perplexity.ai'], name: 'Perplexity', domain: 'perplexity.ai', urlTemplate: 'https://www.perplexity.ai/search?q=%s' },
]);

export const SERICA_COMMANDS: readonly SericaCommandDef[] = Object.freeze([
  { id: 'clear-history-hour', label: 'Clear history (last hour)', keywords: 'clear history last hour browsing privacy' },
  { id: 'settings-performance', label: 'Settings: Performance', keywords: 'settings performance memory cpu tabs' },
  { id: 'settings', label: 'Open settings', keywords: 'settings preferences configuration', shortcut: 'Ctrl+,' },
  { id: 'toggle-sidebar', label: 'Toggle sidebar', keywords: 'sidebar show hide panel', shortcut: 'Ctrl+E' },
  { id: 'cycle-topbar', label: 'Cycle top bar mode', keywords: 'topbar full slim hidden bar', shortcut: 'Ctrl+Shift+B' },
  { id: 'new-private-window', label: 'New private tab', keywords: 'private incognito inprivate window tab', shortcut: 'Ctrl+Shift+N' },
  { id: 'reopen-closed-tab', label: 'Reopen closed tab', keywords: 'reopen closed tab undo restore', shortcut: 'Ctrl+Shift+T' },
  { id: 'new-tab', label: 'New tab', keywords: 'new tab open', shortcut: 'Ctrl+T' },
  { id: 'history', label: 'Open history', keywords: 'history visited pages', shortcut: 'Ctrl+H' },
  { id: 'downloads', label: 'Open downloads', keywords: 'downloads files', shortcut: 'Ctrl+J' },
  { id: 'extensions', label: 'Manage extensions', keywords: 'extensions addons plugins' },
  { id: 'shields', label: 'Open Shields & privacy', keywords: 'shields adblock tracker blocker privacy' },
  { id: 'ai-assistant', label: 'Toggle AI assistant', keywords: 'ai assistant chat sidebar mcp', shortcut: 'Ctrl+Shift+A' },
  { id: 'export-notes', label: 'Export scratch notes', keywords: 'export notes scratch pad txt' },
]);

export const POPULAR_DOMAINS: readonly string[] = Object.freeze([
  'google.com', 'youtube.com', 'github.com', 'gmail.com', 'reddit.com', 'wikipedia.org',
  'x.com', 'twitter.com', 'amazon.com', 'linkedin.com', 'instagram.com', 'facebook.com',
  'netflix.com', 'spotify.com', 'discord.com', 'slack.com', 'notion.so', 'figma.com',
  'linear.app', 'vercel.com', 'netlify.com', 'cloudflare.com', 'stackoverflow.com',
  'npmjs.com', 'crates.io', 'pypi.org', 'docs.rs', 'developer.mozilla.org', 'react.dev',
  'typescriptlang.org', 'nodejs.org', 'python.org', 'rust-lang.org', 'tauri.app',
  'openai.com', 'claude.ai', 'anthropic.com', 'perplexity.ai', 'chatgpt.com',
  'huggingface.co', 'kaggle.com', 'arxiv.org', 'scholar.google.com', 'medium.com',
  'substack.com', 'news.ycombinator.com', 'lobste.rs', 'producthunt.com', 'dev.to',
  'nytimes.com', 'bbc.com', 'theguardian.com', 'reuters.com', 'apnews.com', 'bloomberg.com',
  'ft.com', 'economist.com', 'arstechnica.com', 'theverge.com', 'wired.com',
  'stripe.com', 'paypal.com', 'wise.com', 'coinbase.com', 'robinhood.com',
  'dropbox.com', 'drive.google.com', 'docs.google.com', 'sheets.google.com', 'calendar.google.com',
  'maps.google.com', 'translate.google.com', 'mail.google.com', 'outlook.com', 'icloud.com',
  'apple.com', 'microsoft.com', 'learn.microsoft.com', 'azure.com', 'aws.amazon.com',
  'console.cloud.google.com', 'digitalocean.com', 'heroku.com', 'railway.app', 'fly.io',
  'twitch.tv', 'vimeo.com', 'soundcloud.com', 'bandcamp.com', 'letterboxd.com',
  'imdb.com', 'goodreads.com', 'fandom.com', 'quora.com', 'pinterest.com',
  'ebay.com', 'etsy.com', 'shopify.com', 'airbnb.com', 'booking.com', 'expedia.com',
  'uber.com', 'duolingo.com', 'coursera.org', 'edx.org', 'khanacademy.org',
  'archive.org', 'wolframalpha.com', 'canva.com', 'excalidraw.com', 'codepen.io',
  'codesandbox.io', 'gitlab.com', 'bitbucket.org', 'docker.com', 'kubernetes.io',
]);

// ------------------------------------------------------------------ Greeting & Date (Items 3 & 11)

export type GreetingPeriod = 'late' | 'morning' | 'afternoon' | 'evening';

export function getGreetingPeriod(date: Date = new Date()): GreetingPeriod {
  const hour = date.getHours();
  if (hour < 5 || hour >= 22) return 'late';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

/** prompts/greetings.md: these fit any time of day. */
const ANYTIME_GREETINGS = [
  "What's percolating",
  "What's marinating",
  "What's fermenting",
  "What's simmering",
  "What's germinating",
  "What's crystallizing",
  "What's coalescing",
  "What's hatching",
  "What's whirring",
  "What's unfurling",
] as const;

/** prompts/greetings.md: these only fit their part of the day. */
const PERIOD_GREETINGS: Record<GreetingPeriod, readonly string[]> = {
  morning: ['Early bird tinkering', 'Early bird foraging', 'Early bird scheming'],
  afternoon: ['Afternoon noodling', 'Afternoon puttering', 'Afternoon meandering'],
  evening: ['Evening ruminating', 'Evening lollygagging', 'Evening mulling'],
  late: ['Late night spelunking', 'Late night conjuring', 'Late night rabbit-holing'],
};

/** Every greeting that fits this time of day (without the name). */
export function greetingsFor(date: Date = new Date()): readonly string[] {
  return [...PERIOD_GREETINGS[getGreetingPeriod(date)], ...ANYTIME_GREETINGS];
}

/**
 * One greeting for this time of day, with the name: "Evening mulling, Sam?".
 * `random` is in [0, 1) and picks it (fixed per new tab, so it does not
 * change under the person).
 */
export function getGreetingText(date: Date = new Date(), userName?: string | null, random = Math.random()): string {
  const pool = greetingsFor(date);
  const base = pool[Math.min(pool.length - 1, Math.floor(Math.max(0, random) * pool.length))];
  const cleanName = userName?.trim();
  return cleanName ? `${base}, ${cleanName}?` : `${base}?`;
}

export function msUntilNextGreetingBoundary(date: Date = new Date()): number {
  const h = date.getHours();
  const nextHour = h < 5 ? 5 : h < 12 ? 12 : h < 17 ? 17 : h < 22 ? 22 : 24 + 5;
  const target = new Date(date);
  target.setHours(nextHour, 0, 0, 50);
  return Math.max(500, target.getTime() - date.getTime());
}

/** ISO-8601 week number (1..53) computed in UTC from local calendar date. */
export function getIsoWeekNumber(date: Date): number {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export interface DateLineParts {
  dateText: string;
  timeText: string;
  weekNumber: number;
}

export function formatDateLine(date: Date = new Date(), locale?: string): DateLineParts {
  const dateText = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
  const timeText = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
  return {
    dateText,
    timeText,
    weekNumber: getIsoWeekNumber(date),
  };
}

export interface MonthCell {
  day: number;
  inMonth: boolean;
  isToday: boolean;
  key: string;
}

export interface MiniCalendarMonth {
  monthLabel: string;
  weekLabels: string[];
  cells: MonthCell[];
}

export function buildMiniCalendar(referenceDate: Date = new Date(), locale?: string): MiniCalendarMonth {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const todayYear = year;
  const todayMonth = month;
  const todayDate = referenceDate.getDate();

  const monthLabel = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(referenceDate);
  // Monday-first labels matching ISO week numbers.
  const weekLabels: string[] = [];
  for (let i = 0; i < 7; i++) {
    const refMonday = new Date(Date.UTC(2024, 0, 1 + i)); // Jan 1 2024 was Monday
    weekLabels.push(new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }).format(refMonday));
  }

  const firstOfMonth = new Date(year, month, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: MonthCell[] = [];
  for (let slot = 0; slot < totalSlots; slot++) {
    const dayNum = slot - startOffset + 1;
    const cellDate = new Date(year, month, dayNum);
    cells.push({
      day: cellDate.getDate(),
      inMonth: cellDate.getMonth() === month,
      isToday:
        cellDate.getFullYear() === todayYear &&
        cellDate.getMonth() === todayMonth &&
        cellDate.getDate() === todayDate,
      key: `${cellDate.getFullYear()}-${cellDate.getMonth()}-${cellDate.getDate()}`,
    });
  }

  return { monthLabel, weekLabels, cells };
}

// ------------------------------------------------------------------ Math Evaluator

function formatCleanNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n) < 1e-12) return '0';
  const rounded = Number(n.toPrecision(12));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

type MathToken =
  | { type: 'num'; value: number }
  | { type: 'op'; value: string }
  | { type: 'id'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenizeMath(expr: string): MathToken[] | null {
  const out: MathToken[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch >= '0' && ch <= '9' || ch === '.') {
      let j = i;
      let dots = 0;
      while (j < expr.length && ((expr[j] >= '0' && expr[j] <= '9') || expr[j] === '.')) {
        if (expr[j] === '.') dots++;
        if (dots > 1) return null;
        j++;
      }
      const raw = expr.slice(i, j);
      if (raw === '.') return null;
      const num = Number(raw);
      if (!Number.isFinite(num)) return null;
      out.push({ type: 'num', value: num });
      i = j;
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      let j = i;
      while (j < expr.length && /[a-zA-Z]/.test(expr[j])) j++;
      out.push({ type: 'id', value: expr.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (ch === '(') {
      out.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      out.push({ type: 'rparen' });
      i++;
      continue;
    }
    if ('+-*/%^×÷'.includes(ch)) {
      const normalized = ch === '×' ? '*' : ch === '÷' ? '/' : ch;
      out.push({ type: 'op', value: normalized });
      i++;
      continue;
    }
    return null;
  }
  return out;
}

const MATH_FUNCS: Readonly<Record<string, (x: number) => number>> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
};

/** Safe local arithmetic parser (`= 24*7` or `24*7`, no eval). */
export function evaluateMath(rawInput: string): { expression: string; result: string; value: number } | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 160) return null;

  const hadEquals = trimmed.startsWith('=');
  const body = (hadEquals ? trimmed.slice(1) : trimmed).trim();
  if (!body) return null;

  // Percentage phrasing like "15% of 240".
  const pctMatch = body.match(/^([+-]?\d+(?:\.\d+)?)\s*%\s+of\s+([+-]?\d+(?:\.\d+)?)$/i);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    const whole = Number(pctMatch[2]);
    const val = (pct / 100) * whole;
    if (!Number.isFinite(val)) return null;
    return { expression: `${pct}% of ${whole}`, result: formatCleanNumber(val), value: val };
  }

  const tokens = tokenizeMath(body);
  if (!tokens || tokens.length === 0) return null;

  const hasOperatorOrFunc = tokens.some(
    (t) => t.type === 'op' || t.type === 'lparen' || (t.type === 'id' && t.value in MATH_FUNCS)
  );
  // Bare integers or years ("2026") should remain normal searches unless preceded by '='.
  if (!hadEquals && !hasOperatorOrFunc) return null;
  // Require at least one numeric operand so standalone words don't trigger math.
  if (!tokens.some((t) => t.type === 'num' || (t.type === 'id' && (t.value === 'pi' || t.value === 'e')))) {
    return null;
  }

  let pos = 0;
  const peek = (): MathToken | undefined => tokens[pos];
  const consume = (): MathToken => tokens[pos++];

  const parsePrimary = (): number | null => {
    const t = peek();
    if (!t) return null;
    if (t.type === 'num') {
      consume();
      return t.value;
    }
    if (t.type === 'id') {
      consume();
      if (t.value === 'pi') return Math.PI;
      if (t.value === 'e') return Math.E;
      if (t.value in MATH_FUNCS && peek()?.type === 'lparen') {
        consume();
        const inner = parseExpr();
        if (inner === null || peek()?.type !== 'rparen') return null;
        consume();
        return MATH_FUNCS[t.value](inner);
      }
      return null;
    }
    if (t.type === 'lparen') {
      consume();
      const inner = parseExpr();
      if (inner === null || peek()?.type !== 'rparen') return null;
      consume();
      return inner;
    }
    return null;
  };

  const parseUnary = (): number | null => {
    const t = peek();
    if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      const val = parseUnary();
      if (val === null) return null;
      return t.value === '-' ? -val : val;
    }
    return parsePrimary();
  };

  const parsePower = (): number | null => {
    const base = parseUnary();
    if (base === null) return null;
    const t = peek();
    if (t?.type === 'op' && t.value === '^') {
      consume();
      const exp = parsePower();
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseMulDiv = (): number | null => {
    let left = parsePower();
    if (left === null) return null;
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.value === '*' || t.value === '/' || t.value === '%')) {
        consume();
        const right = parsePower();
        if (right === null) return null;
        if ((t.value === '/' || t.value === '%') && right === 0) return null;
        left = t.value === '*' ? left * right : t.value === '/' ? left / right : left % right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseExpr = (): number | null => {
    let left = parseMulDiv();
    if (left === null) return null;
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
        consume();
        const right = parseMulDiv();
        if (right === null) return null;
        left = t.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const value = parseExpr();
  if (value === null || pos !== tokens.length || !Number.isFinite(value)) return null;
  return { expression: body, result: formatCleanNumber(value), value };
}

// ------------------------------------------------------------------ Unit Converter

interface UnitDef {
  category: 'length' | 'mass' | 'temp' | 'volume' | 'speed' | 'data' | 'time';
  factor: number; // relative to canonical unit in category (not used directly for temp)
  label: string;
}

const UNIT_DEFS: Readonly<Record<string, UnitDef>> = {
  // Length (meters)
  mm: { category: 'length', factor: 0.001, label: 'mm' },
  millimeter: { category: 'length', factor: 0.001, label: 'mm' },
  millimeters: { category: 'length', factor: 0.001, label: 'mm' },
  cm: { category: 'length', factor: 0.01, label: 'cm' },
  centimeter: { category: 'length', factor: 0.01, label: 'cm' },
  centimeters: { category: 'length', factor: 0.01, label: 'cm' },
  m: { category: 'length', factor: 1, label: 'm' },
  meter: { category: 'length', factor: 1, label: 'm' },
  meters: { category: 'length', factor: 1, label: 'm' },
  km: { category: 'length', factor: 1000, label: 'km' },
  kilometer: { category: 'length', factor: 1000, label: 'km' },
  kilometers: { category: 'length', factor: 1000, label: 'km' },
  in: { category: 'length', factor: 0.0254, label: 'in' },
  inch: { category: 'length', factor: 0.0254, label: 'inches' },
  inches: { category: 'length', factor: 0.0254, label: 'inches' },
  ft: { category: 'length', factor: 0.3048, label: 'ft' },
  foot: { category: 'length', factor: 0.3048, label: 'ft' },
  feet: { category: 'length', factor: 0.3048, label: 'ft' },
  yd: { category: 'length', factor: 0.9144, label: 'yd' },
  yard: { category: 'length', factor: 0.9144, label: 'yards' },
  yards: { category: 'length', factor: 0.9144, label: 'yards' },
  mi: { category: 'length', factor: 1609.344, label: 'miles' },
  mile: { category: 'length', factor: 1609.344, label: 'miles' },
  miles: { category: 'length', factor: 1609.344, label: 'miles' },

  // Mass (kilograms)
  mg: { category: 'mass', factor: 1e-6, label: 'mg' },
  g: { category: 'mass', factor: 0.001, label: 'g' },
  gram: { category: 'mass', factor: 0.001, label: 'g' },
  grams: { category: 'mass', factor: 0.001, label: 'g' },
  kg: { category: 'mass', factor: 1, label: 'kg' },
  kilogram: { category: 'mass', factor: 1, label: 'kg' },
  kilograms: { category: 'mass', factor: 1, label: 'kg' },
  oz: { category: 'mass', factor: 0.028349523125, label: 'oz' },
  ounce: { category: 'mass', factor: 0.028349523125, label: 'oz' },
  ounces: { category: 'mass', factor: 0.028349523125, label: 'oz' },
  lb: { category: 'mass', factor: 0.45359237, label: 'lb' },
  lbs: { category: 'mass', factor: 0.45359237, label: 'lb' },
  pound: { category: 'mass', factor: 0.45359237, label: 'lb' },
  pounds: { category: 'mass', factor: 0.45359237, label: 'lb' },
  ton: { category: 'mass', factor: 907.18474, label: 'tons' },
  tons: { category: 'mass', factor: 907.18474, label: 'tons' },
  tonne: { category: 'mass', factor: 1000, label: 'tonnes' },
  tonnes: { category: 'mass', factor: 1000, label: 'tonnes' },

  // Temperature
  c: { category: 'temp', factor: 1, label: '°C' },
  celsius: { category: 'temp', factor: 1, label: '°C' },
  f: { category: 'temp', factor: 1, label: '°F' },
  fahrenheit: { category: 'temp', factor: 1, label: '°F' },
  k: { category: 'temp', factor: 1, label: 'K' },
  kelvin: { category: 'temp', factor: 1, label: 'K' },

  // Volume (liters)
  ml: { category: 'volume', factor: 0.001, label: 'mL' },
  l: { category: 'volume', factor: 1, label: 'L' },
  liter: { category: 'volume', factor: 1, label: 'L' },
  liters: { category: 'volume', factor: 1, label: 'L' },
  litre: { category: 'volume', factor: 1, label: 'L' },
  litres: { category: 'volume', factor: 1, label: 'L' },
  cup: { category: 'volume', factor: 0.2365882365, label: 'cups' },
  cups: { category: 'volume', factor: 0.2365882365, label: 'cups' },
  pt: { category: 'volume', factor: 0.473176473, label: 'pt' },
  pint: { category: 'volume', factor: 0.473176473, label: 'pints' },
  pints: { category: 'volume', factor: 0.473176473, label: 'pints' },
  qt: { category: 'volume', factor: 0.946352946, label: 'qt' },
  gal: { category: 'volume', factor: 3.785411784, label: 'gal' },
  gallon: { category: 'volume', factor: 3.785411784, label: 'gal' },
  gallons: { category: 'volume', factor: 3.785411784, label: 'gal' },
  floz: { category: 'volume', factor: 0.0295735295625, label: 'fl oz' },

  // Speed (m/s)
  mps: { category: 'speed', factor: 1, label: 'm/s' },
  'm/s': { category: 'speed', factor: 1, label: 'm/s' },
  kph: { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  kmh: { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  'km/h': { category: 'speed', factor: 1 / 3.6, label: 'km/h' },
  mph: { category: 'speed', factor: 0.44704, label: 'mph' },
  kt: { category: 'speed', factor: 0.514444, label: 'knots' },
  knots: { category: 'speed', factor: 0.514444, label: 'knots' },

  // Data (bytes, SI decimal for kb/mb/gb/tb and binary for kib/mib/gib/tib)
  b: { category: 'data', factor: 1, label: 'B' },
  bytes: { category: 'data', factor: 1, label: 'B' },
  kb: { category: 'data', factor: 1e3, label: 'KB' },
  mb: { category: 'data', factor: 1e6, label: 'MB' },
  gb: { category: 'data', factor: 1e9, label: 'GB' },
  tb: { category: 'data', factor: 1e12, label: 'TB' },
  kib: { category: 'data', factor: 1024, label: 'KiB' },
  mib: { category: 'data', factor: 1024 ** 2, label: 'MiB' },
  gib: { category: 'data', factor: 1024 ** 3, label: 'GiB' },
  tib: { category: 'data', factor: 1024 ** 4, label: 'TiB' },

  // Time (seconds)
  ms: { category: 'time', factor: 0.001, label: 'ms' },
  s: { category: 'time', factor: 1, label: 's' },
  sec: { category: 'time', factor: 1, label: 'sec' },
  secs: { category: 'time', factor: 1, label: 'sec' },
  second: { category: 'time', factor: 1, label: 'sec' },
  seconds: { category: 'time', factor: 1, label: 'sec' },
  min: { category: 'time', factor: 60, label: 'min' },
  mins: { category: 'time', factor: 60, label: 'min' },
  minute: { category: 'time', factor: 60, label: 'min' },
  minutes: { category: 'time', factor: 60, label: 'min' },
  h: { category: 'time', factor: 3600, label: 'h' },
  hr: { category: 'time', factor: 3600, label: 'hr' },
  hrs: { category: 'time', factor: 3600, label: 'hrs' },
  hour: { category: 'time', factor: 3600, label: 'hrs' },
  hours: { category: 'time', factor: 3600, label: 'hrs' },
  d: { category: 'time', factor: 86400, label: 'days' },
  day: { category: 'time', factor: 86400, label: 'days' },
  days: { category: 'time', factor: 86400, label: 'days' },
  wk: { category: 'time', factor: 604800, label: 'weeks' },
  week: { category: 'time', factor: 604800, label: 'weeks' },
  weeks: { category: 'time', factor: 604800, label: 'weeks' },
};

function convertTemp(value: number, fromKey: string, toKey: string): number {
  const f = fromKey[0].toLowerCase();
  const t = toKey[0].toLowerCase();
  const celsius = f === 'c' ? value : f === 'f' ? ((value - 32) * 5) / 9 : value - 273.15;
  return t === 'c' ? celsius : t === 'f' ? (celsius * 9) / 5 + 32 : celsius + 273.15;
}

export function evaluateUnitConversion(
  rawInput: string
): { result: string; copyValue: string; label: string } | null {
  const m = rawInput.match(
    /^\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([a-z/]+)\s+(?:in|to|as|->)\s*°?\s*([a-z/]+)\s*$/i
  );
  if (!m) return null;
  const amount = Number(m[1]);
  if (!Number.isFinite(amount)) return null;
  const fromKey = m[2].toLowerCase();
  const toKey = m[3].toLowerCase();
  const fromDef = UNIT_DEFS[fromKey];
  const toDef = UNIT_DEFS[toKey];
  if (!fromDef || !toDef || fromDef.category !== toDef.category) return null;

  const converted =
    fromDef.category === 'temp'
      ? convertTemp(amount, fromKey, toKey)
      : (amount * fromDef.factor) / toDef.factor;
  if (!Number.isFinite(converted)) return null;

  const formatted = formatCleanNumber(
    fromDef.category === 'temp' ? Number(converted.toFixed(2)) : Number(converted.toPrecision(6))
  );
  const full = `${formatted} ${toDef.label}`;
  return {
    result: full,
    copyValue: full,
    label: `${formatCleanNumber(amount)} ${fromDef.label} = ${full}`,
  };
}

// ------------------------------------------------------------------ Time Zone Converter

const TIMEZONE_ALIASES: Readonly<Record<string, { zone: string; label: string }>> = {
  utc: { zone: 'UTC', label: 'UTC' },
  gmt: { zone: 'Europe/London', label: 'London (GMT/BST)' },
  bst: { zone: 'Europe/London', label: 'London (BST)' },
  london: { zone: 'Europe/London', label: 'London' },
  uk: { zone: 'Europe/London', label: 'London' },
  paris: { zone: 'Europe/Paris', label: 'Paris' },
  berlin: { zone: 'Europe/Berlin', label: 'Berlin' },
  amsterdam: { zone: 'Europe/Amsterdam', label: 'Amsterdam' },
  zurich: { zone: 'Europe/Zurich', label: 'Zurich' },
  cet: { zone: 'Europe/Paris', label: 'CET' },
  cest: { zone: 'Europe/Paris', label: 'CEST' },
  ist: { zone: 'Asia/Kolkata', label: 'IST' },
  india: { zone: 'Asia/Kolkata', label: 'India (IST)' },
  mumbai: { zone: 'Asia/Kolkata', label: 'Mumbai' },
  delhi: { zone: 'Asia/Kolkata', label: 'Delhi' },
  bangalore: { zone: 'Asia/Kolkata', label: 'Bengaluru' },
  bengaluru: { zone: 'Asia/Kolkata', label: 'Bengaluru' },
  dubai: { zone: 'Asia/Dubai', label: 'Dubai' },
  singapore: { zone: 'Asia/Singapore', label: 'Singapore' },
  sgt: { zone: 'Asia/Singapore', label: 'SGT' },
  tokyo: { zone: 'Asia/Tokyo', label: 'Tokyo' },
  japan: { zone: 'Asia/Tokyo', label: 'Tokyo (JST)' },
  jst: { zone: 'Asia/Tokyo', label: 'JST' },
  seoul: { zone: 'Asia/Seoul', label: 'Seoul' },
  kst: { zone: 'Asia/Seoul', label: 'KST' },
  'hong kong': { zone: 'Asia/Hong_Kong', label: 'Hong Kong' },
  hkt: { zone: 'Asia/Hong_Kong', label: 'HKT' },
  sydney: { zone: 'Australia/Sydney', label: 'Sydney' },
  aest: { zone: 'Australia/Sydney', label: 'AEST' },
  aedt: { zone: 'Australia/Sydney', label: 'AEDT' },
  melbourne: { zone: 'Australia/Melbourne', label: 'Melbourne' },
  nyc: { zone: 'America/New_York', label: 'New York' },
  'new york': { zone: 'America/New_York', label: 'New York' },
  est: { zone: 'America/New_York', label: 'EST' },
  edt: { zone: 'America/New_York', label: 'EDT' },
  toronto: { zone: 'America/Toronto', label: 'Toronto' },
  chicago: { zone: 'America/Chicago', label: 'Chicago' },
  cst: { zone: 'America/Chicago', label: 'CST' },
  cdt: { zone: 'America/Chicago', label: 'CDT' },
  denver: { zone: 'America/Denver', label: 'Denver' },
  mst: { zone: 'America/Denver', label: 'MST' },
  mdt: { zone: 'America/Denver', label: 'MDT' },
  sf: { zone: 'America/Los_Angeles', label: 'San Francisco' },
  'san francisco': { zone: 'America/Los_Angeles', label: 'San Francisco' },
  la: { zone: 'America/Los_Angeles', label: 'Los Angeles' },
  'los angeles': { zone: 'America/Los_Angeles', label: 'Los Angeles' },
  seattle: { zone: 'America/Los_Angeles', label: 'Seattle' },
  vancouver: { zone: 'America/Vancouver', label: 'Vancouver' },
  pst: { zone: 'America/Los_Angeles', label: 'PST' },
  pdt: { zone: 'America/Los_Angeles', label: 'PDT' },
  brazil: { zone: 'America/Sao_Paulo', label: 'São Paulo' },
  'sao paulo': { zone: 'America/Sao_Paulo', label: 'São Paulo' },
};

function resolveTimezone(token: string): { zone: string; label: string } | null {
  const key = token.trim().toLowerCase().replace(/\s+/g, ' ');
  return TIMEZONE_ALIASES[key] ?? null;
}

function getZoneYmdHm(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

/** Resolves a wall clock hour/minute in `timeZone` on today's date in `timeZone` using Intl iteratively. */
function wallTimeToUtc(refNow: Date, timeZone: string, hour: number, minute: number): Date {
  const base = getZoneYmdHm(refNow, timeZone);
  const desiredUtcMs = Date.UTC(base.year, base.month - 1, base.day, hour, minute, 0);
  let guess = desiredUtcMs;
  for (let i = 0; i < 3; i++) {
    const got = getZoneYmdHm(new Date(guess), timeZone);
    const gotUtcMs = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute, 0);
    const delta = desiredUtcMs - gotUtcMs;
    if (delta === 0) break;
    guess += delta;
  }
  return new Date(guess);
}

export function evaluateTimezoneQuery(
  rawInput: string,
  now: Date = new Date()
): { result: string; copyValue: string; subtitle: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Pattern A: "time in tokyo" / "what time is it in tokyo"
  const nowMatch = trimmed.match(/^(?:what\s+)?time(?:\s+is\s+it)?\s+(?:in\s+)?([a-z\s]+)$/i);
  if (nowMatch) {
    const target = resolveTimezone(nowMatch[1]);
    if (!target) return null;
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: target.zone,
      hour: 'numeric',
      minute: '2-digit',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(now);
    return {
      result: formatted,
      copyValue: formatted,
      subtitle: `Local time in ${target.label}`,
    };
  }

  // Pattern B: "9pm ist in pst", "14:30 est to utc"
  const convMatch = trimmed.match(
    /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+([a-z\s]+?)\s+(?:in|to|->)\s+([a-z\s]+)$/i
  );
  if (!convMatch) return null;
  let hour = Number(convMatch[1]);
  const minute = convMatch[2] ? Number(convMatch[2]) : 0;
  const meridiem = convMatch[3]?.toLowerCase();
  if (minute < 0 || minute > 59) return null;
  if (meridiem === 'pm') {
    if (hour < 1 || hour > 12) return null;
    if (hour !== 12) hour += 12;
  } else if (meridiem === 'am') {
    if (hour < 1 || hour > 12) return null;
    if (hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  const fromTz = resolveTimezone(convMatch[4]);
  const toTz = resolveTimezone(convMatch[5]);
  if (!fromTz || !toTz) return null;

  const instant = wallTimeToUtc(now, fromTz.zone, hour, minute);
  const fromDate = getZoneYmdHm(instant, fromTz.zone);
  const toDate = getZoneYmdHm(instant, toTz.zone);
  const fromDay = Date.UTC(fromDate.year, fromDate.month - 1, fromDate.day);
  const toDay = Date.UTC(toDate.year, toDate.month - 1, toDate.day);
  const dayDiff = Math.round((toDay - fromDay) / 86_400_000);
  const dayNote = dayDiff === 1 ? ' (+1 day)' : dayDiff === -1 ? ' (-1 day)' : '';

  const formattedTime = new Intl.DateTimeFormat('en-US', {
    timeZone: toTz.zone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(instant);
  const srcTime = new Intl.DateTimeFormat('en-US', {
    timeZone: fromTz.zone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(instant);

  const result = `${formattedTime}${dayNote}`;
  return {
    result,
    copyValue: result,
    subtitle: `${srcTime} ${fromTz.label} in ${toTz.label}`,
  };
}

// ------------------------------------------------------------------ Site Shortcuts, Typo Fix, Commands, Tab Search, Clipboard, Notes

export function getAllSiteShortcuts(custom?: CustomSearchShortcut[]): SiteShortcut[] {
  const extra: SiteShortcut[] = (custom ?? []).map((c) => {
    let domain = '';
    try {
      domain = new URL(c.urlTemplate.replace('%s', 'x')).hostname.replace(/^www\./, '');
    } catch {
      domain = c.keyword;
    }
    return {
      keyword: c.keyword.toLowerCase(),
      aliases: domain ? [domain, `www.${domain}`] : undefined,
      name: c.name,
      domain: domain || c.keyword,
      urlTemplate: c.urlTemplate,
    };
  });
  return [...extra, ...BUILTIN_SITE_SHORTCUTS];
}

export function findSiteShortcut(
  rawToken: string,
  custom?: CustomSearchShortcut[]
): SiteShortcut | null {
  const token = rawToken.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!token) return null;
  for (const s of getAllSiteShortcuts(custom)) {
    if (s.keyword === token || s.aliases?.includes(token)) {
      return s;
    }
  }
  return null;
}

export function buildSiteShortcutUrl(shortcut: SiteShortcut, query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return `https://${shortcut.domain}`;
  return shortcut.urlTemplate.replace(/%s/g, encodeURIComponent(trimmed));
}

function damerauLevenshtein(a: string, b: string): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > 3) return 99;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[n][m];
}

/** Suggests a corrected domain (`Did you mean google.com?`), preferring user history first. */
export function findTypoDomainSuggestion(
  rawInput: string,
  historyHosts: readonly string[] = []
): { domain: string; url: string; fromHistory: boolean } | null {
  const clean = rawInput
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '');
  if (!clean || /\s/.test(clean) || clean.includes('/') || clean.includes(':')) return null;
  if (!clean.includes('.') || clean.length < 5) return null;
  if (/^\d+(?:\.\d+)+$/.test(clean) || clean.endsWith('.local') || clean === 'localhost') return null;

  const seen = new Set<string>();
  const candidates: { domain: string; fromHistory: boolean }[] = [];
  for (const h of historyHosts) {
    const norm = h.trim().toLowerCase().replace(/^www\./, '');
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      candidates.push({ domain: norm, fromHistory: true });
    }
  }
  for (const d of POPULAR_DOMAINS) {
    if (!seen.has(d)) {
      seen.add(d);
      candidates.push({ domain: d, fromHistory: false });
    }
  }

  // Exact known host -> no typo suggestion needed.
  if (seen.has(clean)) return null;

  let best: { domain: string; fromHistory: boolean; dist: number } | null = null;
  for (const cand of candidates) {
    const maxDist = cand.domain.length <= 7 ? 1 : 2;
    const d = damerauLevenshtein(clean, cand.domain);
    if (d > 0 && d <= maxDist) {
      if (
        !best ||
        d < best.dist ||
        (d === best.dist && cand.fromHistory && !best.fromHistory)
      ) {
        best = { domain: cand.domain, fromHistory: cand.fromHistory, dist: d };
      }
    }
  }

  return best ? { domain: best.domain, url: `https://${best.domain}`, fromHistory: best.fromHistory } : null;
}

export function extractClipboardUrl(text: string | null | undefined): { url: string; label: string } | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s\r\n]/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) return null;
    const host = parsed.hostname.replace(/^www\./, '');
    const rest = parsed.pathname === '/' && !parsed.search ? '' : `${parsed.pathname}${parsed.search}`;
    const combined = `${host}${rest}`;
    const display = combined.length > 46 ? `${combined.slice(0, 45)}…` : combined;
    return { url: parsed.toString(), label: display };
  } catch {
    return null;
  }
}

export function fuzzyMatchCommands(rawQuery: string): SericaCommandDef[] {
  const q = rawQuery.replace(/^>\s*/, '').trim().toLowerCase();
  if (!q) return [...SERICA_COMMANDS];
  const scored: { cmd: SericaCommandDef; score: number }[] = [];
  for (const cmd of SERICA_COMMANDS) {
    const hay = `${cmd.label.toLowerCase()} ${cmd.keywords}`;
    if (cmd.label.toLowerCase().startsWith(q)) {
      scored.push({ cmd, score: 100 });
      continue;
    }
    const words = q.split(/\s+/).filter(Boolean);
    if (words.every((w) => hay.includes(w))) {
      scored.push({ cmd, score: 70 });
      continue;
    }
    // Subsequence fallback across label
    let qi = 0;
    for (let i = 0; i < hay.length && qi < q.length; i++) {
      if (hay[i] === q[qi]) qi++;
    }
    if (qi === q.length) {
      scored.push({ cmd, score: 30 });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.cmd);
}

export function filterTabsForSearch(
  rawQuery: string,
  tabs: readonly TabState[],
  spaces: readonly Space[],
  detachedTabs: readonly string[] = []
): { tab: TabState; spaceName?: string; inOtherWindow: boolean }[] {
  const q = rawQuery.replace(/^@\s*/, '').trim().toLowerCase();
  const spaceMap = new Map(spaces.map((s) => [s.id, s.name]));
  const detachedSet = new Set(detachedTabs);

  const list = tabs
    .filter((t) => !q || (t.title || '').toLowerCase().includes(q) || (t.url || '').toLowerCase().includes(q))
    .slice(0, 10)
    .map((tab) => ({
      tab,
      spaceName: spaceMap.get(tab.spaceId),
      inOtherWindow: detachedSet.has(tab.id),
    }));

  return list;
}

const SCRATCH_NOTES_STORAGE_KEY = 'serica_scratch_notes_v1';

export function loadScratchNotes(): ScratchNote[] {
  try {
    const raw = typeof globalThis.localStorage !== 'undefined'
      ? globalThis.localStorage.getItem(SCRATCH_NOTES_STORAGE_KEY)
      : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n): n is ScratchNote =>
        Boolean(n && typeof n.id === 'string' && typeof n.text === 'string' && typeof n.createdAt === 'number')
    );
  } catch {
    return [];
  }
}

export function persistScratchNotes(notes: ScratchNote[]): void {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(SCRATCH_NOTES_STORAGE_KEY, JSON.stringify(notes.slice(0, 100)));
    }
  } catch {
    // ignore storage failures
  }
}

export function parseNoteQuery(rawInput: string): { kind: 'save'; text: string } | { kind: 'list' } | null {
  const trimmed = rawInput.trimStart();
  if (!/^note:/i.test(trimmed)) return null;
  const text = trimmed.slice(5).trim();
  return text ? { kind: 'save', text } : { kind: 'list' };
}

export function formatScratchNotesExport(notes: readonly ScratchNote[]): string {
  return notes
    .map((n) => `[${new Date(n.createdAt).toISOString().slice(0, 16).replace('T', ' ')}] ${n.text}`)
    .join('\n');
}

export function normalizeDirectNavigation(raw: string, searchEngine: SearchEngineId): string {
  const trimmed = raw.trim();
  if (/^browser:\/\//i.test(trimmed)) return `serica://${trimmed.slice('browser://'.length).toLowerCase()}`;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) return trimmed;
  if (!/\s/.test(trimmed) && (trimmed.includes('.') || trimmed === 'localhost' || trimmed.startsWith('localhost:'))) {
    return `https://${trimmed}`;
  }
  return buildSearchUrl(searchEngine, trimmed);
}
