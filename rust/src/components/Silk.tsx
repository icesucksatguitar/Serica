import React, { useLayoutEffect, useMemo, useState } from 'react';
import { DESIGN_H, DESIGN_W, silkStars } from '../shared/silk';
import { reduceMotion } from '../ui/tokens';

/** No entrances and no animation loop: the OS's reduced motion, Serica's own, or motion turned off. */
export const stillMotion = (): boolean => reduceMotion() || document.documentElement.dataset.motion === 'off';

/** The size of the 1280 x 800 design in a box: its scale, and how far the box reaches past it on each side. */
export function useDesignFit(ref: React.RefObject<HTMLElement | null>): { k: number; pad: number } {
  const [fit, setFit] = useState({ k: 1, pad: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      const k = Math.min(w / DESIGN_W, h / DESIGN_H);
      const pad = Math.max(0, (w / k - DESIGN_W) / 2);
      setFit((f) => (f.k === k && f.pad === pad ? f : { k, pad }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return fit;
}

/**
 * Font size for a one-line heading: `base`, or smaller when its words (its
 * first to its last child) would span more than `max` design pixels.
 */
export function useFitLine(ref: React.RefObject<HTMLElement | null>, base: number, max: number, text: string): number {
  const [size, setSize] = useState(base);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      const first = el?.firstElementChild as HTMLElement | null;
      const last = el?.lastElementChild as HTMLElement | null;
      if (!el || !first || !last) return;
      const w = last.offsetLeft + last.offsetWidth - first.offsetLeft;
      if (w) setSize(Math.min(base, (parseFloat(getComputedStyle(el).fontSize) * max) / w));
    };
    fit();
    void document.fonts.ready.then(fit);
  }, [ref, base, max, text]);
  return size;
}

/** The faint stars behind night screens, filling their box. */
export const Stars: React.FC<{ top?: number; minO?: number; spanO?: number; className?: string }> = ({ top, minO, spanO, className }) => {
  const stars = useMemo(() => silkStars(top, minO, spanO), [top, minO, spanO]);
  return (
    <svg className={`silk-stars${className ? ` ${className}` : ''}`} aria-hidden="true" viewBox={`0 0 ${DESIGN_W} ${DESIGN_H}`} preserveAspectRatio="xMidYMid slice">
      {stars.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} opacity={s.o} />
      ))}
    </svg>
  );
};

/**
 * The thread on a full design-size canvas: for each strand a blurred glow
 * copy and the 1.6px core, in the sliding sheen. The owner's animation frame
 * writes the paths (`.silk-a`, `.silk-b`) and the sheen's offset. `glowY`:
 * the band the glow is drawn in (the filter's cost is its area).
 */
export const Thread = React.forwardRef<SVGSVGElement, { id: string; strands: 1 | 2; glow: number; glowY: readonly [number, number] }>(({ id, strands, glow, glowY }, ref) => (
  <svg ref={ref} className="silk-thread" aria-hidden="true" width={DESIGN_W} height={DESIGN_H} viewBox={`0 0 ${DESIGN_W} ${DESIGN_H}`}>
    <defs>
      <linearGradient id={`${id}-sheen`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={DESIGN_W} y2="0" spreadMethod="reflect">
        <stop offset="0" style={{ stopColor: 'var(--silk-1)' }} />
        <stop offset="0.5" style={{ stopColor: 'var(--silk-2)' }} />
        <stop offset="1" style={{ stopColor: 'var(--silk-3)' }} />
      </linearGradient>
      {/* A box in design pixels: a flat line's own box has no height to grow from. */}
      <filter id={`${id}-glow`} filterUnits="userSpaceOnUse" x={-DESIGN_W} y={glowY[0]} width={DESIGN_W * 3} height={glowY[1] - glowY[0]}>
        <feGaussianBlur stdDeviation="6" />
      </filter>
    </defs>
    {(['a', 'b'] as const).slice(0, strands).map((s) => (
      <React.Fragment key={s}>
        <path className={`silk-draw silk-${s}`} pathLength={1} fill="none" stroke={`url(#${id}-sheen)`} strokeWidth="8" strokeLinecap="round" opacity={glow} filter={`url(#${id}-glow)`} />
        <path className={`silk-draw silk-${s}`} pathLength={1} fill="none" stroke={`url(#${id}-sheen)`} strokeWidth="1.6" strokeLinecap="round" />
      </React.Fragment>
    ))}
  </svg>
));
Thread.displayName = 'Thread';

/** Writes one frame of a `Thread`. */
export function paintThread(svg: SVGSVGElement, paths: readonly string[], sheenX: number): void {
  svg.querySelector('linearGradient')?.setAttribute('gradientTransform', `translate(${sheenX.toFixed(1)} 0)`);
  paths.forEach((d, i) => svg.querySelectorAll(i ? '.silk-b' : '.silk-a').forEach((p) => p.setAttribute('d', d)));
}

/** One `waves`-period sine as a mask image: 20 x 12 units a wave, stretched to the track. */
export function waveMask(waves: number): string {
  let d = 'M0 6';
  for (let i = 0; i < waves * 2; i++) {
    const x = i * 10;
    const y = 6 + (i % 2 ? 3 : -3) * (4 / 3);
    d += `C${x + 3.64} ${y} ${x + 6.36} ${y} ${x + 10} 6`;
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${waves * 20} 12' preserveAspectRatio='none'><path d='${d}' fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round' vector-effect='non-scaling-stroke'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
