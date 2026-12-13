// The sidebar's behaviour as an explicit state machine (brief item 8).
// Pure: no timers, no DOM. Time comes in on events, so the watchdog and the
// fuzz test can drive it.
//
//   closed --TOGGLE/OPEN--> opening --ANIMATION_END--> open
//   open --TOGGLE/CLOSE--> closing --ANIMATION_END--> closed
//   closed --HOVER_EDGE--> peeking --LEAVE--> closed
//   peeking --TOGGLE/OPEN--> opening (pins the peek open)
//   peeking --DRAG_START--> resizingPeek --DRAG_END--> peeking
//   open --DRAG_START--> resizing --DRAG_END--> open
//
// Mid-transition events retarget (opening <-> closing): the chrome animates
// from wherever it is now; nothing queues and nothing snaps back.

import { duration } from '../ui/tokens';

export type SidebarPhase = 'closed' | 'opening' | 'open' | 'closing' | 'peeking' | 'resizing' | 'resizingPeek';
export type SidebarStyle = 'full' | 'rail';
export type SidebarSide = 'left' | 'right';

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 480;
export const SIDEBAR_DEFAULT = 260;
export const RAIL_WIDTH = 56;

export interface SidebarState {
  phase: SidebarPhase;
  /** full: a panel that opens and closes; rail: a docked 56px strip, always shown. */
  style: SidebarStyle;
  /** Which window edge the sidebar docks to. */
  side: SidebarSide;
  /** Width of the full sidebar as drawn (CSS px), within [SIDEBAR_MIN, SIDEBAR_MAX].
   *  Follows the pointer while resizing. */
  width: number;
  /** The width the page makes room for. Changes only when a resize ends, so
   *  the page's bounds never change per frame (brief item 1). */
  committedWidth: number;
  /** When the current phase began (ms, the caller's clock). */
  since: number;
}

export type SidebarEvent =
  | { type: 'TOGGLE'; now: number }
  | { type: 'OPEN'; now: number }
  | { type: 'CLOSE'; now: number }
  | { type: 'HOVER_EDGE'; now: number }
  | { type: 'LEAVE'; now: number }
  | { type: 'DRAG_START'; now: number }
  | { type: 'DRAG_MOVE'; now: number; width: number }
  | { type: 'DRAG_END'; now: number }
  | { type: 'SET_STYLE'; now: number; style: SidebarStyle }
  | { type: 'SET_SIDE'; now: number; side: SidebarSide }
  | { type: 'TOPBAR_CHANGED'; now: number }
  | { type: 'FULLSCREEN_ENTER'; now: number }
  | { type: 'WINDOW_RESIZE'; now: number }
  | { type: 'ANIMATION_END'; now: number }
  | { type: 'TICK'; now: number };

export type SidebarEventType = SidebarEvent['type'];

export const clampWidth = (w: unknown): number => {
  const n = typeof w === 'number' && Number.isFinite(w) ? w : SIDEBAR_DEFAULT;
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, n)));
};

export const initialSidebar = (opts: { open?: boolean; style?: SidebarStyle; side?: SidebarSide; width?: unknown; now?: number } = {}): SidebarState => ({
  phase: opts.open ? 'open' : 'closed',
  style: opts.style ?? 'full',
  side: opts.side === 'right' ? 'right' : 'left',
  width: clampWidth(opts.width),
  committedWidth: clampWidth(opts.width),
  since: opts.now ?? 0,
});

/** Phases that last only as long as an animation. */
export const TRANSITIONAL: ReadonlySet<SidebarPhase> = new Set(['opening', 'closing']);
/** How long a transitional phase may last before the watchdog settles it. */
export const WATCHDOG_MS = duration.slow + 100;

/** Where a transitional phase is heading. */
export const settledPhase = (p: SidebarPhase): SidebarPhase => (p === 'opening' ? 'open' : p === 'closing' ? 'closed' : p);

type Next = SidebarPhase | null; // null: ignored

/**
 * The transition table: every event from every phase. `null` = ignored.
 * DRAG_MOVE, SET_STYLE and TICK are handled outside the table (they change
 * data, or settle on time) and are listed for completeness.
 */
export const TABLE: Record<SidebarPhase, Record<SidebarEventType, Next>> = {
  closed: {
    TOGGLE: 'opening', OPEN: 'opening', CLOSE: null, HOVER_EDGE: 'peeking', LEAVE: null,
    DRAG_START: null, DRAG_MOVE: null, DRAG_END: null, SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: null, WINDOW_RESIZE: null, ANIMATION_END: null, TICK: null,
  },
  opening: {
    TOGGLE: 'closing', OPEN: null, CLOSE: 'closing', HOVER_EDGE: null, LEAVE: null,
    DRAG_START: null, DRAG_MOVE: null, DRAG_END: null, SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: 'open', WINDOW_RESIZE: null, ANIMATION_END: 'open', TICK: null,
  },
  open: {
    TOGGLE: 'closing', OPEN: null, CLOSE: 'closing', HOVER_EDGE: null, LEAVE: null,
    DRAG_START: 'resizing', DRAG_MOVE: null, DRAG_END: null, SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: null, WINDOW_RESIZE: null, ANIMATION_END: null, TICK: null,
  },
  closing: {
    TOGGLE: 'opening', OPEN: 'opening', CLOSE: null, HOVER_EDGE: null, LEAVE: null,
    DRAG_START: null, DRAG_MOVE: null, DRAG_END: null, SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: 'closed', WINDOW_RESIZE: null, ANIMATION_END: 'closed', TICK: null,
  },
  peeking: {
    TOGGLE: 'opening', OPEN: 'opening', CLOSE: 'closed', HOVER_EDGE: null, LEAVE: 'closed',
    DRAG_START: 'resizingPeek', DRAG_MOVE: null, DRAG_END: null, SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: 'closed', WINDOW_RESIZE: null, ANIMATION_END: null, TICK: null,
  },
  resizingPeek: {
    TOGGLE: null, OPEN: null, CLOSE: 'closed', HOVER_EDGE: null, LEAVE: null,
    DRAG_START: null, DRAG_MOVE: null, DRAG_END: 'peeking', SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: 'closed', WINDOW_RESIZE: null, ANIMATION_END: null, TICK: null,
  },
  resizing: {
    TOGGLE: null, OPEN: null, CLOSE: 'closing', HOVER_EDGE: null, LEAVE: null,
    DRAG_START: null, DRAG_MOVE: null, DRAG_END: 'open', SET_STYLE: null, SET_SIDE: null, TOPBAR_CHANGED: null,
    FULLSCREEN_ENTER: 'open', WINDOW_RESIZE: null, ANIMATION_END: null, TICK: null,
  },
};

export function sidebarReducer(s: SidebarState, e: SidebarEvent): SidebarState {
  if (e.type === 'SET_SIDE') {
    if (e.side === s.side) return s;
    const settled = s.phase === 'resizingPeek' ? 'closed' : settledPhase(s.phase);
    return { ...s, side: e.side, phase: settled === 'resizing' ? 'open' : settled, committedWidth: s.width, since: e.now };
  }
  if (e.type === 'SET_STYLE') {
    if (e.style === s.style) return s;
    // Switching style settles any motion: the rail is always shown, and a
    // full sidebar entered from the rail starts open.
    return { ...s, style: e.style, phase: 'open', width: s.committedWidth, since: e.now };
  }
  if (s.style === 'rail') {
    // The rail doesn't open, close, peek or resize: it is docked.
    return s.phase === 'open' ? s : { ...s, phase: 'open', since: e.now };
  }
  if (e.type === 'TICK') {
    if (TRANSITIONAL.has(s.phase) && e.now - s.since > WATCHDOG_MS) {
      return { ...s, phase: settledPhase(s.phase), since: e.now };
    }
    return s;
  }
  const resizing = s.phase === 'resizing' || s.phase === 'resizingPeek';
  if (e.type === 'DRAG_MOVE') {
    if (!resizing) return s;
    const width = clampWidth(e.width);
    return width === s.width ? s : { ...s, width };
  }
  const next = TABLE[s.phase][e.type];
  if (next === null || next === s.phase) return s;
  // Leaving a resize commits the width (DRAG_END) or, if it was cut short,
  // keeps it too: the page then makes room for what the user dragged to.
  const committedWidth = resizing ? s.width : s.committedWidth;
  return { ...s, phase: next, committedWidth, since: e.now };
}

/** The sidebar takes width from the page in these phases. */
export const reservesWidth = (s: SidebarState): boolean =>
  s.style === 'rail' || s.phase === 'opening' || s.phase === 'open' || s.phase === 'closing' || s.phase === 'resizing';

/** The sidebar is drawn (fully or partly) in these phases. */
export const isShown = (s: SidebarState): boolean => s.style === 'rail' || s.phase !== 'closed';

/** Whether a user would call the sidebar "open" (for buttons and settings). */
export const isOpenish = (s: SidebarState): boolean =>
  s.style === 'rail' || s.phase === 'open' || s.phase === 'opening' || s.phase === 'resizing';
