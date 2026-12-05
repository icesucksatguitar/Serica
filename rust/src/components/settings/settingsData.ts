export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'search'
  | 'tabs'
  | 'privacy'
  | 'ai'
  | 'performance'
  | 'shortcuts'
  | 'about';

export const SETTINGS_SECTIONS: readonly { id: SettingsSectionId; label: string }[] = Object.freeze([
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'search', label: 'Search' },
  { id: 'tabs', label: 'Tabs' },
  { id: 'privacy', label: 'Privacy & security' },
  { id: 'ai', label: 'AI' },
  { id: 'performance', label: 'Performance' },
  { id: 'shortcuts', label: 'Shortcuts' },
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
  { id: 'general.downloadsPath', section: 'general', sectionLabel: 'General', title: 'Downloads location', description: 'Folder where downloaded files are saved', keywords: 'downloads folder save directory path' },
  { id: 'general.askWhereToSave', section: 'general', sectionLabel: 'General', title: 'Ask where to save each file', description: 'Choose a filename and folder before starting a download', keywords: 'ask save dialog prompt downloads' },
  { id: 'general.displayName', section: 'general', sectionLabel: 'General', title: 'Your name', description: 'Used in the new-tab greeting', keywords: 'name profile greeting' },
  { id: 'general.import', section: 'general', sectionLabel: 'General', title: 'Import browser data', description: 'Bring bookmarks, history, and passwords from another browser', keywords: 'import chrome edge brave firefox' },

  { id: 'appearance.theme', section: 'appearance', sectionLabel: 'Appearance', title: 'Theme', description: 'Follow system appearance or lock to Light or Dark', keywords: 'theme light dark auto mode' },
  { id: 'appearance.accent', section: 'appearance', sectionLabel: 'Appearance', title: 'Accent color', description: 'Highlight tint for focus rings, active controls, and links', keywords: 'accent color cobalt slate sage amber rose custom picker' },
  { id: 'appearance.festive', section: 'appearance', sectionLabel: 'Appearance', title: 'Festive', description: 'A Santa hat on the icon and holiday surprises in December', keywords: 'christmas holiday festive santa winter' },
  { id: 'appearance.topbar', section: 'appearance', sectionLabel: 'Appearance', title: 'Top bar mode', description: 'Full, Slim (32px), or Hidden (Ctrl+Shift+B)', keywords: 'topbar full slim hidden navigation bar' },
  { id: 'appearance.tabLayout', section: 'appearance', sectionLabel: 'Appearance', title: 'Tab layout', description: 'Vertical docked sidebar or horizontal tab strip across the top', keywords: 'sidebar top tabs layout docked' },
  { id: 'appearance.sidebarSide', section: 'appearance', sectionLabel: 'Appearance', title: 'Sidebar position', description: 'Dock the sidebar on the left or right edge of the window', keywords: 'sidebar position side left right dock' },
  { id: 'appearance.density', section: 'appearance', sectionLabel: 'Appearance', title: 'Interface density', description: 'Comfortable or Compact chrome spacing', keywords: 'density compact comfortable spacing' },
  { id: 'appearance.textScale', section: 'appearance', sectionLabel: 'Appearance', title: 'Text size', description: 'Scale UI text and default page zoom', keywords: 'zoom font text scale size' },
  { id: 'appearance.reduceMotion', section: 'appearance', sectionLabel: 'Appearance', title: 'Reduce motion', description: 'Replace movement and springs with brief opacity fades', keywords: 'reduce motion animation accessibility' },

  { id: 'search.engine', section: 'search', sectionLabel: 'Search', title: 'Default search engine', description: 'Used when searching from the new-tab or address bar', keywords: 'google perplexity kagi duckduckgo bing brave yahoo' },
  { id: 'search.suggestions', section: 'search', sectionLabel: 'Search', title: 'Show search & history suggestions', description: 'Suggest matching history URLs and search queries as you type', keywords: 'suggestions autocomplete omnibox' },
  { id: 'search.qol.recentlyClosed', section: 'search', sectionLabel: 'Search', title: 'Recently closed tabs helper', description: 'Show up to three closed tabs when focusing an empty bar', keywords: 'qol recently closed reopen shift delete' },
  { id: 'search.qol.clipboardUrl', section: 'search', sectionLabel: 'Search', title: 'Clipboard URL offer', description: 'Offer to open a link copied in the last 2 minutes on focus', keywords: 'qol clipboard copied link' },
  { id: 'search.qol.inlineAnswers', section: 'search', sectionLabel: 'Search', title: 'Inline math, units & time zones', description: 'Compute = 24*7, unit conversions, and world clocks locally', keywords: 'qol calculator math unit convert timezone' },
  { id: 'search.qol.tabSearch', section: 'search', sectionLabel: 'Search', title: 'Tab search (@)', description: 'Type @ in the bar to jump to open tabs across windows', keywords: 'qol @ tab search switch' },
  { id: 'search.qol.commands', section: 'search', sectionLabel: 'Search', title: 'Command palette (>)', description: 'Type > in the bar to run browser commands', keywords: 'qol > command palette' },
  { id: 'search.qol.siteShortcuts', section: 'search', sectionLabel: 'Search', title: 'Site search shortcuts', description: 'Type yt + Tab or add custom %s site search keywords', keywords: 'qol site shortcuts tab search custom' },
  { id: 'search.qol.typoFix', section: 'search', sectionLabel: 'Search', title: 'Typo-safe domain suggestions', description: 'Suggest corrections such as google.com for domain typos', keywords: 'qol typo domain spell did you mean' },
  { id: 'search.qol.scratchNotes', section: 'search', sectionLabel: 'Search', title: 'Scratch pad (note:)', description: 'Save local plain-text notes directly from the search bar', keywords: 'qol note scratch pad export' },

  { id: 'tabs.newTabStyle', section: 'tabs', sectionLabel: 'Tabs', title: 'New tab behavior', description: 'Open a New Tab page immediately or use the floating command bar', keywords: 'new tab ctrl+t floating page' },
  { id: 'tabs.hoverPreviews', section: 'tabs', sectionLabel: 'Tabs', title: 'Tab hover previews', description: 'Show thumbnail preview card when pointing at a background tab', keywords: 'tab hover preview thumbnail card' },
  { id: 'tabs.closeFocus', section: 'tabs', sectionLabel: 'Tabs', title: 'When closing the active tab', description: 'Focus the next adjacent tab or the most recently active tab', keywords: 'close tab adjacent recent focus' },
  { id: 'tabs.archive', section: 'tabs', sectionLabel: 'Tabs', title: 'Archive inactive Today tabs', description: 'Move older unused Today tabs into the archive', keywords: 'archive sweep old tabs' },
  { id: 'tabs.pip', section: 'tabs', sectionLabel: 'Tabs', title: 'Automatic video mini player', description: 'Open picture-in-picture when switching away from playing video', keywords: 'pip picture in picture video' },
  { id: 'tabs.pdfDark', section: 'tabs', sectionLabel: 'Tabs', title: 'Dark mode PDFs', description: 'Invert bright PDF backgrounds when using dark theme', keywords: 'pdf dark mode invert' },

  { id: 'privacy.shields', section: 'privacy', sectionLabel: 'Privacy & security', title: 'Shields tracker & ad blocker', description: 'Block ads, trackers, and fingerprinting across websites', keywords: 'shields adblock trackers fingerprint' },
  { id: 'privacy.cookies', section: 'privacy', sectionLabel: 'Privacy & security', title: 'Cookies & site data', description: 'Clear cookies on exit, protect signed-in domains, and inspect cookies', keywords: 'cookies exit whitelist delete site data' },
  { id: 'privacy.permissions', section: 'privacy', sectionLabel: 'Privacy & security', title: 'Site permissions', description: 'Manage remembered camera, microphone, and location decisions', keywords: 'permissions camera microphone location notifications' },
  { id: 'privacy.clear', section: 'privacy', sectionLabel: 'Privacy & security', title: 'Clear browsing data', description: 'Delete recent browsing history with inline confirmation', keywords: 'clear history delete browsing data' },
  { id: 'privacy.tunnel', section: 'privacy', sectionLabel: 'Privacy & security', title: 'Privacy tunnel (VPN / DoH)', description: 'Configure DNS over HTTPS, Tor, or custom proxy', keywords: 'vpn doh proxy tor kill switch' },

  { id: 'ai.panel', section: 'ai', sectionLabel: 'AI', title: 'AI assistant drawer', description: 'Open the prewarmed assistant drawer (Ctrl+Shift+A)', keywords: 'ai claude chatgpt assistant drawer' },
  { id: 'ai.mcp', section: 'ai', sectionLabel: 'AI', title: 'Local MCP server', description: 'Let local agents connect over loopback with a token', keywords: 'mcp server token local agents' },

  { id: 'performance.memorySaver', section: 'performance', sectionLabel: 'Performance', title: 'Memory saver', description: 'Sleep inactive background tabs and keep never-sleep exceptions', keywords: 'memory saver sleep inactive tabs ram never sleep' },
  { id: 'performance.live', section: 'performance', sectionLabel: 'Performance', title: 'Live processes & tabs', description: 'Inspect real-time browser memory and CPU per process or tab', keywords: 'live metrics memory cpu task manager sleep end process' },
  { id: 'performance.hwAccel', section: 'performance', sectionLabel: 'Performance', title: 'Hardware acceleration', description: 'Use GPU compositing when available (relaunch to apply)', keywords: 'gpu hardware acceleration graphics relaunch' },
  { id: 'performance.preload', section: 'performance', sectionLabel: 'Performance', title: 'Preload pages', description: 'Preconnect or prefetch likely links for faster navigation', keywords: 'preload preconnect prefetch speed' },
  { id: 'performance.smoothScroll', section: 'performance', sectionLabel: 'Performance', title: 'Smooth scrolling', description: 'Animate scroll wheel steps cleanly (relaunch to apply)', keywords: 'smooth scrolling scroll' },
  { id: 'performance.fpsOverlay', section: 'performance', sectionLabel: 'Performance', title: 'Frame-rate & long-task overlay', description: 'Show FPS and >50ms task counter in the corner of the chrome', keywords: 'fps overlay developer long task jank debug' },

  { id: 'shortcuts.list', section: 'shortcuts', sectionLabel: 'Shortcuts', title: 'Keyboard shortcuts', description: 'Search, click to rebind, and detect conflicting hotkeys', keywords: 'shortcuts keybindings hotkeys rebind conflict' },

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
