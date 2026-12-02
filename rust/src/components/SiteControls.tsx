// Back, forward, reload, home and the address: one component (brief item 4).
// Where it shows is layout, not each host's decision: computeLayout's
// `siteControlsHost` names the one host that renders it (top bar, slim top
// bar, sidebar), and when the host changes the controls move there (FLIP)
// instead of vanishing in one place and appearing in another.

import React, { useLayoutEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Home, RotateCw, X } from 'lucide-react';
import { FloatingUrlPill, type FloatingUrlPillProps } from './FloatingUrlPill';
import { duration, easing, reduceMotion } from '../ui/tokens';

export type SiteControlsVariant = 'topbar' | 'slim' | 'sidebar';

export interface SiteControlsProps {
  variant: SiteControlsVariant;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
  /** A web page is showing (the buttons act on it). */
  onPage: boolean;
  onAction: (action: 'back' | 'forward' | 'reload' | 'stop' | 'home') => void;
  url: FloatingUrlPillProps;
}

// The last host's position, so the next host can move the controls from it.
let lastRect: DOMRect | null = null;
let lastAt = 0;
let lastFocus: string | null = null;

export const SiteControls: React.FC<SiteControlsProps> = ({ variant, canGoBack, canGoForward, isLoading, onPage, onAction, url }) => {
  const ref = useRef<HTMLDivElement>(null);
  const iconSize = variant === 'slim' ? 13 : 14;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Arriving from another host within a moment: move from there.
    const from = lastRect;
    if (from && performance.now() - lastAt < 400 && !reduceMotion()) {
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
          duration: duration.base,
          easing: easing.out,
        });
      }
    }
    // Focus follows the controls to their new host.
    if (lastFocus && performance.now() - lastAt < 400) {
      el.querySelector<HTMLElement>(`[data-site-control="${lastFocus}"]`)?.focus();
    }
    lastRect = null;
    lastFocus = null;
    return () => {
      lastRect = el.getBoundingClientRect();
      lastAt = performance.now();
      const focused = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement : null;
      lastFocus = focused?.closest<HTMLElement>('[data-site-control]')?.dataset.siteControl ?? null;
    };
  }, []);

  return (
    <div ref={ref} className={`site-controls site-controls-${variant}`} data-site-controls-host={variant}>
      <div className="site-nav-controls" role="group" aria-label="Site controls">
        <button
          type="button"
          className="site-nav-btn"
          data-site-control="back"
          onClick={() => onAction('back')}
          disabled={!onPage || !canGoBack}
          title="Back (Alt+Left)"
          aria-label="Back"
        >
          <ArrowLeft size={iconSize} strokeWidth={2.1} />
        </button>
        <button
          type="button"
          className="site-nav-btn"
          data-site-control="forward"
          onClick={() => onAction('forward')}
          disabled={!onPage || !canGoForward}
          title="Forward (Alt+Right)"
          aria-label="Forward"
        >
          <ArrowRight size={iconSize} strokeWidth={2.1} />
        </button>
        <button
          type="button"
          className="site-nav-btn"
          data-site-control="reload"
          onClick={() => onAction(isLoading ? 'stop' : 'reload')}
          disabled={!onPage}
          title={isLoading ? 'Stop (Esc)' : 'Reload (Ctrl+R)'}
          aria-label={isLoading ? 'Stop loading' : 'Reload'}
        >
          {isLoading ? <X size={iconSize} strokeWidth={2.2} /> : <RotateCw size={iconSize - 0.5} strokeWidth={2.1} />}
        </button>
        {variant !== 'sidebar' && (
          <button
            type="button"
            className="site-nav-btn"
            data-site-control="home"
            onClick={() => onAction('home')}
            disabled={!onPage}
            title="Homescreen (Alt+Home)"
            aria-label="Home"
          >
            <Home size={iconSize - 0.5} strokeWidth={2.1} />
          </button>
        )}
      </div>
      {variant === 'sidebar' && (
        <div className="site-controls-url" data-site-control="url">
          <FloatingUrlPill {...url} />
        </div>
      )}
    </div>
  );
};
