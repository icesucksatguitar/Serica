// The window's own chrome on the Mac, as the interface sees it. Nothing here
// runs on Windows, whose window buttons are drawn by the interface.
//
// - Full screen. The traffic lights live in the menu bar then, so the top bar
//   needs no room for them (`html[data-fullscreen]`).
// - Traffic lights. They sit at the top left, over the top bar's row; with a
//   hidden top bar they hide with it, so they never cover a page.
import { useEffect, useState } from 'react';
import { IS_MAC } from '../shared/platform';

export interface MacWindowState {
  fullscreen: boolean;
  /** Right edge of the traffic lights, in CSS px from the window's left edge. */
  trafficLightsRight: number;
}

/** Standard traffic lights (x 14, three 14px buttons 20px apart). */
const DEFAULT_LIGHTS_RIGHT = 68;

/** Full screen and the traffic lights' extent; sets `html[data-fullscreen]`. */
export function useMacWindowState(): MacWindowState {
  const [state, setState] = useState<MacWindowState>({ fullscreen: false, trafficLightsRight: DEFAULT_LIGHTS_RIGHT });
  useEffect(() => {
    if (!IS_MAC) return;
    let alive = true;
    const read = () =>
      void window.serica
        ?.getWindowState?.()
        .then((s) => {
          if (!alive || !s) return;
          // Points to CSS px (the UI zoom setting scales the page).
          const w = s.trafficLights?.windowWidth;
          const zoom = typeof w === 'number' && w > 0 && window.innerWidth > 0 ? w / window.innerWidth : 1;
          const right = (s.trafficLights?.right ?? 0) / (zoom > 0.2 && zoom < 5 ? zoom : 1);
          setState({
            fullscreen: !!s.fullscreen,
            trafficLightsRight: right > 0 && right < 200 ? Math.round(right) : DEFAULT_LIGHTS_RIGHT,
          });
        })
        .catch(() => {});
    read();
    // Full screen changes move the buttons (and the UI zoom scales CSS px).
    const off = window.serica?.onWindowState?.(() => read());
    window.addEventListener('resize', read);
    return () => {
      alive = false;
      off?.();
      window.removeEventListener('resize', read);
    };
  }, []);
  useEffect(() => {
    if (!IS_MAC) return;
    document.documentElement.dataset.fullscreen = state.fullscreen ? 'true' : 'false';
  }, [state.fullscreen]);
  return state;
}

/** Whether the sidebar is out (it sets `html.sidebar-covering`). */
export function useSidebarCovering(): boolean {
  const [covering, setCovering] = useState(() => document.documentElement.classList.contains('sidebar-covering'));
  useEffect(() => {
    if (!IS_MAC) return;
    const root = document.documentElement;
    const mo = new MutationObserver(() => setCovering(root.classList.contains('sidebar-covering')));
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return covering;
}

/** Shows or hides the traffic lights (the Mac's own window buttons). */
export function useTrafficLights(visible: boolean): void {
  useEffect(() => {
    if (!IS_MAC) return;
    void window.serica?.setTrafficLights?.(visible)?.catch?.(() => {});
  }, [visible]);
}
