// The one place that tells the platform where the page goes (brief items 1
// and 8). Nothing else calls setViewport; `npm run lint` checks that.
//
// The content rect from computeLayout changes only at transition boundaries
// (reserve-then-reveal), so applying it on every store change still sets
// native bounds at most once at the start and once at the end of a sidebar
// or top-bar transition, never per frame.

import { useEffect } from 'react';
import { layoutStore } from './store';
import { bezier, reduceMotion } from '../ui/tokens';

let last = '';
let covered = '';

/** The closing slide (sidebar.css: .nsb.autohide.hidden). */
const SLIDE_OUT_MS = 240;
const SLIDE_OUT_EASE = [...bezier.out] as [number, number, number, number];

function apply(force = false) {
  const api = window.serica;
  if (!api?.setViewport) return;
  const l = layoutStore.layout();
  // A sidebar closing over the live page: the interface goes over the strip
  // the page is about to take back (sent first, so it is in place when the
  // page moves) and the strip shrinks along the slide's own curve, uncovering
  // the page as the sidebar leaves it.
  const sc = l.slideCover;
  const coverKey = sc ? `${sc.x},${sc.w}` : '';
  if (sc && coverKey !== covered && api.uiHole) {
    const onRight = sc.x > 0;
    const gone: [number, number, number, number] = onRight ? [sc.x + sc.w + 24, 0, -24, sc.h] : [0, 0, -24, sc.h];
    void api.uiHole('sidebar-slide', gone, { from: [sc.x, sc.y, sc.w, sc.h], ms: reduceMotion() ? 0 : SLIDE_OUT_MS, ease: SLIDE_OUT_EASE, remove: true }).catch(() => undefined);
  }
  covered = coverKey;
  const c = l.content;
  const key = `${c.x},${c.y},${c.w},${c.h}`;
  if (!force && key === last) return;
  last = key;
  // Already on the device-pixel grid (computeLayout); the host multiplies by
  // the scale factor and lands on whole pixels. No corner radius: the page is
  // a plain rectangle (DECISIONS D3).
  void api.setViewport(c.x, c.y, c.w, c.h, 0);
}

/** Re-sends the current rect even if unchanged (a new native view may start at stale bounds). */
export function reassertContentBounds(): void {
  apply(true);
}

/** Mount once (App): applies the layout to the platform whenever it changes. */
export function useApplyLayout(): void {
  useEffect(() => {
    apply(true);
    const off = layoutStore.subscribe(() => apply());
    return () => {
      off();
    };
  }, []);
}
