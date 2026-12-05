// Registry of UI layers that cover the web page area.
//
// Tab pages are native WebView2 views that always paint above the HTML UI.
// While any overlay (modal, popover, context menu, hover card) is registered,
// BrowserViewport replaces the live page with a snapshot and hides the native
// view so the overlay is visible and clickable.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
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
// Chrome over the page.
//
// Chrome that has to sit over a live page (the peeking sidebar, a menu running
// past the sidebar, a hover card) is drawn by the interface as usual; the
// backend then raises the interface above the pages and clips it to the
// chrome's rectangles (src-tauri/src/ui_layer.rs). The page stays live and
// clickable around it: nothing is captured or frozen. An element is painted
// first (under the page, invisible) and only then uncovered, and on the way
// out a copy of it stays in place until the page covers it again, so a hole
// never shows an empty area. Without that backend (other platforms) the page
// is frozen under the chrome instead, as before.

export type HoleRect = [number, number, number, number];

export interface HoleOptions {
  /** Animate from this rectangle (with `ms`). */
  from?: HoleRect;
  ms?: number;
  /** CSS cubic-bezier control points of the animation. */
  ease?: [number, number, number, number];
  /** Kept for older callers; ignored. */
  lead?: number;
  radius?: number;
  /** Take the chrome away (animated with `ms` from where it is). */
  remove?: boolean;
}

const held = new Map<string, () => void>();
const liveHoles = new Set<string>();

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

/** Whether chrome over a page is drawn live (true) or over a frozen page. */
export const liveChrome = (): boolean => typeof window !== 'undefined' && typeof window.serica?.uiHole === 'function';

/**
 * Shows the interface over the page in `id`'s rectangle (window CSS px), or
 * takes it away (`remove`). Resolves once the change is on screen (for an
 * animated removal: once it has finished).
 */
export function setViewportHole(id: string, rect: HoleRect, opts?: HoleOptions): Promise<void> {
  const api = window.serica?.uiHole;
  if (!api) {
    const want = !opts?.remove && overlapsPage(rect);
    const has = held.get(id);
    if (want && !has) held.set(id, acquireViewportOverlay());
    if (!want && has) {
      held.delete(id);
      has();
    }
    return want ? waitCovered() : Promise.resolve();
  }
  const remove = Boolean(opts?.remove) || !overlapsPage(opts?.from && !opts.remove ? unionRect(rect, opts.from) : rect);
  if (remove) {
    if (!liveHoles.has(id)) return Promise.resolve();
    liveHoles.delete(id);
    return api(id, rect, { remove: true, ms: opts?.ms, ease: opts?.ease }).catch(() => undefined);
  }
  liveHoles.add(id);
  return api(id, rect, { from: opts?.from, ms: opts?.ms, ease: opts?.ease }).catch(() => undefined);
}

function unionRect(a: HoleRect, b: HoleRect): HoleRect {
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
}

export function removeViewportHole(id: string, opts?: { ms?: number; ease?: [number, number, number, number] }): Promise<void> {
  return setViewportHole(id, [0, 0, 0, 0], { remove: true, ...opts });
}


/**
 * Shows `el` over the page while it is mounted and overlaps it. Returns
 * whether the element may show (always, once it exists, with the live
 * backend; once the page is frozen otherwise).
 */
export function useElementHole(id: string, el: HTMLElement | null, pad = 0, position?: string): boolean {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    if (!el) {
      setReady(false);
      return;
    }
    let alive = true;
    if (!liveChrome()) {
      setReady(false);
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
    }
    setReady(true);
    const parent = el.parentElement;
    let raf = 0;
    const push = () => {
      // Its entrance would play over the interface's own (empty) page area:
      // the element is uncovered finished.
      for (const a of el.getAnimations({ subtree: true })) {
        try {
          a.finish();
        } catch {
          /* infinite or already gone */
        }
      }
      const r = el.getBoundingClientRect();
      void setViewportHole(id, [r.left - pad, r.top - pad, r.width + pad * 2, r.height + pad * 2]);
    };
    // Painted first (still under the page), then uncovered.
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (alive) push();
      });
    });
    const ro = new ResizeObserver(() => {
      if (alive && !raf) push();
    });
    ro.observe(el);
    return () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      if (!liveHoles.has(id)) return;
      // Leaving: a copy stays in place until the page covers that area again.
      let ghost: HTMLElement | null = null;
      if (!el.isConnected && parent?.isConnected) {
        ghost = el.cloneNode(true) as HTMLElement;
        ghost.classList.add('ui-hole-ghost');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.removeAttribute('id');
        parent.appendChild(ghost);
      }
      void removeViewportHole(id).finally(() => {
        if (ghost) requestAnimationFrame(() => ghost?.remove());
      });
    };
    // `position` re-measures an element moved after it mounted.
  }, [id, el, pad, position]);
  return ready;
}

/** Starts a page capture ahead of chrome that is about to cover the page. */
export const prewarmPageUnderlay = (): void => {
  if (!liveChrome()) prewarmViewport();
};
