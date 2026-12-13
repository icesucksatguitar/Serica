import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Pin,
  Puzzle,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { tauriBridge, type UpdateStatus } from '../../adapter/tauriBridge';
import {
  ARCHIVE_INTERVAL_OPTIONS,
  DEFAULT_SEARCH_QOL,
  SEARCH_ENGINES,
  type ArchiveIntervalHours,
  type CloseTabFocus,
  type SearchEngineId,
  type SearchQolSettings,
  type StartupBehavior,
  type ThemeMode,
} from '../../shared/settings';
import {
  SHORTCUT_DEFS,
  effectiveShortcut,
  findShortcutConflict,
  formatKeyEventCombo,
  type ShortcutDef,
} from '../../shared/shortcuts';
import type { BrowserSettings, ExtensionInfo } from '../../types';
import { IS_MAC, comboLabel } from '../../shared/platform';
import { SavedPasswords } from './SavedPasswords';
import type { ToolActions } from '../../shared/tools';
import { PERMISSION_COPY } from '../PermissionPrompt';
import { Segmented } from '../Segmented';
import { stillMotion } from '../Silk';
import { Switch } from '../Switch';
import { claudeDesktopConfig } from '../McpConnectCard';
import type { PageSummaryMode, PreferredAi } from '../../shared/pageSummary';
import { Changed, RowResetContext } from './Changed';
import { ImportPanel } from './ImportPanel';
import { PerformanceView } from './PerformanceView';
import { AppearanceSection } from './AppearanceSection';
import {
  SETTINGS_SECTIONS,
  type SettingsSectionId,
  isRowChanged,
  parseSettingsUrl,
  resetPatch,
  rowSection,
  searchSettingsRows,
  sectionRows,
  settingsAnchorRow,
  splitHighlightSegments,
  undoPatch,
} from './settingsData';
import '../../styles/settings.css';

export interface SettingsPageProps {
  tabUrl: string;
  onNavigateSection: (section: SettingsSectionId) => void;
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  mode: ThemeMode;
  onSetMode: (mode: ThemeMode) => void;
  /** The active space, for a background of its own (Appearance). */
  activeSpaceId?: string;
  userName?: string | null;
  onUserNameChange: (name: string) => void;
  onSleepTab: (tabId: string) => void;
  toolActions?: ToolActions;
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
}

const ARCHIVE_OPTIONS: { value: ArchiveIntervalHours; label: string }[] = ARCHIVE_INTERVAL_OPTIONS.map((v) => ({
  value: v,
  label: v === 'never' ? 'Never' : v === 12 ? '12h' : v === 24 ? '1d' : v === 168 ? '7d' : '30d',
}));

const Highlight: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const segs = splitHighlightSegments(text, query);
  return (
    <>
      {segs.map((s, i) =>
        s.hit ? (
          <mark key={i} className="set-mark">
            {s.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{s.text}</React.Fragment>
        )
      )}
    </>
  );
};

function siteFromInput(input: string): string | null {
  const t = input.trim().toLowerCase();
  if (!t) return null;
  try {
    const host = new URL(t.includes('://') ? t : `https://${t}`).hostname.replace(/^www\./, '');
    return /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host) || host === 'localhost' ? host : null;
  } catch {
    return null;
  }
}


const STRAND = 'M0 20 C 4 14, 10 14, 14 20 S 20 26, 24 20';

export const SettingsPage: React.FC<SettingsPageProps> = React.memo(({
  tabUrl,
  onNavigateSection,
  settings,
  onUpdateSettings,
  mode,
  onSetMode,
  activeSpaceId,
  userName,
  onUserNameChange,
  onSleepTab,
  toolActions,
  insetLeft,
  insetRight,
  insetTop,
  insetBottom,
}) => {
  const activeSection = parseSettingsUrl(tabUrl);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const navRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // General state
  const [defaultDownloadsDir, setDefaultDownloadsDir] = useState('');
  const [defaultStatus, setDefaultStatus] = useState<{ isDefault: boolean; supported: boolean } | null>(null);
  const [askedDefault, setAskedDefault] = useState(false);
  const [nameDraft, setNameDraft] = useState(() => userName ?? '');
  const [showImport, setShowImport] = useState(false);

  // Search custom shortcut drafts
  const [scKw, setScKw] = useState('');
  const [scName, setScName] = useState('');
  const [scUrl, setScUrl] = useState('');

  // Privacy inline states
  const [cookieKeepDraft, setCookieKeepDraft] = useState('');
  const [cookieList, setCookieList] = useState<
    { state: 'idle' } | { state: 'loading' } | { state: 'error'; text: string } | { state: 'ready'; sites: { site: string; count: number }[] }
  >({ state: 'idle' });
  const [confirmClearCookies, setConfirmClearCookies] = useState(false);
  const [clearRange, setClearRange] = useState<'hour' | 'day' | 'all'>('hour');
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [clearedNotice, setClearedNotice] = useState<string | null>(null);

  // AI MCP status
  const [mcpStatus, setMcpStatus] = useState<{ enabled: boolean; running: boolean; port: number; url: string; token: string; error?: string | null } | null>(null);
  const [mcpCopied, setMcpCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [customAiError, setCustomAiError] = useState<string | null>(null);
  const saveCustomAiUrl = (raw: string) => {
    const v = raw.trim();
    if (v && !/^https?:\/\/[^\s]+$/i.test(v)) {
      setCustomAiError('Use an address that starts with https://');
      return;
    }
    setCustomAiError(null);
    if (v !== settings.preferredAiUrl) onUpdateSettings({ preferredAiUrl: v });
  };

  // Shortcuts rebinding
  const [shortcutFilter, setShortcutFilter] = useState('');
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    targetId: string;
    combo: string;
    conflict: ShortcutDef;
  } | null>(null);
  const [confirmResetShortcuts, setConfirmResetShortcuts] = useState(false);

  // Extensions (null: not read yet)
  const [extensions, setExtensions] = useState<ExtensionInfo[] | null>(null);
  const [extensionsError, setExtensionsError] = useState(false);

  // About updates
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);

  useEffect(() => {
    setNameDraft(userName ?? '');
  }, [userName]);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeSection]);

  useEffect(() => {
    void window.serica?.getDefaultDownloadsFolder?.().then(setDefaultDownloadsDir).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    const poll = () =>
      void window.serica
        ?.defaultBrowserStatus?.()
        .then((s: { isDefault: boolean; supported: boolean }) => alive && setDefaultStatus(s))
        .catch(() => {});
    poll();
    const timer = askedDefault ? window.setInterval(poll, 1500) : 0;
    return () => {
      alive = false;
      if (timer) window.clearInterval(timer);
    };
  }, [askedDefault]);

  useEffect(() => {
    if (activeSection !== 'about' && !query) return;
    void tauriBridge.getUpdateStatus().then(setUpdateStatus).catch(() => {});
    return tauriBridge.onUpdateStatus(setUpdateStatus);
  }, [activeSection, query]);

  useEffect(() => {
    if (activeSection !== 'extensions' && !query) return;
    let alive = true;
    void window.serica?.listExtensions?.().then((list) => alive && setExtensions(list ?? [])).catch(() => alive && setExtensionsError(true));
    const off = window.serica?.onExtensionsUpdated?.((list) => setExtensions(list ?? []));
    return () => {
      alive = false;
      off?.();
    };
  }, [activeSection, query]);

  useEffect(() => {
    if (activeSection !== 'ai' && !query) return;
    void window.serica?.mcpServerStatus?.().then(setMcpStatus).catch(() => {});
  }, [activeSection, query]);

  // '/' or Ctrl+F focuses settings search; shortcut capture intercepts keydown cleanly.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (capturingId) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setCapturingId(null);
          return;
        }
        const combo = formatKeyEventCombo(e);
        if (!combo) return;
        const custom = settings.customShortcuts ?? {};
        const conflict = findShortcutConflict(combo, capturingId, custom);
        if (conflict) {
          setConflictPrompt({ targetId: capturingId, combo, conflict });
          setCapturingId(null);
          return;
        }
        onUpdateSettings({ customShortcuts: { ...custom, [capturingId]: combo } });
        setCapturingId(null);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          searchRef.current?.focus();
          searchRef.current?.select();
          return;
        }
      }

      if (e.key === 'Escape' && document.activeElement === searchRef.current && query) {
        e.preventDefault();
        setQuery('');
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturingId, onUpdateSettings, query, settings.customShortcuts]);

  const activeIndex = Math.max(
    0,
    SETTINGS_SECTIONS.findIndex((s) => s.id === activeSection)
  );
  // The strand is plucked and the title fades up on every change of section, not when Settings opens.
  const [still] = useState(stillMotion);
  const openedOn = useRef<SettingsSectionId | null>(activeSection);
  if (openedOn.current !== activeSection) openedOn.current = null;
  const moved = openedOn.current === null;

  const searchResults = useMemo(() => searchSettingsRows(query), [query]);
  const isSearching = query.trim().length > 0;
  const matchedIds = useMemo(() => new Set(searchResults.map((r) => r.id)), [searchResults]);
  const matchesRow = useCallback((id: string) => !isSearching || matchedIds.has(id), [isSearching, matchedIds]);
  const hasGroupMatch = useCallback((...ids: string[]) => !isSearching || ids.some((id) => matchedIds.has(id)), [isSearching, matchedIds]);

  // Resets: every one can be undone for 5 s from the toast.
  const [undo, setUndo] = useState<{ label: string; patch: Record<string, unknown>; n: number } | null>(null);
  const applyReset = useCallback(
    (patch: Record<string, unknown>, label: string) => {
      setUndo((u) => ({ label, patch: undoPatch(settings, patch), n: (u?.n ?? 0) + 1 }));
      onUpdateSettings(patch as Partial<BrowserSettings>);
    },
    [settings, onUpdateSettings]
  );
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 5000);
    return () => window.clearTimeout(t);
  }, [undo]);
  const resetApi = useMemo(
    () => ({
      isChanged: (id: string) => isRowChanged(settings, id),
      resetRows: (ids: readonly string[], label: string) => applyReset(resetPatch(settings, ids), label),
    }),
    [settings, applyReset]
  );
  const changedInSection = sectionRows(activeSection).filter((id) => isRowChanged(settings, id));

  // Scrolls to a row and flashes it: Enter in search, or a deep link
  // (serica://settings/appearance#accent).
  const [focusRow, setFocusRow] = useState<{ id: string; n: number } | null>(null); // n: a new request each time
  const goToRow = useCallback(
    (id: string) => {
      setQuery('');
      onNavigateSection(rowSection(id));
      setFocusRow({ id, n: Date.now() });
    },
    [onNavigateSection]
  );
  const anchorRow = settingsAnchorRow(tabUrl);
  useEffect(() => {
    if (anchorRow) goToRow(anchorRow);
  }, [anchorRow, goToRow]);
  useEffect(() => {
    if (!focusRow) return;
    const el = contentRef.current?.querySelector<HTMLElement>(`[data-setting="${focusRow.id}"]`);
    if (!el) return;
    setFocusRow(null);
    el.scrollIntoView({ block: 'center' });
    el.classList.remove('set-flash');
    void el.offsetWidth; // restart the flash when the same row is asked for again
    el.classList.add('set-flash');
    el.addEventListener('animationend', () => el.classList.remove('set-flash'), { once: true });
  }, [focusRow, activeSection]);

  // The search field has focus when settings opens.
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  const searchQol: SearchQolSettings = settings.searchBarQol ?? DEFAULT_SEARCH_QOL;
  const topTabs = settings.tabLayout === 'top';
  const customShortcuts = settings.customSearchShortcuts ?? [];
  const sitePermissions = (settings.sitePermissions ?? {}) as Record<string, Record<string, 'allow' | 'block'>>;
  const permissionOrigins = useMemo(() => Object.keys(sitePermissions).sort(), [sitePermissions]);
  const cookieKeepSites = settings.cookieKeepSites ?? [];
  const cookieKeepDraftHost = siteFromInput(cookieKeepDraft);

  const loadCookies = useCallback(async () => {
    setCookieList({ state: 'loading' });
    const res = await window.serica?.cookieSites?.().catch(() => null);
    if (!res) {
      setCookieList({ state: 'error', text: 'Cookies could not be read.' });
      return;
    }
    if (!res.ok) {
      setCookieList({
        state: 'error',
        text: res.error === 'no-page' ? 'Open a website in this profile to see stored cookies.' : 'Cookies could not be read.',
      });
      return;
    }
    setCookieList({ state: 'ready', sites: res.sites ?? [] });
  }, []);

  const deleteCookies = async (site?: string) => {
    await window.serica?.deleteCookies?.(site).catch(() => null);
    setConfirmClearCookies(false);
    await loadCookies();
  };

  const handleNavKeyDown = (idx: number, e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (idx + 1) % SETTINGS_SECTIONS.length;
      navRefs.current[next]?.focus();
      onNavigateSection(SETTINGS_SECTIONS[next].id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (idx - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
      navRefs.current[prev]?.focus();
      onNavigateSection(SETTINGS_SECTIONS[prev].id);
    }
  };

  // Search engine and new-tab bar helpers, shown at the end of General.
  const renderSearchGroups = (H: (text: string) => React.ReactNode) => (
    <>
            {hasGroupMatch('search.engine', 'search.suggestions') && (
            <div className="set-group">
              <h2 className="set-group-title">Search engine</h2>
              {matchesRow('search.engine') && (
                <div className="set-row" data-setting="search.engine">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Default search engine')}<Changed id="search.engine" label="Default search engine" /></div>
                    <div className="set-row-desc">{H('For the new tab and the command bar')}</div>
                  </div>
                  <div className="set-row-control">
                    <select
                      className="set-select"
                      aria-label="Default search engine"
                      value={settings.searchEngine}
                      onChange={(e) => onUpdateSettings({ searchEngine: e.target.value as SearchEngineId })}
                    >
                      {(Object.keys(SEARCH_ENGINES) as SearchEngineId[]).map((id) => (
                        <option key={id} value={id}>
                          {SEARCH_ENGINES[id].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {matchesRow('search.suggestions') && (
                <div className="set-row" data-setting="search.suggestions">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Suggestions')}<Changed id="search.suggestions" label="Suggestions" /></div>
                    <div className="set-row-desc">{H('Pages you have visited and open tabs, as you type')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.searchSuggestions !== false}
                      label="Show suggestions"
                      onChange={(searchSuggestions) => onUpdateSettings({ searchSuggestions })}
                    />
                  </div>
                </div>
              )}
            </div>
            )}

            {hasGroupMatch(
              'search.qol.recentlyClosed',
              'search.qol.clipboardUrl',
              'search.qol.inlineAnswers',
              'search.qol.tabSearch',
              'search.qol.commands',
              'search.qol.siteShortcuts',
              'search.qol.typoFix',
              'search.qol.scratchNotes'
            ) && (
            <div className="set-group">
              <h2 className="set-group-title">Search helpers</h2>
              {(
                [
                  ['search.qol.recentlyClosed', 'recentlyClosed', 'Recently closed tabs', 'Up to three, when the search is empty'],
                  ['search.qol.clipboardUrl', 'clipboardUrl', 'Clipboard link offer', 'A link you copied in the last 2 minutes'],
                  ['search.qol.inlineAnswers', 'inlineAnswers', 'Inline math, units & time zones', '24*7, unit conversions and world clocks, worked out on this PC'],
                  ['search.qol.tabSearch', 'tabSearch', 'Tab search (@)', 'Type @ to jump to an open tab'],
                  ['search.qol.commands', 'commands', 'Command palette (>)', 'Type > to run a Serica command'],
                  ['search.qol.siteShortcuts', 'siteShortcuts', 'Site search shortcuts (Tab)', 'Type yt and press Tab to search that site'],
                  ['search.qol.typoFix', 'typoFix', 'Typo-safe domain suggestions', 'Corrections like google.com for a mistyped address'],
                  ['search.qol.scratchNotes', 'scratchNotes', 'Scratch pad (note:)', 'Keep a quick note on this PC'],
                ] as const
              ).map(([settingId, key, title, desc]) =>
                matchesRow(settingId) ? (
                  <div key={key} className="set-row" data-setting={settingId}>
                    <div className="set-row-text">
                      <div className="set-row-label">{H(title)}<Changed id={settingId} label={title} /></div>
                      <div className="set-row-desc">{H(desc)}</div>
                    </div>
                    <div className="set-row-control">
                      <Switch
                        checked={searchQol[key]}
                        label={title}
                        onChange={(checked) => onUpdateSettings({ searchBarQol: { ...searchQol, [key]: checked } })}
                      />
                    </div>
                  </div>
                ) : null
              )}

              {matchesRow('search.qol.siteShortcuts') && (
                <div className="set-row set-row-col" data-setting="search.qol.siteShortcuts">
                  <div className="set-row-head">
                    <div className="set-row-text">
                      <div className="set-row-label">Your site shortcuts</div>
                      <div className="set-row-desc">Built in: yt, g, gh, w, r, mdn and npm</div>
                    </div>
                  </div>
                  {(() => {
                    const kw = scKw.trim().toLowerCase();
                    const taken = Boolean(kw) && customShortcuts.some((c) => c.keyword === kw);
                    const urlOk = /^https?:\/\/.+%s/i.test(scUrl.trim());
                    const ready = Boolean(kw) && !taken && Boolean(scName.trim()) && urlOk;
                    const add = () => {
                      if (!ready) return;
                      onUpdateSettings({
                        customSearchShortcuts: [...customShortcuts, { keyword: kw, name: scName.trim(), urlTemplate: scUrl.trim() }],
                      });
                      setScKw('');
                      setScName('');
                      setScUrl('');
                    };
                    return (
                      <form
                        className="set-sc"
                        onSubmit={(e) => {
                          e.preventDefault();
                          add();
                        }}
                      >
                        <label className="set-sc-field">
                          <span>Keyword</span>
                          <input type="text" className="set-input" placeholder="crate" value={scKw} onChange={(e) => setScKw(e.target.value)} />
                        </label>
                        <label className="set-sc-field">
                          <span>Site name</span>
                          <input type="text" className="set-input" placeholder="Crates.io" value={scName} onChange={(e) => setScName(e.target.value)} />
                        </label>
                        <label className="set-sc-field">
                          <span>Search address, with %s for the words</span>
                          <input
                            type="text"
                            className="set-input"
                            placeholder="https://crates.io/search?q=%s"
                            value={scUrl}
                            onChange={(e) => setScUrl(e.target.value)}
                          />
                        </label>
                        <div className="set-sc-foot">
                          <span className="set-sc-hint" role="status">
                            {taken
                              ? `“${kw}” is already a shortcut.`
                              : scUrl.trim() && !urlOk
                                ? 'The address needs to start with http(s):// and contain %s.'
                                : ''}
                          </span>
                          <button type="submit" className="set-btn primary" disabled={!ready}>
                            Add shortcut
                          </button>
                        </div>
                        {customShortcuts.length > 0 && (
                          <ul className="set-sc-list" aria-label="Your site search shortcuts">
                            {customShortcuts.map((c) => (
                              <li key={c.keyword} className="set-sc-item">
                                <span className="set-mono">{c.keyword}</span>
                                <span className="set-sc-name">{c.name}</span>
                                <span className="set-sc-url set-mono" title={c.urlTemplate}>
                                  {c.urlTemplate}
                                </span>
                                <button
                                  type="button"
                                  className="set-icon-btn"
                                  aria-label={`Remove shortcut ${c.keyword}`}
                                  onClick={() =>
                                    onUpdateSettings({
                                      customSearchShortcuts: customShortcuts.filter((x) => x.keyword !== c.keyword),
                                    })
                                  }
                                >
                                  <Trash2 size={14} aria-hidden="true" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </form>
                    );
                  })()}
                </div>
              )}
            </div>
            )}
    </>
  );

  const renderSectionContent = (sec: SettingsSectionId) => {
    const H = (text: string) => <Highlight text={text} query={query} />;

    switch (sec) {
      case 'general':
        return (
          <div key="general" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('general'); }}>
                General
              </button>
            )}
            {hasGroupMatch('general.startup', 'general.default') && (
            <div className="set-group">
              <h2 className="set-group-title">Startup</h2>
              {matchesRow('general.startup') && (
                <div className="set-row" data-setting="general.startup">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('On startup')}<Changed id="general.startup" label="On startup" /></div>
                    <div className="set-row-desc">{H('What opens when Serica launches')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="On startup"
                      value={(settings.startupBehavior ?? 'restore') as StartupBehavior}
                      options={[
                        { value: 'restore', label: 'Restore tabs' },
                        { value: 'newtab', label: 'New tab' },
                      ]}
                      onChange={(startupBehavior) => onUpdateSettings({ startupBehavior })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('general.default') && (
                <div className="set-row" data-setting="general.default">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Default browser')}</div>
                    <div className="set-row-desc">{H('Open links from Mail, Slack and other apps in Serica')}</div>
                  </div>
                  <div className="set-row-control">
                    {defaultStatus?.isDefault ? (
                      <span className="set-sub">Serica is your default</span>
                    ) : (
                      <button
                        type="button"
                        className="set-btn primary"
                        disabled={defaultStatus?.supported === false}
                        onClick={() => {
                          setAskedDefault(true);
                          void window.serica
                            ?.makeDefaultBrowser?.()
                            .then((s: { isDefault: boolean; supported: boolean }) => s && setDefaultStatus(s));
                        }}
                      >
                        Make default
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            )}

            {hasGroupMatch('general.downloadsPath', 'general.askWhereToSave') && (
            <div className="set-group">
              <h2 className="set-group-title">Downloads</h2>
              {matchesRow('general.downloadsPath') && (
                <div className="set-row" data-setting="general.downloadsPath">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Save to')}<Changed id="general.downloadsPath" label="Save to" /></div>
                    <div className="set-row-desc set-mono">{settings.downloadsPath || defaultDownloadsDir || 'System Downloads'}</div>
                  </div>
                  <div className="set-row-control">
                    <button
                      type="button"
                      className="set-btn"
                      onClick={async () => {
                        const chosen = await window.serica?.pickDownloadsFolder?.();
                        if (chosen) onUpdateSettings({ downloadsPath: chosen });
                      }}
                    >
                      Change…
                    </button>
                    {settings.downloadsPath && (
                      <button
                        type="button"
                        className="set-btn"
                        onClick={() => onUpdateSettings({ downloadsPath: null })}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}

              {matchesRow('general.askWhereToSave') && (
                <div className="set-row" data-setting="general.askWhereToSave">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Ask where to save each file')}<Changed id="general.askWhereToSave" label="Ask where to save each file" /></div>
                    <div className="set-row-desc">{H('Show the Save As dialog before each download')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={Boolean(settings.askWhereToSave)}
                      label="Ask where to save"
                      onChange={(askWhereToSave) => onUpdateSettings({ askWhereToSave })}
                    />
                  </div>
                </div>
              )}
            </div>
            )}

            {hasGroupMatch('general.displayName', 'general.import', 'general.setup') && (
            <div className="set-group">
              <h2 className="set-group-title">You</h2>
              {matchesRow('general.displayName') && (
                <div className="set-row" data-setting="general.displayName">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Your name')}</div>
                    <div className="set-row-desc">{H('Used in the new tab greeting')}</div>
                  </div>
                  <div className="set-row-control">
                    <input
                      type="text"
                      className="set-input"
                      value={nameDraft}
                      placeholder="Optional"
                      aria-label="Your name"
                      maxLength={32}
                      onChange={(e) => {
                        const v = e.target.value;
                        setNameDraft(v);
                        onUserNameChange(v);
                      }}
                    />
                  </div>
                </div>
              )}

              {matchesRow('general.import') && (
                <div className="set-row set-row-col" data-setting="general.import">
                  <div className="set-row-head">
                    <div className="set-row-text">
                      <div className="set-row-label">{H('Import from another browser')}</div>
                      <div className="set-row-desc">{H('Bookmarks, history and passwords, copied on this PC')}</div>
                    </div>
                    <button type="button" className="set-btn" onClick={() => setShowImport((o) => !o)}>
                      {showImport ? 'Hide' : 'Import…'}
                    </button>
                  </div>
                  {showImport && <ImportPanel compact />}
                </div>
              )}

              {matchesRow('general.setup') && (
                <div className="set-row" data-setting="general.setup">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Run setup again')}</div>
                    <div className="set-row-desc">{H('Your name, colours and imports, step by step')}</div>
                  </div>
                  <div className="set-row-control">
                    <button type="button" className="set-btn" onClick={() => void window.serica?.onboardingOpen?.()}>
                      Run setup
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            {renderSearchGroups(H)}
          </div>
        );

      case 'appearance':
        return (
          <div key="appearance" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('appearance'); }}>
                Appearance
              </button>
            )}
            <AppearanceSection
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              mode={mode}
              onSetMode={onSetMode}
              activeSpaceId={activeSpaceId}
              H={H}
              matchesRow={matchesRow}
              hasGroupMatch={hasGroupMatch}
              isSearching={isSearching}
            />
          </div>
        );

      case 'tabs':
        return (
          <div key="tabs" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('tabs'); }}>
                Sidebar &amp; tabs
              </button>
            )}
            {hasGroupMatch('tabs.newTabStyle', 'tabs.hoverPreviews', 'tabs.closeFocus', 'tabs.archive') && (
            <div className="set-group">
              <h2 className="set-group-title">Tabs</h2>
              {matchesRow('tabs.newTabStyle') && (
                <div className="set-row" data-setting="tabs.newTabStyle">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('New tab')}<Changed id="tabs.newTabStyle" label="New tab" /></div>
                    <div className="set-row-desc">{H('What Ctrl+T opens')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="New tab style"
                      value={settings.newTabStyle}
                      options={[
                        { value: 'page', label: 'New tab page' },
                        { value: 'floating', label: 'Command bar' },
                      ]}
                      onChange={(newTabStyle) => onUpdateSettings({ newTabStyle })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('tabs.hoverPreviews') && (
                <div className="set-row" data-setting="tabs.hoverPreviews">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Tab hover previews')}<Changed id="tabs.hoverPreviews" label="Tab hover previews" /></div>
                    <div className="set-row-desc">{H('A picture of the page when you point at a tab')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.tabHoverPreviews !== false}
                      label="Tab hover previews"
                      onChange={(tabHoverPreviews) => onUpdateSettings({ tabHoverPreviews })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('tabs.closeFocus') && (
                <div className="set-row" data-setting="tabs.closeFocus">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('After closing the active tab')}<Changed id="tabs.closeFocus" label="After closing the active tab" /></div>
                    <div className="set-row-desc">{H('Which tab comes forward')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Focus after close"
                      value={(settings.closeTabFocus ?? 'adjacent') as CloseTabFocus}
                      options={[
                        { value: 'adjacent', label: 'Adjacent tab' },
                        { value: 'recent', label: 'Most recent' },
                      ]}
                      onChange={(closeTabFocus) => onUpdateSettings({ closeTabFocus })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('tabs.archive') && (
                <div className="set-row" data-setting="tabs.archive">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Archive Today tabs after')}<Changed id="tabs.archive" label="Archive Today tabs after" /></div>
                    <div className="set-row-desc">{H('Tabs you have not used move to Archive')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Archive after"
                      value={settings.archiveIntervalHours}
                      options={ARCHIVE_OPTIONS}
                      onChange={(archiveIntervalHours) => onUpdateSettings({ archiveIntervalHours })}
                    />
                  </div>
                </div>
              )}
            </div>
            )}

            {matchesRow('tabs.pdfDark') && (
            <div className="set-group">
              <h2 className="set-group-title">Documents</h2>
              {matchesRow('tabs.pdfDark') && (
                <div className="set-row" data-setting="tabs.pdfDark">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Dark mode PDFs')}<Changed id="tabs.pdfDark" label="Dark mode PDFs" /></div>
                    <div className="set-row-desc">{H('Dark pages, with charts left in colour')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.pdfDarkMode}
                      label="Dark mode PDFs"
                      onChange={(pdfDarkMode) => onUpdateSettings({ pdfDarkMode })}
                    />
                  </div>
                </div>
              )}
            </div>
            )}
          </div>
        );

      case 'privacy':
        return (
          <div key="privacy" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('privacy'); }}>
                Privacy &amp; Shields
              </button>
            )}
            {hasGroupMatch('privacy.shields', 'privacy.tunnel') && (
            <div className="set-group">
              <h2 className="set-group-title">Tracking protection</h2>
              {matchesRow('privacy.shields') && (
                <div className="set-row" data-setting="privacy.shields">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Shields')}<Changed id="privacy.shields" label="Shields" /></div>
                    <div className="set-row-desc">{H('Blocks ads, trackers and fingerprinting')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.adblockEnabled}
                      label="Shields"
                      onChange={(adblockEnabled) => onUpdateSettings({ adblockEnabled })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('privacy.tunnel') && (
                <div className="set-row" data-setting="privacy.tunnel">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Privacy tunnel')}</div>
                    <div className="set-row-desc">{H('Encrypted DNS, a proxy or Tor, with a kill switch')}</div>
                  </div>
                  <div className="set-row-control">
                    <button type="button" className="set-btn" onClick={() => toolActions?.vpn?.()}>
                      Open…
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            {matchesRow('privacy.cookies') && (
              <div className="set-group" data-setting="privacy.cookies">
                <h2 className="set-group-title">Cookies &amp; site data</h2>
                <div className="set-row" data-setting="privacy.thirdPartyCookies">
                  <div className="set-row-text">
                    <div className="set-row-label">Block third-party cookies<Changed id="privacy.thirdPartyCookies" label="Block third-party cookies" /></div>
                    <div className="set-row-desc">Stops sites embedded in a page from tracking you</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.blockThirdPartyCookies === true}
                      label="Block third-party cookies"
                      onChange={(blockThirdPartyCookies) => onUpdateSettings({ blockThirdPartyCookies })}
                    />
                  </div>
                </div>

                <div className="set-row" data-setting="privacy.clearCookiesOnExit">
                  <div className="set-row-text">
                    <div className="set-row-label">Clear cookies when Serica closes<Changed id="privacy.clearCookiesOnExit" label="Clear cookies when Serica closes" /></div>
                    <div className="set-row-desc">Signs you out everywhere except the sites you keep</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.clearCookiesOnExit === true}
                      label="Clear cookies on exit"
                      onChange={(clearCookiesOnExit) => onUpdateSettings({ clearCookiesOnExit })}
                    />
                  </div>
                </div>

                {settings.clearCookiesOnExit && (
                  <div className="set-row set-row-col">
                    <div className="set-row-head">
                      <div className="set-row-text">
                        <div className="set-row-label">Always keep cookies for</div>
                      </div>
                      <div className="set-inline-add">
                        <input
                          type="text"
                          className="set-input"
                          value={cookieKeepDraft}
                          placeholder="github.com"
                          aria-label="Add site to keep cookies"
                          onChange={(e) => setCookieKeepDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && cookieKeepDraftHost && !cookieKeepSites.includes(cookieKeepDraftHost)) {
                              onUpdateSettings({ cookieKeepSites: [...cookieKeepSites, cookieKeepDraftHost].sort() });
                              setCookieKeepDraft('');
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="set-btn"
                          disabled={!cookieKeepDraftHost || cookieKeepSites.includes(cookieKeepDraftHost)}
                          onClick={() => {
                            if (!cookieKeepDraftHost) return;
                            onUpdateSettings({ cookieKeepSites: [...cookieKeepSites, cookieKeepDraftHost].sort() });
                            setCookieKeepDraft('');
                          }}
                        >
                          Add
                        </button>
                      </div>
                    </div>
                    {cookieKeepSites.length > 0 && (
                      <ul className="set-token-list">
                        {cookieKeepSites.map((site) => (
                          <li key={site} className="set-token-row">
                            <span className="set-mono">{site}</span>
                            <button
                              type="button"
                              className="set-icon-btn"
                              aria-label={`Remove ${site}`}
                              onClick={() => onUpdateSettings({ cookieKeepSites: cookieKeepSites.filter((s) => s !== site) })}
                            >
                              <X size={14} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="set-row set-row-col">
                  <div className="set-row-head">
                    <div className="set-row-text">
                      <div className="set-row-label">Stored site cookies</div>
                      <div className="set-row-desc">In this profile</div>
                    </div>
                    <button type="button" className="set-btn" onClick={() => void loadCookies()}>
                      {cookieList.state === 'idle' ? 'See all' : 'Refresh'}
                    </button>
                  </div>
                  {cookieList.state === 'loading' && <p className="set-state-msg">Reading cookies…</p>}
                  {cookieList.state === 'error' && <p className="set-state-msg">{cookieList.text}</p>}
                  {cookieList.state === 'ready' && (
                    cookieList.sites.length === 0 ? (
                      <p className="set-state-msg">No cookies stored.</p>
                    ) : (
                      <>
                        <ul className="set-token-list">
                          {cookieList.sites.map(({ site, count }) => (
                            <li key={site} className="set-token-row">
                              <span className="set-mono">{site}</span>
                              <span className="set-sub">{count} cookies</span>
                              <button
                                type="button"
                                className="set-icon-btn"
                                aria-label={`Delete cookies for ${site}`}
                                onClick={() => void deleteCookies(site)}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                        </ul>
                        <div className="set-inline-confirm-row">
                          {confirmClearCookies ? (
                            <>
                              <span>Delete cookies for all sites in this profile?</span>
                              <button type="button" className="set-btn danger" onClick={() => void deleteCookies()}>
                                Delete all
                              </button>
                              <button type="button" className="set-btn" onClick={() => setConfirmClearCookies(false)}>
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button type="button" className="set-btn" onClick={() => setConfirmClearCookies(true)}>
                              Delete all cookies…
                            </button>
                          )}
                        </div>
                      </>
                    )
                  )}
                </div>
              </div>
            )}

            {IS_MAC && matchesRow('privacy.passwords') && (
              <div className="set-group" data-setting="privacy.passwords">
                <h2 className="set-group-title">Saved passwords</h2>
                <SavedPasswords />
              </div>
            )}

            {matchesRow('privacy.permissions') && (
              <div className="set-group" data-setting="privacy.permissions">
                <h2 className="set-group-title">Site permissions</h2>
                {permissionOrigins.length === 0 ? (
                  <p className="set-state-msg">
                    None yet. What you answer when a site asks for the camera, microphone or location appears here.
                  </p>
                ) : (
                  permissionOrigins.map((origin) => (
                    <div key={origin} className="set-row">
                      <div className="set-row-text">
                        <div className="set-row-label">{origin.replace(/^https?:\/\//, '')}</div>
                        <div className="set-perm-chips">
                          {Object.entries(sitePermissions[origin]).map(([kind, st]) => {
                            const copy = PERMISSION_COPY[kind];
                            const Icon = copy?.Icon ?? Globe;
                            return (
                              <button
                                key={kind}
                                type="button"
                                className={`set-btn ${st === 'allow' ? 'ok' : ''}`}
                                onClick={() => {
                                  const next = {
                                    ...sitePermissions,
                                    [origin]: { ...sitePermissions[origin], [kind]: st === 'allow' ? 'block' : 'allow' },
                                  };
                                  onUpdateSettings({ sitePermissions: next as Record<string, Record<string, 'allow' | 'block'>> });
                                }}
                              >
                                <Icon size={12} aria-hidden="true" /> {copy?.label ?? kind}: {st === 'allow' ? 'Allow' : 'Block'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="set-row-control">
                        <button
                          type="button"
                          className="set-icon-btn"
                          aria-label={`Forget permissions for ${origin}`}
                          onClick={() => {
                            const next = { ...sitePermissions };
                            delete next[origin];
                            onUpdateSettings({ sitePermissions: next });
                          }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {matchesRow('privacy.clear') && (
              <div className="set-group" data-setting="privacy.clear">
                <h2 className="set-group-title">Clear browsing data</h2>
                <div className="set-row set-row-col">
                  <div className="set-row-head">
                    <div className="set-row-text">
                      <div className="set-row-label">{H('Browsing history')}</div>
                      <div className="set-row-desc">
                        {clearedNotice ?? H('Pages you have visited')}
                      </div>
                    </div>
                    <div className="set-row-control">
                      <select
                        className="set-select"
                        aria-label="History time range"
                        value={clearRange}
                        onChange={(e) => {
                          setClearRange(e.target.value as 'hour' | 'day' | 'all');
                          setConfirmClearData(false);
                        }}
                      >
                        <option value="hour">Last hour</option>
                        <option value="day">Last 24 hours</option>
                        <option value="all">All time</option>
                      </select>
                      <button
                        type="button"
                        className="set-btn"
                        onClick={() => setConfirmClearData(true)}
                      >
                        Clear…
                      </button>
                    </div>
                  </div>
                  {confirmClearData && (
                    <div className="set-inline-confirm-row">
                      <span>
                        Clear browsing history{' '}
                        {clearRange === 'hour' ? 'from the last hour' : clearRange === 'day' ? 'from the last 24 hours' : 'for all time'}?
                      </span>
                      <button
                        type="button"
                        className="set-btn danger"
                        onClick={async () => {
                          const removed = await window.serica?.clearHistory?.(clearRange).catch(() => 0);
                          setConfirmClearData(false);
                          setClearedNotice(removed === 1 ? 'Cleared 1 page.' : `Cleared ${removed ?? 0} pages.`);
                        }}
                      >
                        Clear
                      </button>
                      <button type="button" className="set-btn" onClick={() => setConfirmClearData(false)}>
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );

      case 'ai':
        return (
          <div key="ai" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('ai'); }}>
                AI
              </button>
            )}
            <div className="set-group">
              <h2 className="set-group-title">Assistants</h2>
              {matchesRow('ai.panel') && (
                <div className="set-row" data-setting="ai.panel">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('AI panel')}</div>
                    <div className="set-row-desc">{H('Claude, ChatGPT or local AI beside the page (Ctrl+Shift+A)')}</div>
                  </div>
                  <div className="set-row-control">
                    <button type="button" className="set-btn" onClick={() => toolActions?.ai?.()}>
                      Open panel
                    </button>
                  </div>
                </div>
              )}

              {matchesRow('ai.preferred') && (
                <div className="set-row" data-setting="ai.preferred">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Preferred AI')}<Changed id="ai.preferred" label="Preferred AI" /></div>
                    <div className="set-row-desc">{H('Opens in the AI panel and gets page summaries')}</div>
                  </div>
                  <div className="set-row-control">
                    <select
                      className="set-select"
                      aria-label="Preferred AI"
                      value={settings.preferredAi}
                      onChange={(e) => onUpdateSettings({ preferredAi: e.target.value as PreferredAi })}
                    >
                      <option value="claude">Claude</option>
                      <option value="chatgpt">ChatGPT</option>
                      <option value="gemini">Gemini</option>
                      <option value="deepseek">DeepSeek</option>
                      <option value="perplexity">Perplexity</option>
                      <option value="custom">Custom URL</option>
                      <option value="ollama">Ollama (on this computer)</option>
                    </select>
                  </div>
                </div>
              )}
              {matchesRow('ai.preferred') && settings.preferredAi === 'custom' && (
                <div className="set-row" data-setting="ai.preferredUrl">
                  <div className="set-row-text">
                    <div className="set-row-label">Custom assistant address</div>
                    <div className="set-row-desc">
                      {customAiError ?? (settings.preferredAiUrl ? 'Opens in the AI panel, signed in as you' : 'An https:// address; until one is set, the panel opens Claude')}
                    </div>
                  </div>
                  <div className="set-row-control">
                    <input
                      type="url"
                      className="set-input"
                      aria-label="Custom assistant address"
                      placeholder="https://chat.example.com"
                      defaultValue={settings.preferredAiUrl}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveCustomAiUrl(e.currentTarget.value);
                      }}
                      onBlur={(e) => saveCustomAiUrl(e.currentTarget.value)}
                    />
                  </div>
                </div>
              )}
              {matchesRow('ai.summary') && (
                <div className="set-row" data-setting="ai.summary">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Send page summary')}<Changed id="ai.summary" label="Send page summary" /></div>
                    <div className="set-row-desc">
                      {H(
                        settings.pageSummaryMode === 'auto'
                          ? 'Each page you load while the AI panel is open; never files, private tabs, banks or pages with a password field'
                          : 'Puts the page (up to about 6,000 tokens) in the AI\'s message box; nothing is sent until you send it',
                      )}
                    </div>
                  </div>
                  <div className="set-row-control">
                    <select
                      className="set-select"
                      aria-label="Send page summary"
                      value={settings.pageSummaryMode}
                      onChange={(e) => onUpdateSettings({ pageSummaryMode: e.target.value as PageSummaryMode })}
                    >
                      <option value="off">Off</option>
                      <option value="click">On Ctrl+Shift+S</option>
                      <option value="auto">Automatically on page load</option>
                    </select>
                  </div>
                </div>
              )}

              {matchesRow('ai.mcp') && (
                <div className="set-row" data-setting="ai.mcp">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Local MCP server')}<Changed id="ai.mcp" label="Local MCP server" /></div>
                    <div className="set-row-desc">
                      {mcpStatus?.running
                        ? `Listening on ${mcpStatus.url}`
                        : mcpStatus?.error
                          ? mcpStatus.error
                          : H('Lets coding agents on this PC use Serica')}
                    </div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={Boolean(settings.mcpServerEnabled)}
                      label="Enable MCP server"
                      onChange={(mcpServerEnabled) => {
                        onUpdateSettings({ mcpServerEnabled });
                        window.setTimeout(() => void window.serica?.mcpServerStatus?.().then(setMcpStatus).catch(() => {}), 250);
                      }}
                    />
                    {mcpStatus?.running && (
                      <button
                        type="button"
                        className="set-btn"
                        title="Copies a claude_desktop_config.json entry with this computer's address and access token"
                        onClick={() =>
                          void navigator.clipboard.writeText(claudeDesktopConfig(mcpStatus)).then(
                            () => setMcpCopied('copied'),
                            () => setMcpCopied('failed'),
                          )
                        }
                        onBlur={() => setMcpCopied('idle')}
                      >
                        {mcpCopied === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                        {mcpCopied === 'copied' ? 'Copied' : mcpCopied === 'failed' ? 'Copy failed' : 'Copy config'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="set-btn"
                      onClick={() => window.dispatchEvent(new CustomEvent('serica:open-mcp', { detail: 'tools' }))}
                    >
                      Configure…
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      case 'media':
        return (
          <div key="media" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('media'); }}>
                Media
              </button>
            )}
            <div className="set-group">
              <h2 className="set-group-title">Video</h2>
              {matchesRow('media.pip') && (
                <div className="set-row" data-setting="media.pip">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Video mini player')}<Changed id="media.pip" label="Video mini player" /></div>
                    <div className="set-row-desc">{H('A video keeps playing in a small window when you leave its tab')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.autoPictureInPicture}
                      label="Video mini player"
                      onChange={(autoPictureInPicture) => onUpdateSettings({ autoPictureInPicture })}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        );

      case 'extensions': {
        const pinned = settings.pinnedExtensions ?? [];
        return (
          <div key="extensions" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('extensions'); }}>
                Extensions
              </button>
            )}
            <div className="set-group" data-setting="extensions.list">
              <div className="set-row-head">
                <h2 className="set-group-title">{H('Installed')}<Changed id="extensions.list" label="Pinned extensions" /></h2>
                <div className="set-row-control">
                  <button type="button" className="set-btn" onClick={() => window.dispatchEvent(new CustomEvent('serica:open-extensions'))}>
                    Add or remove…
                  </button>
                </div>
              </div>
              {extensions === null ? (
                <p className="set-state-msg">{extensionsError ? 'Extensions could not be read.' : 'Reading extensions…'}</p>
              ) : extensions.length === 0 ? (
                <p className="set-state-msg">No extensions yet. Add one from the Chrome Web Store with “Add or remove…”.</p>
              ) : (
                extensions.map((x) => {
                  const canPin = Boolean(x.popup || x.panel);
                  const isPinned = pinned.includes(x.id);
                  return (
                    <div key={x.id} className="set-row">
                      <div className="set-row-text set-ext-text">
                        {x.icon ? <img src={x.icon} alt="" width={18} height={18} /> : <Puzzle size={16} aria-hidden="true" />}
                        <div>
                          <div className="set-row-label">{x.name}</div>
                          <div className="set-row-desc">{canPin ? x.description || `Version ${x.version}` : 'Has no popup to open from the top bar'}</div>
                        </div>
                      </div>
                      <div className="set-row-control">
                        <button
                          type="button"
                          className={`set-icon-btn set-ext-pin${isPinned ? ' on' : ''}`}
                          aria-pressed={isPinned}
                          aria-label={`${isPinned ? 'Unpin' : 'Pin'} ${x.name} ${isPinned ? 'from' : 'to'} the top bar`}
                          title={isPinned ? 'Unpin from the top bar' : 'Pin to the top bar'}
                          disabled={!canPin}
                          onClick={() =>
                            onUpdateSettings({ pinnedExtensions: isPinned ? pinned.filter((id) => id !== x.id) : [...pinned, x.id] })
                          }
                        >
                          <Pin size={14} aria-hidden="true" />
                        </button>
                        <Switch
                          checked={x.enabled}
                          label={`${x.enabled ? 'Turn off' : 'Turn on'} ${x.name}`}
                          onChange={(enabled) => {
                            setExtensions((list) => list?.map((e) => (e.id === x.id ? { ...e, enabled } : e)) ?? null);
                            void window.serica?.setExtensionEnabled?.(x.id, enabled);
                          }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );
      }

      case 'performance':
        return (
          <div key="performance" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('performance'); }}>
                Performance
              </button>
            )}
            <PerformanceView
              active={activeSection === 'performance' || isSearching}
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              onSleepTab={onSleepTab}
              matches={matchesRow}
              query={query}
              isSearching={isSearching}
            />
          </div>
        );

      case 'shortcuts': {
        const customMap = settings.customShortcuts ?? {};
        const filtered = SHORTCUT_DEFS.filter((d) => {
          const q = shortcutFilter.trim().toLowerCase();
          if (!q) return true;
          const cur = effectiveShortcut(d.id, customMap).toLowerCase();
          return d.label.toLowerCase().includes(q) || cur.includes(q);
        });
        return (
          <div key="shortcuts" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('shortcuts'); }}>
                Keyboard
              </button>
            )}
            <div className="set-group" data-setting="shortcuts.list">
              <div className="set-row-head">
                <h2 className="set-group-title">Shortcuts<Changed id="shortcuts.list" label="Keyboard shortcuts" /></h2>
                <div className="set-row-control">
                  <input
                    type="search"
                    className="set-input"
                    value={shortcutFilter}
                    placeholder="Filter shortcuts…"
                    aria-label="Filter keyboard shortcuts"
                    onChange={(e) => setShortcutFilter(e.target.value)}
                  />
                  {Object.keys(customMap).length > 0 && !confirmResetShortcuts && (
                    <button type="button" className="set-btn" onClick={() => setConfirmResetShortcuts(true)}>
                      Reset all
                    </button>
                  )}
                </div>
              </div>

              {confirmResetShortcuts && (
                <div className="set-inline-confirm-row">
                  <span>Reset all rebound shortcuts to defaults?</span>
                  <button
                    type="button"
                    className="set-btn danger"
                    onClick={() => {
                      applyReset({ customShortcuts: {} }, 'Keyboard shortcuts');
                      setConfirmResetShortcuts(false);
                    }}
                  >
                    Reset
                  </button>
                  <button type="button" className="set-btn" onClick={() => setConfirmResetShortcuts(false)}>
                    Cancel
                  </button>
                </div>
              )}

              {conflictPrompt && (
                <div className="set-inline-confirm-row" role="alert">
                  <span>
                    <strong className="set-mono">{comboLabel(conflictPrompt.combo)}</strong> is already assigned to “{conflictPrompt.conflict.label}”. Reassign?
                  </span>
                  <button
                    type="button"
                    className="set-btn danger"
                    onClick={() => {
                      const prevTarget = effectiveShortcut(conflictPrompt.targetId, customMap);
                      onUpdateSettings({
                        customShortcuts: {
                          ...customMap,
                          [conflictPrompt.targetId]: conflictPrompt.combo,
                          [conflictPrompt.conflict.id]: prevTarget,
                        },
                      });
                      setConflictPrompt(null);
                    }}
                  >
                    Swap
                  </button>
                  <button type="button" className="set-btn" onClick={() => setConflictPrompt(null)}>
                    Cancel
                  </button>
                </div>
              )}

              {filtered.map((def) => {
                const isCapturing = capturingId === def.id;
                const activeCombo = effectiveShortcut(def.id, customMap);
                const isCustom = Boolean(customMap[def.id] && customMap[def.id] !== def.defaultCombo);
                return (
                  <div key={def.id} className="set-row">
                    <div className="set-row-text">
                      <div className="set-row-label">{def.label}</div>
                    </div>
                    <div className="set-row-control">
                      {(
                        <button
                          type="button"
                          className={`set-btn${isCustom ? '' : ' set-slot-empty'}`}
                          tabIndex={isCustom ? 0 : -1}
                          aria-hidden={!isCustom}
                          title={`Restore default (${comboLabel(def.defaultCombo)})`}
                          onClick={() => {
                            const next = { ...customMap };
                            delete next[def.id];
                            applyReset({ customShortcuts: next }, def.label);
                          }}
                        >
                          Default
                        </button>
                      )}
                      <button
                        type="button"
                        className={`set-kbd-btn${isCapturing ? ' capturing' : ''}`}
                        onClick={() => {
                          setConflictPrompt(null);
                          setCapturingId(isCapturing ? null : def.id);
                        }}
                      >
                        {isCapturing ? 'Press keys… (Esc)' : comboLabel(activeCombo)}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 'about': {
        const busy = updateStatus?.state === 'checking' || updateStatus?.state === 'downloading' || updateStatus?.state === 'installing';
        const ready = updateStatus?.state === 'ready';
        return (
          <div key="about" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('about'); }}>
                About
              </button>
            )}
            <div className="set-group">
              <h2 className="set-group-title">Serica</h2>
              {matchesRow('about.updates') && (
                <div className="set-row" data-setting="about.updates">
                  <div className="set-row-text">
                    <div className="set-row-label">{H(`Version ${updateStatus?.currentVersion ?? '0.5.9'}`)}</div>
                    <div className="set-row-desc" role="status" aria-live="polite">
                      {updateStatus?.state === 'checking'
                        ? 'Checking for updates…'
                        : updateStatus?.state === 'up-to-date'
                          ? 'Serica is up to date.'
                          : updateStatus?.state === 'ready'
                            ? `Serica ${updateStatus.newVersion} is ready to install.`
                            : updateStatus?.state === 'error'
                              ? (updateStatus.error ?? 'Could not check for updates.')
                              : updateStatus?.state === 'needs-move'
                                ? 'Serica is running from a disk image or your Downloads folder, where it can’t update itself. Move it to Applications to get updates.'
                              : 'Checks for updates when it opens.'}
                    </div>
                  </div>
                  <div className="set-row-control">
                    {updateStatus?.state === 'needs-move' ? (
                      <button type="button" className="set-btn primary" onClick={() => void tauriBridge.moveToApplications().catch(() => {})}>
                        Move to Applications
                      </button>
                    ) : ready ? (
                      <button type="button" className="set-btn primary" onClick={() => void tauriBridge.installUpdate().catch(() => {})}>
                        Restart to update
                      </button>
                    ) : (
                      <button type="button" className="set-btn" disabled={busy} onClick={() => void tauriBridge.checkForUpdate().then(setUpdateStatus).catch(() => {})}>
                        Check for updates
                      </button>
                    )}
                  </div>
                </div>
              )}

              {matchesRow('about.changelog') && (
                <div className="set-row" data-setting="about.changelog">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Changelog')}</div>
                    <div className="set-row-desc">{H('What changed in each version')}</div>
                  </div>
                  <div className="set-row-control">
                    <button
                      type="button"
                      className="set-btn"
                      onClick={() => void window.serica?.createTab?.('https://www.serica.live/changelog')}
                    >
                      <ExternalLink size={13} aria-hidden="true" /> Open
                    </button>
                  </div>
                </div>
              )}

              {matchesRow('about.credits') && (
                <div className="set-row" data-setting="about.credits">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Open-source notices')}</div>
                    <div className="set-row-desc">
                      {H('Microsoft WebView2, Tauri, Brave adblock-rust, Geist, Syne, Source Serif 4, Lucide icons and alrra browser logos')}
                    </div>
                  </div>
                  <div className="set-row-control">
                    <button
                      type="button"
                      className="set-btn"
                      onClick={() => void window.serica?.openExternalUrl?.('https://github.com/icesucksatguitar/Serica')}
                    >
                      <ExternalLink size={13} aria-hidden="true" /> Source
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      }
    }
  };

  const sectionsToRender = useMemo(() => {
    if (!isSearching) return [activeSection];
    const seen = new Set<SettingsSectionId>();
    const list: SettingsSectionId[] = [];
    for (const r of searchResults) {
      if (!seen.has(r.section)) {
        seen.add(r.section);
        list.push(r.section);
      }
    }
    return list;
  }, [activeSection, isSearching, searchResults]);

  return (
    <div
      ref={contentRef}
      className="settings-page-root"
      style={{ top: insetTop, right: insetRight, bottom: insetBottom, left: insetLeft }}
    >
      <RowResetContext.Provider value={resetApi}>
      <div className="settings-layout">
        {/* The sheen of the thread, shared by the search underline and the strand. */}
        <svg className="set-defs" aria-hidden="true" width="0" height="0">
          <defs>
            <linearGradient id="set-sheen" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="240" y2="0" spreadMethod="reflect">
              <stop offset="0" style={{ stopColor: 'var(--silk-1)' }} />
              <stop offset="0.5" style={{ stopColor: 'var(--silk-2)' }} />
              <stop offset="1" style={{ stopColor: 'var(--silk-3)' }} />
              {!still && <animateTransform attributeName="gradientTransform" type="translate" from="0 0" to="480 0" dur="9s" repeatCount="indefinite" />}
            </linearGradient>
            <filter id="set-glow" x="-20%" y="-300%" width="140%" height="700%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>
        </svg>
        <div className="settings-sidebar">
          <div className="set-search-box">
            <Search size={15} strokeWidth={1.8} className="set-search-icon" aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              className="set-search-input"
              placeholder="Search settings"
              aria-label="Search settings"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults[0]) {
                  e.preventDefault();
                  goToRow(searchResults[0].id);
                }
              }}
            />
            <svg className="set-search-line" aria-hidden="true" viewBox="0 0 220 6" preserveAspectRatio="none">
              <path d="M0 3 C 60 2, 120 4, 220 3" fill="none" stroke="url(#set-sheen)" vectorEffect="non-scaling-stroke" />
            </svg>
            {!query && <kbd aria-hidden="true">/</kbd>}
            {query && (
              <button
                type="button"
                className="set-search-clear"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  searchRef.current?.focus();
                }}
              >
                <X size={12} aria-hidden="true" />
              </button>
            )}
          </div>

          <nav className={`set-nav${moved && !still ? ' moved' : ''}`} aria-label="Settings sections">
            <svg
              className="set-strand"
              aria-hidden="true"
              viewBox="0 0 120 40"
              style={{ transform: `translateY(${activeIndex * 42}px)`, visibility: isSearching ? 'hidden' : undefined }}
            >
              {/* A new key on every change of section restarts the pluck and the redraw. */}
              <g key={activeSection}>
                <path pathLength={1} d={STRAND} fill="none" stroke="url(#set-sheen)" strokeWidth="5" opacity="0.5" filter="url(#set-glow)" />
                <path pathLength={1} d={STRAND} fill="none" stroke="url(#set-sheen)" strokeWidth="1.6" strokeLinecap="round" />
              </g>
            </svg>
            {SETTINGS_SECTIONS.map((sec, idx) => {
              const selected = !isSearching && activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  ref={(el) => {
                    navRefs.current[idx] = el;
                  }}
                  type="button"
                  aria-current={selected ? 'page' : undefined}
                  className="set-nav-item"
                  onClick={() => {
                    setQuery('');
                    onNavigateSection(sec.id);
                  }}
                  onKeyDown={(e) => handleNavKeyDown(idx, e)}
                >
                  {sec.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="settings-content-scroll">
          <div className="settings-content-inner">
            {!isSearching && (
              <div className="set-page-head">
                <h1 key={activeSection} className={`set-page-title${moved && !still ? ' moved' : ''}`}>{SETTINGS_SECTIONS.find((s) => s.id === activeSection)?.label}</h1>
                {changedInSection.length > 0 && (
                  <button
                    type="button"
                    className="set-btn"
                    onClick={() => resetApi.resetRows(changedInSection, SETTINGS_SECTIONS.find((s) => s.id === activeSection)?.label ?? 'Section')}
                  >
                    Reset section
                  </button>
                )}
              </div>
            )}
            {isSearching && sectionsToRender.length === 0 ? (
              <div className="set-empty-search" role="status">
                No settings match “{query.trim()}”
              </div>
            ) : (
              sectionsToRender.map((sec) => renderSectionContent(sec))
            )}
          </div>
          <div className="set-toast-slot" role="status" aria-live="polite">
            {undo && (
              <div key={undo.n} className="set-toast">
                <span>Reset “{undo.label}” to default</span>
                <button
                  type="button"
                  className="set-btn"
                  onClick={() => {
                    onUpdateSettings(undo.patch as Partial<BrowserSettings>);
                    setUndo(null);
                  }}
                >
                  Undo
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      </RowResetContext.Provider>
    </div>
  );
});
