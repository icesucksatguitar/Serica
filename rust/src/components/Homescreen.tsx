import React, { Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Clipboard,
  Command as CommandIcon,
  CornerDownLeft,
  FileText,
  Globe,
  Layers,
  RotateCcw,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react';
import '@fontsource-variable/playfair-display';
import { animate } from '../ui/motion';
import { reduceMotion } from '../ui/tokens';
import type {
  CustomSearchShortcut,
  HistoryEntry,
  SearchEngineId,
  SearchQolSettings,
  Space,
  TabState,
} from '../types';
import { DEFAULT_SEARCH_QOL, buildSearchUrl, SEARCH_ENGINES } from '../shared/settings';
import {
  buildMiniCalendar,
  buildSiteShortcutUrl,
  evaluateMath,
  evaluateTimezoneQuery,
  evaluateUnitConversion,
  extractClipboardUrl,
  filterTabsForSearch,
  findSiteShortcut,
  findTypoDomainSuggestion,
  formatDateLine,
  formatScratchNotesExport,
  fuzzyMatchCommands,
  getGreetingText,
  loadScratchNotes,
  msUntilNextGreetingBoundary,
  normalizeDirectNavigation,
  parseNoteQuery,
  persistScratchNotes,
  type ScratchNote,
  type SericaCommandDef,
  type SiteShortcut,
} from '../utils/homeQol';
import { rankUrlSuggestions } from '../utils/urlAutocomplete';
import { SiteIcon } from './SiteIcon';
import { SafeBoundary } from './SafeBoundary';
import { BELL_WORDS, playJingle, useFestive } from '../shared/festive';
import type { SolarStatus } from '../solar/SolarSystem';

// The solar system (three.js and the scene) loads after the new tab has painted.
const SolarBackdrop = lazy(() => import('../solar/SolarBackdrop'));

export interface HomescreenProps {
  tabId?: string;
  userName?: string | null;
  searchEngine: SearchEngineId;
  showGreeting?: boolean;
  /** Everything Serica Shields has blocked so far (the Shields panel's "Trackers blocked"). */
  trackersBlocked?: number;
  searchSuggestions?: boolean;
  searchQol?: SearchQolSettings;
  customShortcuts?: CustomSearchShortcut[];
  searchTrigger?: boolean | number;
  tabs: TabState[];
  spaces: Space[];
  /** The space whose planet the new tab orbits. */
  activeSpaceId?: string;
  closedTabs?: TabState[];
  detachedTabs?: string[];
  insetLeft: number;
  insetRight: number;
  insetTop: number;
  insetBottom: number;
  onNavigate: (url: string) => void;
  onOpenNewTab?: (url: string) => void;
  onSelectTab?: (tabId: string) => void;
  onRunCommand?: (id: SericaCommandDef['id']) => void;
  onReopenClosedEntry?: (tabId: string) => void;
  onDismissClosedEntry?: (tabId: string) => void;
  onReopenAllClosed?: () => void;
}

type SuggestionRow =
  | {
      id: string;
      kind: 'clipboard';
      primary: string;
      secondary: string;
      url: string;
    }
  | {
      id: string;
      kind: 'closed';
      tab: TabState;
      primary: string;
      secondary: string;
    }
  | {
      id: string;
      kind: 'answer';
      primary: string;
      secondary: string;
      copyValue: string;
    }
  | {
      id: string;
      kind: 'typo';
      primary: string;
      secondary: string;
      url: string;
    }
  | {
      id: string;
      kind: 'tab';
      tab: TabState;
      primary: string;
      secondary: string;
    }
  | {
      id: string;
      kind: 'command';
      command: SericaCommandDef;
      primary: string;
      secondary?: string;
    }
  | {
      id: string;
      kind: 'note-save';
      text: string;
      primary: string;
      secondary: string;
    }
  | {
      id: string;
      kind: 'note-item';
      note: ScratchNote;
      primary: string;
      secondary: string;
    }
  | {
      id: string;
      kind: 'note-export';
      primary: string;
      secondary: string;
    }
  | {
      id: string;
      kind: 'site-search';
      shortcut: SiteShortcut;
      searchQuery: string;
      primary: string;
      secondary: string;
      url: string;
    }
  | {
      id: string;
      kind: 'history' | 'search';
      primary: string;
      secondary?: string;
      url: string;
    };

const CLIPBOARD_TTL_MS = 120_000;

function writeClipboardText(text: string): void {
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => {});
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', 'true');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } finally {
    ta.remove();
  }
}

function downloadScratchNotes(notes: readonly ScratchNote[]): void {
  const body = formatScratchNotesExport(notes);
  if (!body) return;
  const blob = new Blob([body + '\n'], { type: 'text/plain;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = `serica-notes-${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 2500);
}

function formatHostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

export const Homescreen: React.FC<HomescreenProps> = ({
  tabId,
  userName,
  searchEngine,
  showGreeting = true,
  trackersBlocked = 0,
  searchSuggestions = true,
  searchQol = DEFAULT_SEARCH_QOL,
  customShortcuts,
  searchTrigger,
  tabs,
  spaces,
  activeSpaceId,
  closedTabs = [],
  detachedTabs = [],
  insetLeft,
  insetRight,
  insetTop,
  insetBottom,
  onNavigate,
  onOpenNewTab,
  onSelectTab,
  onRunCommand,
  onReopenClosedEntry,
  onDismissClosedEntry,
  onReopenAllClosed,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const greetingRef = useRef<HTMLHeadingElement>(null);
  const barWrapRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const prevTabIdRef = useRef<string | undefined>(tabId);
  const userInteractedRef = useRef(false);

  const [query, setQuery] = useState('');
  const [activeSiteChip, setActiveSiteChip] = useState<SiteShortcut | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [notes, setNotes] = useState<ScratchNote[]>(() => loadScratchNotes());

  const [clipboardOffer, setClipboardOffer] = useState<{ url: string; label: string; expiresAt: number } | null>(null);
  const dismissedClipboardRef = useRef<string | null>(null);
  const seenClipboardRef = useRef<{ url: string; firstSeenAt: number } | null>(null);

  const [historyHosts, setHistoryHosts] = useState<string[]>([]);
  const [historyMatches, setHistoryMatches] = useState<HistoryEntry[]>([]);

  const [now, setNow] = useState(() => new Date());
  // Which greeting (from greetings.md) this new tab shows: picked once per
  // tab, so it never changes while someone reads it.
  const greetingPick = useMemo(() => Math.random(), [tabId]);
  const [greetingText, setGreetingText] = useState(() => getGreetingText(new Date(), userName, greetingPick));
  const festive = useFestive();
  const rootRef = useRef<HTMLDivElement>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [solar, setSolar] = useState<SolarStatus>({ state: 'loading' });
  const spaceMode = solar.state !== 'unsupported';
  // One system per profile: the planets of the spaces beside the active one.
  const systemSpaces = useMemo(() => {
    const profileId = spaces.find((s) => s.id === activeSpaceId)?.profileId;
    return profileId ? spaces.filter((s) => s.profileId === profileId) : spaces;
  }, [spaces, activeSpaceId]);

  // Subtle staggered fade-up entrance on mount via WAAPI motion layer.
  useLayoutEffect(() => {
    const rm = reduceMotion();
    const g = greetingRef.current;
    const b = barWrapRef.current;
    const d = dateRef.current;
    if (g) {
      animate(
        g,
        rm ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0px)' }],
        { durationMs: rm ? 100 : 320, ease: 'out' }
      );
    }
    if (b) {
      animate(
        b,
        rm ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0px)' }],
        { durationMs: rm ? 100 : 320, delayMs: rm ? 0 : 40, ease: 'out' }
      );
    }
    if (d) {
      animate(d, [{ opacity: 0 }, { opacity: 1 }], { durationMs: rm ? 80 : 200, delayMs: rm ? 0 : 80, ease: 'out' });
    }
  }, []);

  // Ensure sub-50ms focus when new tab opens or searchTrigger fires; preserve input across optimistic -> real newtab handoff.
  useLayoutEffect(() => {
    const prev = prevTabIdRef.current;
    prevTabIdRef.current = tabId;
    const isSamePendingHandoff = Boolean(prev?.startsWith('__pending_newtab_') && tabId && !tabId.startsWith('__pending_newtab_'));
    if (prev !== undefined && prev !== tabId && !isSamePendingHandoff) {
      setQuery('');
      setActiveSiteChip(null);
      setDropdownOpen(false);
      setSelectedIndex(0);
      userInteractedRef.current = false;
    }
    const el = inputRef.current;
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
  }, [tabId, searchTrigger]);

  // Minute-boundary clock update with zero layout shift + boundary greeting crossfade.
  useEffect(() => {
    let timer = 0;
    const armMinute = () => {
      const d = new Date();
      const msToNextMin = (60 - d.getSeconds()) * 1000 - d.getMilliseconds() + 50;
      timer = window.setTimeout(() => {
        setNow(new Date());
        armMinute();
      }, Math.max(250, msToNextMin));
    };
    armMinute();
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let boundaryTimer = 0;
    const schedule = () => {
      const current = new Date();
      const nextText = getGreetingText(current, userName, greetingPick);
      setGreetingText((prev) => {
        if (prev !== nextText && greetingRef.current) {
          animate(greetingRef.current, [{ opacity: 0 }, { opacity: 1 }], { durationMs: 200, ease: 'out' });
        }
        return nextText;
      });
      boundaryTimer = window.setTimeout(schedule, msUntilNextGreetingBoundary(current));
    };
    schedule();
    return () => window.clearTimeout(boundaryTimer);
  }, [userName, greetingPick]);

  // Preload history domains once after mount for typo-safe domain preference without keystroke delay.
  useEffect(() => {
    let active = true;
    const loadHosts = async () => {
      try {
        const entries = await window.serica?.getHistory?.({ limit: 80 });
        if (!active || !entries) return;
        const hosts: string[] = [];
        const seen = new Set<string>();
        for (const e of entries) {
          try {
            const h = new URL(e.url).hostname.replace(/^www\./, '').toLowerCase();
            if (h && !seen.has(h)) {
              seen.add(h);
              hosts.push(h);
            }
          } catch {
            // ignore non-http URLs
          }
        }
        setHistoryHosts(hosts);
      } catch {
        // ignore if history API unavailable
      }
    };
    void loadHosts();
    return () => {
      active = false;
    };
  }, []);

  // Fetch matching history suggestions lazily when typing regular queries (never blocks keystroke!).
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || activeSiteChip || trimmed.startsWith('@') || trimmed.startsWith('>') || /^note:/i.test(trimmed)) {
      setHistoryMatches([]);
      return;
    }
    let alive = true;
    const handle = window.setTimeout(async () => {
      try {
        const res = await window.serica?.historySuggest?.(trimmed, 6);
        if (alive && Array.isArray(res)) {
          setHistoryMatches(res);
        }
      } catch {
        if (alive) setHistoryMatches([]);
      }
    }, 30);
    return () => {
      alive = false;
      window.clearTimeout(handle);
    };
  }, [query, activeSiteChip]);

  // Clipboard URL check runs STRICTLY on explicit bar interaction / focus (never background polling).
  const checkClipboardOnInteraction = useCallback(async () => {
    if (!searchQol.clipboardUrl) {
      setClipboardOffer(null);
      return;
    }
    try {
      const offer = await window.serica?.readClipboardOffer?.();
      const rawText = offer?.text ?? (await window.serica?.readClipboardText?.());
      const parsed = extractClipboardUrl(rawText);
      if (!parsed || parsed.url === dismissedClipboardRef.current) {
        setClipboardOffer(null);
        return;
      }
      if (typeof offer?.ageMs === 'number' && offer.ageMs > CLIPBOARD_TTL_MS) {
        setClipboardOffer(null);
        return;
      }
      const ts = Date.now();
      if (!seenClipboardRef.current || seenClipboardRef.current.url !== parsed.url) {
        seenClipboardRef.current = { url: parsed.url, firstSeenAt: ts };
      }
      const elapsedSinceSeen = ts - seenClipboardRef.current.firstSeenAt;
      if (elapsedSinceSeen > CLIPBOARD_TTL_MS) {
        setClipboardOffer(null);
        return;
      }
      setClipboardOffer({
        url: parsed.url,
        label: parsed.label,
        expiresAt:
          typeof offer?.ageMs === 'number'
            ? ts + Math.max(0, CLIPBOARD_TTL_MS - offer.ageMs)
            : seenClipboardRef.current.firstSeenAt + CLIPBOARD_TTL_MS,
      });
    } catch {
      // Respect OS permission prompt denial / unavailability silently.
    }
  }, [searchQol.clipboardUrl]);

  // Clear stale clipboard offer right at its 2-minute TTL.
  useEffect(() => {
    if (!clipboardOffer) return;
    const msLeft = clipboardOffer.expiresAt - Date.now();
    if (msLeft <= 0) {
      setClipboardOffer(null);
      return;
    }
    const t = window.setTimeout(() => setClipboardOffer(null), msLeft + 50);
    return () => window.clearTimeout(t);
  }, [clipboardOffer]);

  const trimmedQuery = query.trim();

  // Compute all suggestion rows synchronously (< 2ms per keystroke).
  const rows: SuggestionRow[] = useMemo(() => {
    // Active site-search chip mode ("Search YouTube").
    if (activeSiteChip) {
      const targetUrl = buildSiteShortcutUrl(activeSiteChip, trimmedQuery);
      return [
        {
          id: `site-chip-${activeSiteChip.keyword}`,
          kind: 'site-search',
          shortcut: activeSiteChip,
          searchQuery: trimmedQuery,
          primary: trimmedQuery ? `Search ${activeSiteChip.name} for "${trimmedQuery}"` : `Open ${activeSiteChip.domain}`,
          secondary: activeSiteChip.domain,
          url: targetUrl,
        },
      ];
    }

    // Empty bar -> only on user focus/click/ArrowDown: Clipboard URL + Recently closed (up to 3) + Open all.
    if (!trimmedQuery) {
      if (!dropdownOpen) return [];
      const out: SuggestionRow[] = [];
      if (searchQol.clipboardUrl && clipboardOffer && clipboardOffer.expiresAt > Date.now()) {
        out.push({
          id: `clip-${clipboardOffer.url}`,
          kind: 'clipboard',
          primary: `Go to copied link: ${clipboardOffer.label}`,
          secondary: 'Clipboard',
          url: clipboardOffer.url,
        });
      }
      if (searchQol.recentlyClosed && closedTabs.length > 0) {
        for (const tab of closedTabs.slice(0, 3)) {
          out.push({
            id: `closed-${tab.id}`,
            kind: 'closed',
            tab,
            primary: tab.title?.trim() || formatHostLabel(tab.url),
            secondary: formatHostLabel(tab.url),
          });
        }
      }
      return out;
    }

    // @ Tab search across open tabs / windows.
    if (searchQol.tabSearch && query.startsWith('@')) {
      return filterTabsForSearch(query, tabs, spaces, detachedTabs).map(({ tab, spaceName, inOtherWindow }) => ({
        id: `tab-${tab.id}`,
        kind: 'tab',
        tab,
        primary: tab.title?.trim() || formatHostLabel(tab.url),
        secondary: `${formatHostLabel(tab.url)}${inOtherWindow ? ' · Other window' : spaceName ? ` · ${spaceName}` : ''}`,
      }));
    }

    // > Command palette.
    if (searchQol.commands && query.startsWith('>')) {
      return fuzzyMatchCommands(query).map((command) => ({
        id: `cmd-${command.id}`,
        kind: 'command',
        command,
        primary: command.label,
        secondary: command.shortcut,
      }));
    }

    // note: Scratch pad.
    if (searchQol.scratchNotes) {
      const noteParsed = parseNoteQuery(query);
      if (noteParsed) {
        const out: SuggestionRow[] = [];
        if (noteParsed.kind === 'save') {
          out.push({
            id: 'note-save',
            kind: 'note-save',
            text: noteParsed.text,
            primary: `Save note: ${noteParsed.text}`,
            secondary: 'Scratch pad',
          });
        }
        for (const n of notes.slice(0, 6)) {
          out.push({
            id: `note-${n.id}`,
            kind: 'note-item',
            note: n,
            primary: n.text,
            secondary: 'Copy · Shift+Delete to remove',
          });
        }
        if (notes.length > 0) {
          out.push({
            id: 'note-export',
            kind: 'note-export',
            primary: `Export scratch notes (${notes.length})`,
            secondary: 'Plain text (.txt)',
          });
        }
        return out;
      }
    }

    const out: SuggestionRow[] = [];

    // A typed address opens it: first row, so Enter goes there rather than
    // searching for it. (Numbers like "1.5" are not addresses.)
    const direct = normalizeDirectNavigation(trimmedQuery, searchEngine);
    if (direct !== buildSearchUrl(searchEngine, trimmedQuery)) {
      const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmedQuery);
      const host = trimmedQuery.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '').split(/[/?#]/)[0];
      if (hasScheme || /^localhost(:\d+)?$/i.test(host) || /\.[a-z]{2,}(:\d+)?$/i.test(host)) {
        out.push({
          id: 'open-direct',
          kind: 'typo',
          primary: trimmedQuery,
          secondary: `Open ${formatHostLabel(direct)}`,
          url: direct,
        });
      }
    }

    // Inline math, unit conversions, and time zones.
    if (searchQol.inlineAnswers) {
      const tz = evaluateTimezoneQuery(trimmedQuery, now);
      if (tz) {
        out.push({
          id: 'ans-tz',
          kind: 'answer',
          primary: tz.result,
          secondary: tz.subtitle,
          copyValue: tz.copyValue,
        });
      } else {
        const unit = evaluateUnitConversion(trimmedQuery);
        if (unit) {
          out.push({
            id: 'ans-unit',
            kind: 'answer',
            primary: unit.result,
            secondary: unit.label,
            copyValue: unit.copyValue,
          });
        } else {
          const math = evaluateMath(trimmedQuery);
          if (math) {
            out.push({
              id: 'ans-math',
              kind: 'answer',
              primary: math.result,
              secondary: `${math.expression} · Enter to copy`,
              copyValue: math.result,
            });
          }
        }
      }
    }

    // Site shortcut prefix "<kw> <term>".
    if (searchQol.siteShortcuts) {
      const spaceIdx = trimmedQuery.indexOf(' ');
      if (spaceIdx > 0) {
        const kw = trimmedQuery.slice(0, spaceIdx);
        const rest = trimmedQuery.slice(spaceIdx + 1).trim();
        const sc = findSiteShortcut(kw, customShortcuts);
        if (sc && rest) {
          out.push({
            id: `sc-${sc.keyword}`,
            kind: 'site-search',
            shortcut: sc,
            searchQuery: rest,
            primary: `Search ${sc.name} for "${rest}"`,
            secondary: sc.domain,
            url: buildSiteShortcutUrl(sc, rest),
          });
        }
      }
    }

    // Typo-safe domain hint.
    if (searchQol.typoFix) {
      const typo = findTypoDomainSuggestion(trimmedQuery, historyHosts);
      if (typo) {
        out.push({
          id: `typo-${typo.domain}`,
          kind: 'typo',
          primary: `Did you mean ${typo.domain}?`,
          secondary: typo.url,
          url: typo.url,
        });
      }
    }

    // Ranked history & URL / search completions.
    if (searchSuggestions) {
      const ranked = rankUrlSuggestions({
        query,
        history: historyMatches,
        tabs: [],
        limit: 6,
      });

      for (const s of ranked.suggestions) {
        if (out.length >= 8) break;
        if (out.some((existing) => 'url' in existing && existing.url === s.url)) continue;
        out.push({
          id: `ac-${s.id}`,
          kind: s.kind === 'history' ? 'history' : 'search',
          primary: s.title || s.url,
          secondary: formatHostLabel(s.url),
          url: s.url,
        });
      }
    }

    if (out.length < 8) {
      const searchUrl = buildSearchUrl(searchEngine, trimmedQuery);
      out.push({
        id: `search-${searchEngine}`,
        kind: 'search',
        primary: `Search ${SEARCH_ENGINES[searchEngine]?.label ?? 'Google'} for "${trimmedQuery}"`,
        secondary: SEARCH_ENGINES[searchEngine]?.label ?? 'Search',
        url: searchUrl,
      });
    }

    return out;
  }, [
    activeSiteChip,
    trimmedQuery,
    dropdownOpen,
    searchQol,
    clipboardOffer,
    closedTabs,
    query,
    tabs,
    spaces,
    detachedTabs,
    notes,
    now,
    customShortcuts,
    historyHosts,
    historyMatches,
    searchSuggestions,
    searchEngine,
  ]);

  const showDropdown = dropdownOpen && rows.length > 0;
  const clampedIndex = rows.length > 0 ? Math.min(selectedIndex, rows.length - 1) : -1;
  const hasClosedHeader =
    !trimmedQuery &&
    !activeSiteChip &&
    searchQol.recentlyClosed &&
    rows.some((r) => r.kind === 'closed');

  const dateLine = useMemo(() => formatDateLine(now), [now]);
  const miniCalendar = useMemo(() => buildMiniCalendar(now), [now]);

  const executeRow = useCallback(
    (row: SuggestionRow, openInNewTab = false) => {
      const openUrl = (u: string) => {
        if (openInNewTab && onOpenNewTab) onOpenNewTab(u);
        else onNavigate(u);
      };

      switch (row.kind) {
        case 'clipboard':
          dismissedClipboardRef.current = row.url;
          setClipboardOffer(null);
          openUrl(row.url);
          return;
        case 'closed':
          if (openInNewTab && onOpenNewTab) {
            onOpenNewTab(row.tab.url);
          } else {
            onReopenClosedEntry?.(row.tab.id);
          }
          return;
        case 'answer':
          writeClipboardText(row.copyValue);
          setCopiedRowId(row.id);
          window.setTimeout(() => setCopiedRowId((cur) => (cur === row.id ? null : cur)), 1400);
          return;
        case 'typo':
        case 'site-search':
        case 'history':
        case 'search':
          openUrl(row.url);
          return;
        case 'tab':
          onSelectTab?.(row.tab.id);
          return;
        case 'command':
          setDropdownOpen(false);
          setQuery('');
          if (row.command.id === 'export-notes') {
            downloadScratchNotes(notes);
          } else {
            onRunCommand?.(row.command.id);
          }
          return;
        case 'note-save': {
          const entry: ScratchNote = {
            id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text: row.text,
            createdAt: Date.now(),
          };
          const next = [entry, ...notes].slice(0, 100);
          setNotes(next);
          persistScratchNotes(next);
          setQuery('note: ');
          setSelectedIndex(0);
          return;
        }
        case 'note-item':
          writeClipboardText(row.note.text);
          setCopiedRowId(row.id);
          window.setTimeout(() => setCopiedRowId((cur) => (cur === row.id ? null : cur)), 1400);
          return;
        case 'note-export':
          downloadScratchNotes(notes);
          return;
      }
    },
    [notes, onNavigate, onOpenNewTab, onReopenClosedEntry, onRunCommand, onSelectTab]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    userInteractedRef.current = true;
    setQuery(val);
    setSelectedIndex(0);
    setDropdownOpen(Boolean(val.trim()) || Boolean(activeSiteChip));
  };

  const handleInputFocus = () => {
    setIsFocused(true);
    // Avoid reading clipboard on initial autofocus before any user click/Tab focus;
    // when re-focusing or interacting, read clipboard lazily and open empty-bar QOL rows.
    if (userInteractedRef.current) {
      void checkClipboardOnInteraction();
      if (!trimmedQuery) {
        setDropdownOpen(true);
      }
    }
  };

  const handleInputPointerDown = () => {
    userInteractedRef.current = true;
    void checkClipboardOnInteraction();
    if (!trimmedQuery) {
      setDropdownOpen(true);
    }
  };

  // The bar's text can't be selected with the mouse (user-select: none does
  // not reach the text inside an input): a press only places the caret, a
  // double press does not pick a word, and dragging does not mark a range.
  // Typing, the caret and the keyboard work as before.
  const mouseSelectingRef = useRef(false);
  const handleBarMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const input = inputRef.current;
    if (!input) return;
    if (e.target !== input || e.detail > 1) {
      // Anywhere on the bar focuses the input (its padding and icon too).
      e.preventDefault();
      if (document.activeElement !== input) input.focus({ preventScroll: true });
      if (e.target !== input) {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }
      handleInputPointerDown();
      return;
    }
    mouseSelectingRef.current = true;
    const release = () => {
      mouseSelectingRef.current = false;
      window.removeEventListener('mouseup', release, true);
    };
    window.addEventListener('mouseup', release, true);
  };
  const handleInputSelect = (e: React.SyntheticEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    if (mouseSelectingRef.current && input.selectionStart !== input.selectionEnd) {
      const end = input.selectionEnd ?? input.value.length;
      input.setSelectionRange(end, end);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab' && !e.shiftKey && !activeSiteChip && searchQol.siteShortcuts && trimmedQuery && !trimmedQuery.includes(' ')) {
      const sc = findSiteShortcut(trimmedQuery, customShortcuts);
      if (sc) {
        e.preventDefault();
        setActiveSiteChip(sc);
        setQuery('');
        setSelectedIndex(0);
        setDropdownOpen(false);
        return;
      }
    }

    if (e.key === 'Backspace' && !query && activeSiteChip) {
      e.preventDefault();
      setActiveSiteChip(null);
      setDropdownOpen(false);
      return;
    }

    if (e.key === 'Delete' && e.shiftKey && showDropdown && clampedIndex >= 0) {
      const activeRow = rows[clampedIndex];
      if (activeRow?.kind === 'closed') {
        e.preventDefault();
        onDismissClosedEntry?.(activeRow.tab.id);
        return;
      }
      if (activeRow?.kind === 'note-item') {
        e.preventDefault();
        const next = notes.filter((n) => n.id !== activeRow.note.id);
        setNotes(next);
        persistScratchNotes(next);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!showDropdown) {
        userInteractedRef.current = true;
        void checkClipboardOnInteraction();
        setDropdownOpen(true);
        setSelectedIndex(0);
        return;
      }
      setSelectedIndex((idx) => (idx + 1) % rows.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      if (!showDropdown) return;
      e.preventDefault();
      setSelectedIndex((idx) => (idx - 1 + rows.length) % rows.length);
      return;
    }

    if (e.key === 'Escape') {
      if (showDropdown) {
        e.preventDefault();
        setDropdownOpen(false);
        return;
      }
      if (query || activeSiteChip) {
        e.preventDefault();
        setQuery('');
        setActiveSiteChip(null);
        setSelectedIndex(0);
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const openNew = e.altKey;
      // Easter eggs (in season): words that ring bells.
      if (festive && BELL_WORDS.test(trimmedQuery)) {
        playJingle();
        setQuery('');
        setDropdownOpen(false);
        return;
      }
      if (showDropdown && clampedIndex >= 0 && rows[clampedIndex]) {
        executeRow(rows[clampedIndex], openNew);
        return;
      }
      if (activeSiteChip) {
        const u = buildSiteShortcutUrl(activeSiteChip, trimmedQuery);
        if (openNew && onOpenNewTab) onOpenNewTab(u);
        else onNavigate(u);
        return;
      }
      if (!trimmedQuery) return;
      const u = normalizeDirectNavigation(trimmedQuery, searchEngine);
      if (openNew && onOpenNewTab) onOpenNewTab(u);
      else onNavigate(u);
    }
  };

  const activeDescendantId = showDropdown && clampedIndex >= 0 ? rows[clampedIndex]?.id : undefined;

  const renderRowIcon = (row: SuggestionRow) => {
    switch (row.kind) {
      case 'clipboard':
        return <Clipboard size={16} aria-hidden="true" />;
      case 'closed':
        return <RotateCcw size={16} aria-hidden="true" />;
      case 'tab':
        return <Layers size={16} aria-hidden="true" />;
      case 'command':
        return <CommandIcon size={16} aria-hidden="true" />;
      case 'note-save':
      case 'note-item':
      case 'note-export':
        return <FileText size={16} aria-hidden="true" />;
      case 'history':
        return <Clock size={16} aria-hidden="true" />;
      case 'search':
      case 'site-search':
        return <Search size={16} aria-hidden="true" />;
      case 'answer':
        return <CornerDownLeft size={16} aria-hidden="true" />;
      case 'typo':
        return <Globe size={16} aria-hidden="true" />;
    }
  };

  return (
    <div
      ref={rootRef}
      className={`home-root${spaceMode ? ' is-space' : ''}`}
      style={
        {
          top: insetTop,
          right: insetRight,
          bottom: insetBottom,
          left: insetLeft,
          // Keeps the greeting and search centred on the window, so they stay
          // put when the sidebar is pinned or unpinned.
          '--home-shift': `${(insetRight - insetLeft) / 2}px`,
        } as React.CSSProperties
      }
      onMouseDown={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).closest?.('.home-solar')) {
          setDropdownOpen(false);
        }
      }}
    >
      {spaceMode && (
        <SafeBoundary onError={() => setSolar({ state: 'unsupported' })}>
          <Suspense fallback={null}>
            <SolarBackdrop spaces={systemSpaces} activeSpaceId={activeSpaceId} onStatus={setSolar} />
          </Suspense>
        </SafeBoundary>
      )}

      <div className="home-stage">
        <div className="home-column home-center">
          {showGreeting && (
            <h1 ref={greetingRef} className="home-greeting">
              {greetingText}
            </h1>
          )}

          <div
            ref={barWrapRef}
            className={`home-search-shell${isFocused ? ' is-focused' : ''}${showDropdown ? ' has-dropdown' : ''}`}
          >
            <div className="home-bar" onMouseDown={handleBarMouseDown}>
              <Search size={16} className="home-bar-icon" aria-hidden="true" />
              {activeSiteChip && (
                <span className="home-site-chip">Search {activeSiteChip.name}</span>
              )}
              <input
                ref={inputRef}
                type="text"
                className="home-input"
                value={query}
                onChange={handleInputChange}
                onFocus={handleInputFocus}
                onPointerDown={handleInputPointerDown}
                onSelect={handleInputSelect}
                onBlur={() => {
                  setIsFocused(false);
                  window.setTimeout(() => {
                    if (!barWrapRef.current?.contains(document.activeElement)) {
                      setDropdownOpen(false);
                    }
                  }, 120);
                }}
                onKeyDown={handleKeyDown}
                placeholder={activeSiteChip ? `Type your ${activeSiteChip.name} query` : 'Search or enter address'}
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                role="combobox"
                aria-label="Search or enter address"
                aria-autocomplete="list"
                aria-expanded={showDropdown}
                aria-controls={listboxId}
                aria-activedescendant={activeDescendantId}
              />
            </div>

            {showDropdown && (
              <div className="home-dropdown" onMouseDown={(e) => e.preventDefault()}>
                {hasClosedHeader && (
                  <div className="home-dropdown-section">
                    <span>Recently closed</span>
                    {closedTabs.length >= 2 && onReopenAllClosed && (
                      <button
                        type="button"
                        className="home-section-action"
                        onClick={() => {
                          setDropdownOpen(false);
                          onReopenAllClosed();
                        }}
                      >
                        Open all
                      </button>
                    )}
                  </div>
                )}
                <ul id={listboxId} role="listbox" aria-label="Suggestions" className="home-listbox">
                  {rows.map((row, idx) => {
                    const selected = idx === clampedIndex;
                    const isMono = row.kind === 'answer';
                    const rightText =
                      copiedRowId === row.id
                        ? 'Copied'
                        : row.secondary;
                    return (
                      <li
                        key={row.id}
                        id={row.id}
                        role="option"
                        aria-selected={selected}
                        className={`home-row${selected ? ' is-selected' : ''}`}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={() => executeRow(row)}
                      >
                        <span className="home-row-icon">{renderRowIcon(row)}</span>
                        <span className={`home-row-primary${isMono ? ' is-mono' : ''}`}>{row.primary}</span>
                        {rightText && <span className="home-row-secondary">{rightText}</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Shields' running count, bottom centre; the day, date and time,
          bottom right. */}
      <div className="home-foot">
        {(solar.state === 'ready' || solar.state === 'forming') && (
          <p className="home-planet" aria-live="polite">
            <span className="home-planet-space">{solar.spaceName}</span>
            <span className="home-planet-kind">{solar.state === 'ready' ? solar.label : 'A planet is forming…'}</span>
          </p>
        )}
        <p className="home-shields" aria-live="off">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>
            <span className="home-shields-count">{trackersBlocked.toLocaleString()}</span>{' '}
            {trackersBlocked === 1 ? 'tracker' : 'trackers'} blocked
          </span>
        </p>
        <div
          ref={dateRef}
          className="home-date-wrap"
          onMouseEnter={() => setCalendarOpen(true)}
          onMouseLeave={() => setCalendarOpen(false)}
        >
          <button
            type="button"
            className="home-date-trigger"
            tabIndex={0}
            aria-expanded={calendarOpen}
            aria-label={`Date and week ${dateLine.weekNumber} calendar`}
            onFocus={() => setCalendarOpen(true)}
            onBlur={() => setCalendarOpen(false)}
          >
            <span>{dateLine.dateText}</span>
            <span className="home-date-time">{dateLine.timeText}</span>
          </button>

          {calendarOpen && (
            <div className="home-calendar-popover" role="tooltip">
              <div className="home-calendar-head">
                <span className="home-calendar-month">{miniCalendar.monthLabel}</span>
                <span className="home-calendar-week">Week {dateLine.weekNumber}</span>
              </div>
              <div className="home-calendar-grid">
                {miniCalendar.weekLabels.map((lbl, i) => (
                  <span key={`w-${i}`} className="home-calendar-dow">{lbl}</span>
                ))}
                {miniCalendar.cells.map((cell) => (
                  <span
                    key={cell.key}
                    className={`home-calendar-day${cell.inMonth ? '' : ' is-out'}${cell.isToday ? ' is-today' : ''}`}
                  >
                    {cell.day}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
