// Registry of UI layers that cover the web page area.
//
// Tab pages are native WebView2 views that always paint above the HTML UI.
// While any overlay (modal, popover, context menu, hover card) is registered,
// BrowserViewport replaces the live page with a snapshot and hides the native
// view so the overlay is visible and clickable.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { layoutStore } from '../layout/store';

let count = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Registers an overlay; returns its release function (idempotent). */
export function acquireViewportOverlay(): () => void {
  count += 1;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    emit();
  };
}

/** Covers the page while `active` is true. */
export function useViewportOverlay(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    return acquireViewportOverlay();
  }, [active]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Number of overlays currently covering the page. */
export function useViewportOverlayCount(): number {
  return useSyncExternalStore(subscribe, () => count);
}

// Whether the page is currently covered: its snapshot is painted and the
// native view hidden (always true when no web page is showing). Overlays wait
// for this before animating in, so they never slide in under the live page.
let covered = true;
const coveredListeners = new Set<() => void>();

export function setViewportCovered(next: boolean): void {
  if (covered === next) return;
  covered = next;
  for (const l of coveredListeners) l();
}

export function useViewportCovered(): boolean {
  return useSyncExternalStore(
    (l) => {
      coveredListeners.add(l);
      return () => {
        coveredListeners.delete(l);
      };
    },
    () => covered,
  );
}

// Pre-capture: the page snapshot takes ~100 ms, so controls that open an
// overlay start one when the pointer reaches them; the freeze then reuses it.
// The handler resolves true once a capture of the current page is ready for
// the freeze (or returns nothing when no capture is needed).
let prewarmHandler: (() => Promise<boolean> | void) | null = null;

export function setViewportPrewarmHandler(fn: (() => Promise<boolean> | void) | null): void {
  prewarmHandler = fn;
}

/** Captures the page ahead of an overlay that is about to open. */
export function prewarmViewport(): void {
  void prewarmHandler?.();
}

/** True while `flag` is true and for `ms` after it turns false (lets exit animations finish over the snapshot). */
export function useLingering(flag: boolean, ms: number): boolean {
  const [lingering, setLingering] = useState(flag);
  useEffect(() => {
    if (flag) {
      setLingering(true);
      return;
    }
    const t = window.setTimeout(() => setLingering(false), ms);
    return () => window.clearTimeout(t);
  }, [flag, ms]);
  return flag || lingering;
}

// Space reserved at the bottom of the page area for UI that must stay
// visible next to a live page (the media mini player).
let reservedBottom = 0;
const reserveListeners = new Set<() => void>();

export function useReservePageBottom(px: number): void {
  useEffect(() => {
    if (px <= 0) return;
    reservedBottom = px;
    for (const l of reserveListeners) l();
    return () => {
      reservedBottom = 0;
      for (const l of reserveListeners) l();
    };
  }, [px]);
}

export function useReservedPageBottom(): number {
  return useSyncExternalStore(
    (l) => {
      reserveListeners.add(l);
      return () => {
        reserveListeners.delete(l);
      };
    },
    () => reservedBottom,
  );
}

// ---------------------------------------------------------------------------
// Chrome over the page (DECISIONS D3, D11).
//
// Nothing is drawn over a live page. Until 0.5.9 a menu or panel over the
// page cut a hole in the page's window (a GDI region) and drew a capture
// beneath it; the region, the page and the interface are composited
// separately, and their disagreement was the sidebar's artifacts
// (SIDEBAR_ARTIFACTS.md). Now anything that overlaps the page rectangle
// freezes the page instead: BrowserViewport shows a snapshot in its place
// and hides the native view, exactly as for panels. Chrome that doesn't
// overlap the page (a menu inside the sidebar) freezes nothing.


export type HoleRect = [number, number, number, number];

export interface HoleOptions {
  /** Kept for callers written for holes; ignored. */
  from?: HoleRect;
  ms?: number;
  ease?: [number, number, number, number];
  lead?: number;
  radius?: number;
  /** Stop covering the page. */
  remove?: boolean;
}

const held = new Map<string, () => void>();

/** Whether a window-CSS-px rectangle overlaps the page. */
export function overlapsPage(rect: HoleRect): boolean {
  const [x, y, w, h] = rect;
  if (!(w > 0 && h > 0)) return false;
  const c = layoutStore.layout().content;
  return x < c.x + c.w && c.x < x + w && y < c.y + c.h && c.y < y + h;
}

function waitCovered(): Promise<void> {
  if (covered) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (!covered) return;
      coveredListeners.delete(done);
      resolve();
    };
    coveredListeners.add(done);
    // Never hang a caller on a freeze that can't happen (no page, no backend).
    setTimeout(() => {
      coveredListeners.delete(done);
      resolve();
    }, 600);
  });
}

/**
 * Covers the page while `id`'s rectangle overlaps it; resolves once the page
 * is frozen (so the caller can show its element). `remove` releases it.
 */
export function setViewportHole(id: string, rect: HoleRect, opts?: HoleOptions): Promise<void> {
  const want = !opts?.remove && overlapsPage(rect);
  const has = held.get(id);
  if (want && !has) held.set(id, acquireViewportOverlay());
  if (!want && has) {
    held.delete(id);
    has();
  }
  return want ? waitCovered() : Promise.resolve();
}

export function removeViewportHole(id: string): Promise<void> {
  return setViewportHole(id, [0, 0, 0, 0], { remove: true });
}

/** Kept for main.tsx's start-up call; there are no native holes left to clear. */
export function clearStaleViewportHoles(): Promise<unknown> {
  return Promise.resolve();
}

/**
 * Covers the page while `el` is mounted and overlaps it. Returns whether the
 * element may show (the page is frozen, or it doesn't overlap the page).
 */
export function useElementHole(id: string, el: HTMLElement | null, pad = 0, position?: string): boolean {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    setReady(false);
    if (!el) return;
    let alive = true;
    const push = () =>
      setViewportHole(id, [el.offsetLeft - pad, el.offsetTop - pad, el.offsetWidth + pad * 2, el.offsetHeight + pad * 2]).then(() => {
        if (alive) setReady(true);
      });
    void push();
    const ro = new ResizeObserver(() => void push());
    ro.observe(el);
    return () => {
      alive = false;
      ro.disconnect();
      void removeViewportHole(id);
    };
    // `position` re-measures an element moved after it mounted.
  }, [id, el, pad, position]);
  return ready;
}

/** Starts a page capture ahead of chrome that is about to cover the page. */
export const prewarmPageUnderlay = prewarmViewport;
