import { IS_MAC } from '../../shared/platform';
import { DEFAULT_SETTINGS } from '../../shared/settings';
import type { BrowserSettings } from '../../types';

/** Section ids are URL slugs (serica://settings/<id>); labels can change, ids stay. */
export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'tabs'
  | 'privacy'
  | 'ai'
  | 'media'
  | 'extensions'
  | 'performance'
  | 'shortcuts'
  | 'about';

export const SETTINGS_SECTIONS: readonly { id: SettingsSectionId; label: string }[] = Object.freeze([
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'tabs', label: 'Sidebar & tabs' },
  { id: 'privacy', label: 'Privacy & Shields' },
  { id: 'ai', label: 'AI' },
  { id: 'media', label: 'Media' },
  { id: 'extensions', label: 'Extensions' },
  { id: 'performance', label: 'Performance' },
  { id: 'shortcuts', label: 'Keyboard' },
  { id: 'about', label: 'About' },
]);

export interface SettingsSearchItem {
  id: string;
  section: SettingsSectionId;
  sectionLabel: string;
  title: string;
  description?: string;
  keywords: string;
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchItem[] = Object.freeze([
  { id: 'general.startup', section: 'general', sectionLabel: 'General', title: 'On startup', description: 'Restore your last session or open a clean New Tab', keywords: 'startup restore session launch new tab' },
  { id: 'general.default', section: 'general', sectionLabel: 'General', title: 'Default browser', description: 'Open external links from other apps in Serica', keywords: 'default browser links system' },
  { id: 'general.downloadsPath', section: 'general', sectionLabel: 'General', title: 'Save to', description: 'Where downloads go', keywords: 'downloads location downloads folder save directory path' },
  { id: 'general.askWhereToSave', section: 'general', sectionLabel: 'General', title: 'Ask where to save each file', description: 'Choose a filename and folder before starting a download', keywords: 'ask save dialog prompt downloads' },
  { id: 'general.displayName', section: 'general', sectionLabel: 'General', title: 'Your name', description: 'Used in the new-tab greeting', keywords: 'name profile greeting' },
  { id: 'general.import', section: 'general', sectionLabel: 'General', title: 'Import browser data', description: 'Bring bookmarks, history, and passwords from another browser', keywords: 'import chrome edge brave firefox' },
  { id: 'general.setup', section: 'general', sectionLabel: 'General', title: 'Run setup again', description: 'Your name, colours and imports, step by step', keywords: 'setup onboarding welcome first run again replay' },

  { id: 'appearance.theme', section: 'appearance', sectionLabel: 'Appearance', title: 'Theme', description: 'Follow the system, lock to Light or Dark, or switch at set times', keywords: 'theme light dark auto mode scheduled schedule time night day' },
  { id: 'appearance.accent', section: 'appearance', sectionLabel: 'Appearance', title: 'Accent colour', description: 'Highlight tint for focus rings, active controls, and links', keywords: 'accent color colour cobalt slate sage amber rose custom picker wheel eyedropper hex rgb oklch swatch recent lightness' },
  { id: 'appearance.themes', section: 'appearance', sectionLabel: 'Appearance', title: 'Themes', description: 'Built-in looks, and themes as .serica-theme.json files', keywords: 'theme preset ember paper midnight sage mono import export file share' },
  { id: 'appearance.background', section: 'appearance', sectionLabel: 'Appearance', title: 'Window background', description: 'Behind the sidebar: plain, a colour, a gradient or a picture', keywords: 'background wallpaper picture image photo gradient solid colour blur dim space' },
  { id: 'appearance.topbar', section: 'appearance', sectionLabel: 'Appearance', title: 'Top bar mode', description: 'Full, Slim (32px), or Hidden (Ctrl+Shift+B)', keywords: 'topbar full slim hidden navigation bar' },
  { id: 'appearance.tabLayout', section: 'appearance', sectionLabel: 'Appearance', title: 'Tab layout', description: 'Vertical docked sidebar or horizontal tab strip across the top', keywords: 'sidebar top tabs layout docked' },
  { id: 'appearance.sidebarSide', section: 'appearance', sectionLabel: 'Appearance', title: 'Sidebar position', description: 'Dock the sidebar on the left or right edge of the window', keywords: 'sidebar position side left right dock' },
  { id: 'appearance.autoHide', section: 'appearance', sectionLabel: 'Appearance', title: 'Hide sidebar automatically', description: 'The sidebar slides away and comes back at the edge', keywords: 'autohide auto hide sidebar collapse peek' },
  { id: 'appearance.density', section: 'appearance', sectionLabel: 'Appearance', title: 'Interface density', description: 'Comfortable, Compact or Spacious chrome spacing', keywords: 'density compact comfortable spacious spacing' },
  { id: 'appearance.fonts', section: 'appearance', sectionLabel: 'Appearance', title: 'Fonts', description: 'Interface font, and the font for code and addresses', keywords: 'font typeface typography geist fira outfit system mono monospace code' },
  { id: 'appearance.radius', section: 'appearance', sectionLabel: 'Appearance', title: 'Corner radius', description: 'Square to round corners on panels, menus and buttons', keywords: 'corner radius rounded square round' },
  { id: 'appearance.textScale', section: 'appearance', sectionLabel: 'Appearance', title: 'Text size', description: 'Scale UI text and default page zoom', keywords: 'zoom font text scale size' },
  { id: 'appearance.homeClock', section: 'appearance', sectionLabel: 'Appearance', title: 'Clock', description: 'The time at the top of a new tab', keywords: 'clock time new tab homescreen home' },
  { id: 'appearance.homeSolar', section: 'appearance', sectionLabel: 'Appearance', title: 'Solar system', description: 'Your spaces as planets behind a new tab', keywords: 'solaris solar system planets space backdrop new tab homescreen home' },
  { id: 'appearance.homeShields', section: 'appearance', sectionLabel: 'Appearance', title: 'Shields line', description: 'Trackers blocked this week, at the foot of a new tab', keywords: 'shields trackers blocked line new tab homescreen home' },
  { id: 'appearance.reduceMotion', section: 'appearance', sectionLabel: 'Appearance', title: 'Motion', description: 'Full, Reduced (quick fades) or Off', keywords: 'reduce motion animation accessibility off reduced full' },

  { id: 'search.engine', section: 'general', sectionLabel: 'General', title: 'Default search engine', description: 'Used when searching from the new-tab or address bar', keywords: 'google perplexity kagi duckduckgo bing brave yahoo' },
  { id: 'search.suggestions', section: 'general', sectionLabel: 'General', title: 'Suggestions', description: 'Pages you have visited and open tabs, as you type', keywords: 'show search history url suggestions autocomplete omnibox' },
  { id: 'search.qol.recentlyClosed', section: 'general', sectionLabel: 'General', title: 'Recently closed tabs helper', description: 'Show up to three closed tabs when focusing an empty bar', keywords: 'qol recently closed reopen shift delete' },
  { id: 'search.qol.clipboardUrl', section: 'general', sectionLabel: 'General', title: 'Clipboard URL offer', description: 'Offer to open a link copied in the last 2 minutes on focus', keywords: 'qol clipboard copied link' },
  { id: 'search.qol.inlineAnswers', section: 'general', sectionLabel: 'General', title: 'Inline math, units & time zones', description: 'Compute = 24*7, unit conversions, and world clocks locally', keywords: 'qol calculator math unit convert timezone' },
  { id: 'search.qol.tabSearch', section: 'general', sectionLabel: 'General', title: 'Tab search (@)', description: 'Type @ in the bar to jump to open tabs across windows', keywords: 'qol @ tab search switch' },
  { id: 'search.qol.commands', section: 'general', sectionLabel: 'General', title: 'Command palette (>)', description: 'Type > in the bar to run browser commands', keywords: 'qol > command palette' },
  { id: 'search.qol.siteShortcuts', section: 'general', sectionLabel: 'General', title: 'Site search shortcuts', description: 'Type yt + Tab or add custom %s site search keywords', keywords: 'qol site shortcuts tab search custom' },
  { id: 'search.qol.typoFix', section: 'general', sectionLabel: 'General', title: 'Typo-safe domain suggestions', description: 'Suggest corrections such as google.com for domain typos', keywords: 'qol typo domain spell did you mean' },
  { id: 'search.qol.scratchNotes', section: 'general', sectionLabel: 'General', title: 'Scratch pad (note:)', description: 'Save local plain-text notes directly from the search bar', keywords: 'qol note scratch pad export' },

  { id: 'tabs.newTabStyle', section: 'tabs', sectionLabel: 'Sidebar & tabs', title: 'New tab', description: 'What Ctrl+T opens', keywords: 'command bar behavior new tab ctrl+t floating page' },
  { id: 'tabs.hoverPreviews', section: 'tabs', sectionLabel: 'Sidebar & tabs', title: 'Tab hover previews', description: 'Show thumbnail preview card when pointing at a background tab', keywords: 'tab hover preview thumbnail card' },
  { id: 'tabs.closeFocus', section: 'tabs', sectionLabel: 'Sidebar & tabs', title: 'When closing the active tab', description: 'Focus the next adjacent tab or the most recently active tab', keywords: 'close tab adjacent recent focus' },
  { id: 'tabs.archive', section: 'tabs', sectionLabel: 'Sidebar & tabs', title: 'Archive inactive Today tabs', description: 'Move older unused Today tabs into the archive', keywords: 'archive sweep old tabs' },
  { id: 'media.pip', section: 'media', sectionLabel: 'Media', title: 'Automatic video mini player', description: 'Open picture-in-picture when switching away from playing video', keywords: 'pip picture in picture video' },
  { id: 'tabs.pdfDark', section: 'tabs', sectionLabel: 'Sidebar & tabs', title: 'Dark mode PDFs', description: 'Invert bright PDF backgrounds when using dark theme', keywords: 'pdf dark mode invert' },

  { id: 'privacy.shields', section: 'privacy', sectionLabel: 'Privacy & Shields', title: 'Shields', description: 'Blocks ads, trackers and fingerprinting', keywords: 'tracker ad blocker tracking protection shields adblock trackers fingerprint' },
  { id: 'privacy.cookies', section: 'privacy', sectionLabel: 'Privacy & Shields', title: 'Cookies & site data', description: 'Clear cookies on exit, protect signed-in domains, and inspect cookies', keywords: 'cookies exit whitelist delete site data' },
  ...(IS_MAC ? [{ id: 'privacy.passwords', section: 'privacy' as const, sectionLabel: 'Privacy & Shields', title: 'Saved passwords', description: 'Sign-ins Serica saved, and forgetting one', keywords: 'passwords logins accounts keychain' }] : []),
  { id: 'privacy.permissions', section: 'privacy', sectionLabel: 'Privacy & Shields', title: 'Site permissions', description: 'Manage remembered camera, microphone, and location decisions', keywords: 'permissions camera microphone location notifications' },
  { id: 'privacy.clear', section: 'privacy', sectionLabel: 'Privacy & Shields', title: 'Clear browsing data', description: 'Delete recent browsing history with inline confirmation', keywords: 'clear history delete browsing data' },
  { id: 'privacy.tunnel', section: 'privacy', sectionLabel: 'Privacy & Shields', title: 'Privacy tunnel', description: 'Encrypted DNS, a proxy or Tor, with a kill switch', keywords: 'dns over https vpn doh proxy tor kill switch' },

  { id: 'ai.panel', section: 'ai', sectionLabel: 'AI', title: 'AI panel', description: 'Claude, ChatGPT or local AI beside the page (Ctrl+Shift+A)', keywords: 'side ai claude chatgpt assistant drawer' },
  { id: 'ai.preferred', section: 'ai', sectionLabel: 'AI', title: 'Preferred AI', description: 'The assistant the AI panel opens and page summaries go to', keywords: 'ai claude chatgpt gemini perplexity ollama custom preferred assistant' },
  { id: 'ai.summary', section: 'ai', sectionLabel: 'AI', title: 'Send page summary', description: 'Off, on Ctrl+Shift+S, or automatically on page load', keywords: 'ai summary summarize page automatic ctrl shift s' },
  { id: 'ai.mcp', section: 'ai', sectionLabel: 'AI', title: 'Local MCP server', description: 'Let local agents connect over loopback with a token', keywords: 'mcp server token local agents' },

  { id: 'extensions.list', section: 'extensions', sectionLabel: 'Extensions', title: 'Installed extensions', description: 'Turn extensions on or off and pin them to the top bar', keywords: 'extensions add-ons pin top bar toolbar chrome web store' },

  { id: 'performance.memorySaver', section: 'performance', sectionLabel: 'Performance', title: 'Memory saver', description: 'Sleep inactive background tabs and keep never-sleep exceptions', keywords: 'memory saver sleep inactive tabs ram never sleep' },
  { id: 'performance.live', section: 'performance', sectionLabel: 'Performance', title: 'Live processes & tabs', description: 'Inspect real-time browser memory and CPU per process or tab', keywords: 'live metrics memory cpu task manager sleep end process' },
  { id: 'performance.hwAccel', section: 'performance', sectionLabel: 'Performance', title: 'Hardware acceleration', description: 'Use GPU compositing when available (relaunch to apply)', keywords: 'gpu hardware acceleration graphics relaunch' },
  { id: 'performance.reduceEffects', section: 'performance', sectionLabel: 'Performance', title: 'Reduce effects', description: 'Fewer costly effects (blur, glow, smooth canvases) on slower computers', keywords: 'reduce effects low end slow computer blur glow performance tier' },
  { id: 'performance.preload', section: 'performance', sectionLabel: 'Performance', title: 'Preload pages', description: 'Preconnect or prefetch likely links for faster navigation', keywords: 'preload preconnect prefetch speed' },
  { id: 'performance.smoothScroll', section: 'performance', sectionLabel: 'Performance', title: 'Smooth scrolling', description: 'Animate scroll wheel steps cleanly (relaunch to apply)', keywords: 'smooth scrolling scroll' },

  { id: 'shortcuts.list', section: 'shortcuts', sectionLabel: 'Keyboard', title: 'Keyboard shortcuts', description: 'Search, click to rebind, and detect conflicting hotkeys', keywords: 'shortcuts keybindings hotkeys rebind conflict' },

  { id: 'about.updates', section: 'about', sectionLabel: 'About', title: 'Version & updates', description: 'Current build version and update check', keywords: 'version update about serica' },
  { id: 'about.changelog', section: 'about', sectionLabel: 'About', title: 'Changelog', description: 'What changed in each version, on serica.live', keywords: 'changelog release notes whats new version history' },
  { id: 'about.credits', section: 'about', sectionLabel: 'About', title: 'Open-source credits & licenses', description: 'Third-party components bundled in Serica', keywords: 'credits licenses open source' },
]);

export function parseSettingsUrl(url?: string | null): SettingsSectionId {
  if (!url) return 'general';
  const clean = url.trim().toLowerCase();
  const match = clean.match(/^(?:serica|browser|neutrino):\/\/settings(?:\/([a-z0-9-]+))?/);
  const slug = match?.[1];
  if (slug && SETTINGS_SECTIONS.some((s) => s.id === slug)) {
    return slug as SettingsSectionId;
  }
  return 'general';
}

/**
 * The row a deep link points at: serica://settings/appearance#accent ->
 * 'appearance.accent'. A bare name matches any row ending in it
 * (#engine -> 'search.engine'), so links survive rows moving between sections.
 */
export function settingsAnchorRow(url?: string | null): string | null {
  const hash = url?.split('#')[1]?.trim().toLowerCase();
  if (!hash) return null;
  const section = parseSettingsUrl(url);
  const rows = [...SETTINGS_SEARCH_INDEX.map((r) => r.id), ...Object.keys(ROW_KEYS)];
  const lower = (id: string) => id.toLowerCase();
  return (
    rows.find((id) => lower(id) === `${section}.${hash}` || lower(id) === hash) ??
    rows.find((id) => lower(id).endsWith(`.${hash}`)) ??
    null
  );
}

export function buildSettingsUrl(section: SettingsSectionId): string {
  return section === 'general' ? 'serica://settings' : `serica://settings/${section}`;
}

export function isSettingsUrl(url?: string | null): boolean {
  if (!url) return false;
  return /^(?:serica|browser|neutrino):\/\/settings(?:\/|$)/i.test(url.trim());
}

export function searchSettingsRows(rawQuery: string): SettingsSearchItem[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/).filter(Boolean);
  return SETTINGS_SEARCH_INDEX.filter((item) => {
    const hay = `${item.sectionLabel} ${item.title} ${item.description ?? ''} ${item.keywords}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function splitHighlightSegments(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim();
  if (!q) return [{ text, hit: false }];
  const tokens = Array.from(new Set(q.split(/\s+/).filter((t) => t.length > 0)))
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!tokens.length) return [{ text, hit: false }];
  const re = new RegExp(`(${tokens.join('|')})`, 'gi');
  const parts = text.split(re);
  return parts
    .filter((p) => p.length > 0)
    .map((part) => ({
      text: part,
      hit: tokens.some((tok) => new RegExp(`^${tok}$`, 'i').test(part)),
    }));
}

/**
 * The saved keys behind each settings row, for its "changed from default"
 * dot and its reset. 'a.b' is field b of key a. Rows with no default (lists
 * you build, actions) are not here.
 */
export const ROW_KEYS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'general.startup': ['startupBehavior'],
  'general.downloadsPath': ['downloadsPath'],
  'general.askWhereToSave': ['askWhereToSave'],
  'search.engine': ['searchEngine'],
  'search.suggestions': ['searchSuggestions'],
  'search.qol.recentlyClosed': ['searchBarQol.recentlyClosed'],
  'search.qol.clipboardUrl': ['searchBarQol.clipboardUrl'],
  'search.qol.inlineAnswers': ['searchBarQol.inlineAnswers'],
  'search.qol.tabSearch': ['searchBarQol.tabSearch'],
  'search.qol.commands': ['searchBarQol.commands'],
  'search.qol.siteShortcuts': ['searchBarQol.siteShortcuts'],
  'search.qol.typoFix': ['searchBarQol.typoFix'],
  'search.qol.scratchNotes': ['searchBarQol.scratchNotes'],
  'appearance.theme': ['themeMode', 'themeSchedule'],
  'appearance.background': ['homeBackground', 'spaceBackgrounds'],
  'appearance.accent': ['accentPreset', 'accentCustom'],
  'appearance.topbar': ['topBarMode'],
  'appearance.tabLayout': ['tabLayout'],
  'appearance.sidebarSide': ['sidebarPosition'],
  'appearance.autoHide': ['sidebarAutoHide'],
  'appearance.density': ['interfaceDensity'],
  'appearance.radius': ['cornerRadius'],
  'appearance.fonts': ['uiFont', 'monoFont'],
  'appearance.textScale': ['textScale'],
  'appearance.reduceMotion': ['motionMode', 'reduceMotion'],
  'appearance.homeClock': ['homeClock'],
  'appearance.homeShields': ['homeShieldsLine'],
  'appearance.homeSolar': ['homeSolar'],
  'tabs.newTabStyle': ['newTabStyle'],
  'tabs.hoverPreviews': ['tabHoverPreviews'],
  'tabs.closeFocus': ['closeTabFocus'],
  'tabs.archive': ['archiveIntervalHours'],
  'tabs.pdfDark': ['pdfDarkMode'],
  'media.pip': ['autoPictureInPicture'],
  'privacy.shields': ['adblockEnabled'],
  'privacy.thirdPartyCookies': ['blockThirdPartyCookies'],
  'privacy.clearCookiesOnExit': ['clearCookiesOnExit', 'cookieKeepSites'],
  'ai.mcp': ['mcpServerEnabled'],
  'ai.preferred': ['preferredAi', 'preferredAiUrl'],
  'ai.summary': ['pageSummaryMode'],
  'extensions.list': ['pinnedExtensions'],
  'performance.memorySaver': ['zenSleepEnabled'],
  'performance.sleepAfter': ['tabSleepMinutes'],
  'performance.neverSleep': ['neverSleepSites'],
  'performance.hwAccel': ['hardwareAcceleration'],
  'performance.reduceEffects': ['reducedEffectsMode'],
  'performance.preload': ['preloadMode'],
  'performance.smoothScroll': ['smoothScrolling'],
  'shortcuts.list': ['customShortcuts'],
});

/** Defaults for saved keys the UI's DEFAULT_SETTINGS does not list. */
const EXTRA_DEFAULTS: Readonly<Record<string, unknown>> = Object.freeze({ mcpServerEnabled: false });

type Settingsish = Partial<BrowserSettings> & Record<string, unknown>;

function valueAt(obj: Settingsish, path: string): unknown {
  const [key, field] = path.split('.');
  const v = obj[key];
  return field ? (v as Record<string, unknown> | undefined)?.[field] : v;
}

const defaultAt = (path: string): unknown =>
  path.includes('.') || path in DEFAULT_SETTINGS ? valueAt(DEFAULT_SETTINGS as Settingsish, path) : EXTRA_DEFAULTS[path];

/** The section a row is shown in (search rows live in General). */
export function rowSection(id: string): SettingsSectionId {
  const hit = SETTINGS_SEARCH_INDEX.find((r) => r.id === id);
  if (hit) return hit.section;
  return (id.startsWith('search.') ? 'general' : id.split('.')[0]) as SettingsSectionId;
}

export function isRowChanged(settings: Settingsish, id: string): boolean {
  // A key that was never saved holds its default.
  return (ROW_KEYS[id] ?? []).some(
    (path) => JSON.stringify(valueAt(settings, path) ?? defaultAt(path) ?? null) !== JSON.stringify(defaultAt(path) ?? null)
  );
}

/** The patch that puts rows back to their defaults; null removes a key that has none. */
export function resetPatch(settings: Settingsish, ids: readonly string[]): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const id of ids) {
    for (const path of ROW_KEYS[id] ?? []) {
      const [key, field] = path.split('.');
      const def = defaultAt(path) ?? null;
      if (field) {
        const base = (patch[key] ?? settings[key] ?? {}) as Record<string, unknown>;
        patch[key] = { ...base, [field]: def };
      } else {
        patch[key] = def;
      }
    }
  }
  return patch;
}

/** The patch that undoes `patch`: the current values of the keys it changes. */
export function undoPatch(settings: Settingsish, patch: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(patch).map((k) => [k, settings[k] ?? null]));
}

export const sectionRows = (section: SettingsSectionId): string[] => Object.keys(ROW_KEYS).filter((id) => rowSection(id) === section);
