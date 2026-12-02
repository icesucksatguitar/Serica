// FLIP (First, Last, Invert, Play) helper for reorders, inserts, removals and
// re-parenting transitions using compositor-only transforms.

import { animate, type AnimateOptions, type MotionHandle } from './animate';
import { reduceMotion } from '../tokens';

export interface FlipOptions extends AnimateOptions {
  /** Also invert width/height ratio via `scale(...)` (off by default for tabs/lists). */
  scale?: boolean;
}

/**
 * Measures `elements` before `mutate()`, runs `mutate()`, measures the
 * resulting rects, and animates every element that moved from its old position
 * to its new position via `transform`.
 */
export function flip(
  elements: Iterable<Element> | (() => Iterable<Element>),
  mutate: () => void,
  opts: FlipOptions = {},
): MotionHandle[] {
  const resolve = typeof elements === 'function' ? elements : () => elements;
  const first = new Map<Element, DOMRect>();
  for (const el of resolve()) {
    if (el.isConnected) first.set(el, el.getBoundingClientRect());
  }

  mutate();

  if (reduceMotion()) return [];

  const handles: MotionHandle[] = [];
  for (const [el, from] of first) {
    if (!el.isConnected) continue;
    const to = el.getBoundingClientRect();
    if (to.width === 0 && to.height === 0) continue;
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const sx = opts.scale && to.width > 0 ? from.width / to.width : 1;
    const sy = opts.scale && to.height > 0 ? from.height / to.height : 1;
    const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
    const scaled = opts.scale && (Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01);
    if (!moved && !scaled) continue;

    const fromTransform = scaled
      ? `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`
      : `translate3d(${dx}px, ${dy}px, 0)`;

    handles.push(
      animate(
        el,
        [{ transform: fromTransform }, { transform: 'none' }],
        {
          token: opts.token ?? 'base',
          ease: opts.ease ?? 'inout',
          durationMs: opts.durationMs,
          reduce: 'instant',
        },
      ),
    );
  }
  return handles;
}

/**
 * Animates a newly mounted / re-parented element (`toEl`) smoothly from a
 * previously measured `fromRect` to its current layout position.
 */
export function flipFromRect(
  fromRect: DOMRect | null | undefined,
  toEl: Element | null | undefined,
  opts: FlipOptions = {},
): MotionHandle | null {
  if (!fromRect || !toEl || !toEl.isConnected || reduceMotion()) return null;
  const to = toEl.getBoundingClientRect();
  const dx = fromRect.left - to.left;
  const dy = fromRect.top - to.top;
  if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return null;
  return animate(
    toEl,
    [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }],
    {
      token: opts.token ?? 'base',
      ease: opts.ease ?? 'out',
      durationMs: opts.durationMs,
      reduce: 'instant',
    },
  );
}
