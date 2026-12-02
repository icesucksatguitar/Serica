// The one place that tells the platform where the page goes (brief items 1
// and 8). Nothing else calls setViewport; `npm run lint` checks that.
//
// The content rect from computeLayout changes only at transition boundaries
// (reserve-then-reveal), so applying it on every store change still sets
// native bounds at most once at the start and once at the end of a sidebar
// or top-bar transition, never per frame.

import { useEffect } from 'react';
import { layoutStore } from './store';

let last = '';

function apply(force = false) {
  const api = window.serica;
  if (!api?.setViewport) return;
  const c = layoutStore.layout().content;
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
