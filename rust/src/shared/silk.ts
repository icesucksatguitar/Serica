// The silk thread: the maths behind first launch and the new tab, in design
// pixels (1280 x 800). Pure, so it is tested without a browser; the
// components write the results to the DOM on their own animation frame.

export type Pt = readonly [number, number];

/** The eased pointer (`inf` 0-1: how much it pulls) and the clock in seconds. */
export interface SilkInput {
  t: number;
  cx: number;
  cy: number;
  inf: number;
}

export const DESIGN_W = 1280;
export const DESIGN_H = 800;
/** Minimum time between interactive thread frames, in ms. */
export const SILK_FRAME = 14;

/** Fraction of the remaining distance to travel in dt ms, given the fraction at 60 Hz. */
export function silkEase(fraction: number, dt: number): number {
  return 1 - (1 - fraction) ** (dt * 60 / 1000);
}

/** The clock the greetings read. Dev builds only: `localStorage.serica_dev_hour` ("0" to "23") forces the hour. */
export function silkNow(): Date {
  const d = new Date();
  if (import.meta.env?.DEV) {
    const h = Number(localStorage.getItem('serica_dev_hour') ?? NaN);
    if (h >= 0 && h < 24) d.setHours(h);
  }
  return d;
}

export interface Star {
  x: number;
  y: number;
  r: number;
  o: number;
}

/** 44 faint stars, the same ones every time. */
export function silkStars(top = 0, minO = 0.12, spanO = 0.4): Star[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 44 }, () => ({
    x: Math.round(rnd() * DESIGN_W),
    y: Math.round(top + rnd() * (DESIGN_H - top)),
    r: Number((0.5 + rnd() * 0.9).toFixed(2)),
    o: Number((minO + rnd() * spanO).toFixed(2)),
  }));
}

/** A smooth path through the points (Catmull-Rom as cubic Béziers). */
export function toPath(p: readonly Pt[]): string {
  const f = (n: number) => n.toFixed(1);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i];
    const [p1, p2] = [p[i], p[i + 1]];
    const p3 = p[i + 2] ?? p2;
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** Points near the pointer lean toward it. */
const pull = (s: SilkInput, strength: number) => (p: Pt): Pt => {
  const dx = s.cx - p[0];
  const dy = s.cy - p[1];
  const f = Math.exp(-(dx * dx + dy * dy) / (2 * 130 * 130)) * s.inf * strength;
  return [p[0] + dx * 0.28 * f, p[1] + dy * 0.28 * f];
};

/** The word's box: centre and size. */
export interface WordBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Welcome: an open loop around the word that leaves to the right (first
 * strand), and one that starts with it and leaves to the left (second).
 * `go` 0-1 ties the loop into a knot. `pad`: how far the window reaches past
 * the design on each side.
 */
export function loopThread(s: SilkInput, box: WordBox, go: number, pad = 0): Pt[][] {
  const tight = 1 - 0.82 * go;
  const breathe = 1 + Math.sin(s.t * 0.9) * 0.025 * (1 - go);
  const { x: ux, y: uy } = box;
  const rx = (box.w / 2 + 22) * tight * breathe;
  const ry = (box.h / 2 + 18) * tight * breathe;
  const disp = pull(s, 1 - go);
  const loop = [95, 140, 185, 230, 275, 320, 5, 50, 82].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return disp([ux + Math.cos(a) * rx, uy + Math.sin(a) * ry]);
  });
  const amp = 16 * (1 - go);
  const rBase = uy + 128 + (60 - 128) * go;
  const lBase = uy + 176 + (60 - 176) * go;
  const rightY = (x: number) => rBase + Math.sin(x * 0.012 + s.t * 0.6) * amp;
  const leftY = (x: number, a: number) => lBase + Math.sin(x * 0.011 + s.t * 0.6 + 1) * a;
  const right: Pt[] = [disp([ux + rx + 52 * tight, uy + ry + 44 * tight + 40 * go])];
  const endR = DESIGN_W + 60 + pad;
  for (let x = ux + rx + 150; x < endR - 20; x += 130) right.push(disp([x, rightY(x)]));
  right.push(disp([endR, rightY(endR)]));
  const left: Pt[] = [loop[0], disp([ux - 14, uy + ry + 62 * tight + 30 * go])];
  for (let x = ux - 150; x > -40 - pad; x -= 140) left.push(disp([x, leftY(x, amp + 4 * (1 - go))]));
  left.push(disp([-60 - pad, leftY(-60 - pad, amp)]));
  return [[...loop, ...right], left];
}

/** Final greeting: a pen stroke under the name, with a small curl past its last letter. */
export function underlineThread(s: SilkInput, box: WordBox, pad = 0): Pt[][] {
  const L = box.x - box.w / 2;
  const R = box.x + box.w / 2;
  const yb = box.y + box.h * 0.5 + 16;
  const w = Math.sin(s.t * 0.8) * 3;
  const pts: Pt[] = [
    [Math.min(-60 - pad, L - 560), yb + 64],
    [L - 460, yb + 50 + w],
    [L - 230, yb + 26 - w],
    [L - 40, yb + 8 + w],
    [L + box.w * 0.3, yb + 14 - w],
    [L + box.w * 0.66, yb + 9 + w],
    [R + 22, yb - 2],
    [R + 54, yb - 28],
    [R + 38, yb - 52],
    [R + 14, yb - 32],
    [R + 34, yb - 4],
    [R + 140, yb + 20 + w],
    [R + 320, yb + 34 - w],
    [Math.max(DESIGN_W + 60 + pad, R + 420), yb + 46],
  ];
  return [pts.map(pull(s, 1))];
}

/** New tab: the thread's height at `x`. `flat` 0-1 pulls it straight: under the pinned sites, and while searching. */
export function homeY(x: number, s: SilkInput, flat: number): number {
  const u = Math.max(0, Math.min(1, (x - 620) / 360));
  const w = u * u * (3 - 2 * u) * (1 - flat);
  const y = 512 + Math.sin(x * 0.009 + s.t * 0.55) * (1.5 * (1 - flat) + w * 24) + Math.sin(x * 0.004 - 1.2) * w * 14;
  const dx = s.cx - x;
  const dy = s.cy - y;
  return y + dy * 0.3 * Math.exp(-(dx * dx + dy * dy) / (2 * 120 * 120)) * s.inf * (1 - flat);
}

export function homePath(s: SilkInput, flat: number, pad = 0): string {
  let d = '';
  const from = -40 - Math.ceil(pad / 16) * 16;
  for (let x = from; x <= 1340 + pad; x += 16) d += `${d ? ' L' : 'M'}${x} ${homeY(x, s, flat).toFixed(1)}`;
  return d;
}

/** Distance from a point to the nearest part of the strands. */
export function threadDistance(lines: readonly Pt[][], px: number, py: number): number {
  let best = Infinity;
  for (const p of lines) {
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const vx = p[i + 1][0] - ax;
      const vy = p[i + 1][1] - ay;
      const k = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
      best = Math.min(best, Math.hypot(ax + vx * k - px, ay + vy * k - py));
    }
  }
  return best;
}

/** C minor pentatonic, low to high: the thread's notes, left to right. */
export const THREAD_NOTES = [261.63, 311.13, 349.23, 392, 466.16, 523.25, 622.25] as const;
export const noteAt = (x: number): number =>
  THREAD_NOTES[Math.max(0, Math.min(THREAD_NOTES.length - 1, Math.floor((x / DESIGN_W) * THREAD_NOTES.length)))];

/**
 * Setup's progress: `k` segments of 288px with a self-crossing loop at each
 * finished marker, and the dash offset (0-1) where the previous step's line
 * ended, so a step change only draws what is new.
 */
export function progressThread(k: number): { d: string; from: number } {
  const y = 76;
  let d = `M64 ${y}`;
  for (let i = 1; i <= k; i++) {
    const x = 64 + 288 * i;
    d +=
      i < k
        ? ` L${x - 8} ${y} C${x + 16} ${y} ${x + 11} ${y - 20} ${x} ${y - 20} C${x - 11} ${y - 20} ${x - 16} ${y} ${x + 8} ${y}`
        : ` L${x} ${y}`;
  }
  const len = (n: number) => (n <= 0 ? 0 : n * 288 + (n - 1) * 60);
  return { d, from: Number((1 - len(k - 1) / len(k)).toFixed(3)) };
}
