// Springs shared by every animated part of the interface.
//
// One physical model (stiffness, damping, mass) drives both CSS and JS motion:
// `springCss` samples it into a CSS `linear()` easing with the matching
// duration, and `Spring` steps it per frame for values that follow the
// pointer (dock magnification, magnetic hover, pinch zoom).

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
}

/** Named springs. Keep this list short: shared motion is what makes it feel like one product. */
export const SPRINGS = {
  /** Small controls: pills, toggles, dots. Quick, almost no overshoot. */
  snap: { stiffness: 520, damping: 40, mass: 1 },
  /** Things that move across the screen: tabs, panels, the search bar. */
  glide: { stiffness: 300, damping: 30, mass: 1 },
  /** Things that lift toward the pointer: dock icons, magnetic buttons. A little bounce. */
  lift: { stiffness: 420, damping: 22, mass: 0.9 },
  /** Slow, deliberate moments: onboarding, the welcome hand-off. */
  drift: { stiffness: 120, damping: 20, mass: 1.2 },
} as const satisfies Record<string, SpringConfig>;

export type SpringName = keyof typeof SPRINGS;

/** Position of a spring released from 0 toward 1 at time `t` seconds (closed form). */
export function springAt(cfg: SpringConfig, t: number): number {
  const m = cfg.mass ?? 1;
  const w0 = Math.sqrt(cfg.stiffness / m);
  const zeta = cfg.damping / (2 * Math.sqrt(cfg.stiffness * m));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  }
  // Critically damped (overdamped springs are treated the same: they never look better).
  return 1 - Math.exp(-w0 * t) * (1 + w0 * t);
}

/** Seconds until the spring stays within `epsilon` of rest. */
export function springSettle(cfg: SpringConfig, epsilon = 0.001): number {
  const step = 1 / 120;
  let last = 0;
  for (let t = 0; t < 4; t += step) {
    if (Math.abs(springAt(cfg, t) - 1) > epsilon) last = t;
  }
  return Math.min(4, last + step);
}

const cssCache = new Map<string, { easing: string; ms: number }>();

/** A CSS easing (`linear(...)`) and duration in ms that reproduce the spring. */
export function springCss(cfg: SpringConfig | SpringName): { easing: string; ms: number } {
  const c = typeof cfg === 'string' ? SPRINGS[cfg] : cfg;
  const key = `${c.stiffness}/${c.damping}/${c.mass ?? 1}`;
  const hit = cssCache.get(key);
  if (hit) return hit;
  const dur = springSettle(c);
  const n = Math.max(12, Math.min(64, Math.round(dur * 60)));
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) pts.push(springAt(c, (dur * i) / n).toFixed(4));
  pts[pts.length - 1] = '1';
  const out = { easing: `linear(${pts.join(', ')})`, ms: Math.round(dur * 1000) };
  cssCache.set(key, out);
  return out;
}

/** `transition` value for the given properties on a named spring. */
export function springTransition(props: string | string[], cfg: SpringConfig | SpringName = 'glide'): string {
  const { easing, ms } = springCss(cfg);
  return (Array.isArray(props) ? props : [props]).map((p) => `${p} ${ms}ms ${easing}`).join(', ');
}

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * A value that springs toward a target, stepped on animation frames
 * (semi-implicit Euler, fixed 1/240 s substeps so it is stable at any
 * frame rate). `onUpdate` runs once per frame while it moves.
 */
export class Spring {
  value: number;
  velocity = 0;
  target: number;
  private raf = 0;
  private last = 0;
  constructor(
    initial: number,
    private cfg: SpringConfig,
    private onUpdate: (v: number) => void,
    /** Velocity is clamped to this many units per second (keeps runaway input calm). */
    private maxVelocity = Infinity,
  ) {
    this.value = initial;
    this.target = initial;
  }

  set(target: number, opts: { immediate?: boolean } = {}): void {
    this.target = target;
    if (opts.immediate || prefersReducedMotion()) {
      this.stop();
      this.value = target;
      this.velocity = 0;
      this.onUpdate(target);
      return;
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /** Adds velocity (e.g. from a flick) without changing the target. */
  impulse(v: number): void {
    this.velocity = Math.max(-this.maxVelocity, Math.min(this.maxVelocity, this.velocity + v));
    this.set(this.target);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private tick = (now: number) => {
    const dt = Math.min(0.064, (now - this.last) / 1000);
    this.last = now;
    const m = this.cfg.mass ?? 1;
    const h = 1 / 240;
    for (let t = 0; t < dt; t += h) {
      const step = Math.min(h, dt - t);
      const force = -this.cfg.stiffness * (this.value - this.target) - this.cfg.damping * this.velocity;
      this.velocity += (force / m) * step;
      this.velocity = Math.max(-this.maxVelocity, Math.min(this.maxVelocity, this.velocity));
      this.value += this.velocity * step;
    }
    const done = Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.005;
    if (done) {
      this.value = this.target;
      this.velocity = 0;
    }
    this.onUpdate(this.value);
    this.raf = done ? 0 : requestAnimationFrame(this.tick);
  };
}

/**
 * Publishes the named springs as CSS custom properties: `--spring-<name>`
 * (the easing) and `--dur-<name>` (its settle time), replacing the static
 * fallbacks in foundation.css so CSS and JS motion share one model.
 */
export function installSpringTokens(root: HTMLElement = document.documentElement): void {
  for (const name of Object.keys(SPRINGS) as SpringName[]) {
    const { easing, ms } = springCss(name);
    root.style.setProperty(`--spring-${name}`, easing);
    root.style.setProperty(`--dur-${name}`, `${ms}ms`);
  }
}
