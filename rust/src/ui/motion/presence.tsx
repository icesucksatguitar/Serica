// Presence: mounts children immediately and drives enter/exit transitions
// with the Web Animations API (`animate`) so panels never flash on open,
// complete exits before unmounting, and retarget smoothly if interrupted.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useViewportCovered, useViewportOverlay } from '../../hooks/useViewportOverlay';
import { duration, reduceMotion } from '../tokens';
import { animate, cancelMotion, type MotionHandle } from './animate';

export type PresenceVariant = 'panel' | 'drawer' | 'command' | 'fade' | 'sheet';

const BACKDROP_SEL =
  '.modal-overlay, .settings2-overlay, .history-modal-overlay, .command-bar-modal-backdrop, .mcp-drawer-overlay, .theme-popover-backdrop, .shield-modal-backdrop';
const SURFACE_SEL =
  '.modal-content-card, .settings-panel-card, .settings2, .panel, .sheet, .studio, .command-bar-card-wrapper, .mcp-drawer, .page-dialog, .wgallery, .perm-card, .setup-card';

function findParts(root: HTMLElement): { backdrops: HTMLElement[]; surfaces: HTMLElement[] } {
  const backdrops = Array.from(root.querySelectorAll<HTMLElement>(BACKDROP_SEL));
  const surfaces = Array.from(root.querySelectorAll<HTMLElement>(SURFACE_SEL));
  return { backdrops, surfaces };
}

function surfacePose(variant: PresenceVariant): { transform: string } {
  switch (variant) {
    case 'drawer':
      return { transform: 'translate3d(24px, 0, 0)' };
    case 'command':
      return { transform: 'translate3d(0, -6px, 0) scale(0.99)' };
    case 'fade':
      return { transform: 'none' };
    case 'sheet':
      return { transform: 'translate3d(0, 8px, 0) scale(0.96)' };
    case 'panel':
    default:
      return { transform: 'translate3d(0, 4px, 0) scale(0.99)' };
  }
}

function isNestedInside(el: Element, containers: Element[]): boolean {
  return containers.some((c) => c !== el && c.contains(el));
}

function playTransition(
  root: HTMLElement,
  direction: 'enter' | 'exit',
  variant: PresenceVariant,
  enterMs: number,
  exitMs: number,
): MotionHandle[] {
  const { backdrops, surfaces } = findParts(root);
  const handles: MotionHandle[] = [];
  const reduced = reduceMotion();
  const dur = direction === 'enter' ? enterMs : exitMs;
  const ease = direction === 'enter' ? 'out' : 'in';
  const fill: FillMode = direction === 'exit' ? 'forwards' : 'none';
  const pose = surfacePose(variant);
  // Sheet (settings, Shields): the scrim fades in 200ms while the sheet lands
  // in 320ms on the spring; both leave in 200ms on the ease-out.
  const sheet = variant === 'sheet';
  const bgDur = sheet ? duration.base : dur;
  const surfDur = sheet ? (direction === 'enter' ? duration.slow : duration.base) : dur;
  const surfEase = sheet ? (direction === 'enter' ? 'spring' : 'out') : ease;

  for (const bg of backdrops) {
    handles.push(
      animate(
        bg,
        direction === 'enter' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
        { durationMs: bgDur, ease: sheet ? 'out' : ease, fill, reduce: 'fade' },
      ),
    );
  }

  if (surfaces.length > 0) {
    for (const s of surfaces) {
      // When the card sits inside the backdrop, the backdrop owns opacity so
      // alpha never multiplies (`0.5 * 0.5`); the card only transforms.
      const insideBackdrop = isNestedInside(s, backdrops);
      // Reduced motion keeps the fade (a crossfade) and drops the movement.
      const closedFrame: Keyframe = insideBackdrop ? {} : { opacity: 0 };
      const openFrame: Keyframe = insideBackdrop ? {} : { opacity: 1 };
      if (!reduced && pose.transform !== 'none') {
        closedFrame.transform = pose.transform;
        openFrame.transform = 'none';
      } else if (insideBackdrop) {
        closedFrame.opacity = 0;
        openFrame.opacity = 1;
      }
      if (Object.keys(closedFrame).length === 0) continue;
      handles.push(
        animate(
          s,
          direction === 'enter' ? [closedFrame, openFrame] : [openFrame, closedFrame],
          { durationMs: surfDur, ease: surfEase, fill, reduce: 'fade' },
        ),
      );
    }
  } else if (backdrops.length === 0) {
    // Fallback for children without a standard card/backdrop class.
    for (const child of Array.from(root.children)) {
      handles.push(
        animate(
          child,
          direction === 'enter' ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
          { durationMs: dur, ease, fill, reduce: 'fade' },
        ),
      );
    }
  }

  return handles;
}

/**
 * Legacy state hook retained for callers that read `mounted`/`state` directly.
 * Panels should use `<Presence>` directly for WAAPI enter/exit choreography.
 */
export function usePresence(open: boolean, exitMs = Math.round(duration.fast * 0.8)): { mounted: boolean; state: 'open' | 'closed' } {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let r2 = 0;
      const r1 = requestAnimationFrame(() => {
        r2 = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(r1);
        cancelAnimationFrame(r2);
      };
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), reduceMotion() ? 0 : exitMs);
    return () => window.clearTimeout(t);
  }, [open, exitMs]);

  return { mounted: mounted || open, state: open && shown ? 'open' : 'closed' };
}

/**
 * Renders `children` while open and during their WAAPI exit animation.
 * With `coversPage`, the live page stays frozen under the overlay until the
 * exit completes, and the entrance waits until the freeze snapshot is painted.
 */
export const Presence: React.FC<{
  open: boolean;
  exitMs?: number;
  coversPage?: boolean;
  variant?: PresenceVariant;
  children: React.ReactNode;
}> = ({ open, exitMs, coversPage = false, variant = 'panel', children }) => {
  const enterDuration = duration.fast;
  const exitDuration = exitMs ?? Math.round(enterDuration * 0.8);
  const [mounted, setMounted] = useState(open);
  const wrapRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<'idle' | 'entering' | 'open' | 'exiting'>('idle');
  const exitTimerRef = useRef<number>(0);

  useViewportOverlay(coversPage && (mounted || open));
  const covered = useViewportCovered();
  // Derived in render, not kept as state: a stored gate stayed `true` from the
  // last open, so the next entrance started in the same commit that put the
  // presence back into cover-wait (opacity 0 !important) and ran invisibly.
  const [coverTimedOut, setCoverTimedOut] = useState(false);
  const gate = !coversPage || covered || coverTimedOut;

  useLayoutEffect(() => {
    if (!open || !coversPage || covered) {
      setCoverTimedOut(false);
      return;
    }
    const t = window.setTimeout(() => setCoverTimedOut(true), 450);
    return () => window.clearTimeout(t);
  }, [open, coversPage, covered]);

  // Keep mounted as soon as `open` becomes true; cancel any pending unmount.
  useLayoutEffect(() => {
    if (open) {
      window.clearTimeout(exitTimerRef.current);
      setMounted(true);
    }
  }, [open]);

  // Enter when open + gate ready; exit when open flips false while mounted.
  useLayoutEffect(() => {
    const root = wrapRef.current;
    if (!mounted && !open) {
      phaseRef.current = 'idle';
      return;
    }
    if (!root) return;

    if (open) {
      if (!gate) return;
      if (phaseRef.current === 'entering' || phaseRef.current === 'open') return;

      const startEnter = () => {
        if (!wrapRef.current) return;
        const { backdrops, surfaces } = findParts(wrapRef.current);
        if (backdrops.length === 0 && surfaces.length === 0 && wrapRef.current.children.length === 0) {
          return false;
        }
        phaseRef.current = 'entering';
        const handles = playTransition(wrapRef.current, 'enter', variant, enterDuration, exitDuration);
        void Promise.all(handles.map((h) => h.finished)).then(() => {
          if (phaseRef.current !== 'entering') return;
          phaseRef.current = 'open';
          // Content that must not ride the motion (a native view) waits for this.
          wrapRef.current?.setAttribute('data-entered', '');
          wrapRef.current?.dispatchEvent(new Event('presence-entered'));
        });
        return true;
      };

      if (!startEnter()) {
        // Lazy child (Suspense) has not committed DOM yet: animate as soon as it does.
        const mo = new MutationObserver(() => {
          if (startEnter()) mo.disconnect();
        });
        mo.observe(root, { childList: true, subtree: true });
        return () => mo.disconnect();
      }
      return;
    }

    // Exiting
    if (phaseRef.current === 'exiting' || phaseRef.current === 'idle') {
      if (phaseRef.current === 'idle') setMounted(false);
      return;
    }
    phaseRef.current = 'exiting';
    root.removeAttribute('data-entered');
    const handles = playTransition(root, 'exit', variant, enterDuration, exitDuration);
    if (handles.length === 0) {
      phaseRef.current = 'idle';
      setMounted(false);
      return;
    }
    let alive = true;
    void Promise.all(handles.map((h) => h.finished)).then(() => {
      if (!alive) return;
      phaseRef.current = 'idle';
      setMounted(false);
    });
    // Failsafe so a detached element never leaves `mounted` stuck true.
    exitTimerRef.current = window.setTimeout(() => {
      if (!alive) return;
      for (const el of root.querySelectorAll(`${BACKDROP_SEL}, ${SURFACE_SEL}`)) cancelMotion(el);
      phaseRef.current = 'idle';
      setMounted(false);
    }, exitDuration + 80);

    return () => {
      alive = false;
      window.clearTimeout(exitTimerRef.current);
    };
  }, [open, mounted, gate, variant, enterDuration, exitDuration]);

  if (!mounted && !open) return null;

  return (
    <div
      ref={wrapRef}
      className="presence"
      data-presence-waapi="1"
      data-state={open ? 'open' : 'closed'}
      data-cover={gate ? undefined : 'wait'}
    >
      {children}
    </div>
  );
};
