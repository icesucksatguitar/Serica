import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Space, TabState, ActiveMediaState, SiteAction, type SearchQolSettings, type CustomSearchShortcut, type BrowserSettings, type SplitView } from '../types';
import type { ThemeMode } from '../shared/settings';
import { Homescreen } from './Homescreen';
import { buildSettingsUrl, isSettingsUrl, type SettingsSectionId } from './settings/settingsData';
import { useSplitDropHint } from '../hooks/splitDrop';
import { FindBar } from './FindBar';
import type { PageColorReport } from '../utils/topBarTint';
import type { SericaCommandDef } from '../utils/homeQol';
import type { ToolActions } from '../shared/tools';
import { layoutStore } from '../layout/store';

const SettingsPage = lazy(() =>
  import('./settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

export function prewarmSettingsPage(): void {
  void import('./settings/SettingsPage');
}
import { reassertContentBounds } from '../layout/applyLayout';
import { acquireViewportOverlay, prewarmPageUnderlay, setViewportCovered, setViewportPrewarmHandler, useReservedPageBottom, useViewportOverlayCount } from '../hooks/useViewportOverlay';
import { animate } from '../ui/motion';
import { reduceMotion } from '../ui/tokens';
import type { SidebarItemRef } from '../utils/sidebarModel';

const NO_PINS: readonly SidebarItemRef[] = [];

interface BrowserViewportProps {
  activeTab?: TabState;
  tabs?: TabState[];
  spaces?: Space[];
  activeSpaceId?: string;
  isDarkMode?: boolean;
  isSidebarOpen?: boolean;
  onSelectSpace?: (spaceId: string) => void;
  onUpdateTab: (tabId: string, partial: Partial<TabState>) => void;
  onNavigate: (url: string) => void;
  onOpenCommandBar?: () => void;
  onMediaStateChange?: (state: ActiveMediaState | null) => void;
  mediaCommand?: { action: string; tabId?: string; value?: number; timestamp: number } | null;
  userName?: string;
  searchEngine?: import('../shared/settings').SearchEngineId;
  onTopHover?: (isHovering: boolean) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
  /** Page color of the active tab for the top bar tint (theme-color meta). */
  onPageColor?: (tabId: string, report: PageColorReport) => void;
  /** Zoom of an untouched page (the text size setting); Ctrl+0 returns to it. */
  defaultZoom?: number;
  /** Where web pages start: below the top bar (and the tab strip in top-tabs mode); 0 in HTML fullscreen. */
  contentTop?: number;
  /** Strips at the page edges kept free for hover-reveal zones (auto-hide sidebar, pins dock). */
  insetLeft?: number;
  insetRight?: number;
  /** Padding below the framed webpage canvas (window bottom margin). */
  insetBottom?: number;
  /** The new tab's own side insets (homeInsets): the same whatever the sidebar does. */
  homeLeft?: number;
  homeRight?: number;
  /** Outer corner radius of the framed webpage card (0 in fullscreen). */
  frameRadius?: number;
  /** Favourites and pinned sites of the active space, for the new tab's thread. */
  homePins?: readonly SidebarItemRef[];
  onOpenPin?: (pin: SidebarItemRef) => void;
  onPinSite?: (site: { url: string; title: string }) => void;
  /** Shields' blocks this week, for the new tab (undefined: Shields is off). */
  trackersBlocked?: number;
  searchSuggestions?: boolean;
  searchQol?: SearchQolSettings;
  customShortcuts?: CustomSearchShortcut[];
  closedTabs?: TabState[];
  detachedTabs?: string[];
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  themeMode: ThemeMode;
  onSetThemeMode: (mode: ThemeMode) => void;
  onUserNameChange: (name: string) => void;
  onSleepTab: (tabId: string) => void;
  toolActions?: ToolActions;
  onOpenNewTab?: (url: string) => void;
  onSelectTab?: (tabId: string) => void;
  onRunCommand?: (id: SericaCommandDef['id']) => void;
  onReopenClosedEntry?: (tabId: string) => void;
  onDismissClosedEntry?: (tabId: string) => void;
  onReopenAllClosed?: () => void;
  /** Panels slide over the live page (auto-hide sidebar or top bar): keep a capture of it ready. */
  captureAhead?: boolean;
  /** The active tab's split view (both tabs are web pages), and the other pane's tab. */
  split?: SplitView | null;
  partnerTab?: TabState;
}

/** Split view geometry, as in the backend (tabhost.rs `pane_bounds`), CSS px. */
const SPLIT_GAP = 10;
const SPLIT_TOP = 3;

interface PaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A pane of a split in a page area `w` x `h` (page-area coordinates). */
function paneRect(w: number, h: number, ratio: number, left: boolean): PaneRect {
  const inner = Math.max(0, w - SPLIT_GAP);
  const lw = Math.round(inner * Math.min(0.8, Math.max(0.2, ratio)));
  const top = Math.min(SPLIT_TOP, h);
  return left ? { x: 0, y: top, w: lw, h: h - top } : { x: lw + SPLIT_GAP, y: top, w: inner - lw, h: h - top };
}

/** Height reserved above the page while the find bar is open (bar + margins). */
const FIND_BAR_INSET = 62;

/** Resolves once a data-URL image is decoded, so painting it never shows a blank frame. */
function decodeImage(src: string): Promise<void> {
  const img = new Image();
  img.src = src;
  return img.decode().catch(() => undefined);
}

/** Synchronous in-memory last-frame cache per tab so tab switches paint frame 0 with no white gap. */
const PREVIEW_CACHE_LIMIT = 6;
const previewCache = new Map<string, string>();
function cachePreview(tabId: string | undefined, img: string | null | undefined): void {
  if (!tabId || !img) return;
  previewCache.delete(tabId);
  previewCache.set(tabId, img);
  if (previewCache.size > PREVIEW_CACHE_LIMIT) {
    const oldest = previewCache.keys().next().value;
    if (oldest !== undefined) previewCache.delete(oldest);
  }
}

const SLOW = Symbol('slow');

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves after the browser has painted the current update. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function isWebUrl(url: string | undefined): url is string {
  return !!url && url !== 'about:blank' && !url.startsWith('serica://') && !url.startsWith('neutrino://');
}

const rectStyle = (r: PaneRect): React.CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });

/**
 * Split view chrome, around the two page panes (native views placed in the
 * same rectangles by the backend): a bar above each pane (the focused one is
 * lit), and the divider between them, which resizes the panes when dragged,
 * resets them on double-click, and has a button that ends the split.
 */
const SplitChrome: React.FC<{ split: SplitView; activeId: string; panes: { h: number }; areaWidth: number }> = ({ split, activeId, panes, areaWidth }) => {
  const [live, setLive] = useState<number | null>(null);
  const ratio = live ?? split.ratio;
  const h = panes.h;
  const left = paneRect(areaWidth, h, ratio, true);
  const right = paneRect(areaWidth, h, ratio, false);
  const drag = useRef<{ x0: number; raf: number; next: number | null } | null>(null);
  // The saved ratio arrived: stop showing the local one.
  useEffect(() => {
    if (!drag.current) setLive(null);
  }, [split.ratio]);
  const clampRatio = (r: number) => Math.min(0.8, Math.max(0.2, r));
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const area = e.currentTarget.parentElement?.getBoundingClientRect();
    drag.current = { x0: area?.left ?? 0, raf: 0, next: null };
    document.body.classList.add('split-resizing');
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const r = clampRatio((e.clientX - d.x0 - SPLIT_GAP / 2) / Math.max(1, areaWidth - SPLIT_GAP));
    setLive(r);
    d.next = r;
    // One resize of the pages per frame.
    if (!d.raf) {
      d.raf = requestAnimationFrame(() => {
        d.raf = 0;
        if (d.next !== null) void window.serica?.setSplitRatio?.(activeId, d.next, false);
      });
    }
  };
  const onPointerUp = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    drag.current = null;
    document.body.classList.remove('split-resizing');
    if (d.next !== null) void window.serica?.setSplitRatio?.(activeId, d.next, true);
  }, [activeId]);
  useEffect(() => {
    const onBlur = () => onPointerUp();
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('blur', onBlur);
      if (drag.current?.raf) cancelAnimationFrame(drag.current.raf);
      drag.current = null;
      document.body.classList.remove('split-resizing');
    };
  }, [onPointerUp]);
  return (
    <>
      <div className={`split-focus-bar${split.left === activeId ? ' active' : ''}`} style={{ position: 'absolute', left: left.x, top: 0, width: left.w, height: SPLIT_TOP }} />
      <div className={`split-focus-bar${split.right === activeId ? ' active' : ''}`} style={{ position: 'absolute', left: right.x, top: 0, width: right.w, height: SPLIT_TOP }} />
      <div
        className="split-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize split view"
        aria-valuenow={Math.round(ratio * 100)}
        style={{ position: 'absolute', left: left.w, top: 0, width: SPLIT_GAP, height: h }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        onDoubleClick={() => void window.serica?.setSplitRatio?.(activeId, 0.5, true)}
      >
        <span className="split-divider-grip" aria-hidden="true" />
        <button
          type="button"
          className="split-close"
          title="Close split view"
          aria-label="Close split view"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void window.serica?.unsplitTab?.(activeId)}
        >
          <X size={10} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </>
  );
};

const BrowserViewportImpl: React.FC<BrowserViewportProps> = ({
  activeTab,
  tabs = [],
  spaces = [],
  activeSpaceId,
  isDarkMode = false,
  onNavigate,
  onMediaStateChange,
  mediaCommand,
  userName,
  searchEngine = 'google',
  onFullscreenChange,
  onPageColor,
  insetLeft = 0,
  insetRight = 0,
  insetBottom = 0,
  homeLeft = 0,
  homeRight = 0,
  frameRadius = 0,
  homePins = NO_PINS,
  onOpenPin,
  onPinSite,
  trackersBlocked,
  searchSuggestions = true,
  searchQol,
  customShortcuts,
  closedTabs = [],
  detachedTabs = [],
  settings,
  onUpdateSettings,
  themeMode,
  onSetThemeMode,
  onUserNameChange,
  onSleepTab,
  toolActions,
  onOpenNewTab,
  onSelectTab,
  onRunCommand,
  onReopenClosedEntry,
  onDismissClosedEntry,
  onReopenAllClosed,
  defaultZoom = 1,
  contentTop = 44,
  captureAhead = false,
  split = null,
  partnerTab,
}) => {
  const homeKey = useRef({ id: '', key: 0 });
  const pageAreaRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<TabState | undefined>(activeTab);
  activeTabRef.current = activeTab;
  const defaultZoomRef = useRef(defaultZoom);
  defaultZoomRef.current = defaultZoom;

  const [isFindOpen, setIsFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findState, setFindState] = useState({ activeMatch: 0, totalMatches: 0 });
  const [frozenImage, setFrozenImage] = useState<string | null>(null);
  // In a split view, the other pane's picture while the page is covered.
  const [frozenPartner, setFrozenPartner] = useState<string | null>(null);
  const partnerRef = useRef<string | null>(null);
  partnerRef.current = split && partnerTab ? partnerTab.id : null;
  const frozenImageRef = useRef<string | null>(null);
  frozenImageRef.current = frozenImage;
  // A tab dragged from the sidebar over the page (split view).
  const splitDrop = useSplitDropHint();

  const isWebPage = Boolean(activeTab && isWebUrl(activeTab.url) && !activeTab.isSleeping && !activeTab.unloaded);
  const findVisible = isFindOpen && isWebPage;
  const reservedBottom = useReservedPageBottom();
  const effectiveBottom = Math.max(insetBottom, reservedBottom);

  // ---- Report the page rectangle to the tab host (CSS px; the host applies the text size).
  // Computed from the layout rather than measured, so it is the same on the
  // new-tab page as on a site (a page created from the new-tab page starts in
  // the right place) and space/overlay animations never move the page.
  const pageTop = contentTop + (findVisible ? FIND_BAR_INSET : 0);
  // The find bar and the bottom reserve are layout: the store places the
  // page around them, and applyLayout sends the rect (the only caller).
  useLayoutEffect(() => {
    layoutStore.set({ findBar: findVisible, bottomReserve: effectiveBottom });
  }, [findVisible, effectiveBottom]);

  // Which page is on screen (for capturing it ahead of an overlay).
  const underlayKey = isWebPage && activeTab ? `${activeTab.id}|${activeTab.url}` : '';
  // The page area's size (CSS px), for laying out a split's panes.
  const [areaSize, setAreaSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const update = () => {
      const w = Math.max(0, window.innerWidth - insetLeft - insetRight);
      const h = Math.max(0, window.innerHeight - pageTop - effectiveBottom);
      setAreaSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [insetLeft, insetRight, pageTop, effectiveBottom]);
  const splitPanes =
    isWebPage && split && partnerTab && activeTab
      ? {
          active: paneRect(areaSize.w, areaSize.h, split.ratio, split.left === activeTab.id),
          partner: paneRect(areaSize.w, areaSize.h, split.ratio, split.left === partnerTab.id),
          h: areaSize.h,
        }
      : null;

  // The pointer is heading for an edge over the page: capture it now, so a
  // panel opening there has a capture to slide over without waiting.
  useEffect(() => {
    if (!underlayKey) return;
    return window.serica?.onEdgeApproach?.(() => prewarmPageUnderlay());
  }, [underlayKey]);


  // A freshly created native view can come up at stale bounds (the first
  // WebView2 of a session is created while the layout is still settling), so
  // re-assert the rectangle when the active tab changes or finishes loading.
  useEffect(() => {
    reassertContentBounds();
  }, [activeTab?.id, activeTab?.isLoading, isWebPage]);

  // ---- Freeze the page while UI overlays cover it.
  // Order matters for a flicker-free swap: capture the live page, paint the
  // capture in its place, and only then hide the native view. Thawing shows
  // the native view first and drops the capture a frame later.
  const overlayCount = useViewportOverlayCount();
  const wantFrozen = overlayCount > 0;
  // null = unknown backend state (first mount / UI reload): always sync once.
  const freezeApplied = useRef<boolean | null>(null);
  const freezeBusy = useRef(false);
  const wantFrozenRef = useRef(wantFrozen);
  wantFrozenRef.current = wantFrozen;
  const isWebPageRef = useRef(isWebPage);
  isWebPageRef.current = isWebPage;

  // A capture taken moments ago (pointer reached an overlay's button) is reused.
  const prewarmed = useRef<{ img: string; key: string; at: number } | null>(null);
  // The capture in flight, and the page it is of.
  const prewarmBusy = useRef<{ key: string; done: Promise<boolean> } | null>(null);
  const pageKey = () => `${activeTabRef.current?.id ?? ''}|${activeTabRef.current?.url ?? ''}`;
  useEffect(() => {
    // Resolves true once `prewarmed` holds a capture of the current page.
    const prewarm = (): Promise<boolean> | void => {
      if (freezeApplied.current || !isWebPageRef.current || !window.serica?.captureViewport) return;
      const key = pageKey();
      const busy = prewarmBusy.current;
      if (busy) return busy.key === key ? busy.done : busy.done.then(() => prewarm() ?? true);
      const fresh = prewarmed.current;
      if (fresh && fresh.key === key && performance.now() - fresh.at < 400) return Promise.resolve(true);
      const done = window.serica
        .captureViewport()
        .then(async (img) => {
          if (!img) return false;
          await decodeImage(img);
          prewarmed.current = { img, key, at: performance.now() };
          return true;
        })
        .catch(() => false)
        .finally(() => {
          prewarmBusy.current = null;
        });
      prewarmBusy.current = { key, done };
      return done;
    };
    setViewportPrewarmHandler(prewarm);
    const unsubPreview = window.serica?.onPreviewUpdated?.((p) => {
      if (!p?.tabId || !p?.url) return;
      cachePreview(p.tabId, p.url);
      if (p.tabId === activeTabRef.current?.id) void decodeImage(p.url);
    });
    return () => {
      setViewportPrewarmHandler(null);
      unsubPreview?.();
    };
  }, []);
  const takePrewarmed = (): string | null => {
    const p = prewarmed.current;
    prewarmed.current = null;
    return p && p.key === pageKey() && performance.now() - p.at < 1500 ? p.img : null;
  };

  // Covering a page that has not painted yet: there is nothing to capture.
  const loadCoverRef = useRef<string | null>(null);
  const applyFreeze = useCallback(async () => {
    if (freezeBusy.current) return;
    freezeBusy.current = true;
    try {
      while (freezeApplied.current !== wantFrozenRef.current) {
        if (wantFrozenRef.current) {
          if (loadCoverRef.current && loadCoverRef.current === activeTabRef.current?.id) {
            await window.serica?.freezeViewport?.(false).catch(() => null);
            setFrozenImage(null);
          } else if (isWebPageRef.current && window.serica?.captureViewport) {
            const key = pageKey();
            const tabId = activeTabRef.current?.id;
            let img = takePrewarmed();
            let decoded = !!img;
            const pending = prewarmBusy.current;
            if (!img) {
              // Wait for a fresh capture so the snapshot matches what the user
              // was just looking at; only fall back to the cached preview if
              // capture times out, and avoid swapping mid-entrance.
              // A quick click can arrive before the hover capture has decoded.
              const fresh = pending?.key === key
                ? pending.done.then(() => takePrewarmed())
                : window.serica.captureViewport().catch(() => null);
              const quick = await Promise.race([fresh, sleep(450).then(() => SLOW)]);
              if (quick === SLOW) {
                const cached = tabId ? await window.serica.getTabPreview?.(tabId).catch(() => null) : null;
                // Never wait long: a page that can't be captured (still
                // loading, GPU busy) is covered without a picture rather than
                // leaving the freeze (and every thaw queued behind it) stuck.
                img = cached ?? ((await Promise.race([fresh, sleep(350).then(() => null)])) as string | null);
                decoded = !cached && pending?.key === key;
                if (cached) {
                  void fresh.then((late) => {
                    if (late && pageKey() === key) {
                      cachePreview(tabId, late);
                      void decodeImage(late);
                    }
                  });
                }
              } else {
                img = quick as string | null;
                decoded = pending?.key === key;
              }
            }
            if (!wantFrozenRef.current || pageKey() !== key) continue;
            // The other pane of a split: its last capture, or a fresh one.
            const partner = partnerRef.current;
            const partnerImg = partner
              ? await Promise.race([
                  window.serica.captureViewport(partner).catch(() => null),
                  sleep(160).then(() => window.serica?.getTabPreview?.(partner).catch(() => null) ?? null),
                ])
              : null;
            if (img && wantFrozenRef.current) {
              if (!decoded) await decodeImage(img);
              if (partnerImg) await decodeImage(partnerImg);
              if (!wantFrozenRef.current || pageKey() !== key) continue;
              cachePreview(tabId, img);
              setFrozenImage(img);
              setFrozenPartner(partnerImg ?? null);
              await nextPaint();
            }
            await window.serica.freezeViewport?.(false).catch(() => null);
          } else {
            const img = (await window.serica?.freezeViewport?.().catch(() => null)) ?? null;
            setFrozenImage(img);
          }
          freezeApplied.current = true;
          setViewportCovered(true);
        } else {
          await window.serica?.thawViewport?.().catch(() => undefined);
          freezeApplied.current = false;
          setViewportCovered(!isWebPageRef.current);
          await nextPaint();
          if (!wantFrozenRef.current) {
            setFrozenImage(null);
            setFrozenPartner(null);
          }
        }
      }
    } finally {
      freezeBusy.current = false;
    }
  }, []);

  useEffect(() => {
    void applyFreeze();
  }, [wantFrozen, applyFreeze]);

  // Without a live page there is nothing to cover.
  useEffect(() => {
    if (!freezeApplied.current) setViewportCovered(!isWebPage);
  }, [isWebPage]);

  // A tab being shown (or woken from sleep: its webview takes a moment to
  // build and paint) draws its last capture in its place meanwhile, instead
  // of an empty area. The live page covers it as soon as it is up; it is
  // dropped once the tab has loaded.
  const [wakeImage, setWakeImage] = useState<{ tabId: string; img: string } | null>(null);
  const activeTabLoading = Boolean(activeTab?.isLoading);
  const wakeSawLoad = useRef(false);
  const isWebTab = Boolean(activeTab && isWebUrl(activeTab.url));
  const isAsleep = Boolean(activeTab?.isSleeping || activeTab?.unloaded);
  // Seed cached last frame before first paint so tab switching has zero split-second flash.
  useLayoutEffect(() => {
    const id = activeTab?.id;
    wakeSawLoad.current = false;
    if (!id || !isWebTab) {
      setWakeImage(null);
      return;
    }
    const cached = previewCache.get(id);
    if (cached) setWakeImage({ tabId: id, img: cached });
    let cancelled = false;
    void window.serica?.getTabPreview?.(id).then((img) => {
      if (typeof img === 'string' && img) cachePreview(id, img);
      if (!cancelled && typeof img === 'string' && img) setWakeImage({ tabId: id, img });
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab?.id, isWebTab]);
  // Memory freed in the background is never shown: wake the tab right away.
  useEffect(() => {
    if (activeTab && isWebTab && isAsleep) void window.serica?.selectTab(activeTab.id);
  }, [activeTab?.id, isWebTab, isAsleep]);
  useEffect(() => {
    if (!wakeImage) return;
    if (activeTabLoading) {
      wakeSawLoad.current = true;
      return;
    }
    // A woken tab has loaded: drop the image once its first frame is surely
    // painted. A tab that was awake covers it at once; drop it later anyway.
    const t = window.setTimeout(() => setWakeImage(null), wakeSawLoad.current ? 700 : 1200);
    return () => window.clearTimeout(t);
  }, [wakeImage, activeTabLoading]);
  const placeholder = wakeImage && wakeImage.tabId === activeTab?.id ? wakeImage.img : null;

  // ---- Smooth tab switch crossfade (Item 14) -------------------------------
  // Outgoing tab's cached snapshot fades out over the incoming snapshot (or
  // calm placeholder / Homescreen), then reveals the live webview cleanly.
  const prevSwitchTabRef = useRef<{ id: string; isWeb: boolean } | null>(null);
  const switchSeqRef = useRef(0);
  const [switchOverlay, setSwitchOverlay] = useState<{ seq: number; outImg: string; isNextWeb: boolean } | null>(null);
  const switchOutgoingRef = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const prev = prevSwitchTabRef.current;
    const nextId = activeTab?.id ?? null;
    prevSwitchTabRef.current = nextId ? { id: nextId, isWeb: isWebTab } : null;
    if (!prev || !nextId || prev.id === nextId) return;

    const seq = ++switchSeqRef.current;
    const outImg = prev.isWeb ? previewCache.get(prev.id) ?? null : null;
    if (!outImg || reduceMotion()) {
      setSwitchOverlay(null);
      if (isWebTab) void window.serica?.finishTabSwitch?.();
      return;
    }
    setSwitchOverlay({ seq, outImg, isNextWeb: isWebTab });
  }, [activeTab?.id, isWebTab]);

  useLayoutEffect(() => {
    if (!switchOverlay) return;
    const el = switchOutgoingRef.current;
    if (!el) {
      if (switchOverlay.isNextWeb) void window.serica?.finishTabSwitch?.();
      setSwitchOverlay(null);
      return;
    }
    const seq = switchOverlay.seq;
    const handle = animate(
      el,
      [{ opacity: 1 }, { opacity: 0 }],
      { durationMs: 75, ease: 'out', fill: 'forwards', reduce: 'instant' },
    );
    let alive = true;
    void handle.finished.then(() => {
      if (!alive || switchSeqRef.current !== seq) return;
      if (switchOverlay.isNextWeb) void window.serica?.finishTabSwitch?.();
      setSwitchOverlay((cur) => (cur?.seq === seq ? null : cur));
    });
    return () => {
      alive = false;
      handle.cancel();
    };
  }, [switchOverlay]);

  // ---- Honest 2px load progress line at the top of the page area -----------
  const [loadProgress, setLoadProgress] = useState<{ visible: boolean; pct: number; crawl?: boolean }>({ visible: false, pct: 0 });
  useEffect(() => {
    if (!isWebPage || !activeTab?.isLoading) {
      setLoadProgress((cur) => (cur.visible ? { visible: true, pct: 1 } : cur));
      const hide = window.setTimeout(() => setLoadProgress({ visible: false, pct: 0 }), 180);
      return () => window.clearTimeout(hide);
    }
    setLoadProgress({ visible: true, pct: 0.16 });
    // One long transform transition creeps towards 88% (CSS, [data-crawl]);
    // it starts the frame after the line is drawn at 16%.
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setLoadProgress({ visible: true, pct: 0.88, crawl: true }));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [activeTab?.id, activeTab?.isLoading, isWebPage]);

  // Cover initial page loads AND CommandBar / Google searches until painted so
  // WebView2 never flashes raw white/blank intermediate frames.
  const knownUrls = useRef<Map<string, string> | null>(null);
  if (!knownUrls.current) knownUrls.current = new Map(tabs.map((t) => [t.id, t.url]));
  const [loadCover, setLoadCover] = useState<string | null>(null);
  const coverSawLoad = useRef(false);
  useEffect(() => {
    const id = activeTab?.id;
    if (!id) return;
    const before = knownUrls.current!.get(id);
    knownUrls.current!.set(id, activeTab!.url);
    const fresh = before === undefined || !isWebUrl(before);
    if (fresh && isWebPage && !placeholder) {
      loadCoverRef.current = id;
      coverSawLoad.current = false;
      setLoadCover(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id, activeTab?.url]);
  useEffect(() => {
    const onNavigating = (e: Event) => {
      const id = activeTabRef.current?.id;
      const targetUrl = (e as CustomEvent<{ url?: string }>).detail?.url;
      if (!id || !targetUrl || !isWebUrl(targetUrl)) return;
      const cur = activeTabRef.current?.url ?? '';
      // Ignore pure hash scrolls within the same document.
      if (cur.split('#')[0] === targetUrl.split('#')[0]) return;
      loadCoverRef.current = isWebUrl(cur) ? null : id;
      coverSawLoad.current = false;
      setLoadCover(id);
    };
    window.addEventListener('serica:navigating', onNavigating);
    return () => window.removeEventListener('serica:navigating', onNavigating);
  }, []);
  useEffect(() => {
    if (!loadCover) return;
    if (loadCover !== activeTab?.id || !isWebPage) {
      setLoadCover(null);
      return;
    }
    if (activeTabLoading) coverSawLoad.current = true;
    const ms = activeTabLoading ? 1800 : coverSawLoad.current ? 260 : 900;
    const t = window.setTimeout(() => setLoadCover(null), ms);
    return () => window.clearTimeout(t);
  }, [loadCover, activeTab?.id, isWebPage, activeTabLoading]);
  // The cover no longer hides the live page while it loads: like any other
  // browser, the old page stays until the new one paints (pages are created
  // with the theme's background, so there is no white flash). Hiding it made
  // every navigation look stuck on a placeholder.
  useEffect(() => {
    if (!loadCover) loadCoverRef.current = null;
  }, [loadCover]);

  // A different tab or page makes the snapshot stale. Switching tabs while the
  // page is covered (from the sidebar, for example) shows the new tab's last
  // capture instead of an empty area until the page comes back.
  useEffect(() => {
    if (!freezeApplied.current) return;
    setFrozenImage(null);
    const id = activeTab?.id;
    if (!id || !isWebPageRef.current) return;
    let cancelled = false;
    void window.serica?.getTabPreview?.(id).then((img) => {
      if (!cancelled && freezeApplied.current && typeof img === 'string' && img) setFrozenImage(img);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab?.id, activeTab?.url]);

  // ---- Find in page (native WebView2 find)
  const closeFindBar = useCallback(() => {
    setIsFindOpen(false);
    setFindQuery('');
    setFindState({ activeMatch: 0, totalMatches: 0 });
    void window.serica?.findInPage?.(null);
  }, []);

  useEffect(() => {
    closeFindBar();
  }, [activeTab?.id, closeFindBar]);

  useEffect(() => {
    return window.serica?.onFindResult?.((r) => {
      if (r.tabId === activeTabRef.current?.id) setFindState({ activeMatch: r.activeMatch, totalMatches: r.totalMatches });
    });
  }, []);

  const handleFindQueryChange = useCallback((q: string) => {
    setFindQuery(q);
    if (!q) setFindState({ activeMatch: 0, totalMatches: 0 });
    void window.serica?.findInPage?.(q || null);
  }, []);

  const handleFindNext = useCallback(() => {
    if (findQuery) void window.serica?.findInPage?.(findQuery, { forward: true, findNext: true });
  }, [findQuery]);

  const handleFindPrev = useCallback(() => {
    if (findQuery) void window.serica?.findInPage?.(findQuery, { forward: false, findNext: true });
  }, [findQuery]);

  // ---- Site actions (toolbar, command bar, shortcuts pressed inside pages)
  const executeSiteAction = useCallback(
    (action: SiteAction) => {
      if (action === 'open-find') {
        const tab = activeTabRef.current;
        if (tab && isWebUrl(tab.url) && !tab.isSleeping) setIsFindOpen(true);
        return;
      }
      if (action === 'home') closeFindBar();
      void window.serica?.siteAction?.(action);
    },
    [closeFindBar],
  );

  useEffect(() => {
    const unsubIpc = window.serica?.onSiteAction?.((p) => {
      if (p?.action) executeSiteAction(p.action as SiteAction);
    });
    const onCustom = (e: Event) => {
      const action = (e as CustomEvent<{ action?: SiteAction }>).detail?.action;
      if (action) executeSiteAction(action);
    };
    const onZoom = (e: Event) => {
      const dir = (e as CustomEvent<'in' | 'out' | 'reset'>).detail;
      const current = activeTabRef.current?.zoomFactor ?? defaultZoomRef.current;
      const next = dir === 'reset' ? defaultZoomRef.current : dir === 'in' ? Math.min(3, current + 0.1) : dir === 'out' ? Math.max(0.3, current - 0.1) : current;
      void window.serica?.setZoomFactor?.(Math.round(next * 10) / 10);
    };
    const unsubEsc = window.serica?.onEscapePressed?.(() => closeFindBar());
    window.addEventListener('neutrino:site-action', onCustom);
    window.addEventListener('neutrino:zoom-action', onZoom);
    return () => {
      unsubIpc?.();
      unsubEsc?.();
      window.removeEventListener('neutrino:site-action', onCustom);
      window.removeEventListener('neutrino:zoom-action', onZoom);
    };
  }, [executeSiteAction, closeFindBar]);

  // ---- Page color and HTML fullscreen from the backend
  const onPageColorRef = useRef(onPageColor);
  onPageColorRef.current = onPageColor;
  const onFullscreenRef = useRef(onFullscreenChange);
  onFullscreenRef.current = onFullscreenChange;
  // Colors arrive once per page load; remember them so switching tabs re-tints.
  const pageColors = useRef(new Map<string, string | null>());
  useEffect(() => {
    const id = activeTab?.id;
    if (id && pageColors.current.has(id)) {
      onPageColorRef.current?.(id, { themeColor: pageColors.current.get(id) ?? null, sampled: null });
    }
  }, [activeTab?.id]);
  useEffect(() => {
    const unsubColor = window.serica?.onPageColor?.((r) => {
      pageColors.current.set(r.tabId, r.themeColor);
      onPageColorRef.current?.(r.tabId, { themeColor: r.themeColor, sampled: null });
    });
    const unsubFs = window.serica?.onHtmlFullscreen?.((fs) => onFullscreenRef.current?.(fs));
    return () => {
      unsubColor?.();
      unsubFs?.();
    };
  }, []);

  // ---- Media: poll the tab WebView2 reports as playing audio
  // The tab that started playing last, not the first one in the list (a
  // YouTube home page with a sounding preview sits above the video's tab).
  const audioSince = useRef(new Map<string, number>());
  const playingNow = tabs.filter((t) => t.hasActiveMedia && !t.isSleeping);
  for (const id of [...audioSince.current.keys()]) if (!playingNow.some((t) => t.id === id)) audioSince.current.delete(id);
  for (const t of playingNow) if (!audioSince.current.has(t.id)) audioSince.current.set(t.id, performance.now());
  const mediaTab = playingNow.reduce<(typeof tabs)[number] | undefined>(
    (best, t) => (!best || audioSince.current.get(t.id)! > audioSince.current.get(best.id)! ? t : best),
    undefined,
  );
  const mediaTabId = mediaTab?.id;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const onMediaRef = useRef(onMediaStateChange);
  onMediaRef.current = onMediaStateChange;
  useEffect(() => {
    if (!mediaTabId) {
      onMediaRef.current?.(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      const res = await window.serica?.getMediaState?.(mediaTabId).catch(() => null);
      if (cancelled) return;
      const tab = tabsRef.current.find((t) => t.id === mediaTabId);
      onMediaRef.current?.(
        res
          ? {
              tabId: mediaTabId,
              url: tab?.url ?? '',
              tabTitle: tab?.title || res.tabTitle,
              isPlaying: res.isPlaying,
              currentTime: res.currentTime,
              duration: res.duration,
              volume: res.volume,
              hasVideo: res.hasVideo,
              inPip: Boolean((res as { inPip?: boolean }).inPip),
            }
          : null,
      );
    };
    void poll();
    const id = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [mediaTabId]);

  // Send each command once. The effect also re-runs when the playing tab
  // changes (it does each time playback starts or stops), and re-sending the
  // last command then paused music the user had just started again.
  const sentMediaCommandRef = useRef<number | null>(null);
  useEffect(() => {
    if (!mediaCommand || sentMediaCommandRef.current === mediaCommand.timestamp) return;
    sentMediaCommandRef.current = mediaCommand.timestamp;
    const target = mediaCommand.tabId || mediaTabId || activeTabRef.current?.id;
    if (!target) return;
    void window.serica?.mediaControl?.(mediaCommand.action, { tabId: target, value: mediaCommand.value });
  }, [mediaCommand, mediaTabId]);

  if (!activeTab) {
    return (
      <div className="webview-host empty-state">
        <p className="empty-message">No active tab</p>
      </div>
    );
  }

  const isSettings = isSettingsUrl(activeTab.url);
  const isNewTab = !isWebUrl(activeTab.url) && !isSettings;
  // Each new tab is its own page (entrance, empty search). A new tab's placeholder
  // id turning into its real one is still the same page.
  if (isNewTab && homeKey.current.id !== activeTab.id) {
    const settled = homeKey.current.id.startsWith('__pending_') && !activeTab.id.startsWith('__pending_');
    homeKey.current = { id: activeTab.id, key: homeKey.current.key + (settled ? 0 : 1) };
  }

  return (
    <div className="webview-host">
      <FindBar
        isOpen={findVisible}
        query={findQuery}
        activeMatch={findState.activeMatch}
        totalMatches={findState.totalMatches}
        onQueryChange={handleFindQueryChange}
        onNext={handleFindNext}
        onPrev={handleFindPrev}
        onClose={closeFindBar}
      />

      {/* The native page is placed exactly over this element. */}
      <div
        ref={pageAreaRef}
        className={`native-page-area${isWebPage && frameRadius > 0 ? ' framed' : ''}`}
        style={{
          position: 'absolute',
          left: insetLeft,
          right: insetRight,
          bottom: effectiveBottom,
          top: findVisible ? FIND_BAR_INSET : 0,
          borderRadius: frameRadius > 0 ? `${frameRadius}px` : undefined,
          pointerEvents: isWebPage ? 'auto' : 'none',
          // Seen before a page paints: the app background, never white or black.
          backgroundColor: isWebPage ? 'var(--bg-app)' : 'transparent',
        }}
      >
        {/* Until the page paints: the page's background colour alone (no
            loading screen), so there is no white flash and nothing in the
            middle; the 2px progress line below shows the load. */}
        {loadCover && loadCover === activeTab?.id && (
          <div className={placeholder ? 'page-load-cover' : 'page-load-placeholder'} aria-hidden="true" />
        )}
        {loadProgress.visible && isWebPage && (
          <div
            className="page-load-progress"
            data-crawl={loadProgress.crawl ? '' : undefined}
            aria-hidden="true"
            style={{
              transform: `scaleX(${loadProgress.pct})`,
              opacity: loadProgress.pct >= 0.99 ? 0 : 1,
            }}
          />
        )}
        {(isWebPage || (isAsleep && !isNewTab)) && (frozenImage || placeholder) && (
          <img
            className="native-page-snapshot"
            src={(frozenImage || placeholder)!}
            alt=""
            draggable={false}
            style={{
              position: 'absolute',
              ...(splitPanes ? rectStyle(splitPanes.active) : { inset: 0, width: '100%', height: '100%' }),
              borderRadius: frameRadius > 0 ? `${frameRadius}px` : undefined,
              objectFit: 'fill',
              pointerEvents: 'none',
            }}
          />
        )}
        {splitPanes && frozenImage && frozenPartner && (
          <img
            className="native-page-snapshot"
            src={frozenPartner}
            alt=""
            draggable={false}
            style={{ position: 'absolute', ...rectStyle(splitPanes.partner), objectFit: 'fill', pointerEvents: 'none' }}
          />
        )}
        {splitPanes && split && activeTab && (
          <SplitChrome split={split} activeId={activeTab.id} panes={splitPanes} areaWidth={areaSize.w} />
        )}
        {isWebPage && splitDrop && (
          <div className="split-drop" aria-hidden="true">
            <div className={`split-drop-target ${splitDrop.left ? 'left' : 'right'}`}>
              <div className="split-drop-card">
                {splitDrop.favicon ? <img src={splitDrop.favicon} alt="" width={16} height={16} draggable={false} /> : <span className="split-drop-dot" />}
                <span className="split-drop-title">{splitDrop.title}</span>
                <span className="split-drop-side">Opens on the {splitDrop.left ? 'left' : 'right'}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {isNewTab && (
        <Homescreen
          key={homeKey.current.key}
          covered={wantFrozen}
          tabId={activeTab.id}
          spaces={spaces}
          activeSpaceId={activeSpaceId}
          insetLeft={homeLeft}
          insetRight={homeRight}
          insetTop={contentTop}
          insetBottom={effectiveBottom}
          userName={userName}
          pins={homePins}
          tabs={tabs}
          searchEngine={searchEngine}
          searchSuggestions={searchSuggestions}
          onNavigate={onNavigate}
          onSelectTab={onSelectTab}
          onOpenPin={onOpenPin}
          onPinSite={onPinSite}
          blockedThisWeek={settings.homeShieldsLine ? trackersBlocked : undefined}
          clock={settings.homeClock}
          solar={settings.homeSolar}
        />
      )}

      {isSettings && (
        <Suspense fallback={<div className="settings-page-root" style={{ top: contentTop, right: insetRight, bottom: effectiveBottom, left: insetLeft }} />}>
          <SettingsPage
            tabUrl={activeTab.url}
            activeSpaceId={activeTab.spaceId}
            onNavigateSection={(sec: SettingsSectionId) => onNavigate(buildSettingsUrl(sec))}
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            mode={themeMode}
            onSetMode={onSetThemeMode}
            userName={userName}
            onUserNameChange={onUserNameChange}
            onSleepTab={onSleepTab}
            toolActions={toolActions}
            insetLeft={insetLeft}
            insetRight={insetRight}
            insetTop={contentTop}
            insetBottom={effectiveBottom}
          />
        </Suspense>
      )}

      {switchOverlay && (
        <img
          ref={switchOutgoingRef}
          key={switchOverlay.seq}
          className="page-switch-outgoing"
          src={switchOverlay.outImg}
          alt=""
          draggable={false}
          style={{
            left: insetLeft,
            right: insetRight,
            top: findVisible ? FIND_BAR_INSET : 0,
            bottom: effectiveBottom,
            width: 'auto',
            height: 'auto',
            borderRadius: frameRadius > 0 ? `${frameRadius}px` : undefined,
          }}
        />
      )}
    </div>
  );
};

/** Memoized: App re-renders often (layout phases, panels) without changing what the page view shows. */
export const BrowserViewport = React.memo(BrowserViewportImpl);
