import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cookie,
  Copy,
  ExternalLink,
  FolderOpen,
  Gauge,
  Globe,
  Info,
  Keyboard,
  Music,
  Palette,
  PanelsTopLeft,
  Pin,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { tauriBridge, type UpdateStatus } from '../../adapter/tauriBridge';
import {
  ACCENT_PRESETS,
  ARCHIVE_INTERVAL_OPTIONS,
  DEFAULT_SEARCH_QOL,
  SEARCH_ENGINES,
  TEXT_SIZE_PX,
  type AccentPreset,
  type ArchiveIntervalHours,
  type CloseTabFocus,
  type InterfaceDensity,
  type SearchEngineId,
  type SearchQolSettings,
  type SidebarPosition,
  type StartupBehavior,
  textScaleToPx,
} from '../../shared/settings';
import { animate } from '../../ui/motion';
import { reduceMotion } from '../../ui/tokens';
import {
  SHORTCUT_DEFS,
  effectiveShortcut,
  findShortcutConflict,
  formatKeyEventCombo,
  type ShortcutDef,
} from '../../shared/shortcuts';
import type { BrowserSettings, ExtensionInfo } from '../../types';
import type { ToolActions } from '../../shared/tools';
import { PERMISSION_COPY } from '../PermissionPrompt';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { claudeDesktopConfig } from '../McpConnectCard';
import type { PageSummaryMode, PreferredAi } from '../../shared/pageSummary';
import { Changed, RowResetContext } from './Changed';
import { ImportPanel } from './ImportPanel';
import { PerformanceView } from './PerformanceView';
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
  mode: 'light' | 'dark' | 'auto';
  onSetMode: (mode: 'light' | 'dark' | 'auto') => void;
  onOpenThemeStudio: () => void;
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

/**
 * Text size (B5). Saving it zooms the whole interface, this slider included,
 * so it is saved on release (the input's `change`), not on every move: the
 * value and the preview follow the pointer from local state meanwhile.
 */
const TextSizeSlider: React.FC<{ textScale: number; onCommit: (textScale: number) => void }> = ({ textScale, onCommit }) => {
  const savedPx = textScaleToPx(textScale);
  const [px, setPx] = useState(savedPx);
  const inputRef = useRef<HTMLInputElement>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => setPx(savedPx), [savedPx]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const onChange = () => commitRef.current(Number(el.value) / 16);
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
  const { min, max } = TEXT_SIZE_PX;
  return (
    <div className="set-scale-wrap">
      <div className="set-scale" style={{ '--pct': `${((px - min) / (max - min)) * 100}%` } as React.CSSProperties}>
        <span className="set-scale-a small" aria-hidden="true">A</span>
        <div className="set-scale-track">
          <input
            ref={inputRef}
            type="range"
            className="set-scale-input"
            min={min}
            max={max}
            step={1}
            aria-label="Text size"
            aria-valuetext={`${px} pixels`}
            value={px}
            onChange={(e) => setPx(Number(e.target.value))}
          />
        </div>
        <span className="set-scale-a large" aria-hidden="true">A</span>
        <output className="set-scale-value">{px} px</output>
      </div>
      {/* The interface is zoomed by the saved size, so scale against it to show the new size. */}
      <div className="set-scale-preview" aria-hidden="true" style={{ fontSize: `${(13 * px) / savedPx}px` }}>
        The quick brown fox
      </div>
    </div>
  );
};

/** One icon per category, so every button in the rail reads the same. */
const SECTION_ICONS: Record<SettingsSectionId, LucideIcon> = {
  general: SlidersHorizontal,
  appearance: Palette,
  tabs: PanelsTopLeft,
  privacy: ShieldCheck,
  ai: Sparkles,
  media: Music,
  extensions: Puzzle,
  performance: Gauge,
  shortcuts: Keyboard,
  about: Info,
};

export const SettingsPage: React.FC<SettingsPageProps> = React.memo(({
  tabUrl,
  onNavigateSection,
  settings,
  onUpdateSettings,
  mode,
  onSetMode,
  onOpenThemeStudio,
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
  const contentInnerRef = useRef<HTMLDivElement>(null);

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

  // §4.1 highlight sweep: once the sheet has landed, an accent outline lights
  // each visible control in reading order, 15 ms apart, holds and fades. Once
  // per open (this mounts per open), not as a tab; any input ends it. The
  // outlines are one layer of boxes animated with opacity only.
  const sweepOn = settings.settingsSweep !== false;
  useEffect(() => {
    const wrap = contentRef.current?.closest<HTMLElement>('.presence');
    const sheet = contentRef.current?.closest<HTMLElement>('.settings-sheet');
    if (!wrap || !sheet || !sweepOn || reduceMotion()) return;
    let layer: HTMLDivElement | null = null;
    const stop = () => {
      layer?.remove();
      layer = null;
    };
    const run = () => {
      const box = sheet.getBoundingClientRect();
      // Every rect is read before the layer is written: no forced layout.
      // Each box sits 2 px outside its control, like an outline.
      const boxes = Array.from(sheet.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]'))
        .filter((el) => !el.closest('[aria-hidden="true"]'))
        .map((el) => ({ r: el.getBoundingClientRect(), radius: getComputedStyle(el).borderRadius }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && r.bottom > box.top && r.top < box.bottom);
      if (!boxes.length) return;
      layer = document.createElement('div');
      layer.className = 'set-sweep';
      layer.setAttribute('aria-hidden', 'true');
      boxes.forEach(({ r, radius }, i) => {
        const o = document.createElement('i');
        o.style.cssText = `left:${r.left - box.left - 2}px;top:${r.top - box.top - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;border-radius:${radius};animation-delay:${i * 15}ms`;
        layer!.appendChild(o);
      });
      layer.lastElementChild!.addEventListener('animationend', stop);
      sheet.appendChild(layer);
    };
    if (wrap.hasAttribute('data-entered')) run();
    else wrap.addEventListener('presence-entered', run, { once: true });
    const opts = { capture: true, passive: true } as const;
    for (const t of ['pointerdown', 'wheel', 'keydown', 'scroll'] as const) sheet.addEventListener(t, stop, opts);
    return () => {
      wrap.removeEventListener('presence-entered', run);
      for (const t of ['pointerdown', 'wheel', 'keydown', 'scroll'] as const) sheet.removeEventListener(t, stop, opts);
      stop();
    };
    // Once per open: turning the toggle on mid-visit does not replay it.
  }, []);

  useEffect(() => {
    if (isSearching || !contentInnerRef.current) return;
    const block = contentInnerRef.current.querySelector<HTMLElement>('.set-section-block');
    if (!block) return;
    animate(
      block,
      [
        { opacity: 0, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { token: 'fast', ease: 'out' }
    );
  }, [activeSection, isSearching]);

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
                    <div className="set-row-desc">{H('Used in the new-tab search bar and floating command bar')}</div>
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
                    <div className="set-row-label">{H('History & URL suggestions')}<Changed id="search.suggestions" label="History & URL suggestions" /></div>
                    <div className="set-row-desc">{H('Show matching visited pages as you type in the bar')}</div>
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
              <h2 className="set-group-title">New-tab bar helpers</h2>
              {(
                [
                  ['search.qol.recentlyClosed', 'recentlyClosed', 'Recently closed tabs', 'Show up to three closed tabs when focusing an empty bar'],
                  ['search.qol.clipboardUrl', 'clipboardUrl', 'Clipboard link offer', 'Suggest opening a URL copied within the last 2 minutes on focus'],
                  ['search.qol.inlineAnswers', 'inlineAnswers', 'Inline math, units & time zones', 'Evaluate 24*7, unit conversions, and world clocks locally'],
                  ['search.qol.tabSearch', 'tabSearch', 'Tab search (@)', 'Type @ in the search bar to jump to any open tab'],
                  ['search.qol.commands', 'commands', 'Command palette (>)', 'Type > to search and invoke Serica commands'],
                  ['search.qol.siteShortcuts', 'siteShortcuts', 'Site search shortcuts (Tab)', 'Type yt + Tab or a domain to search inside that site'],
                  ['search.qol.typoFix', 'typoFix', 'Typo-safe domain suggestions', 'Suggest corrections like google.com when a domain looks mistyped'],
                  ['search.qol.scratchNotes', 'scratchNotes', 'Scratch pad (note:)', 'Save quick local plain-text notes directly from the search bar'],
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
                      <div className="set-row-label">Custom site search shortcuts</div>
                      <div className="set-row-desc">Built-ins include yt, g, gh, w, r, mdn, npm; add custom %s templates below</div>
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
              <h2 className="set-group-title">Startup & browser</h2>
              {matchesRow('general.startup') && (
                <div className="set-row" data-setting="general.startup">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('On startup')}<Changed id="general.startup" label="On startup" /></div>
                    <div className="set-row-desc">{H('Choose what tabs open when Serica launches')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="On startup"
                      value={(settings.startupBehavior ?? 'restore') as StartupBehavior}
                      options={[
                        { value: 'restore', label: 'Restore tabs' },
                        { value: 'newtab', label: 'Open New Tab' },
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
                    <div className="set-row-desc">
                      {H(
                        defaultStatus?.isDefault
                          ? 'Links from other apps open in Serica'
                          : 'Make Serica open links from Mail, Slack, and other apps'
                      )}
                    </div>
                  </div>
                  <div className="set-row-control">
                    {defaultStatus?.isDefault ? (
                      <span className="set-ok">
                        <Check size={14} aria-hidden="true" /> Serica is default
                      </span>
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
                    <div className="set-row-label">{H('Downloads location')}<Changed id="general.downloadsPath" label="Downloads location" /></div>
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
                      <FolderOpen size={13} aria-hidden="true" /> Choose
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
                    <div className="set-row-desc">{H('Show the system Save As dialog before starting downloads')}</div>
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

            {hasGroupMatch('general.displayName', 'general.import') && (
            <div className="set-group">
              <h2 className="set-group-title">Profile & import</h2>
              {matchesRow('general.displayName') && (
                <div className="set-row" data-setting="general.displayName">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Your name')}</div>
                    <div className="set-row-desc">{H('Shown in the new-tab greeting when enabled')}</div>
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
                      <div className="set-row-desc">{H('Bookmarks, history, and passwords from browsers on this PC')}</div>
                    </div>
                    <button type="button" className="set-btn" onClick={() => setShowImport((o) => !o)}>
                      {showImport ? 'Hide' : 'Import…'}
                    </button>
                  </div>
                  {showImport && <ImportPanel compact />}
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
            {hasGroupMatch('appearance.theme', 'appearance.accent') && (
            <div className="set-group">
              <h2 className="set-group-title">Theme & color</h2>
              {matchesRow('appearance.theme') && (
                <div className="set-row" data-setting="appearance.theme">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Theme')}</div>
                    <div className="set-row-desc">{H('Follows OS light/dark automatically or locks to a mode')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Theme mode"
                      value={mode}
                      options={[
                        { value: 'auto', label: 'System' },
                        { value: 'light', label: 'Light' },
                        { value: 'dark', label: 'Dark' },
                      ]}
                      onChange={(m) => onSetMode(m)}
                    />
                    <button type="button" className="set-btn" onClick={onOpenThemeStudio}>
                      Space palette…
                    </button>
                  </div>
                </div>
              )}

              {matchesRow('appearance.accent') && (
                <div className="set-row" data-setting="appearance.accent">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Accent color')}<Changed id="appearance.accent" label="Accent color" /></div>
                    <div className="set-row-desc">{H('Used for focus rings, active controls, and selected states')}</div>
                  </div>
                  <div className="set-row-control">
                    {(() => {
                      const key: AccentPreset = settings.accentPreset ?? 'cobalt';
                      const custom = key === 'custom' && settings.accentCustom;
                      return (
                        <button
                          type="button"
                          className="set-btn set-accent-open"
                          aria-haspopup="dialog"
                          onClick={() => void window.serica?.openAccentWindow?.()}
                        >
                          <span
                            className="set-accent-dot"
                            style={{ background: custom || (key === 'custom' ? 'var(--accent)' : `var(--accent-preset-${key})`) }}
                            aria-hidden="true"
                          />
                          <span>{custom ? custom.toUpperCase() : ACCENT_PRESETS[key].label}</span>
                          <span className="set-accent-more">Change…</span>
                        </button>
                      );
                    })()}
                  </div>
                </div>
              )}

            </div>
            )}

            {hasGroupMatch('appearance.topbar', 'appearance.tabLayout', 'appearance.sidebarSide', 'appearance.density', 'appearance.textScale') && (
            <div className="set-group">
              <h2 className="set-group-title">Chrome & layout</h2>
              {matchesRow('appearance.topbar') && (
                <div className="set-row" data-setting="appearance.topbar">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Top bar')}<Changed id="appearance.topbar" label="Top bar" /></div>
                    <div className="set-row-desc">{H('Full, Slim (32px), or Hidden — cycle anytime with Ctrl+Shift+B')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Top bar mode"
                      disabled={topTabs}
                      value={settings.topBarMode ?? 'full'}
                      options={[
                        { value: 'full', label: 'Full' },
                        { value: 'slim', label: 'Slim' },
                        { value: 'hidden', label: 'Hidden' },
                      ]}
                      onChange={(topBarMode) => onUpdateSettings({ topBarMode })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('appearance.tabLayout') && (
                <div className="set-row" data-setting="appearance.tabLayout">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Tabs placement')}<Changed id="appearance.tabLayout" label="Tabs placement" /></div>
                    <div className="set-row-desc">{H('Docked sidebar or classic tab strip across the top')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Tabs placement"
                      value={settings.tabLayout}
                      options={[
                        { value: 'sidebar', label: 'Sidebar' },
                        { value: 'top', label: 'Across the top' },
                      ]}
                      onChange={(tabLayout) => onUpdateSettings({ tabLayout })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('appearance.sidebarSide') && (
                <div className="set-row" data-setting="appearance.sidebarSide">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Sidebar position')}<Changed id="appearance.sidebarSide" label="Sidebar position" /></div>
                    <div className="set-row-desc">{H('Choose which edge of the window holds the sidebar')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Sidebar position"
                      disabled={topTabs}
                      value={(settings.sidebarPosition ?? 'left') as SidebarPosition}
                      options={[
                        { value: 'left', label: 'Left' },
                        { value: 'right', label: 'Right' },
                      ]}
                      onChange={(sidebarPosition) => onUpdateSettings({ sidebarPosition })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('appearance.density') && (
                <div className="set-row" data-setting="appearance.density">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Interface density')}<Changed id="appearance.density" label="Interface density" /></div>
                    <div className="set-row-desc">{H('Tighter rows and padding in Compact mode')}</div>
                  </div>
                  <div className="set-row-control">
                    <Segmented
                      label="Interface density"
                      value={(settings.interfaceDensity ?? 'comfortable') as InterfaceDensity}
                      options={[
                        { value: 'comfortable', label: 'Comfortable' },
                        { value: 'compact', label: 'Compact' },
                      ]}
                      onChange={(interfaceDensity) => onUpdateSettings({ interfaceDensity })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('appearance.textScale') && (
                <div className="set-row" data-setting="appearance.textScale">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Text size')}<Changed id="appearance.textScale" label="Text size" /></div>
                    <div className="set-row-desc">
                      {H('Interface and default page zoom')}
                    </div>
                  </div>
                  <div className="set-row-control">
                    <TextSizeSlider textScale={settings.textScale} onCommit={(textScale) => onUpdateSettings({ textScale })} />
                  </div>
                </div>
              )}

            </div>
            )}

            {hasGroupMatch('appearance.reduceMotion', 'appearance.sweep') && (
            <div className="set-group">
              <h2 className="set-group-title">Motion</h2>
              {matchesRow('appearance.reduceMotion') && (
                <div className="set-row" data-setting="appearance.reduceMotion">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Reduce motion')}<Changed id="appearance.reduceMotion" label="Reduce motion" /></div>
                    <div className="set-row-desc">{H('Replaces spring motion and slides with quick opacity fades')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={Boolean(settings.reduceMotion)}
                      label="Reduce motion"
                      onChange={(reduceMotion) => onUpdateSettings({ reduceMotion })}
                    />
                  </div>
                </div>
              )}

              {matchesRow('appearance.sweep') && (
                <div className="set-row" data-setting="appearance.sweep">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Highlight controls when settings opens')}<Changed id="appearance.sweep" label="Highlight controls when settings opens" /></div>
                    <div className="set-row-desc">{H('A brief outline sweeps across the controls each time settings opens')}</div>
                  </div>
                  <div className="set-row-control">
                    <Switch
                      checked={settings.settingsSweep !== false}
                      label="Highlight controls when settings opens"
                      onChange={(settingsSweep) => onUpdateSettings({ settingsSweep })}
                    />
                  </div>
                </div>
              )}
            </div>
            )}
          </div>
        );

      case 'tabs':
        return (
          <div key="tabs" className="set-section-block">
            {isSearching && (
              <button type="button" className="set-search-section-link" onClick={() => { setQuery(''); onNavigateSection('tabs'); }}>
                Tabs
              </button>
            )}
            {hasGroupMatch('tabs.newTabStyle', 'tabs.hoverPreviews', 'tabs.closeFocus', 'tabs.archive') && (
            <div className="set-group">
              <h2 className="set-group-title">Behavior</h2>
              {matchesRow('tabs.newTabStyle') && (
                <div className="set-row" data-setting="tabs.newTabStyle">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Ctrl+T new tab behavior')}<Changed id="tabs.newTabStyle" label="Ctrl+T new tab behavior" /></div>
                    <div className="set-row-desc">{H('Open the new-tab page at once or a floating address bar first')}</div>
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
                    <div className="set-row-desc">{H('Show title and page thumbnail when hovering background tabs')}</div>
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
                    <div className="set-row-desc">{H('Focus the next tab in the list or your most recently used tab')}</div>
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
                    <div className="set-row-desc">{H('Move older idle Today tabs out of the list into Archive')}</div>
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
                    <div className="set-row-desc">{H('Render PDF documents cleanly in dark theme while keeping color charts')}</div>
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
                Privacy &amp; security
              </button>
            )}
            {hasGroupMatch('privacy.shields', 'privacy.tunnel') && (
            <div className="set-group">
              <h2 className="set-group-title">Tracking protection</h2>
              {matchesRow('privacy.shields') && (
                <div className="set-row" data-setting="privacy.shields">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Shields tracker & ad blocker')}<Changed id="privacy.shields" label="Shields tracker & ad blocker" /></div>
                    <div className="set-row-desc">{H('Blocks ads, analytics, and known fingerprinting scripts')}</div>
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
                    <div className="set-row-label">{H('Privacy tunnel (DNS / Proxy / Tor)')}</div>
                    <div className="set-row-desc">{H('Configure encrypted DNS, Tor routing, and kill switch')}</div>
                  </div>
                  <div className="set-row-control">
                    <button type="button" className="set-btn" onClick={() => toolActions?.vpn?.()}>
                      Open tunnel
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
                    <div className="set-row-desc">Prevent embedded third-party sites from setting tracking cookies</div>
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
                    <div className="set-row-desc">Signs out on exit everywhere except your protected keep-list</div>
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
                      <div className="set-row-desc">Inspect or clear cookies in the current profile</div>
                    </div>
                    <button type="button" className="set-btn" onClick={() => void loadCookies()}>
                      <Cookie size={13} aria-hidden="true" /> {cookieList.state === 'idle' ? 'See all' : 'Refresh'}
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

            {matchesRow('privacy.permissions') && (
              <div className="set-group" data-setting="privacy.permissions">
                <h2 className="set-group-title">Remembered site permissions</h2>
                {permissionOrigins.length === 0 ? (
                  <p className="set-state-msg">
                    No remembered permissions yet. Answers given on sites for camera, microphone, or location appear here.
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
                      <div className="set-row-label">{H('Clear browsing history')}</div>
                      <div className="set-row-desc">
                        {clearedNotice ?? H('Remove visited pages for the selected time range')}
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
                          setClearedNotice(`Cleared ${removed ?? 0} history entry(ies).`);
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
              <h2 className="set-group-title">Assistants &amp; local agents</h2>
              {matchesRow('ai.panel') && (
                <div className="set-row" data-setting="ai.panel">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('AI assistant panel')}</div>
                    <div className="set-row-desc">{H('Prewarmed side drawer for Claude, ChatGPT, or local AI (Ctrl+Shift+A)')}</div>
                  </div>
                  <div className="set-row-control">
                    <button type="button" className="set-btn" onClick={() => toolActions?.ai?.()}>
                      Open drawer
                    </button>
                  </div>
                </div>
              )}

              {matchesRow('ai.preferred') && (
                <div className="set-row" data-setting="ai.preferred">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Preferred AI')}<Changed id="ai.preferred" label="Preferred AI" /></div>
                    <div className="set-row-desc">{H('The assistant the AI panel opens and page summaries go to')}</div>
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
                    <div className="set-row-label">{H('Local MCP endpoint')}<Changed id="ai.mcp" label="Local MCP endpoint" /></div>
                    <div className="set-row-desc">
                      {mcpStatus?.running
                        ? `Listening on ${mcpStatus.url}`
                        : mcpStatus?.error
                          ? mcpStatus.error
                          : H('Loopback MCP server for local coding agents (off by default)')}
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
                    <div className="set-row-desc">{H('Show picture-in-picture when switching away from a playing video')}</div>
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
                <h2 className="set-group-title" style={{ marginTop: 0 }}>{H('Installed extensions')}<Changed id="extensions.list" label="Pinned extensions" /></h2>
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
                Shortcuts
              </button>
            )}
            <div className="set-group" data-setting="shortcuts.list">
              <div className="set-row-head">
                <h2 className="set-group-title" style={{ marginTop: 0 }}>Keyboard shortcuts<Changed id="shortcuts.list" label="Keyboard shortcuts" /></h2>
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
                    <strong className="set-mono">{conflictPrompt.combo}</strong> is already assigned to “{conflictPrompt.conflict.label}”. Reassign?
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
                          title={`Restore default (${def.defaultCombo})`}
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
                        {isCapturing ? 'Press keys… (Esc)' : activeCombo}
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
                              : 'Checks for updates automatically on launch.'}
                    </div>
                  </div>
                  <div className="set-row-control">
                    {ready ? (
                      <button type="button" className="set-btn primary" onClick={() => void tauriBridge.installUpdate().catch(() => {})}>
                        Restart to update
                      </button>
                    ) : (
                      <button type="button" className="set-btn" disabled={busy} onClick={() => void tauriBridge.checkForUpdate().then(setUpdateStatus).catch(() => {})}>
                        <RefreshCw size={13} aria-hidden="true" /> Check for updates
                      </button>
                    )}
                  </div>
                </div>
              )}

              {matchesRow('about.changelog') && (
                <div className="set-row" data-setting="about.changelog">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Changelog')}</div>
                    <div className="set-row-desc">{H('What changed in each version, on serica.live')}</div>
                  </div>
                  <div className="set-row-control">
                    <button
                      type="button"
                      className="set-btn"
                      onClick={() => void window.serica?.createTab?.('https://www.serica.live/changelog')}
                    >
                      <ExternalLink size={13} aria-hidden="true" /> View changelog
                    </button>
                  </div>
                </div>
              )}

              {matchesRow('about.credits') && (
                <div className="set-row" data-setting="about.credits">
                  <div className="set-row-text">
                    <div className="set-row-label">{H('Engine & open-source notices')}</div>
                    <div className="set-row-desc">
                      {H('Microsoft WebView2, Tauri, Brave adblock-rust, Geist & Geist Mono, Lucide icons.')}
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
        <aside className="settings-sidebar" aria-label="Settings sections">
          <div className="set-search-box">
            <Search size={14} className="set-search-icon" aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              className="set-search-input"
              placeholder="Search settings (/)"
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

          <nav className="set-nav" role="tablist" aria-orientation="vertical">
            {!isSearching && (
              <span
                className="set-nav-indicator"
                aria-hidden="true"
                style={{ transform: `translateY(calc(${activeIndex} * var(--set-nav-h, 36px)))` }}
              />
            )}
            {SETTINGS_SECTIONS.map((sec, idx) => {
              const selected = !isSearching && activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  ref={(el) => {
                    navRefs.current[idx] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`set-nav-item${selected ? ' is-active' : ''}`}
                  onClick={() => {
                    setQuery('');
                    onNavigateSection(sec.id);
                  }}
                  onKeyDown={(e) => handleNavKeyDown(idx, e)}
                >
                  {(() => {
                    const Icon = SECTION_ICONS[sec.id];
                    return <Icon size={15} strokeWidth={1.75} className="set-nav-icon" aria-hidden="true" />;
                  })()}
                  <span className="set-nav-label">{sec.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="settings-content-scroll" role="tabpanel">
          <div ref={contentInnerRef} className="settings-content-inner">
            {!isSearching && (
              <div className="set-page-head">
                <h1 className="set-page-title">{SETTINGS_SECTIONS.find((s) => s.id === activeSection)?.label}</h1>
                {changedInSection.length > 0 && (
                  <button
                    type="button"
                    className="set-btn"
                    onClick={() => resetApi.resetRows(changedInSection, SETTINGS_SECTIONS.find((s) => s.id === activeSection)?.label ?? 'Section')}
                  >
                    <RotateCcw size={13} aria-hidden="true" /> Reset section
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
