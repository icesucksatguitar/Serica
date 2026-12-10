// The one store for layout state (brief item 8). Components read it with
// useLayout(); nothing else keeps a copy of "is the sidebar open", its width,
// the top bar's mode or the page rectangle.
//
// Restored synchronously from localStorage at import, so the first paint is
// already in the saved layout; settings.json (via the persister App
// registers) is the durable copy and wins when it differs.

import { useSyncExternalStore } from 'react';
import { WATCHDOG_MS, TRANSITIONAL, initialSidebar, sidebarReducer, clampWidth, type SidebarEvent, type SidebarSide, type SidebarStyle } from './machine';
import { checkInvariants, computeLayout, type Layout, type LayoutState, type TopBarMode } from './computeLayout';

const STORAGE_KEY = 'serica_layout_v1';

export const TOPBAR_MODES: readonly TopBarMode[] = ['full', 'slim', 'hidden'];
export const cycleTopBar = (m: TopBarMode): TopBarMode => TOPBAR_MODES[(TOPBAR_MODES.indexOf(m) + 1) % TOPBAR_MODES.length];
/** A saved mode, or the old `topBarAutoHide` flag (0.5.9 and before). */
export const parseTopBarMode = (v: unknown, legacyAutoHide?: boolean): TopBarMode =>
  v === 'full' || v === 'slim' || v === 'hidden' ? v : legacyAutoHide ? 'hidden' : 'full';

export interface Persisted {
  topBar: TopBarMode;
  sidebarOpen: boolean;
  sidebarWidth: number;
  sidebarStyle: SidebarStyle;
  sidebarSide: SidebarSide;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function readSaved(): Partial<Persisted> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Partial<Persisted>;
  } catch {
    return {};
  }
}

function initial(): LayoutState {
  const saved = readSaved();
  return {
    window: { w: typeof window !== 'undefined' ? window.innerWidth : 1280, h: typeof window !== 'undefined' ? window.innerHeight : 800 },
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    tabLayout: 'sidebar',
    fullscreen: false,
    topBar: parseTopBarMode(saved.topBar),
    sidebar: initialSidebar({
      open: saved.sidebarOpen === true,
      style: saved.sidebarStyle === 'rail' ? 'rail' : 'full',
      side: saved.sidebarSide === 'right' ? 'right' : 'left',
      width: saved.sidebarWidth,
      now: now(),
    }),
    findBar: false,
    bottomReserve: 0,
    liveCover: false,
  };
}

let state: LayoutState = initial();
let layout: Layout = computeLayout(state);
const listeners = new Set<() => void>();
let persister: ((p: Persisted) => void) | null = null;
/** What this store saved to settings.json lately. Each save comes back as a
 *  settings change; one that arrives after the user has moved on (the
 *  sidebar opened, then closed before the "open" round trip finished) must
 *  not undo what they did. */
const ECHO_MS = 4000;
let sent: { p: Persisted; at: number }[] = [];
const isEcho = <K extends keyof Persisted>(key: K, value: Persisted[K]): boolean => {
  const t = now();
  sent = sent.filter((x) => t - x.at < ECHO_MS);
  return sent.some((x) => x.p[key] === value);
};
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let watchdog: ReturnType<typeof setTimeout> | null = null;

const isDev = (() => {
  try {
    return Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  } catch {
    return false;
  }
})();

export const persisted = (s: LayoutState = state): Persisted => ({
  topBar: s.topBar,
  // "Open" as the user left it: a closing sidebar was being closed.
  sidebarOpen: s.sidebar.phase === 'open' || s.sidebar.phase === 'opening' || s.sidebar.phase === 'resizing',
  sidebarWidth: s.sidebar.committedWidth,
  sidebarStyle: s.sidebar.style,
  sidebarSide: s.sidebar.side,
});

function schedulePersist(prev: Persisted) {
  const next = persisted();
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(function flush() {
    // Saving re-renders the app: never in the middle of a slide.
    if (TRANSITIONAL.has(state.sidebar.phase)) {
      persistTimer = setTimeout(flush, 150);
      return;
    }
    persistTimer = null;
    const p = persisted();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      // Storage unavailable: settings.json still has it.
    }
    if (persister) {
      sent.push({ p, at: now() });
      persister(p);
    }
  }, 300);
}

function armWatchdog() {
  if (watchdog) clearTimeout(watchdog);
  watchdog = null;
  if (!TRANSITIONAL.has(state.sidebar.phase)) return;
  const left = WATCHDOG_MS + 1 - (now() - state.sidebar.since);
  watchdog = setTimeout(() => {
    const before = state.sidebar.phase;
    commit({ ...state, sidebar: sidebarReducer(state.sidebar, { type: 'TICK', now: now() }) });
    if (state.sidebar.phase !== before) console.warn(`[layout] watchdog settled the sidebar: ${before} -> ${state.sidebar.phase}`);
  }, Math.max(0, left));
}

function commit(next: LayoutState) {
  if (next === state) return;
  const prev = persisted();
  state = next;
  layout = computeLayout(state);
  const bad = checkInvariants(state, layout);
  if (bad.length) {
    const msg = `[layout] invariant broken: ${bad.join('; ')}`;
    if (isDev) throw new Error(msg);
    console.error(msg, state);
  }
  armWatchdog();
  schedulePersist(prev);
  listeners.forEach((l) => l());
}

export const layoutStore = {
  get: () => state,
  layout: () => layout,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** A sidebar event; `now` is filled in. */
  send(e: SidebarEvent['type'], extra: Partial<SidebarEvent> = {}) {
    const ev = { ...extra, type: e, now: now() } as SidebarEvent;
    commit({ ...state, sidebar: sidebarReducer(state.sidebar, ev) });
  },
  setTopBar(mode: TopBarMode) {
    if (mode === state.topBar) return;
    commit({ ...state, topBar: mode, sidebar: sidebarReducer(state.sidebar, { type: 'TOPBAR_CHANGED', now: now() }) });
  },
  cycleTopBar() {
    layoutStore.setTopBar(cycleTopBar(state.topBar));
  },
  setSidebarStyle(style: SidebarStyle) {
    commit({ ...state, sidebar: sidebarReducer(state.sidebar, { type: 'SET_STYLE', style, now: now() }) });
  },
  setSidebarSide(side: SidebarSide) {
    commit({ ...state, sidebar: sidebarReducer(state.sidebar, { type: 'SET_SIDE', side, now: now() }) });
  },
  setFullscreen(on: boolean) {
    if (on === state.fullscreen) return;
    const sidebar = on ? sidebarReducer(state.sidebar, { type: 'FULLSCREEN_ENTER', now: now() }) : state.sidebar;
    commit({ ...state, fullscreen: on, sidebar });
  },
  setWindow(w: number, h: number, dpr: number) {
    if (w === state.window.w && h === state.window.h && dpr === state.dpr) return;
    commit({ ...state, window: { w, h }, dpr, sidebar: sidebarReducer(state.sidebar, { type: 'WINDOW_RESIZE', now: now() }) });
  },
  set(patch: Partial<Pick<LayoutState, 'tabLayout' | 'findBar' | 'bottomReserve' | 'liveCover'>>) {
    const keys = Object.keys(patch) as (keyof typeof patch)[];
    if (keys.every((k) => state[k] === patch[k])) return;
    commit({ ...state, ...patch });
  },
  /** Applies values from settings.json (the durable copy) when they differ. */
  restore(p: Partial<Persisted>) {
    // Our own saves coming back are not changes.
    p = { ...p };
    if (p.sidebarOpen !== undefined && isEcho('sidebarOpen', p.sidebarOpen)) delete p.sidebarOpen;
    if (p.sidebarWidth !== undefined && isEcho('sidebarWidth', clampWidth(p.sidebarWidth))) delete p.sidebarWidth;
    if (p.topBar !== undefined && isEcho('topBar', parseTopBarMode(p.topBar))) delete p.topBar;
    let sidebar = state.sidebar;
    if (p.sidebarSide && p.sidebarSide !== sidebar.side) sidebar = sidebarReducer(sidebar, { type: 'SET_SIDE', side: p.sidebarSide, now: now() });
    if (p.sidebarStyle && p.sidebarStyle !== sidebar.style) sidebar = sidebarReducer(sidebar, { type: 'SET_STYLE', style: p.sidebarStyle, now: now() });
    if (typeof p.sidebarWidth === 'number') {
      const w = clampWidth(p.sidebarWidth);
      if (w !== sidebar.committedWidth) sidebar = { ...sidebar, width: w, committedWidth: w };
    }
    if (typeof p.sidebarOpen === 'boolean' && sidebar.style === 'full') {
      const open = sidebar.phase === 'open';
      if (p.sidebarOpen !== open && (sidebar.phase === 'open' || sidebar.phase === 'closed')) {
        sidebar = { ...sidebar, phase: p.sidebarOpen ? 'open' : 'closed', since: now() };
      }
    }
    commit({ ...state, topBar: p.topBar ? parseTopBarMode(p.topBar) : state.topBar, sidebar });
  },
  setPersister(fn: ((p: Persisted) => void) | null) {
    persister = fn;
  },
};

export function useLayoutState(): LayoutState {
  return useSyncExternalStore(layoutStore.subscribe, layoutStore.get, layoutStore.get);
}

export function useLayout(): Layout {
  return useSyncExternalStore(layoutStore.subscribe, layoutStore.layout, layoutStore.layout);
}

// Probes (tools/perf) read and drive the layout through this.
if (typeof window !== 'undefined') {
  (window as unknown as { __sericaLayout?: typeof layoutStore }).__sericaLayout = layoutStore;
}
