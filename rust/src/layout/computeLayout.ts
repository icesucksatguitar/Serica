// computeLayout: the whole window's geometry from the layout state (brief
// item 8). Pure and synchronous. Every value is snapped to device pixels here
// and only here, so the interface and the native page round the same way.

import { RAIL_WIDTH, isShown, reservesWidth, type SidebarState } from './machine';

export type TopBarMode = 'full' | 'slim' | 'hidden';
export type TabLayout = 'sidebar' | 'top';
export type SiteControlsHost = 'topbar' | 'slim-topbar' | 'sidebar' | 'floating' | 'none';

export const SHELL_PAD = 8;
export const TOPBAR_FULL = 40;
export const TOPBAR_SLIM = 32;
export const TAB_STRIP = 40;
export const FIND_BAR = 62;
/** The least width the page keeps beside the sidebar. */
export const MIN_PAGE = 240;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutState {
  window: { w: number; h: number };
  /** Device pixels per CSS pixel (window.devicePixelRatio, including the UI scale). */
  dpr: number;
  tabLayout: TabLayout;
  /** True (HTML) fullscreen: the page fills the window, no chrome. */
  fullscreen: boolean;
  topBar: TopBarMode;
  sidebar: SidebarState;
  findBar: boolean;
  /** Space below the page: the frame (8px) or a bottom bar's height if larger. */
  bottomReserve: number;
  /** The interface can be drawn over a live page (ui_layer.rs) and a live
   *  page is showing: a closing sidebar then slides out over the page, which
   *  takes its room back at once. */
  liveCover?: boolean;
}

export interface Layout {
  /** Where the native page goes. */
  content: Rect;
  /** Chrome may cover the page: a frozen snapshot (peek, resize) or, with
   *  `slideCover`, the live page under a closing sidebar. */
  contentFrozen: boolean;
  /** The strip a closing sidebar gives back to the page, drawn over the page
   *  while the sidebar slides out of it (see `liveCover`). */
  slideCover: Rect | null;
  /** Visible chrome. Absent: not drawn. */
  topBar: Rect | null;
  sidebar: Rect | null;
  findBar: Rect | null;
  /** The one place back/forward/reload/address live. */
  siteControlsHost: SiteControlsHost;
  /** Where the rail's top sits (below the top bar, or the tab strip). */
  chromeTop: number;
}

/** Snaps a CSS length to the device-pixel grid. */
export const snap = (v: number, dpr: number): number => {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return Math.round(v * d) / d;
};

const sidebarSeen = (s: LayoutState) =>
  !s.fullscreen && s.tabLayout === 'sidebar' && isShown(s.sidebar);

export function topBarHeight(s: LayoutState): number {
  if (s.fullscreen) return 0;
  if (s.tabLayout === 'top') return TAB_STRIP;
  return s.topBar === 'full' ? TOPBAR_FULL : s.topBar === 'slim' ? TOPBAR_SLIM : 0;
}

export function siteControlsHost(s: LayoutState): SiteControlsHost {
  if (s.fullscreen) return 'none';
  if (s.tabLayout === 'top' || s.topBar === 'full') return 'topbar';
  if (s.topBar === 'slim') return 'slim-topbar';
  // Top bar hidden: the full sidebar carries them while it's on screen; the
  // rail is too narrow, so with it (or with the sidebar closed) Ctrl+L brings
  // up the floating address field.
  const sb = s.sidebar;
  if (s.tabLayout === 'sidebar' && sb.style === 'full' && sb.phase !== 'closed' && sb.phase !== 'closing') return 'sidebar';
  return 'floating';
}

/**
 * The strips the new tab keeps its content out of. They depend on the sidebar's
 * side and width, never on its state (pinned, hidden, peeking, rail), so
 * nothing on the new tab moves when the sidebar does.
 */
export function homeInsets(s: LayoutState): { left: number; right: number } {
  const room = Math.max(0, s.window.w - 2 * SHELL_PAD - MIN_PAGE);
  // 240: the default width, so a sidebar narrower than that changes nothing either.
  const w = SHELL_PAD + (s.tabLayout === 'sidebar' ? Math.min(Math.max(240, s.sidebar.committedWidth), room) : 0);
  return s.sidebar.side === 'right' ? { left: SHELL_PAD, right: w } : { left: w, right: SHELL_PAD };
}

export function computeLayout(s: LayoutState): Layout {
  const { dpr } = s;
  const W = Math.max(1, s.window.w);
  const H = Math.max(1, s.window.h);
  const px = (v: number) => snap(v, dpr);

  if (s.fullscreen) {
    return {
      content: { x: 0, y: 0, w: px(W), h: px(H) },
      contentFrozen: false,
      slideCover: null,
      topBar: null,
      sidebar: null,
      findBar: null,
      siteControlsHost: 'none',
      chromeTop: 0,
    };
  }

  const barH = topBarHeight(s);
  const top = barH > 0 ? barH : SHELL_PAD;
  const sb = s.sidebar;
  const sidebarOn = s.tabLayout === 'sidebar';
  // In a window too narrow for it, the sidebar gives way: the page always
  // keeps MIN_PAGE px and the sidebar never covers it.
  const room = Math.max(0, W - 2 * SHELL_PAD - MIN_PAGE);
  const fit = (w: number) => Math.min(w, room);
  // Closing over a live page: the page takes its room back as the slide
  // starts (it needs a moment to draw at the new width, and gets the whole
  // slide for it) and the sidebar slides out on top of it.
  const covering = sidebarOn && Boolean(s.liveCover) && sb.style === 'full' && sb.phase === 'closing';
  const reservedW = sidebarOn && reservesWidth(sb) && !covering ? fit(sb.style === 'rail' ? RAIL_WIDTH : sb.committedWidth) : 0;
  const frozen = sidebarOn && sb.style === 'full' && (sb.phase === 'peeking' || sb.phase === 'resizing' || covering);
  // Over a frozen page the sidebar may be wider than its room (peek, drag).
  const drawnW = sb.style === 'rail' ? fit(RAIL_WIDTH) : frozen ? sb.width : fit(sb.width);

  const onRight = sb.side === 'right';
  const left = !onRight && reservedW > 0 ? reservedW + SHELL_PAD : SHELL_PAD;
  const right = onRight && reservedW > 0 ? reservedW + SHELL_PAD : SHELL_PAD;
  const findH = s.findBar ? FIND_BAR : 0;
  // A bottom bar (the media mini player) takes its height instead of the frame.
  const bottom = Math.max(SHELL_PAD, s.bottomReserve);

  // The page keeps at least 1px each way, however small the window.
  const cx = px(Math.min(left, W - 1));
  const cy = px(Math.min(top + findH, H - 1));
  const content: Rect = {
    x: cx,
    y: cy,
    w: Math.max(1, px(W - right) - cx),
    h: Math.max(1, px(H - bottom) - cy),
  };

  // Flush with its edge of the window: the full sidebar takes the top bar's
  // corner too (its controls sit on it), the rail starts below the bar.
  const sidebarY = sb.style === 'rail' ? px(top) : 0;
  const sidebar: Rect | null = sidebarSeen(s) && drawnW >= 1
    ? { x: onRight ? Math.max(0, px(W - drawnW)) : 0, y: sidebarY, w: px(drawnW), h: Math.max(0, px(H) - sidebarY) }
    : null;

  const giveBack = fit(sb.committedWidth) + SHELL_PAD;
  const slideCover: Rect | null = covering
    ? { x: onRight ? Math.max(0, px(W - giveBack)) : 0, y: 0, w: px(Math.min(W, giveBack)), h: px(H) }
    : null;

  return {
    content,
    contentFrozen: frozen,
    slideCover,
    topBar: barH > 0 ? { x: 0, y: 0, w: px(W), h: px(barH) } : null,
    sidebar,
    findBar: findH > 0 ? { x: content.x, y: px(top), w: content.w, h: px(findH) } : null,
    siteControlsHost: siteControlsHost(s),
    chromeTop: px(top),
  };
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The layout invariants (brief item 8.5). Returns the broken ones; empty when
 * all hold. Checked on every state change (throws in development).
 */
export function checkInvariants(s: LayoutState, l: Layout): string[] {
  const bad: string[] = [];
  const W = Math.max(1, s.window.w);
  const H = Math.max(1, s.window.h);
  const c = l.content;
  if (!(c.w >= 1 && c.h >= 1)) bad.push(`content is ${c.w}x${c.h}`);
  if (c.x < 0 || c.y < 0 || c.x + c.w > W + 0.5 || c.y + c.h > H + 0.5) bad.push('content outside the window');
  if (!l.contentFrozen) {
    for (const [name, r] of [['sidebar', l.sidebar], ['topBar', l.topBar], ['findBar', l.findBar]] as const) {
      // A sidebar sliding out still overlaps nothing: the page keeps its
      // room until the slide ends (reserve-then-reveal).
      if (r && r.w > 0 && r.h > 0 && overlaps(c, r)) bad.push(`content overlaps ${name}`);
    }
  }
  if (s.fullscreen ? l.siteControlsHost !== 'none' : l.siteControlsHost === 'none') bad.push(`site controls host ${l.siteControlsHost}`);
  const sb = s.sidebar;
  if (sb.width < 200 || sb.width > 480 || sb.committedWidth < 200 || sb.committedWidth > 480) bad.push(`sidebar width ${sb.width}/${sb.committedWidth}`);
  return bad;
}
