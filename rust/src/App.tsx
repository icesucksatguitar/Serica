import React, { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useState, useRef, useCallback } from 'react';
import { blockedThisWeek } from './shared/shieldsWeek';
import { PREFERRED_AIS, autoSummaryAllowed, type PreferredAi } from './shared/pageSummary';
import { useBrowser } from './hooks/useBrowser';
import { useProfiles } from './hooks/useProfiles';
import { Sidebar } from './components/Sidebar';
import { startGuide } from './components/GuideTour';
import { Stars } from './components/Silk';
import { buildSidebarView, favoriteActivation, spaceOrderOf, type SidebarItemRef } from './utils/sidebarModel';
import { selectSpaceByIndex } from './shared/layout';
import { FloatingUrlPill, type FloatingUrlPillProps } from './components/FloatingUrlPill';
import { SiteControls, type SiteControlsProps, type SiteControlsVariant } from './components/SiteControls';
import { BrowserViewport } from './components/BrowserViewport';
import { useEvent } from './hooks/useEvent';
import { DEFAULT_CUSTOM_ACCENT } from './shared/accent';
import { TopTabStrip } from './components/TopTabStrip';
import { TopBarActions } from './components/TopBarActions';
import { AuthHandoffNotice } from './components/AuthHandoffNotice';
import { UpdateNotice } from './components/UpdateNotice';
import { UiPatchNotice } from './components/UiPatchNotice';
import { PasswordPrompt } from './components/PasswordPrompt';
import { PageDialog } from './components/PageDialog';
import { PermissionPrompt } from './components/PermissionPrompt';
import { DropZones } from './components/DropZones';
import type { SidebarState, UserProfile } from './types';
import { ProductTour } from './components/ProductTour';
import { SafeBoundary } from './components/SafeBoundary';
import { ExtensionsButton } from './components/ExtensionsButton';
import { useSettings } from './hooks/useSettings';
import { IS_MAC } from './shared/platform';
import { useMacWindowState, useSidebarCovering, useTrafficLights } from './hooks/useMacWindow';
import { liveChrome, prewarmPageUnderlay, setViewportHole, useViewportCovered, useViewportOverlay } from './hooks/useViewportOverlay';
import { Presence } from './ui/motion';
import type { SettingsSectionId } from './components/settings/settingsData';
import { buildSettingsUrl } from './components/settings/settingsData';
import { matchesShortcut } from './shared/shortcuts';
import { prewarmSettingsPage } from './components/BrowserViewport';
import { layoutStore, parseTopBarMode, useLayout, useLayoutState } from './layout/store';
import { useApplyLayout } from './layout/applyLayout';
import { isOpenish } from './layout/machine';
import { homeInsets, SHELL_PAD, topBarHeight } from './layout/computeLayout';
import { useEdgeRelay } from './hooks/useEdgeRelay';
import { isMediaSiteUrl, migrateSpacePalettes, resolveReducedEffectsActive, SETUP_VERSION, spaceLookPatch, withSpaceLook, type ThemeMode } from './shared/settings';
import { getOsPrefersDark } from './utils/applySpaceTheme';
import { ACCENT_PRESET_HEX, applyAppearance, backgroundLayers, msToNextSwitch, resolveDark } from './shared/theme';
import { computeTopBarTint, type PageColorReport, type TabPageColor } from './utils/topBarTint';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Shield, Lock, Download, Plus, PanelLeft, X } from 'lucide-react';
import { useDownloads, aggregateProgress, isActiveDownload } from './hooks/useDownloads';
import {
  TabState,
  ActiveMediaState,
  HistoryEntry,
  HistoryClearRange,
  VpnConfig,
  VpnStatus,
  SiteAction,
  PerformanceStatus,
} from './types';
import { AppContextMenu } from './components/AppContextMenu';
import { PageContextMenu } from './components/PageContextMenu';
import { normalizePinnedTools, type ToolActions } from './shared/tools';
import './styles/theme.css';
import './styles/system.css';
import './styles/settings-core.css';
import './styles/panels.css';
import './styles/sidebar-v2.css';
import './styles/foundation.css';
import './styles/features.css';
import './styles/sheets.css';
import './styles/chrome.css';
import './styles/silk.css';
import './styles/home.css';
import './styles/setup.css';
import './styles/window-controls.css';
import './styles/motion.css';
import './styles/toptabs.css';
import './styles/sidebar3.css';
import './styles/panels2.css';
import './styles/motion2.css';
import './styles/macos.css';
// Last: the design tokens win over the older stylesheets.
import './ui/tokens.css';

// Panels load on first use. Their code is fetched and compiled while the
// browser is idle after start, so the first opening has no hitch (the
// command bar's first open took ~85 ms).
const PANEL_LOADERS: (() => Promise<unknown>)[] = [];
function panel<T>(load: () => Promise<T>): () => Promise<T> {
  PANEL_LOADERS.push(load);
  return load;
}
function preloadPanels(): void {
  const idle = (cb: () => void) =>
    typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(cb, { timeout: 1500 }) : setTimeout(cb, 250);
  idle(() => {
    for (const load of PANEL_LOADERS) {
      void load().catch(() => null);
    }
    prewarmSettingsPage();
  });
}

const ArchiveList = lazy(panel(() =>
  import('./components/ArchiveList').then((m) => ({ default: m.ArchiveList }))
));
const SettingsPage = lazy(() =>
  import('./components/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const CommandBar = lazy(panel(() =>
  import('./components/CommandBar').then((m) => ({ default: m.CommandBar }))
));
const ShieldModal = lazy(panel(() =>
  import('./components/ShieldModal').then((m) => ({ default: m.ShieldModal }))
));
const McpModal = lazy(panel(() =>
  import('./components/McpModal').then((m) => ({ default: m.McpModal }))
));
const DownloadsPanel = lazy(panel(() =>
  import('./components/DownloadsPanel').then((m) => ({ default: m.DownloadsPanel }))
));
const ExtensionsModal = lazy(panel(() =>
  import('./components/ExtensionsModal').then((m) => ({ default: m.ExtensionsModal }))
));
const HistoryModal = lazy(panel(() =>
  import('./components/HistoryModal').then((m) => ({ default: m.HistoryModal }))
));
const VpnModal = lazy(panel(() =>
  import('./components/VpnModal').then((m) => ({ default: m.VpnModal }))
));

/** How long a panel takes to leave (80% of 140ms enter duration, matching Presence). */
const PANEL_EXIT_MS = 112;

export function App() {
  // Panel code warms after initial launch settles so startup paint stays unobstructed.
  useEffect(() => {
    const t = window.setTimeout(() => preloadPanels(), 900);
    return () => window.clearTimeout(t);
  }, []);
  const browser = useBrowser();
  const {
    state,
    activeTab,
    currentSpaceTabs,
    blockedTrackers,
    isCommandBarOpen,
    setIsCommandBarOpen,
    isShieldModalOpen,
    setIsShieldModalOpen,
    isMcpModalOpen,
    setIsMcpModalOpen,
    navigate,
    createTab,
    closeTab,
    reopenClosedTab,
    reopenClosedEntry,
    dismissClosedEntry,
    reopenAllClosed,
    selectTab,
    toggleSleepTab,
    selectSpace,
    createSpace,
    deleteSpace,
    reorderTabs,
    toggleShields,
    resetShieldStats,
  } = browser;
  const { activeProfile } = useProfiles();

  const { settings: savedSettings, updateSettings: saveSettings, isLoaded: settingsLoaded } = useSettings();
  // Everything below sees the open space's own accent and mode, and changes to them are saved to that space.
  const settings = useMemo(() => withSpaceLook(savedSettings, state.activeSpaceId), [savedSettings, state.activeSpaceId]);
  const lookRef = useRef({ savedSettings, spaceId: state.activeSpaceId, several: state.spaces.length > 1 });
  lookRef.current = { savedSettings, spaceId: state.activeSpaceId, several: state.spaces.length > 1 };
  const updateSettings = useCallback(
    (patch: Partial<typeof savedSettings>) => saveSettings(spaceLookPatch(lookRef.current.savedSettings, lookRef.current.spaceId, lookRef.current.several, patch)),
    [saveSettings],
  );
  const openSettings = useCallback(
    (section?: SettingsSectionId | string) => {
      setIsCommandBarOpen(false);
      setIsArchiveOpen(false);
      setIsHistoryModalOpen(false);
      setIsDownloadsOpen(false);
      setIsExtensionsOpen(false);
      setIsVpnModalOpen(false);
      setIsShieldModalOpen(false);
      setSettingsSection(typeof section === 'string' ? (section as SettingsSectionId) : 'general');
    },
    [setIsCommandBarOpen]
  );
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    const w = getCurrentWindow();
    const sync = () => void w.isMaximized().then(setMaximized).catch(() => {});
    sync();
    const unlisten = w.onResized(sync);
    return () => void unlisten.then((f) => f());
  }, []);
  // Settings is a fullscreen overlay over the browser, not a tab (null: closed).
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId | null>(null);
  const settingsOpenRef = useRef(false);
  settingsOpenRef.current = settingsSection !== null;
  // Ctrl+, opens settings and, pressed again, closes it.
  const toggleSettings = useCallback(() => {
    if (settingsOpenRef.current) setSettingsSection(null);
    else openSettings('general');
  }, [openSettings]);
  useEffect(() => {
    if (!settingsSection) return;
    const onKey = (e: KeyboardEvent) => {
      // SettingsPage claims Escape first (clearing its search, cancelling a shortcut capture).
      if (e.key === 'Escape' && !e.defaultPrevented) setSettingsSection(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsSection]);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [isExtensionsOpen, setIsExtensionsOpen] = useState(false);
  const [isDownloadsOpen, setIsDownloadsOpen] = useState(false);
  // B6: the AI drawer and the extension manager never open under the settings
  // sheet (Settings > AI > Open drawer, Configure…, Extensions > Add or remove…,
  // Ctrl+Shift+A): opening either closes settings.
  useEffect(() => {
    if (isMcpModalOpen || isExtensionsOpen) setSettingsSection(null);
  }, [isMcpModalOpen, isExtensionsOpen]);
  // A new download opens the panel.
  const downloads = useDownloads(() => setIsDownloadsOpen(true));
  const activeDownloads = downloads.filter(isActiveDownload);
  const downloadProgress = aggregateProgress(downloads);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [isVpnModalOpen, setIsVpnModalOpen] = useState(false);
  const [vpnDocked, setVpnDocked] = useState(false);
  const [vpnStatus, setVpnStatus] = useState<VpnStatus | null>(null);
  const [performanceStatus, setPerformanceStatus] = useState<PerformanceStatus | null>(null);
  const [isCheckingVpnIp, setIsCheckingVpnIp] = useState(false);
  const [vpnIpError, setVpnIpError] = useState<string | null>(null);

  const [isArchiveOpen, setIsArchiveOpen] = useState(false);

  // Layout: one store (src/layout) for the sidebar, the top bar and the page
  // rectangle. The sidebar docks beside the page when open, and opens from
  // the toolbar button, Ctrl+S / Ctrl+E or (peeking) the left edge.
  const layoutState = useLayoutState();
  const layout = useLayout();
  useApplyLayout(settings.cornerRadius);
  // The VPN opened from a Library pin sits where the sidebar panel is (B10).
  const vpnDock = vpnDocked && layout.sidebar ? layout.sidebar : null;
  // Only an auto-hide sidebar over the page needs the page frozen under it.
  const vpnDockOverPage = Boolean(
    vpnDock && vpnDock.x < layout.content.x + layout.content.w && vpnDock.x + vpnDock.w > layout.content.x,
  );
  const sidebarOpen = isOpenish(layoutState.sidebar);
  const setSidebarExpanded = useCallback((next: boolean) => layoutStore.send(next ? 'OPEN' : 'CLOSE'), []);
  const toggleSidebar = useCallback(() => {
    if (layoutStore.get().sidebar.style === 'rail') {
      // The rail is always docked: the toggle expands it to the full sidebar.
      void updateSettings({ sidebarExpanded: true });
      layoutStore.setSidebarStyle('full');
      return;
    }
    layoutStore.send('TOGGLE');
  }, [updateSettings]);
  const closeSidebar = useCallback(() => layoutStore.send('CLOSE'), []);
  // Setup just finished (main.tsx): once the homescreen has settled, the
  // first-run tour walks through the browser.
  useEffect(() => {
    let first = false;
    try {
      first = sessionStorage.getItem('serica_first_tour') === '1';
    } catch {
      return;
    }
    if (!first) return;
    // Cleared when it plays, not here: StrictMode runs this effect twice.
    const t = window.setTimeout(() => {
      try {
        sessionStorage.removeItem('serica_first_tour');
      } catch {
        // It would play again on reload at worst.
      }
      startGuide('sidebar');
    }, 1100);
    return () => window.clearTimeout(t);
  }, []);
  // Settings are the durable copy of the layout; the store saves back to them.
  useEffect(() => {
    layoutStore.setPersister((p) =>
      void updateSettings({ topBarMode: p.topBar, sidebarWidth: p.sidebarWidth, sidebarOpen: p.sidebarOpen } as Partial<typeof settings>),
    );
    return () => layoutStore.setPersister(null);
  }, [updateSettings]);
  useEffect(() => {
    layoutStore.restore({
      topBar: parseTopBarMode(settings.topBarMode, settings.topBarAutoHide),
      sidebarStyle: settings.sidebarExpanded === false ? 'rail' : 'full',
      sidebarWidth: settings.sidebarWidth,
      sidebarOpen: settings.sidebarOpen,
    });
  }, [settings.topBarMode, settings.topBarAutoHide, settings.sidebarExpanded, settings.sidebarWidth, settings.sidebarOpen]);
  useLayoutEffect(() => {
    const sync = () => layoutStore.setWindow(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);
  useEffect(() => window.serica?.onCycleTopBar?.(() => layoutStore.cycleTopBar()), []);

  // New tab control / Ctrl+T (R12.8): the Command_Bar opens in "new tab" mode and its
  // submission creates a Today tab in the Active_Space instead of navigating the current tab.
  const [isCommandBarNewTab, setIsCommandBarNewTab] = useState(false);
  const openCommandBar = useCallback(() => {
    setIsCommandBarNewTab(false);
    setIsCommandBarOpen(true);
  }, [setIsCommandBarOpen]);
  // Ctrl+T and the new tab buttons: the floating address bar, or a real tab
  // at once with the search ready on its new tab page, per Settings.
  const newTabAsPage = settings.newTabStyle === 'page';
  const openNewTabCommandBar = useCallback(() => {
    // A new tab closes any open panel (Downloads, History, Shields…).
    setIsDownloadsOpen(false);
    setIsHistoryModalOpen(false);
    setIsExtensionsOpen(false);
    setIsShieldModalOpen(false);
    setIsVpnModalOpen(false);
    setIsArchiveOpen(false);
    setIsMcpModalOpen(false);
    if (newTabAsPage) {
      setIsCommandBarOpen(false);
      // The new tab page's own search field takes the typing.
      void createTab(undefined, state.activeSpaceId);
      return;
    }
    setIsCommandBarNewTab(true);
    setIsCommandBarOpen(true);
  }, [setIsCommandBarOpen, newTabAsPage, createTab, state.activeSpaceId]);
  useEffect(() => {
    if (!isCommandBarOpen) setIsCommandBarNewTab(false);
  }, [isCommandBarOpen]);
  // User Profile & First Launch Welcome Screen State
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => {
    try {
      const saved = (localStorage.getItem('serica_user_profile') || localStorage.getItem('neutrino_user_profile'));
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });


  // Display name edited in Settings -> General; updates userProfile & greeting instantly.
  const handleUserNameChange = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      setUserProfile((prev) => {
        const base: UserProfile = prev ?? {
          name: trimmed,
          email: null,
          isGuest: true,
          theme: 'obsidian',
          mode: 'minimal',
        };
        const next: UserProfile = { ...base, name: trimmed };
        try {
          localStorage.setItem('serica_user_profile', JSON.stringify(next));
        } catch { }
        void updateSettings({ userProfile: next });
        return next;
      });
    },
    [updateSettings]
  );

  // Tab sleep runs in the Rust backend (tabs idle for 10+ minutes); nothing to schedule here.

  useEffect(() => {
    void window.serica?.getPerformanceStatus?.().then((status) => {
      if (status) setPerformanceStatus(status);
    });
    const unsubPerf = window.serica?.onPerformanceStatusUpdated?.((status) => {
      if (status) setPerformanceStatus(status);
    });
    const syncHidden = () => {
      document.documentElement.setAttribute('data-window-hidden', document.hidden ? 'true' : 'false');
    };
    syncHidden();
    document.addEventListener('visibilitychange', syncHidden);
    return () => {
      unsubPerf?.();
      document.removeEventListener('visibilitychange', syncHidden);
    };
  }, []);

  const perfTier = performanceStatus?.perfTier ?? null;
  const isReducedEffects = resolveReducedEffectsActive(settings.reducedEffectsMode, perfTier);

  useEffect(() => {
    document.documentElement.setAttribute('data-reduced-effects', isReducedEffects ? 'on' : 'off');
  }, [isReducedEffects]);
  useEffect(() => {
    if (perfTier) document.documentElement.setAttribute('data-tier', perfTier);
  }, [perfTier]);

  useEffect(() => {
    const on = settings.reduceMotion === true;
    document.documentElement.setAttribute('data-reduce-motion', on ? 'on' : 'off');
    document.documentElement.setAttribute('data-motion', settings.motionMode);
    try {
      localStorage.setItem('serica_reduce_motion', on ? 'on' : 'off');
      localStorage.setItem('serica_motion', settings.motionMode);
    } catch { }
  }, [settings.reduceMotion, settings.motionMode]);

  // Active webpage detection: internal serica:// pages (newtab, settings) are rendered cleanly inside Chrome.
  const isWebpage = Boolean(
    activeTab?.url &&
    !activeTab.url.startsWith('serica://') &&
    !activeTab.url.startsWith('browser://') &&
    !activeTab.url.startsWith('neutrino://') &&
    activeTab.url !== 'about:blank'
  );
  const [isHtmlFullscreen, setIsHtmlFullscreen] = useState(false);


  // Dia-style top bar tint (R20). BrowserViewport reports the active page's theme-color and
  // sampled top color; reports for a tab that is no longer active are ignored. Internal pages,
  // HTML fullscreen and undeterminable colors keep the default theme (R20.5, R20.6, R21.12).
  const [pageColor, setPageColor] = useState<TabPageColor | null>(null);
  // The active tab's split view, when both of its tabs show a web page
  // (otherwise the backend shows the active tab alone).
  const activeSplit = useMemo(() => {
    const id = activeTab?.id;
    const sp = id ? state.splits?.find((x) => x.left === id || x.right === id) : undefined;
    if (!sp || !activeTab) return null;
    const partner = state.tabs.find((t) => t.id === (sp.left === id ? sp.right : sp.left));
    const live = (t?: TabState) =>
      !!t && !!t.url && t.url !== 'about:blank' && !t.url.startsWith('serica://') && !t.url.startsWith('neutrino://') && !t.isSleeping && !t.unloaded;
    return live(activeTab) && live(partner) ? { split: sp, partner: partner! } : null;
  }, [state.splits, state.tabs, activeTab]);
  const activeTabIdRef = useRef<string | undefined>(activeTab?.id);
  activeTabIdRef.current = activeTab?.id;
  // An extension popup belongs to the tab it was opened over, as in Chrome.
  useEffect(() => {
    void window.serica?.closeExtensionPopup?.().catch(() => undefined);
  }, [activeTab?.id]);
  const handlePageColor = useCallback((tabId: string, report: PageColorReport) => {
    if (tabId !== activeTabIdRef.current) return;
    setPageColor({ tabId, ...report });
  }, []);
  const topBarTint = computeTopBarTint({
    activeTabId: activeTab?.id,
    activeTabUrl: activeTab?.url,
    activeTabIsSleeping: activeTab?.isSleeping,
    report: pageColor,
    suppressed: isHtmlFullscreen,
  });
  // Keep the top bar cohesive across New Tab and every website without per-site header jumps.
  const isTopBarTinted = false;

  // Track OS dark/light preference for Spaces configured in 'auto' mode
  const [osPrefersDark, setOsPrefersDark] = useState<boolean>(() => getOsPrefersDark());
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setOsPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activeSpace = state.spaces.find((s) => s.id === state.activeSpaceId) || state.spaces[0];

  const themeTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerThemeCrossFade = useCallback(() => {
    if (themeTransitionTimerRef.current !== null) {
      clearTimeout(themeTransitionTimerRef.current);
    }
    document.documentElement.classList.add('space-theme-transitioning');
    themeTransitionTimerRef.current = setTimeout(() => {
      themeTransitionTimerRef.current = null;
      document.documentElement.classList.remove('space-theme-transitioning');
    }, 520);
  }, []);

  useEffect(() => {
    return () => {
      if (themeTransitionTimerRef.current !== null) {
        clearTimeout(themeTransitionTimerRef.current);
      }
    };
  }, []);

  // Light or dark for the whole browser (§5.1); until settings load, the last start's.
  const [savedDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('serica_dark_theme') || localStorage.getItem('neutrino_dark_theme');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  // Scheduled: re-render at each switch time.
  const [scheduleTick, setScheduleTick] = useState(0);
  useEffect(() => {
    if (settings.themeMode !== 'scheduled') return;
    const id = window.setTimeout(() => setScheduleTick((t) => t + 1), msToNextSwitch(settings.themeSchedule, new Date()));
    return () => window.clearTimeout(id);
  }, [settings.themeMode, settings.themeSchedule, scheduleTick]);
  const isDarkMode = settingsLoaded ? resolveDark(settings.themeMode, settings.themeSchedule, osPrefersDark, new Date()) : savedDark;

  useEffect(() => {
    const root = document.documentElement;
    const density = settings.interfaceDensity ?? 'comfortable';
    const accent = settings.accentPreset ?? 'cobalt';
    const side = settings.sidebarPosition === 'right' ? 'right' : 'left';
    root.setAttribute('data-density', density);
    root.setAttribute('data-accent', accent);
    root.setAttribute('data-sidebar-side', side);
    try {
      localStorage.setItem('serica_density', density);
      localStorage.setItem('serica_accent_preset', accent);
      localStorage.setItem('serica_sidebar_side', side);
    } catch {}
  }, [settings.accentPreset, settings.interfaceDensity, settings.sidebarPosition]);

  // 'system' accent: Windows' accent colour, fetched once per change of preset.
  const [systemAccent, setSystemAccent] = useState<string | null>(null);
  useEffect(() => {
    if (settings.accentPreset !== 'system') return;
    let alive = true;
    void window.serica?.getSystemAccent?.().then((pal) => alive && setSystemAccent(pal?.light ?? null)).catch(() => alive && setSystemAccent(null));
    return () => {
      alive = false;
    };
  }, [settings.accentPreset]);
  const accentHex =
    settings.accentPreset === 'custom'
      ? settings.accentCustom ?? DEFAULT_CUSTOM_ACCENT
      : settings.accentPreset === 'system'
        ? systemAccent ?? ACCENT_PRESET_HEX.cobalt
        : ACCENT_PRESET_HEX[settings.accentPreset ?? 'cobalt'] ?? ACCENT_PRESET_HEX.cobalt;
  const spaceBackground = settings.spaceBackgrounds[state.activeSpaceId] ?? settings.homeBackground;
  const bgLayers = useMemo(() => backgroundLayers(spaceBackground, isDarkMode), [JSON.stringify(spaceBackground), isDarkMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const [accentAdjusted, setAccentAdjusted] = useState(false);
  // One place writes the look to :root (§5): palette, backdrop, data-theme.
  useEffect(() => {
    // Low tier: the background picture is never blurred (§5.3).
    setAccentAdjusted(applyAppearance({ accent: accentHex, dark: isDarkMode, background: bgLayers.css, backgroundBlur: isReducedEffects ? 0 : bgLayers.blur, backgroundColors: bgLayers.colors, radius: settings.cornerRadius, uiFont: settings.uiFont, monoFont: settings.monoFont }));
    try {
      localStorage.setItem('serica_dark_theme', isDarkMode ? 'true' : 'false');
    } catch {}
  }, [accentHex, isDarkMode, bgLayers, isReducedEffects, settings.cornerRadius, settings.uiFont, settings.monoFont]);
  const lastIpcThemeModeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!settingsLoaded) return;
    const ipc = settings.themeMode === 'auto' ? 'system' : isDarkMode ? 'dark' : 'light';
    if (lastIpcThemeModeRef.current === ipc) return;
    lastIpcThemeModeRef.current = ipc;
    void window.serica?.setThemeMode?.(ipc);
  }, [settingsLoaded, settings.themeMode, isDarkMode]);

  // Setup is waiting in front of this window for its interface to be drawn. A
  // covered window may get no animation frames, hence the timeout.
  useEffect(() => {
    if (!settingsLoaded) return;
    const ready = () => void window.serica?.onboardingBrowserReady?.();
    const frame = requestAnimationFrame(() => requestAnimationFrame(ready));
    const t = window.setTimeout(ready, 500);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(t);
    };
  }, [settingsLoaded]);

  // §5 migration: space palettes (also what setup still writes) become space backgrounds.
  useEffect(() => {
    if (!settingsLoaded) return;
    const m = migrateSpacePalettes(settings, state.activeSpaceId, osPrefersDark);
    if (m) void updateSettings({ ...m, spaceThemes: {}, customThemePresets: [] });
  }, [settingsLoaded, settings.spaceThemes]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSpaceMode = useCallback(
    (themeMode: ThemeMode) => {
      triggerThemeCrossFade();
      void updateSettings({ themeMode });
    },
    [triggerThemeCrossFade, updateSettings],
  );
  const toggleDarkMode = () => setSpaceMode(isDarkMode ? 'light' : 'dark');

  // The space editor, the library and menus ask for the look: Settings › Appearance.
  useEffect(() => {
    const open = () => openSettings('appearance');
    window.addEventListener('serica:open-theme-studio', open);
    return () => window.removeEventListener('serica:open-theme-studio', open);
  }, [openSettings]);


  // Reconcile cached main-process settings (`browser-state.json`) once loaded on startup
  const hydratedFromMainRef = useRef(false);
  useEffect(() => {
    if (!settingsLoaded || hydratedFromMainRef.current) return;
    hydratedFromMainRef.current = true;

    const migrationPatch: Record<string, unknown> = {};

    if (settings.theme !== 'dark' && settings.theme !== 'light') {
      migrationPatch.theme = isDarkMode ? 'dark' : 'light';
    }

    const persistedProfile = settings.userProfile as UserProfile | undefined;
    if (persistedProfile && typeof persistedProfile === 'object' && typeof persistedProfile.name === 'string') {
      setUserProfile(persistedProfile);
      try {
        localStorage.setItem('serica_user_profile', JSON.stringify(persistedProfile));
        localStorage.setItem('serica_onboarding_completed', 'true');
      } catch { }
    } else if (settings.onboardingCompleted === true) {
      try {
        localStorage.setItem('serica_onboarding_completed', 'true');
      } catch { }
    } else if (userProfile) {
      migrationPatch.userProfile = userProfile;
      migrationPatch.onboardingCompleted = true;
    }

    if (!settings.customTheme) {
      try {
        const savedTheme = (localStorage.getItem('serica_simple_theme_v5') || localStorage.getItem('neutrino_simple_theme_v5'));
        if (savedTheme) migrationPatch.customTheme = JSON.parse(savedTheme);
      } catch { }
    }

    if (Object.keys(migrationPatch).length > 0) {
      void updateSettings(migrationPatch);
    }
  }, [settingsLoaded, settings, isDarkMode, userProfile, updateSettings]);

  // First-run setup (its own window, onboarding.rs) already shows the
  // window and its keys; the tour no longer starts by itself. It is still
  // there from Settings › About.

  // Clean up any legacy zoom locks or invalid custom themes
  useEffect(() => {
    try {
      localStorage.removeItem('serica_browser_zoom'); localStorage.removeItem('neutrino_browser_zoom');
      localStorage.removeItem('serica_homescreen_scale'); localStorage.removeItem('neutrino_homescreen_scale');
      const validAccents = new Set(['#FFFFFF', '#1C1917', '#E4E4E7', '#71717A', '#38BDF8', '#10B981']);
      const savedTheme = (localStorage.getItem('serica_simple_theme_v5') || localStorage.getItem('neutrino_simple_theme_v5'));
      if (savedTheme) {
        try {
          const parsed = JSON.parse(savedTheme);
          if (parsed.accent && !validAccents.has(String(parsed.accent).toUpperCase())) {
            localStorage.removeItem('serica_simple_theme_v5'); localStorage.removeItem('neutrino_simple_theme_v5');
          }
        } catch {
          localStorage.removeItem('serica_simple_theme_v5'); localStorage.removeItem('neutrino_simple_theme_v5');
        }
      }
      document.documentElement.style.zoom = '';
    } catch { }
  }, []);

  // Persistent Media Player state (PiP when backgrounded)
  const [activeMediaState, setActiveMediaState] = useState<ActiveMediaState | null>(null);
  const [mediaCommand, setMediaCommand] = useState<{
    action: string;
    tabId?: string;
    value?: number;
    timestamp: number;
  } | null>(null);
  const dismissedMediaTabsRef = useRef<Set<string>>(new Set());
  // Closing the mini player hides it for that tab until the user goes back to
  // the tab; after that it shows again the next time they leave it playing.
  useEffect(() => {
    if (state.activeTabId) dismissedMediaTabsRef.current.delete(state.activeTabId);
  }, [state.activeTabId]);

  // MCP Initial Tab state
  const [mcpInitialTab, setMcpInitialTab] = useState<'assistants' | 'local' | 'tools'>('assistants');
  // §4.5: a page summary for the AI panel to take (Ctrl+Shift+S, or a page load in automatic mode).
  const [summaryRequest, setSummaryRequest] = useState<{ auto: boolean } | null>(null);

  // Media state change with dismissal memory to prevent unwanted popups
  const handleMediaStateChange = useCallback((newState: ActiveMediaState | null) => {
    if (newState && dismissedMediaTabsRef.current.has(newState.tabId)) {
      return;
    }
    setActiveMediaState(newState);
  }, []);

  // Space_Switcher order (profiles in creation order, then each profile's spaces), used by Ctrl+1..9.
  const spaceSwitcherOrder = useMemo(
    () => spaceOrderOf({ spaces: state.spaces, profiles: state.profiles, activeProfileId: state.activeProfileId }),
    [state.spaces, state.profiles, state.activeProfileId],
  );
  const pageDialogTabIds = useMemo(() => state.tabs.map((t) => t.id), [state.tabs]);

  // Space switching is immediate: the UI state and the backend switch in the
  // same tick, so the sidebar, the top bar and the page never disagree about
  // which space is active. Only the theme colors cross-fade.
  const activeSpaceIdRef = useRef(state.activeSpaceId);
  activeSpaceIdRef.current = state.activeSpaceId;
  const handleSelectSpace = useCallback(
    (spaceId: string, opts?: { keepUiFocus?: boolean }) => {
      if (spaceId === activeSpaceIdRef.current) return;
      activeSpaceIdRef.current = spaceId;
      triggerThemeCrossFade();
      void selectSpace(spaceId, opts);
    },
    [selectSpace, triggerThemeCrossFade],
  );

  const handleCreateSpace = useCallback(
    async (name: string, color?: string) => {
      const created = await createSpace(name, color);
      if (created) triggerThemeCrossFade();
      return created;
    },
    [createSpace, triggerThemeCrossFade],
  );

  // One panel at a time: whichever opens (shortcut, menu or event) closes
  // the one already open, so they never stack.
  const openPanels = {
    downloads: isDownloadsOpen,
    history: isHistoryModalOpen,
    extensions: isExtensionsOpen,
    shields: isShieldModalOpen,
    vpn: isVpnModalOpen,
    archive: isArchiveOpen,
    ai: isMcpModalOpen,
  };
  const panelClosers: Record<keyof typeof openPanels, (open: false) => void> = {
    downloads: setIsDownloadsOpen,
    history: setIsHistoryModalOpen,
    extensions: setIsExtensionsOpen,
    shields: setIsShieldModalOpen,
    vpn: setIsVpnModalOpen,
    archive: setIsArchiveOpen,
    ai: setIsMcpModalOpen,
  };
  const prevOpenPanels = useRef(openPanels);
  useLayoutEffect(() => {
    const prev = prevOpenPanels.current;
    prevOpenPanels.current = openPanels;
    const keys = Object.keys(openPanels) as (keyof typeof openPanels)[];
    const opened = keys.filter((k) => openPanels[k] && !prev[k]);
    if (!opened.length) return;
    const keep = opened[opened.length - 1];
    for (const k of keys) if (k !== keep && openPanels[k]) panelClosers[k](false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDownloadsOpen, isHistoryModalOpen, isExtensionsOpen, isShieldModalOpen, isVpnModalOpen, isArchiveOpen, isMcpModalOpen]);

  // A new tab (Ctrl+T, the +, the sidebar, a shortcut) closes every panel.
  const seenTabIds = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const seen = seenTabIds.current;
    seenTabIds.current = new Set(state.tabs.map((t) => t.id));
    if (!seen) return;
    const t = state.tabs.find((x) => x.id === state.activeTabId);
    if (!t || seen.has(t.id)) return;
    if (t.url && t.url !== 'serica://newtab' && t.url !== 'about:blank') return;
    for (const close of Object.values(panelClosers)) close(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.tabs, state.activeTabId]);

  // Keyboard shortcuts & events. Subscribed once: the native events are
  // async Tauri listeners, and re-subscribing on every state update (page
  // title, favicon, blocked-tracker ticks) left gaps in which Ctrl+T and the
  // other shortcuts pressed inside a page were silently dropped.
  // §4.5 Send page summary: opens the AI panel (on the local model's tab for Ollama) and hands it the request.
  const requestSummary = useCallback(() => {
    if (settings.pageSummaryMode === 'off') return;
    setMcpInitialTab(settings.preferredAi === 'ollama' ? 'local' : 'assistants');
    setIsMcpModalOpen(true);
    setSummaryRequest({ auto: false });
  }, [settings.pageSummaryMode, settings.preferredAi]);
  // Automatic mode: each finished page load while the panel is open, never for file:, private or banking pages.
  const autoSummaryKey = useRef('');
  useEffect(() => {
    if (settings.pageSummaryMode !== 'auto' || !isMcpModalOpen || !activeTab || activeTab.isLoading) return;
    if (!autoSummaryAllowed(activeTab.url, !!activeTab.private)) return;
    const key = `${activeTab.id}|${activeTab.url}`;
    if (autoSummaryKey.current === key) return;
    autoSummaryKey.current = key;
    setSummaryRequest({ auto: true });
  }, [settings.pageSummaryMode, isMcpModalOpen, activeTab]);
  // One-time move of the AI panel's old picked assistant (localStorage) into Settings › AI.
  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      const old = localStorage.getItem('serica_ai_assistant');
      if (old === null) return;
      localStorage.removeItem('serica_ai_assistant');
      if ((PREFERRED_AIS as readonly string[]).includes(old) && old !== settings.preferredAi) updateSettings({ preferredAi: old as PreferredAi });
    } catch {
      // No localStorage (a private window): nothing was saved there to move.
    }
  }, [settingsLoaded, settings.preferredAi, updateSettings]);
  const shortcutRef = useRef({ activeTabId: state.activeTabId, activeSpaceId: state.activeSpaceId, spaceSwitcherOrder, closeTab, handleSelectSpace, triggerThemeCrossFade, toggleSidebar, setSidebarExpanded, openCommandBar, openNewTabCommandBar, openSettings, toggleSettings, requestSummary });
  shortcutRef.current = { activeTabId: state.activeTabId, activeSpaceId: state.activeSpaceId, spaceSwitcherOrder, closeTab, handleSelectSpace, triggerThemeCrossFade, toggleSidebar, setSidebarExpanded, openCommandBar, openNewTabCommandBar, openSettings, toggleSettings, requestSummary };
  useEffect(() => {
    const handleOpenCommandBar = () => shortcutRef.current.openCommandBar();
    const handleCloseCommandBar = () => setIsCommandBarOpen(false);
    const handleToggleTabs = (e: any) => {
      const open = e?.detail?.open;
      if (typeof open === 'boolean') shortcutRef.current.setSidebarExpanded(open);
      else shortcutRef.current.toggleSidebar();
    };
    const handleCloseActiveTab = () => {
      if (shortcutRef.current.activeTabId) {
        shortcutRef.current.closeTab(shortcutRef.current.activeTabId);
      }
    };

    // Native Electron IPC listeners (authoritative single-dispatch from main process)
    const unsubIpcToggle = window.serica?.onToggleTabs?.(() => {
      shortcutRef.current.toggleSidebar();
    });
    // Ctrl+T arrives as `{ newTab: true }` (R12.8); Ctrl+K/L/F6 open the bar normally.
    const unsubIpcCmd = window.serica?.onOpenCommandBar?.((opts) => {
      if (opts?.newTab) shortcutRef.current.openNewTabCommandBar();
      else shortcutRef.current.openCommandBar();
    });
    const unsubIpcEsc = window.serica?.onEscapePressed?.(() => {
      setIsCommandBarOpen(false);
      setIsArchiveOpen(false);
      setIsHistoryModalOpen(false);
      setIsExtensionsOpen(false);
      setIsDownloadsOpen(false);
      setIsVpnModalOpen(false);
      setIsShieldModalOpen(false);
      setIsMcpModalOpen(false);
      setSettingsSection(null);
    });
    // Ctrl+Comma while a webview has focus (main process before-input-event)
    const unsubIpcSettings = window.serica?.onOpenSettings?.((section) => {
      // The Mac's menu bar can ask for a section (About).
      if (section) openSettings(section);
      else shortcutRef.current.toggleSettings();
    });
    const unsubIpcHistory = window.serica?.onOpenHistory?.(() => {
      setIsHistoryModalOpen(true);
    });
    const unsubIpcAsk = window.serica?.onOpenAsk?.(() => {
      setMcpInitialTab('assistants');
      setIsMcpModalOpen((open) => !open);
    });
    const unsubIpcSummarize = window.serica?.onSummarizePage?.(() => shortcutRef.current.requestSummary());
    const unsubIpcSpaceSwitched = window.serica?.onSpaceSwitched?.(() => {
      shortcutRef.current.triggerThemeCrossFade();
    });
    // Custom/default shortcut matching: any keybinding set in Settings -> Shortcuts is honored here.
    const handleOpenSettingsEvent = (e: Event) => {
      const page = (e as CustomEvent).detail;
      shortcutRef.current.openSettings(typeof page === 'string' ? (page as SettingsSectionId) : undefined);
    };
    const handleOpenMcpEvent = (e: Event) => {
      const tab = (e as CustomEvent).detail;
      setMcpInitialTab(tab === 'tools' || tab === 'local' ? tab : 'assistants');
      setIsMcpModalOpen(true);
    };
    window.addEventListener('serica:open-mcp', handleOpenMcpEvent);
    const handleOpenHistoryEvent = () => setIsHistoryModalOpen(true);
    const handleOpenShieldsEvent = () => setIsShieldModalOpen(true);
    window.addEventListener('serica:open-shields', handleOpenShieldsEvent);
    const handleOpenVpnEvent = (e: Event) => {
      setVpnDocked(Boolean((e as CustomEvent).detail?.docked));
      setIsVpnModalOpen(true);
    };
    const handleOpenExtensionsEvent = () => setIsExtensionsOpen(true);
    window.addEventListener('serica:open-extensions', handleOpenExtensionsEvent);
    const handleOpenDownloadsEvent = () => setIsDownloadsOpen(true);
    // The sidebar guide needs the sidebar on screen.
    const handleGuideEvent = (e: Event) => {
      if ((e as CustomEvent).detail === 'sidebar') shortcutRef.current.setSidebarExpanded(true);
    };
    window.addEventListener('serica:guide', handleGuideEvent);
    window.addEventListener('serica:open-downloads', handleOpenDownloadsEvent);
    const unsubIpcDownloads = window.serica?.onOpenDownloads?.(() => setIsDownloadsOpen(true));

    window.addEventListener('serica:open-settings', handleOpenSettingsEvent);
    window.addEventListener('serica:open-history', handleOpenHistoryEvent);
    window.addEventListener('serica:open-vpn', handleOpenVpnEvent);
    window.addEventListener('serica:open-command-bar', handleOpenCommandBar);
    window.addEventListener('serica:close-command-bar', handleCloseCommandBar);
    window.addEventListener('serica:toggle-tabs', handleToggleTabs);
    window.addEventListener('serica:close-active-tab', handleCloseActiveTab);

    // Fallback when running renderer standalone outside Electron (main process owns shortcuts in Electron)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (window.serica?.isElectron) return;
      // Ctrl+1..9: the Nth space in Space_Switcher order; fewer than N keeps the current one (R13.4/13.5).
      if ((e.ctrlKey || e.metaKey) && e.key.length === 1 && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        const nextId = selectSpaceByIndex(shortcutRef.current.spaceSwitcherOrder, Number(e.key), shortcutRef.current.activeSpaceId);
        if (nextId !== shortcutRef.current.activeSpaceId) {
          shortcutRef.current.handleSelectSpace(nextId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsubIpcToggle?.();
      unsubIpcCmd?.();
      unsubIpcEsc?.();
      unsubIpcSettings?.();
      unsubIpcHistory?.();
      unsubIpcAsk?.();
      unsubIpcSummarize?.();
      unsubIpcSpaceSwitched?.();
      window.removeEventListener('serica:open-settings', handleOpenSettingsEvent);
      window.removeEventListener('serica:open-mcp', handleOpenMcpEvent);
      window.removeEventListener('serica:open-shields', handleOpenShieldsEvent);
      window.removeEventListener('serica:open-history', handleOpenHistoryEvent);
      window.removeEventListener('serica:open-vpn', handleOpenVpnEvent);
      window.removeEventListener('serica:open-extensions', handleOpenExtensionsEvent);
      window.removeEventListener('serica:open-downloads', handleOpenDownloadsEvent);
      window.removeEventListener('serica:guide', handleGuideEvent);
      unsubIpcDownloads?.();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('serica:open-command-bar', handleOpenCommandBar);
      window.removeEventListener('serica:close-command-bar', handleCloseCommandBar);
      window.removeEventListener('serica:toggle-tabs', handleToggleTabs);
      window.removeEventListener('serica:close-active-tab', handleCloseActiveTab);
    };
}, [setIsCommandBarOpen, setIsMcpModalOpen]);

// Built-in VPN state hydration & lazy History hydration (only fetch 500 history entries when open)
useEffect(() => {
  void window.serica?.getVpnStatus?.().then((status) => {
    if (status) setVpnStatus(status);
  });
  const unsubVpn = window.serica?.onVpnStatusUpdated?.((status) => {
    if (status) setVpnStatus(status);
  });

  return () => {
    unsubVpn?.();
  };
}, []);

// Pre-warm history entries once idle so History never flashes empty on first open,
// and keep them warm instead of wiping on close.
useEffect(() => {
  const load = () => {
    void window.serica?.getHistory?.({ limit: 500 }).then((list) => {
      if (Array.isArray(list)) setHistoryEntries(list);
    });
  };
  const idle = typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(load, { timeout: 1500 }) : window.setTimeout(load, 400);
  return () => {
    if (typeof window.cancelIdleCallback === 'function' && typeof window.requestIdleCallback === 'function') {
      window.cancelIdleCallback(idle);
    } else {
      window.clearTimeout(idle);
    }
  };
}, []);

useEffect(() => {
  if (!isHistoryModalOpen) return;
  void window.serica?.getHistory?.({ limit: 500 }).then((list) => {
    if (Array.isArray(list)) setHistoryEntries(list);
  });
  // The backend pings on changes; refetch, at most a few times a second.
  let timer: ReturnType<typeof setTimeout> | null = null;
  const unsubHistory = window.serica?.onHistoryUpdated?.(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void window.serica?.getHistory?.({ limit: 500 }).then((list) => {
        if (Array.isArray(list)) setHistoryEntries(list);
      });
    }, 250);
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsubHistory?.();
  };
}, [isHistoryModalOpen]);

useEffect(() => {
  if (!isVpnModalOpen) return;
  void window.serica?.getVpnStatus?.().then((status) => {
    if (status) setVpnStatus(status);
  });
}, [isVpnModalOpen]);

const handleUpdateTab = (tabId: string, partial: Partial<TabState>) => {
  window.serica?.updateTab?.(tabId, partial);
};

// Media Controls
const handleMediaPlayPause = () => {
  if (!activeMediaState) return;
  const action = activeMediaState.isPlaying ? 'pause' : 'play';
  setMediaCommand({ action, tabId: activeMediaState.tabId, timestamp: Date.now() });
  setActiveMediaState((prev) => (prev ? { ...prev, isPlaying: !prev.isPlaying } : null));
};

const handleMediaSeek = (time: number) => {
  if (!activeMediaState) return;
  setMediaCommand({ action: 'seek', tabId: activeMediaState.tabId, value: time, timestamp: Date.now() });
  setActiveMediaState((prev) => (prev ? { ...prev, currentTime: time } : null));
};

const handleMediaVolume = (vol: number) => {
  if (!activeMediaState) return;
  setMediaCommand({ action: 'volume', tabId: activeMediaState.tabId, value: vol, timestamp: Date.now() });
  setActiveMediaState((prev) => (prev ? { ...prev, volume: vol } : null));
};

const handleGoToMediaTab = (tabId: string) => {
  selectTab(tabId);
};

const handleCloseMediaPlayer = () => {
  if (activeMediaState) {
    dismissedMediaTabsRef.current.add(activeMediaState.tabId);
    try {
      setMediaCommand({ action: 'pause', tabId: activeMediaState.tabId, timestamp: Date.now() });
    } catch { }
  }
  setActiveMediaState(null);
};

const dispatchSiteAction = useCallback((action: SiteAction) => {
  window.dispatchEvent(new CustomEvent('neutrino:site-action', { detail: { action, source: 'ui' } }));
}, []);

// Fallback Capturing Keyboard Shortcuts (only outside Electron where before-input-event is unavailable)
useEffect(() => {
  const handleGlobalKeyDown = (e: KeyboardEvent) => {
    if (window.serica?.isElectron) return;
    if (e.key === 'Escape' && !e.defaultPrevented) {
      // Close the topmost panel; the command bar handles its own Escape.
      setIsArchiveOpen(false);
      setIsHistoryModalOpen(false);
      setIsExtensionsOpen(false);
      setIsDownloadsOpen(false);
      setIsVpnModalOpen(false);
      setIsShieldModalOpen(false);
      setIsMcpModalOpen(false);
      return;
    }
    const cs = settings.customShortcuts;
    if (matchesShortcut(e, 'close-tab', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (state.activeTabId) closeTab(state.activeTabId);
    } else if (matchesShortcut(e, 'new-private-tab', cs)) {
      e.preventDefault();
      e.stopPropagation();
      void window.serica?.createPrivateTab?.();
    } else if (matchesShortcut(e, 'reopen-closed', cs)) {
      e.preventDefault();
      e.stopPropagation();
      void reopenClosedTab();
    } else if (matchesShortcut(e, 'new-tab', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      openNewTabCommandBar();
    } else if (matchesShortcut(e, 'command-bar', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setIsCommandBarOpen((prev) => !prev);
    } else if (matchesShortcut(e, 'summarize-page', cs)) {
      e.preventDefault();
      e.stopPropagation();
      shortcutRef.current.requestSummary();
    } else if (matchesShortcut(e, 'ai-assistant', cs)) {
      e.preventDefault();
      e.stopPropagation();
      setMcpInitialTab('assistants');
      setIsMcpModalOpen((open) => !open);
    } else if (matchesShortcut(e, 'cycle-topbar', cs)) {
      e.preventDefault();
      e.stopPropagation();
      layoutStore.cycleTopBar();
    } else if (matchesShortcut(e, 'toggle-sidebar', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      toggleSidebar();
    } else if (matchesShortcut(e, 'reload', cs) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      dispatchSiteAction(e.shiftKey ? 'hard-reload' : 'reload');
    } else if (matchesShortcut(e, 'open-settings', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      toggleSettings();
    } else if (matchesShortcut(e, 'open-file', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setIsCommandBarOpen(false);
      void window.serica?.openFile?.().catch(() => {});
    } else if (matchesShortcut(e, 'downloads', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setIsCommandBarOpen(false);
      setIsDownloadsOpen((prev) => !prev);
    } else if (matchesShortcut(e, 'history', cs)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      setIsCommandBarOpen(false);
      setIsHistoryModalOpen((prev) => !prev);
    } else if (matchesShortcut(e, 'find', cs)) {
      e.preventDefault();
      dispatchSiteAction('open-find');
    } else if (matchesShortcut(e, 'prev-tab', cs) || ((e.ctrlKey || e.metaKey) && e.key === 'PageUp')) {
      e.preventDefault();
      void window.serica?.cycleTab?.(-1);
    } else if (matchesShortcut(e, 'next-tab', cs) || ((e.ctrlKey || e.metaKey) && e.key === 'PageDown')) {
      e.preventDefault();
      void window.serica?.cycleTab?.(1);
    } else if (matchesShortcut(e, 'zoom-in', cs)) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('neutrino:zoom-action', { detail: 'in' }));
    } else if (matchesShortcut(e, 'zoom-out', cs)) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('neutrino:zoom-action', { detail: 'out' }));
    } else if (matchesShortcut(e, 'zoom-reset', cs)) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('neutrino:zoom-action', { detail: 'reset' }));
    } else if (!IS_MAC && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      e.preventDefault();
      dispatchSiteAction(e.key === 'ArrowLeft' ? 'back' : 'forward');
    } else if (e.key === 'F5') {
      e.preventDefault();
      dispatchSiteAction(e.ctrlKey || e.shiftKey ? 'hard-reload' : 'reload');
    } else if (e.key === 'F12') {
      e.preventDefault();
      void window.serica?.openDevtools?.();
    }
  };

  window.addEventListener('keydown', handleGlobalKeyDown, true);
  return () => window.removeEventListener('keydown', handleGlobalKeyDown, true);
}, [state.activeTabId, closeTab, openNewTabCommandBar, toggleSidebar, reopenClosedTab, dispatchSiteAction, settings.customShortcuts, openSettings, toggleSettings]);


const shieldsBlockedWeek = settings.adblockEnabled ? blockedThisWeek(state.shieldStats.blockedByDay) : undefined;

const handleOpenHistoryUrl = useCallback(
  (url: string, options?: { newTab?: boolean }) => {
    if (options?.newTab || !activeTab) {
      void createTab(url, state.activeSpaceId);
    } else {
      navigate(url);
    }
  },
  [activeTab, createTab, navigate, state.activeSpaceId],
);

const handleDeleteHistoryEntry = useCallback(async (entry: HistoryEntry) => {
  await window.serica?.deleteHistoryEntry?.({
    id: entry.id,
    url: entry.url,
    timestamp: entry.timestamp,
  });
}, []);

const handleClearHistory = useCallback(async (range: HistoryClearRange) => {
  await window.serica?.clearHistory?.(range);
}, []);

const handleVpnConnect = useCallback(async (patch?: Partial<VpnConfig>) => {
  const next = await window.serica?.connectVpn?.(patch);
  if (next) setVpnStatus(next);
}, []);

const handleVpnDisconnect = useCallback(async () => {
  const next = await window.serica?.disconnectVpn?.();
  if (next) setVpnStatus(next);
}, []);

const handleVpnUpdateConfig = useCallback(async (patch: Partial<VpnConfig>) => {
  const next = await window.serica?.updateVpnConfig?.(patch);
  if (next) setVpnStatus(next);
}, []);

const handleVpnCheckIp = useCallback(async () => {
  setIsCheckingVpnIp(true);
  setVpnIpError(null);
  try {
    const res = await window.serica?.checkVpnIp?.();
    if (res && 'error' in res) {
      setVpnIpError(res.error);
    }
  } finally {
    setIsCheckingVpnIp(false);
  }
}, []);

// The controls panel stands in for the video; hide it while the video has its own PiP window.
// Only real listening or watching counts: a muted or silent clip (GitHub's
// and many sites' looping background videos), or a short loop, never brings
// it up. The tab has to be playing sound right now, too.
const mediaTabAudible = Boolean(activeMediaState && state.tabs.find((t) => t.id === activeMediaState.tabId)?.hasActiveMedia);
const mediaIsReal =
  !!activeMediaState &&
  activeMediaState.volume > 0 &&
  (activeMediaState.duration === 0 || activeMediaState.duration >= 30);
const shouldShowMiniPlayer =
  activeMediaState &&
  activeMediaState.isPlaying &&
  mediaTabAudible &&
  mediaIsReal &&
  isMediaSiteUrl(activeMediaState.url) &&
  !activeMediaState.inPip &&
  activeMediaState.tabId !== state.activeTabId;

// Command_Bar submission: in new-tab mode (Ctrl+T / sidebar new tab control) a URL or search
// opens a Today tab in the Active_Space (R12.8); serica:// panel URLs still open their panel.
const handleCommandBarNavigate = (url: string) => {
  if (isCommandBarNewTab && !/^(?:serica|neutrino):\/\/(settings|history|vpn)$/i.test(url.trim())) {
    void createTab(url, state.activeSpaceId);
    return;
  }
  navigate(url);
};

// Assistant drawer webviews follow the Active_Profile's session (R3.3, A3). The active tab's
// partition comes with every state-update; listProfiles covers a space with no tab yet.
const activeTabInSpace = activeTab && activeTab.spaceId === state.activeSpaceId ? activeTab : undefined;
const activeProfilePartition = activeTabInSpace?.partition ?? activeProfile?.partition;

// A closing sidebar slides out over a live page (src/layout: slideCover).
const liveCover = liveChrome() && isWebpage && !activeTab?.unloaded;
useLayoutEffect(() => layoutStore.set({ liveCover }), [liveCover]);

// Tab layout: the sidebar (default) or tabs across the top.
const topTabs = settings.tabLayout === 'top';
const showTopTabs = topTabs && !isHtmlFullscreen;
// Geometry comes from computeLayout (src/layout): the page rectangle, the
// sidebar and the top bar never overlap, and only applyLayout moves the page.
const showSidebar = !isHtmlFullscreen && !topTabs;
const sidebarExpanded = settings.sidebarExpanded !== false;
const sidebarSide = settings.sidebarPosition === 'right' ? 'right' : 'left';
const collapsedSidebar = showSidebar && !sidebarExpanded;
useLayoutEffect(() => {
  layoutStore.set({ tabLayout: topTabs ? 'top' : 'sidebar' });
}, [topTabs]);
useLayoutEffect(() => {
  layoutStore.setFullscreen(isHtmlFullscreen);
}, [isHtmlFullscreen]);
useLayoutEffect(() => {
  layoutStore.setSidebarStyle(sidebarExpanded ? 'full' : 'rail');
}, [sidebarExpanded]);
useLayoutEffect(() => {
  layoutStore.setSidebarSide(sidebarSide);
}, [sidebarSide]);
const pageInsetLeft = layout.content.x;
const pageInsetRight = Math.max(0, layoutState.window.w - layout.content.x - layout.content.w);
const homeInset = homeInsets(layoutState);
const pageInsetBottom = isHtmlFullscreen ? 0 : SHELL_PAD;
useEdgeRelay(isWebpage && !isHtmlFullscreen);
const [extPopupOpen, setExtPopupOpen] = useState(false);
const topBarMode = layoutState.topBar;
// Hidden top bar: the pointer at the top edge (the 8px frame above the page)
// peeks the bar over a frozen snapshot of the page, never over the live page.
const [topBarPeek, setTopBarPeek] = useState(false);
const peekLeaveTimer = useRef<number | null>(null);
const topBarHidden = !showTopTabs && !isHtmlFullscreen && topBarMode === 'hidden';
const liveTopBar = liveChrome();
useViewportOverlay(topBarHidden && topBarPeek && isWebpage && !liveTopBar);
const pageCoveredForPeek = useViewportCovered();
const topBarShown = !isHtmlFullscreen && (!topBarHidden || (topBarPeek && (!isWebpage || liveTopBar || pageCoveredForPeek)));
// Over a live page the peeking bar is uncovered by the interface layer
// (ui_layer.rs): the region follows the bar's 200ms slide, starting two
// frames behind it on the way in and finishing ahead of it on the way out,
// so it never uncovers more than the bar.
const topBarHoleOpen = useRef(false);
useEffect(() => {
  if (!liveTopBar) return;
  const peekOverPage = topBarHidden && isWebpage && topBarShown;
  const w = window.innerWidth;
  const h = (document.querySelector('.floating-top-chrome-capsule') as HTMLElement | null)?.offsetHeight ?? 40;
  const gone: [number, number, number, number] = [0, 0, w, -2];
  if (peekOverPage) {
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        raf = 0;
        const first = !topBarHoleOpen.current;
        topBarHoleOpen.current = true;
        void setViewportHole('topbar', [0, 0, w, h], first ? { from: gone, ms: 200, ease: [0.32, 0.72, 0, 1] } : undefined);
      });
    });
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }
  if (topBarHoleOpen.current) {
    topBarHoleOpen.current = false;
    void setViewportHole('topbar', gone, { remove: true, ms: 150, ease: [0.32, 0.72, 0, 1] });
  }
}, [liveTopBar, topBarHidden, isWebpage, topBarShown]);
const startTopBarPeek = useCallback(() => {
  if (peekLeaveTimer.current) window.clearTimeout(peekLeaveTimer.current);
  peekLeaveTimer.current = null;
  setTopBarPeek(true);
}, []);
const endTopBarPeek = useCallback(() => {
  if (peekLeaveTimer.current) window.clearTimeout(peekLeaveTimer.current);
  peekLeaveTimer.current = window.setTimeout(() => setTopBarPeek(false), 260);
}, []);
useEffect(() => {
  if (!topBarHidden) setTopBarPeek(false);
}, [topBarHidden]);
// Site controls live in exactly one host (computeLayout). With the top bar
// hidden and no sidebar to carry them ('floating'), a peeked top bar shows
// them, and Ctrl+L opens the address field as always.
const topBarHostsControls =
  layout.siteControlsHost === 'topbar' || layout.siteControlsHost === 'slim-topbar' || (layout.siteControlsHost === 'floating' && topBarShown);
// Where the page starts (computeLayout: below the bar, or the 8px frame when hidden).
const contentTop = isHtmlFullscreen ? 0 : layout.chromeTop;
const sidebarWidth = layoutState.sidebar.width;
// In a narrow window the layout gives the sidebar less than its saved width so
// the page keeps MIN_PAGE (computeLayout.ts): it is drawn at that width, not over the page.
const drawnSidebarWidth = layoutState.sidebar.style === 'full' && layout.sidebar ? Math.min(sidebarWidth, layout.sidebar.w) : sidebarWidth;
const setSidebarWidth = useCallback((w: number) => layoutStore.send('DRAG_MOVE', { width: w }), []);

// Stable props for the (memoized) sidebar, so unrelated app re-renders skip it.
// useBrowser's commands are all useCallback-stable.
const sidebarActions = useMemo(
  () => ({
    selectTab: browser.selectTab,
    selectSpace: handleSelectSpace,
    createTab: browser.createTab,
    closeTab: browser.closeTab,
    pinTab: browser.pinTab,
    unpinTab: browser.unpinTab,
    addFavorite: browser.addFavorite,
    removeFavorite: browser.removeFavorite,
    duplicateTab: browser.duplicateTab,
    moveTab: browser.moveTab,
    createFolder: browser.createFolder,
    updateFolder: browser.updateFolder,
    deleteFolder: browser.deleteFolder,
    moveTabToFolder: browser.moveTabToFolder,
    groupTabs: (targetId: string, draggedId: string) => window.serica?.groupTabs?.(targetId, draggedId),
    moveFolder: (folderId: string, toIndex: number) => window.serica?.moveFolder?.(folderId, toIndex),
    createSpace: handleCreateSpace,
    updateSpace: browser.updateSpace,
    deleteSpace: browser.deleteSpace,
    reorderSpace: browser.reorderSpace,
    openCommandBar: openNewTabCommandBar,
  }),
  [
    browser.selectTab,
    handleSelectSpace,
    browser.createTab,
    browser.closeTab,
    browser.pinTab,
    browser.unpinTab,
    browser.addFavorite,
    browser.removeFavorite,
    browser.duplicateTab,
    browser.moveTab,
    browser.createFolder,
    browser.updateFolder,
    browser.deleteFolder,
    browser.moveTabToFolder,
    handleCreateSpace,
    browser.updateSpace,
    browser.deleteSpace,
    browser.reorderSpace,
    openNewTabCommandBar,
  ],
);
const updateSettingsRef = useRef(updateSettings);
updateSettingsRef.current = updateSettings;
const updateSidebarSettings = useCallback((patch: Partial<SidebarState>) => {
  if (patch.sidebarExpanded === false) layoutStore.setSidebarStyle('rail');
  else if (patch.sidebarExpanded === true) layoutStore.setSidebarStyle('full');
  void updateSettingsRef.current(patch);
}, []);

// Sidebar control absorption (chrome.css): how far the site buttons glide
// left when the space pill folds to its icon, and whether the new-tab button
// still fits on a narrow sidebar. Measured only when the pill's size changes.
const clusterRef = useRef<HTMLElement>(null);
// Mac: the traffic lights sit at the window's top left. The bar's controls
// start clear of them, and they hide with a hidden top bar.
const macWindow = useMacWindowState();
const sidebarCovering = useSidebarCovering();
useTrafficLights(topBarShown || sidebarCovering);
useLayoutEffect(() => {
  const cluster = clusterRef.current;
  const bar = cluster?.parentElement;
  const shell = cluster?.closest('.arc-app-shell') as HTMLElement | null;
  if (!IS_MAC || !cluster || !bar || !shell) return;
  const clear = macWindow.fullscreen ? 0 : macWindow.trafficLightsRight + 10;
  const start = bar.offsetLeft + (parseFloat(getComputedStyle(bar).paddingLeft) || 0);
  shell.style.setProperty('--traffic-lights-inset', `${clear}px`);
  cluster.style.setProperty('--traffic-lights-inset', `${Math.max(0, Math.ceil(clear - start))}px`);
}, [macWindow, isWebpage, topTabs, pageInsetLeft]);
const [absorbCompact, setAbsorbCompact] = useState(false);
useLayoutEffect(() => {
  const cluster = clusterRef.current;
  const pill = cluster?.querySelector<HTMLElement>('.macos-tabs-toggle-pill');
  if (!cluster || !pill) return;
  const measure = () => {
    const shift = Math.max(0, pill.offsetWidth - 28);
    cluster.style.setProperty('--pill-shift', `${shift}px`);
    const left = cluster.offsetLeft + (cluster.offsetParent as HTMLElement | null ?? cluster).offsetLeft;
    const rightBeforeSpread = left + cluster.scrollWidth - shift;
    const compact = rightBeforeSpread + 8 > drawnSidebarWidth;
    setAbsorbCompact(compact);
    // Spread the six controls across the sidebar's toolbar row up to an 8px
    // inner right margin.
    const room = drawnSidebarWidth - 8 - rightBeforeSpread;
    const gap = compact ? 0 : Math.max(0, Math.floor(room / 5));
    cluster.style.setProperty('--absorb-gap', `${gap}px`);
  };
  measure();
  const ro = new ResizeObserver(measure);
  ro.observe(pill);
  ro.observe(cluster);
  return () => ro.disconnect();
}, [drawnSidebarWidth, topTabs, isWebpage, macWindow]);

// Single-row top tabs: reserve the real width of the site buttons and the
// right-hand tools (which grow when Extensions, Downloads or VPN appear), so
// tabs and + never slide underneath them.
useLayoutEffect(() => {
  const cluster = clusterRef.current;
  const shell = cluster?.closest('.arc-app-shell') as HTMLElement | null;
  if (!shell) return;
  if (!showTopTabs) {
    shell.style.removeProperty('--tt-nav-w');
    shell.style.removeProperty('--tt-tools-w');
    return;
  }
  const nav = cluster?.querySelector<HTMLElement>('.site-nav-controls') ?? null;
  const tools = shell.querySelector<HTMLElement>('.floating-top-chrome-capsule > .minimal-top-right-cluster');
  const sync = () => {
    if (nav) shell.style.setProperty('--tt-nav-w', `${Math.ceil(nav.getBoundingClientRect().width)}px`);
    if (tools) shell.style.setProperty('--tt-tools-w', `${Math.ceil(tools.getBoundingClientRect().width)}px`);
  };
  sync();
  const ro = new ResizeObserver(sync);
  if (nav) ro.observe(nav);
  if (tools) ro.observe(tools);
  return () => ro.disconnect();
}, [showTopTabs, isWebpage, settings.topBarStyle, downloads.length, vpnStatus?.state]);

// Each <Presence coversPage> owns its own viewport overlay lifetime across enter + exit.

// Browser tools, run from the top bar's menu (when pinned) or from Settings.
const toolActions = useMemo<ToolActions>(() => ({
  history: () => setIsHistoryModalOpen(true),
  downloads: () => setIsDownloadsOpen(true),
  'open-file': () => void window.serica?.openFile?.().catch(() => {}),
  ai: () => {
    setMcpInitialTab('assistants');
    setIsMcpModalOpen(true);
  },
  vpn: () => {
    setVpnDocked(false);
    setIsVpnModalOpen(true);
  },
  theme: () => window.dispatchEvent(new CustomEvent('serica:open-theme-studio')),
}), []);

// Handlers for BrowserViewport (memoized): stable identities, latest logic.
const vpUpdateTab = useEvent(handleUpdateTab);
const vpNavigate = useEvent(navigate);
const vpOpenCommandBar = useEvent(() => setIsCommandBarOpen(true));
const vpOpenNewTab = useEvent((url: string) => void createTab(url, state.activeSpaceId));
const vpSelectTab = useEvent((tabId: string) => selectTab(tabId));
// The new tab's thread: the active space's favourites, then its pinned sites.
const homePins = useMemo(() => {
  if (isWebpage) return undefined;
  const view = buildSidebarView(state);
  return [...view.favorites, ...view.pinned];
}, [state, isWebpage]);
const vpOpenPin = useEvent((pin: SidebarItemRef) => {
  const target = pin.favorite ? favoriteActivation(pin.favorite, state.tabs, state.activeSpaceId) : ({ type: 'select', tabId: pin.id } as const);
  if (target.type === 'select') selectTab(target.tabId);
  else void createTab(target.url, target.spaceId);
});
const vpPinSite = useEvent((site: { url: string; title: string }) => {
  const same = (url: string) => url.replace(/\/$/, '') === site.url.replace(/\/$/, '');
  if (!homePins?.some((p) => same(p.url))) void window.serica?.addPinnedSites?.([site], state.activeSpaceId);
});
const vpReopenClosed = useEvent((tabId: string) => void reopenClosedEntry(tabId));
const vpDismissClosed = useEvent((tabId: string) => void dismissClosedEntry(tabId));
const vpReopenAllClosed = useEvent(() => void reopenAllClosed());
const vpRunCommand = useEvent((cmdId: string) => {
  switch (cmdId) {
    case 'clear-history-hour':
      void window.serica?.clearHistory?.('hour');
      return;
    case 'settings-performance':
      openSettings('performance');
      return;
    case 'settings':
      openSettings('general');
      return;
    case 'toggle-sidebar':
      toggleSidebar();
      return;
    case 'cycle-topbar':
      layoutStore.cycleTopBar();
      return;
    case 'new-private-window':
      void window.serica?.createPrivateTab?.();
      return;
    case 'reopen-closed-tab':
      void reopenClosedTab();
      return;
    case 'new-tab':
      openNewTabCommandBar();
      return;
    case 'history':
      setIsHistoryModalOpen(true);
      return;
    case 'downloads':
      setIsDownloadsOpen(true);
      return;
    case 'extensions':
      setIsExtensionsOpen(true);
      return;
    case 'shields':
      setIsShieldModalOpen(true);
      return;
    case 'ai-assistant':
      setMcpInitialTab('assistants');
      setIsMcpModalOpen(true);
      return;
  }
});

const shellStyle = {
  // A hidden bar that peeks keeps its full height (it covers the frozen page).
  '--topbar-h': `${topBarHeight({ ...layoutState, topBar: topBarMode === 'hidden' ? 'full' : topBarMode })}px`,
  '--sb-top': `${layout.chromeTop}px`,
  '--shell-pad': `${SHELL_PAD}px`,
  // Where the page starts: below the uniform top bar (or padded from top when auto-hidden).
  '--app-content-top': `${contentTop}px`,
  // A sidebar docked on the right: the AI panel sits beside it, not on it (ai.css).
  '--page-inset-right': `${pageInsetRight}px`,
} as React.CSSProperties;

const urlPillProps: FloatingUrlPillProps = {
  url: activeTab?.url,
  isLoading: activeTab?.isLoading,
  zoomFactor: activeTab?.zoomFactor,
  defaultZoom: settings.textScale,
  onClick: () => setIsCommandBarOpen(true),
  onResetZoom: () => window.dispatchEvent(new CustomEvent('neutrino:zoom-action', { detail: 'reset' })),
  onOpenFind: () => dispatchSiteAction('open-find'),
  tabId: activeTab?.id,
  pdfDarkKey: `${isDarkMode}-${settings.pdfDarkMode}`,
  isPrivate: activeTab?.private === true,
};
const siteControlsProps = (variant: SiteControlsVariant): SiteControlsProps => ({
  variant,
  canGoBack: Boolean(activeTab?.canGoBack),
  canGoForward: Boolean(activeTab?.canGoForward),
  isLoading: Boolean(activeTab?.isLoading),
  onPage: isWebpage,
  onAction: (action) => dispatchSiteAction(action),
  url: urlPillProps,
});

// Minimize, maximize and close: on the tab row in top-tabs mode, at the end
// of the top bar otherwise. Maximize reads Restore while the window is maximized.
// The Mac has its own (the traffic lights).
const windowControls = IS_MAC ? null : (
  <div className="wctl window-controls-right" role="group" aria-label="Window controls">
    {(
      [
        ['minimize', 'Minimize', 'Minimize'],
        ['maximize', maximized ? 'Restore' : 'Maximize', maximized ? 'Restore' : 'Maximize'],
        ['close', 'Close', 'Close window'],
      ] as const
    ).map(([action, title, label]) => (
      <button key={action} type="button" className={`wctl-zone ${action}`} onClick={() => window.serica?.windowControl(action)} title={title} aria-label={label}>
        <svg viewBox="0 0 20 16" width="20" height="16" aria-hidden="true">
          <path />
        </svg>
      </button>
    ))}
  </div>
);

return (
  <div className={`arc-app-shell radical-minimalism-shell${showTopTabs ? ' top-tabs-mode' : ''}`} style={shellStyle}>
    {/* Frameless Top Drag Bar (only where the top bar is on screen) */}
    {topBarShown && (
      <div className={`macos-window-drag-bar ${isWebpage ? 'on-webpage' : ''}`} />
    )}
    {/* Pointer at the top edge reveals the auto-hidden top bar. */}
    {topBarHidden && !topBarShown && (
      <div className="topbar-reveal-strip" onPointerEnter={startTopBarPeek} aria-hidden="true" />
    )}

    {showTopTabs && (
      <TopTabStrip
        state={state}
        onWebpage={isWebpage}
        tint={isWebpage && isTopBarTinted && topBarTint ? (topBarTint.vars as React.CSSProperties) : undefined}
        onSelectTab={(id) => browser.selectTab(id)}
        onCloseTab={(id) => closeTab(id)}
        onSelectSpace={handleSelectSpace}
        onNewTab={openNewTabCommandBar}
        onSearchTabs={() => setIsCommandBarOpen(true)}
        hoverPreviews={settings.tabHoverPreviews !== false}
        actions={browser}
        windowControls={windowControls}
      />
    )}

    {/* Sidebar: favorites, pinned, Today and the space switcher (R12.1) */}
    {showSidebar && (
      <Sidebar
        className="app-sidebar"
        state={state}
        actions={sidebarActions}
        expanded={sidebarExpanded}
        autoHide={sidebarExpanded}
        pinnedOpen={sidebarOpen}
        onRequestClose={closeSidebar}
        onWebpage={isWebpage}
        livePage={isWebpage && !activeTab?.unloaded}
        sidebarWidth={drawnSidebarWidth}
        onUpdateSidebarWidth={setSidebarWidth}
        onUpdateSidebarState={updateSidebarSettings}
        scale={settings.uiScale?.sidebar ?? 1}
        hoverPreviews={settings.tabHoverPreviews !== false}
        side={sidebarSide}
        siteControls={layout.siteControlsHost === 'sidebar' ? <SiteControls {...siteControlsProps('sidebar')} /> : undefined}
      />
    )}

    {/* Top Chrome Header Bar (Uniform 40px Search-inspired bar across New Tab and webpages) */}
    <div
      className={`floating-top-chrome-capsule ${isWebpage ? 'on-webpage' : ''} ${topBarShown ? 'visible' : 'autohidden'} topbar-mode-${topBarHidden ? 'hidden' : topBarMode} topbar-style-${settings.topBarStyle === 'pill' ? 'pill' : 'flat'}${topBarHidden ? ` topbar-autohide${topBarShown ? ' topbar-shown' : ''}` : ''}`}
      style={isWebpage ? ({ '--bar-inset-l': '0px' } as React.CSSProperties) : undefined}
      onPointerEnter={topBarHidden ? startTopBarPeek : undefined}
      onPointerLeave={topBarHidden ? endTopBarPeek : undefined}
      data-topbar-tint="default"
    >
      {/* Top left: sidebar toggle, site navigation and new tab */}
      <aside ref={clusterRef} className={`macos-window-controls-cluster${absorbCompact ? ' absorb-compact' : ''}`} aria-label="Navigation">
        {!topTabs && (
        <button
          className={`macos-tabs-toggle-pill ${!collapsedSidebar && sidebarOpen ? 'active' : ''}`}
          data-sidebar-toggle
          onPointerEnter={isWebpage ? prewarmPageUnderlay : undefined}
          onClick={toggleSidebar}
          title={collapsedSidebar ? 'Expand sidebar (Ctrl+S)' : sidebarOpen ? 'Hide sidebar (Ctrl+S)' : 'Show sidebar (Ctrl+S)'}
          aria-label="Toggle sidebar"
          aria-pressed={!collapsedSidebar && sidebarOpen}
        >
          <PanelLeft size={14} strokeWidth={2} aria-hidden="true" />
          <span
            className="macos-tabs-space-dot"
            style={{ backgroundColor: activeSpace?.color || '#E4E4E7' }}
          />
          <span className="macos-tabs-space-name" data-testid="active-space-indicator">
            {activeSpace?.name || 'Study'}
          </span>
          <span className="macos-tabs-count" data-testid="active-space-tab-count">
            {currentSpaceTabs.length}
          </span>
        </button>
        )}

        {/* Site controls: here only when the layout makes the top bar their host. */}
        {topBarHostsControls && <SiteControls {...siteControlsProps(topBarMode === 'slim' ? 'slim' : 'topbar')} />}
        {/* Top tabs have their own + beside the tabs. */}
        {!topTabs && (
          <button
            type="button"
            className="minimal-icon-btn topbar-new-tab-btn"
            onClick={openNewTabCommandBar}
            title="New tab (Ctrl+T)"
            aria-label="New tab"
          >
            <Plus size={16} />
          </button>
        )}
      </aside>

      {/* The address, centred: with the other site controls in the top bar. */}
      {topBarHostsControls ? <FloatingUrlPill {...urlPillProps} /> : <div className="top-floating-url-spacer" />}

      {/* Top right: status pills and the browser menu, then the window controls */}
      <div className="minimal-top-right-cluster">
        {vpnStatus?.state === 'connected' && (
          <button
            className="minimal-pill-btn vpn-top-pill vpn-connected"
            onClick={() => setIsVpnModalOpen(!isVpnModalOpen)}
            title={`VPN Tunnel Active (${vpnStatus.activeProxyRule || vpnStatus.config.mode})`}
            aria-label="Built-in VPN"
          >
            <Lock size={13} className="modern-btn-icon" />
            <span>VPN ON</span>
          </button>
        )}

        <ExtensionsButton
          dark={isDarkMode}
          onManage={() => setIsExtensionsOpen(true)}
          onPopupChange={setExtPopupOpen}
          pinned={settings.pinnedExtensions}
          onPinnedChange={(pinnedExtensions) => updateSettings({ pinnedExtensions })}
        />

        {/* Shields' count lives at the foot of the new tab (and in the menu). */}

        {downloads.length > 0 && (
          <button
            className={`minimal-icon-btn downloads-top-btn${activeDownloads.length > 0 ? ' active' : ''}`}
            onPointerEnter={isWebpage ? prewarmPageUnderlay : undefined}
            onClick={() => setIsDownloadsOpen((prev) => !prev)}
            title={
              activeDownloads.length > 0
                ? `Downloads: ${activeDownloads.length} in progress${downloadProgress !== null ? ` (${Math.round(downloadProgress * 100)}%)` : ''} (Ctrl+J)`
                : 'Downloads (Ctrl+J)'
            }
            aria-label="Downloads"
          >
            {activeDownloads.length > 0 && (
              <svg className="downloads-ring" viewBox="0 0 24 24" aria-hidden="true">
                <circle className="downloads-ring-track" cx="12" cy="12" r="10.5" />
                <circle
                  className={`downloads-ring-fill${downloadProgress === null ? ' indeterminate' : ''}`}
                  cx="12"
                  cy="12"
                  r="10.5"
                  pathLength={100}
                  strokeDasharray={downloadProgress === null ? '25 75' : `${Math.max(2, downloadProgress * 100)} 100`}
                />
              </svg>
            )}
            <Download size={14} />
          </button>
        )}

        <TopBarActions onAsk={toolActions.ai} onSettings={() => openSettings()} askOpen={isMcpModalOpen} showSettings={!showTopTabs} />

        {!showTopTabs && (
          <>
            <div className="window-controls-divider" aria-hidden="true" />
            {windowControls}
          </>
        )}
      </div>
    </div>

    {/* Web Canvas Viewport: framed cleanly with breathing room & rounded corners */}
    <main className={`arc-viewport-container edge-to-edge ${isWebpage && !isHtmlFullscreen ? 'with-site-top-offset' : ''}`}>
      <div className="arc-web-canvas-frame seamless">
        <BrowserViewport
          activeTab={activeTab}
          split={activeSplit?.split ?? null}
          partnerTab={activeSplit?.partner}
          tabs={state.tabs}
          spaces={state.spaces}
          activeSpaceId={state.activeSpaceId}
          isDarkMode={isDarkMode}
          isSidebarOpen={false}
          onSelectSpace={handleSelectSpace}
          onUpdateTab={vpUpdateTab}
          onNavigate={vpNavigate}
          onOpenCommandBar={vpOpenCommandBar}
          onMediaStateChange={handleMediaStateChange}
          mediaCommand={mediaCommand}
          userName={userProfile?.name}
          homePins={homePins}
          onOpenPin={vpOpenPin}
          onPinSite={vpPinSite}
          trackersBlocked={shieldsBlockedWeek}
          searchSuggestions={settings.searchSuggestions !== false}
          searchEngine={settings.searchEngine}
          searchQol={settings.searchBarQol}
          customShortcuts={settings.customSearchShortcuts}
          closedTabs={state.closedTabs}
          detachedTabs={state.detachedTabs}
          settings={settings}
          onUpdateSettings={updateSettings}
          themeMode={settings.themeMode}
          onSetThemeMode={setSpaceMode}
          onUserNameChange={handleUserNameChange}
          onSleepTab={toggleSleepTab}
          toolActions={toolActions}
          onFullscreenChange={setIsHtmlFullscreen}
          onPageColor={handlePageColor}
          defaultZoom={settings.textScale}
          contentTop={contentTop}
          insetLeft={pageInsetLeft}
          insetRight={pageInsetRight}
          insetBottom={pageInsetBottom}
          homeLeft={homeInset.left}
          homeRight={homeInset.right}
          frameRadius={isHtmlFullscreen ? 0 : settings.cornerRadius}
          captureAhead={showSidebar || topBarHidden}
          onOpenNewTab={vpOpenNewTab}
          onSelectTab={vpSelectTab}
          onReopenClosedEntry={vpReopenClosed}
          onDismissClosedEntry={vpDismissClosed}
          onReopenAllClosed={vpReopenAllClosed}
          onRunCommand={vpRunCommand}
        />
      </div>
    </main>

    {/* Google sign-in refused in-app: offer to continue in the default browser */}
    <AuthHandoffNotice />

    {/* A downloaded update is ready: offer to restart into it */}
    <UpdateNotice />
    <UiPatchNotice />
    <AppContextMenu />
    <PageContextMenu />

    {/* Save/update password prompts from login form submissions (R6.2, R6.3, R7.2) */}
    <PasswordPrompt />

    {/* Page alert/confirm/prompt, "Leave site?" and "Open in app?" in Serica's style */}
    <PageDialog activeTabId={state.activeTabId} tabIds={pageDialogTabIds} />

    {/* Camera, microphone, location... asked in Serica's own prompt */}
    <PermissionPrompt activeTabId={state.activeTabId} tabIds={pageDialogTabIds} />

    {/* Files, links and text dropped on Serica's own interface */}
    <DropZones
      onNewTabPage={!isWebpage}
      spaceName={activeSpace?.name}
      onOpenInNewTab={(url) => void createTab(url, state.activeSpaceId)}
      onOpenHere={(url) => navigate(url)}
    />


    {/* The mini player is the system's picture-in-picture window (tabhost
        pip_on_leave); the old in-page player with its own controls is gone. */}

    {/* Settings: a sheet over the browser, which stays rendered (dimmed) underneath;
        panels it opens (Theme Studio) sit above it. */}
    <Presence open={settingsSection !== null} exitMs={200} coversPage variant="sheet">
      <div className="settings2-overlay settings-scrim" data-silk="night" aria-hidden="true" onMouseDown={() => setSettingsSection(null)}>
        <Stars top={0} minO={0.1} spanO={0.35} />
      </div>
      <div className="settings2 settings-sheet" data-silk="night" role="dialog" aria-modal="true" aria-label="Settings">
        <Suspense fallback={null}>
          <SettingsPage
            tabUrl={buildSettingsUrl(settingsSection ?? 'general')}
            activeSpaceId={state.activeSpaceId}
            onNavigateSection={setSettingsSection}
            settings={settings}
            onUpdateSettings={updateSettings}
            mode={settings.themeMode}
            onSetMode={setSpaceMode}
            userName={userProfile?.name}
            onUserNameChange={handleUserNameChange}
            onSleepTab={toggleSleepTab}
            toolActions={toolActions}
            insetLeft={0}
            insetRight={0}
            insetTop={0}
            insetBottom={0}
          />
        </Suspense>
        <button type="button" className="settings-sheet-close" onClick={() => setSettingsSection(null)} aria-label="Close settings" title="Close (Esc)">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </Presence>

    {/* Centered Floating Command Bar (Ctrl+T / Ctrl+K / Ctrl+L) */}
    <Presence open={isCommandBarOpen} exitMs={PANEL_EXIT_MS} coversPage variant="command">
      <Suspense fallback={null}>
        <CommandBar
          isOpen
          tabs={state.tabs}
          spaces={state.spaces}
          onClose={() => setIsCommandBarOpen(false)}
          onNavigate={handleCommandBarNavigate}
          initialQuery={!isCommandBarNewTab && activeTab && /^https?:/i.test(activeTab.url ?? '') ? activeTab.url : undefined}
          onSelectTab={selectTab}
          onCreateTab={(url) => void createTab(url, state.activeSpaceId)}
          onToggleShields={toggleShields}
          onSelectSpace={handleSelectSpace}
          onToggleTheme={toggleDarkMode}
          onOpenMcp={() => setIsMcpModalOpen(true)}
          onOpenTheme={() => openSettings('appearance')}
          onOpenShields={() => setIsShieldModalOpen(true)}
          searchEngine={settings.searchEngine}
          searchSuggestions={settings.searchSuggestions !== false}
          onOpenSettings={openSettings}
          onOpenHistory={() => setIsHistoryModalOpen(true)}
          onOpenVpn={() => {
            setVpnDocked(false);
            setIsVpnModalOpen(true);
          }}
          onGoBack={() => dispatchSiteAction('back')}
          onGoForward={() => dispatchSiteAction('forward')}
          onReload={() => dispatchSiteAction('reload')}
          onCloseActiveTab={() => {
            if (activeTab?.id) closeTab(activeTab.id);
          }}
          onReopenClosedTab={() => void reopenClosedTab()}
          onOpenFind={() => dispatchSiteAction('open-find')}
          onOpenArchive={() => setIsArchiveOpen(true)}
        />
      </Suspense>
    </Presence>

    {/* Archived Today tabs of the Active_Profile (R16.7, R16.8); opened from the Command_Bar */}
    <Presence open={isArchiveOpen} exitMs={PANEL_EXIT_MS} coversPage variant="panel">
      <Suspense fallback={null}>
        <ArchiveList isOpen onClose={() => setIsArchiveOpen(false)} />
      </Suspense>
    </Presence>

    {/* Built-in VPN / Privacy Tunnel Modal */}
    <Presence open={isVpnModalOpen} exitMs={PANEL_EXIT_MS} coversPage={!vpnDock || vpnDockOverPage} variant="panel">
      <Suspense fallback={null}>
        <VpnModal
          isOpen
          onClose={() => setIsVpnModalOpen(false)}
          status={vpnStatus}
          onConnect={handleVpnConnect}
          onDisconnect={handleVpnDisconnect}
          onUpdateConfig={handleVpnUpdateConfig}
          onCheckIp={handleVpnCheckIp}
          isCheckingIp={isCheckingVpnIp}
          ipCheckError={vpnIpError}
          dock={vpnDock}
        />
      </Suspense>
    </Presence>

    {/* Browsing History Modal */}
    <Presence open={isHistoryModalOpen} exitMs={PANEL_EXIT_MS} coversPage variant="panel">
      <Suspense fallback={null}>
        <HistoryModal
          isOpen
          onClose={() => setIsHistoryModalOpen(false)}
          entries={historyEntries}
          onOpenUrl={handleOpenHistoryUrl}
          onDeleteEntry={handleDeleteHistoryEntry}
          onClearHistory={handleClearHistory}
        />
      </Suspense>
    </Presence>

    {/* Downloads (top bar / Ctrl+J / neutrino://downloads) */}
    <Presence open={isDownloadsOpen} exitMs={PANEL_EXIT_MS} coversPage variant="panel">
      <Suspense fallback={null}>
        <DownloadsPanel isOpen onClose={() => setIsDownloadsOpen(false)} downloads={downloads} />
      </Suspense>
    </Presence>

    {/* Extensions (neutrino://extensions / Command Bar) */}
    <Presence open={isExtensionsOpen} exitMs={PANEL_EXIT_MS} coversPage variant="panel">
      <Suspense fallback={null}>
        <ExtensionsModal
          isOpen
          onClose={() => setIsExtensionsOpen(false)}
          onOpenUrl={(url) => {
            setIsExtensionsOpen(false);
            void createTab(url, state.activeSpaceId);
          }}
        />
      </Suspense>
    </Presence>

    {/* Shield Modal Flyout */}
    <Presence open={isShieldModalOpen} exitMs={PANEL_EXIT_MS} coversPage variant="sheet">
      <Suspense fallback={null}>
        <ShieldModal
          isOpen
          onClose={() => setIsShieldModalOpen(false)}
          stats={state.shieldStats}
          blockedItems={blockedTrackers}
          onToggleShields={toggleShields}
          enabled={settings.adblockEnabled}
          activeUrl={activeTab?.url}
          whitelist={settings.shieldWhitelist ?? []}
          onToggleSiteWhitelist={(domainOrUrl) => {
            void window.serica?.toggleSiteWhitelist?.(domainOrUrl);
          }}
          onResetStats={resetShieldStats}
        />
      </Suspense>
    </Presence>

    {/* MCP Drawer (Right-Side) */}
    <Presence open={isMcpModalOpen} exitMs={PANEL_EXIT_MS} coversPage variant="drawer">
      <Suspense fallback={null}>
        <McpModal
          isOpen={isMcpModalOpen}
          onClose={() => setIsMcpModalOpen(false)}
          activeTab={activeTab}
          onNavigate={navigate}
          initialTab={mcpInitialTab}
          partition={activeProfilePartition}
          preferredAi={settings.preferredAi}
          preferredAiUrl={settings.preferredAiUrl}
          onPreferredAi={(preferredAi) => updateSettings({ preferredAi })}
          summaryRequest={summaryRequest}
          onSummaryTaken={() => setSummaryRequest(null)}
        />
      </Suspense>
    </Presence>



    {/* The first-run tour (after setup) */}
    <SafeBoundary>
    <ProductTour
      topTabs={topTabs}
      onNewTab={!isWebpage}
      setSidebarOpen={setSidebarExpanded}
      onDone={() => {
        if (!settings.tourDone) void updateSettings({ tourDone: true });
      }}
    />
    </SafeBoundary>
  </div>
);
}

export default App;
