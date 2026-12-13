import { IS_MAC } from '../shared/platform';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useViewportOverlay } from '../hooks/useViewportOverlay';

interface Callout {
  /** CSS selector of the zone it points at; skipped when it isn't on screen. */
  target: string;
  title: string;
  body: string;
  onEnter?: () => void;
}

const BUBBLE_W = 264;
const GAP = 12;

/**
 * First look at the window, right after setup: a few small callouts, each
 * pointing at a real part of it with a quiet ring around that part. One at a
 * time; Enter or "Next" moves on, Escape ends it. Replayed from Settings ›
 * About.
 */
export const ProductTour: React.FC<{
  topTabs: boolean;
  onNewTab: boolean;
  setSidebarOpen: (open: boolean) => void;
  onDone: () => void;
}> = ({ topTabs, onNewTab, setSidebarOpen, onDone }) => {
  const [running, setRunning] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    const start = () => {
      setIndex(0);
      setRunning(true);
    };
    window.addEventListener('serica:start-tour', start);
    return () => window.removeEventListener('serica:start-tour', start);
  }, []);
  useViewportOverlay(running);

  const mod = IS_MAC ? '⌘' : 'Ctrl';
  const all: Callout[] = useMemo(
    () => [
      onNewTab && !topTabs
        ? { target: '.home-search', title: 'Search from here', body: `Start typing anywhere on a new tab. ${mod}+K finds a tab you already have open.`, onEnter: () => setSidebarOpen(false) }
        : topTabs
          ? { target: '.ttab.active', title: 'The address bar', body: `Click the active tab, or press ${mod}+L, to type an address or search. ${mod}+K finds an open tab.`, onEnter: () => setSidebarOpen(false) }
          : { target: '.top-floating-url-pill', title: 'The address bar', body: `Type a place or a search. ${mod}+K finds a tab you already have open.`, onEnter: () => setSidebarOpen(false) },
      topTabs
        ? { target: '.ttab-avatar', title: 'Spaces', body: `Each space keeps its own tabs. Switch between them here, or with ${mod} and a number.` }
        : { target: '.nsb-space-dots', title: 'Spaces', body: `Each dot is a space with its own tabs. Click one, swipe with two fingers, or press ${mod} and its number.`, onEnter: () => setSidebarOpen(true) },
      { target: '.vertical-pins-dock-container', title: 'Your dock', body: 'Sites you open all day, one click away. Right-click one to change it.', onEnter: () => setSidebarOpen(false) },
      { target: '.topbar-ask', title: 'Ask', body: `Questions about the page you’re on. ${mod}+Shift+A opens it from anywhere.` },
    ],
    [topTabs, onNewTab, setSidebarOpen, mod],
  );
  // Only callouts whose zone is on screen right now.
  const steps = useMemo(
    () =>
      running
        ? all.filter((c) => {
            const el = document.querySelector(c.target);
            return !!el && getComputedStyle(el).display !== 'none';
          })
        : [],
    [running, all],
  );
  const step = steps[index];

  const finish = useCallback(() => {
    setRunning(false);
    setSidebarOpen(false);
    onDone();
  }, [onDone, setSidebarOpen]);
  const next = useCallback(() => (index + 1 < steps.length ? setIndex(index + 1) : finish()), [index, steps.length, finish]);

  useEffect(() => {
    if (running && steps.length === 0) finish();
  }, [running, steps.length, finish]);

  useLayoutEffect(() => {
    if (!step) return;
    step.onEnter?.();
    let raf = 0;
    // Follows the target while it settles (the sidebar slides in).
    const t0 = performance.now();
    const track = () => {
      const el = document.querySelector(step.target);
      if (el) setRect(el.getBoundingClientRect());
      if (performance.now() - t0 < 700) raf = requestAnimationFrame(track);
    };
    track();
    const onResize = () => {
      const el = document.querySelector(step.target);
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [step]);

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [running, next, finish]);

  if (!running || !step || !rect) return null;

  // Under the zone when there is room, otherwise above; to its left when it hugs the right edge.
  const below = rect.bottom + GAP + 140 < window.innerHeight;
  const rightEdge = rect.left > window.innerWidth - BUBBLE_W - 24;
  const left = rightEdge
    ? Math.max(12, rect.left - BUBBLE_W - GAP)
    : Math.max(12, Math.min(window.innerWidth - BUBBLE_W - 12, rect.left + rect.width / 2 - BUBBLE_W / 2));
  const top = rightEdge ? Math.max(12, rect.top + rect.height / 2 - 60) : below ? rect.bottom + GAP : undefined;
  const bottom = !rightEdge && !below ? window.innerHeight - rect.top + GAP : undefined;
  const pad = 6;

  return (
    <div className="callouts" role="dialog" aria-modal="false" aria-live="polite" aria-label={step.title}>
      <div
        key={`ring-${index}`}
        className="callout-ring"
        style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        aria-hidden="true"
      />
      <div key={index} className={`callout${rightEdge ? ' side' : below ? ' below' : ' above'}`} style={{ left, top, bottom, width: BUBBLE_W }}>
        <p className="callout-title">{step.title}</p>
        <p className="callout-body">{step.body}</p>
        <div className="callout-foot">
          <span className="callout-count tnum">
            {index + 1} of {steps.length}
          </span>
          <button type="button" className="callout-skip" onClick={finish}>
            Done
          </button>
          <button type="button" className="callout-next" onClick={next} autoFocus>
            {index + 1 < steps.length ? 'Next' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProductTour;
