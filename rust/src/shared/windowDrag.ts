// Moving the window by its chrome.
//
// The stylesheets mark where the window can be dragged with `--app-region:
// drag` (and `no-drag` for the controls inside those areas). It is a custom
// property, so it inherits the way `-webkit-app-region` behaves: everything
// inside a drag area drags unless it says otherwise.
//
// It used to be `-webkit-app-region` itself. WebView2 (with non-client region
// support, which wry always turns on) backs every drag area with a native
// window of the app's own, and rebuilds them whenever an area moves. The
// sidebar and the top bar's buttons slide, so each slide rebuilt them on
// every frame on the app's main thread: 0.5–1 s in which no message from the
// interface got through (the page didn't make room for the sidebar, which
// slid in under it). Starting the drag from here costs nothing until a press.

import { IS_MAC } from './platform';

const region = (el: Element | null): string => (el ? getComputedStyle(el).getPropertyValue('--app-region').trim() : '');

/** Mount once per window that has draggable chrome (not first-run setup). */
export function installWindowDrag(): () => void {
  const onDown = (e: MouseEvent) => {
    // Control-click is the Mac's right-click.
    if (e.button !== 0 || e.defaultPrevented || (IS_MAC && e.ctrlKey)) return;
    const target = e.target instanceof Element ? e.target : null;
    if (region(target) !== 'drag') return;
    e.preventDefault();
    // A double press on the title area maximizes (or restores); on the Mac it
    // does what System Settings says (zoom or minimize).
    void window.serica?.windowControl?.(e.detail !== 2 ? 'drag' : IS_MAC ? 'titlebar-double-click' : 'maximize')?.catch(() => {});
  };
  window.addEventListener('mousedown', onDown);
  return () => window.removeEventListener('mousedown', onDown);
}
