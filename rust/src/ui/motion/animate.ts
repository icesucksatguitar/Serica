// Interruptible Web Animations API wrapper bound to design tokens.
//
// Starting a new animation on an element reads its live computed style before
// cancelling the prior animation, so retargeting always starts from the
// element's current visual pose without leaving inline-style residue.

import { duration, easing, reduceMotion, type DurationToken, type EasingToken } from '../tokens';

/** Reduced motion: crossfades only, this long (spec §3). */
const REDUCED_FADE_MS = 150;

export interface AnimateOptions {
  token?: DurationToken;
  durationMs?: number;
  ease?: EasingToken;
  easing?: string;
  delayMs?: number;
  fill?: FillMode;
  /** How reduced motion behaves: `'fade'` is a 150ms opacity-only crossfade; `'instant'` completes in 0ms. */
  reduce?: 'fade' | 'instant';
}

export interface MotionHandle {
  finished: Promise<void>;
  cancel: () => void;
  finish: () => void;
}

const activeAnimations = new WeakMap<Element, Animation>();

const NOOP_HANDLE: MotionHandle = {
  finished: Promise.resolve(),
  cancel: () => {},
  finish: () => {},
};

const SPATIAL_KEYS = new Set(['transform', 'translate', 'scale', 'rotate', 'clipPath']);

function stripSpatial(kf: Keyframe): Keyframe {
  const next: Keyframe = {};
  for (const [k, v] of Object.entries(kf)) {
    if (!SPATIAL_KEYS.has(k)) next[k] = v;
  }
  return next;
}

function readCurrentFor(el: Element, target: Keyframe): Keyframe {
  const cs = getComputedStyle(el);
  const from: Keyframe = {};
  for (const key of Object.keys(target)) {
    if (key === 'offset' || key === 'easing' || key === 'composite') continue;
    const cssProp = key === 'clipPath' ? 'clip-path' : key;
    const val = cs.getPropertyValue(cssProp);
    if (val) from[key] = val;
  }
  return from;
}

/**
 * Animates `el` using the Web Animations API with motion tokens from
 * `tokens.ts`. Interruptible: any running animation on `el` is sampled via
 * `getComputedStyle` and cancelled so the new animation interpolates smoothly
 * from the current visual state.
 */
export function animate(
  el: Element | null | undefined,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  opts: AnimateOptions = {},
): MotionHandle {
  if (!el || typeof (el as HTMLElement).animate !== 'function') {
    return NOOP_HANDLE;
  }

  const reduced = reduceMotion();
  const baseMs = opts.durationMs ?? duration[opts.token ?? 'fast'];
  const ms = reduced ? (opts.reduce === 'instant' || opts.token === 'instant' ? 0 : REDUCED_FADE_MS) : baseMs;
  const rawCurve = opts.easing ?? easing[opts.ease ?? 'out'];
  const curve =
    rawCurve === 'var(--ease-out)'
      ? easing.out
      : rawCurve === 'var(--ease-in)'
        ? easing.in
        : rawCurve === 'var(--ease-inout)'
          ? easing.inout
          : rawCurve;

  const prev = activeAnimations.get(el);
  let interrupted = false;
  let capturedFrom: Keyframe | null = null;

  let frames: Keyframe[] | PropertyIndexedKeyframes = keyframes;
  if (Array.isArray(keyframes)) {
    const list = reduced ? keyframes.map(stripSpatial) : keyframes;
    if (prev && (prev.playState === 'running' || prev.playState === 'paused') && list.length >= 2 && el.isConnected) {
      interrupted = true;
      capturedFrom = readCurrentFor(el, list[list.length - 1]);
    }
    if (reduced && list.every((f) => Object.keys(f).length === 0)) {
      if (prev) {
        prev.cancel();
        activeAnimations.delete(el);
      }
      return NOOP_HANDLE;
    }
    frames = interrupted && capturedFrom && Object.keys(capturedFrom).length
      ? [capturedFrom, list[list.length - 1]]
      : list;
  }

  if (prev) {
    prev.cancel();
    activeAnimations.delete(el);
  }

  const anim = (el as HTMLElement).animate(frames, {
    duration: ms,
    delay: reduced ? 0 : opts.delayMs ?? 0,
    easing: curve,
    fill: opts.fill ?? (opts.delayMs && !reduced ? 'backwards' : 'none'),
  });
  activeAnimations.set(el, anim);

  const cleanup = () => {
    if (activeAnimations.get(el) === anim) {
      activeAnimations.delete(el);
    }
  };

  const finished = anim.finished
    .then(() => {
      cleanup();
    })
    .catch(() => {
      cleanup();
    });

  return {
    finished,
    cancel: () => {
      cleanup();
      try {
        anim.cancel();
      } catch {
        // Already cancelled/finished.
      }
    },
    finish: () => {
      cleanup();
      try {
        anim.finish();
      } catch {
        // Already finished.
      }
    },
  };
}

/** Cancels any active motion tracked on `el`. */
export function cancelMotion(el: Element | null | undefined): void {
  if (!el) return;
  const prev = activeAnimations.get(el);
  if (!prev) return;
  prev.cancel();
  activeAnimations.delete(el);
}
