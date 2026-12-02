// Oil pastel on toned paper, drawn live on a canvas.
//
// A stroke is a run of overlapping dabs stamped along a path. Each dab is a
// sprite whose alpha is broken up by noise, so the edge is waxy and the paper
// shows through where the stick skipped, like a real pastel dragged across
// tooth. The paper itself carries fine grain over its whole surface: there
// are no smooth dark gradients anywhere, which is what bands on 8-bit
// displays. Strokes accumulate on one canvas and are never redrawn, so a
// frame costs only the dabs added since the last one.

export type Pt = [number, number];

export interface Stroke {
  /** Path in normalised coordinates (0..1 of the canvas). */
  path: Pt[];
  color: string;
  /** Width as a fraction of the canvas's shorter side. */
  width: number;
  /** Seconds on the timeline when the stroke starts and ends being drawn. */
  t0: number;
  t1: number;
  /** 0..1: how much of the paper's tooth shows through (default 0.5). */
  dry?: number;
  /** Paint over in the paper colour (erasing) instead of adding. */
  erase?: boolean;
}

const PAPER = '#1b1820';

/** A grain tile (luminance noise), reused for the paper and the dabs. */
function noiseTile(size: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(rnd() * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** A grain tile as a data URL, for CSS overlays. */
export function grainDataUrl(): string {
  return noiseTile(256, 29).toDataURL('image/png');
}

/**
 * A dab of one colour, like the end of a pastel stick dragged sideways: a
 * soft oval with a crisp, waxy edge, broken by streaks that run along the
 * stroke (rows where the stick skipped over the paper's tooth) and by fine
 * grain. The alpha is pushed through a tight threshold, so pigment is either
 * there or not, as with wax, rather than fading like airbrush.
 */
function dabSprite(color: string, dry: number, seed: number): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  const fill = g.getImageData(0, 0, size, size);
  let s = seed;
  const rnd = () => ((s = (s * 48271) % 2147483647) - 1) / 2147483646;
  // Streaks: one value per row, lightly smoothed so they read as drag lines.
  const rows: number[] = [];
  let prev = rnd();
  for (let y = 0; y < size; y++) {
    prev = prev * 0.45 + rnd() * 0.55;
    rows.push(prev);
  }
  const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = ((y + 0.5) / size - 0.5) * 1.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      const body = 1 - Math.pow(r, 2.6);
      const tooth = rows[y] * 0.55 + rnd() * 0.45;
      const v = body - tooth * (0.25 + dry * 0.6);
      const a = smoothstep(0.08, 0.2, v);
      fill.data[(y * size + x) * 4 + 3] = Math.round(a * 245);
    }
  }
  g.putImageData(fill, 0, 0);
  return c;
}

function pathLength(path: Pt[], w: number, h: number): number[] {
  const acc = [0];
  for (let i = 1; i < path.length; i++) {
    const dx = (path[i][0] - path[i - 1][0]) * w;
    const dy = (path[i][1] - path[i - 1][1]) * h;
    acc.push(acc[i - 1] + Math.hypot(dx, dy));
  }
  return acc;
}

/** Point and direction at distance `d` along the path. */
function at(path: Pt[], acc: number[], d: number, w: number, h: number): { x: number; y: number; a: number } {
  let i = 1;
  while (i < acc.length - 1 && acc[i] < d) i++;
  const seg = acc[i] - acc[i - 1] || 1;
  const t = Math.max(0, Math.min(1, (d - acc[i - 1]) / seg));
  const [x0, y0] = path[i - 1];
  const [x1, y1] = path[i];
  return { x: (x0 + (x1 - x0) * t) * w, y: (y0 + (y1 - y0) * t) * h, a: Math.atan2((y1 - y0) * h, (x1 - x0) * w) };
}

/** Catmull-Rom smoothing so hand-placed points read as one gesture. */
export function smooth(points: Pt[], steps = 8): Pt[] {
  if (points.length < 3) return points;
  const out: Pt[] = [];
  const p = [points[0], ...points, points[points.length - 1]];
  for (let i = 1; i < p.length - 2; i++) {
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (k: 0 | 1) =>
        0.5 * (2 * p[i][k] + (-p[i - 1][k] + p[i + 1][k]) * t + (2 * p[i - 1][k] - 5 * p[i][k] + 4 * p[i + 1][k] - p[i + 2][k]) * t2 + (-p[i - 1][k] + 3 * p[i][k] - 3 * p[i + 1][k] + p[i + 2][k]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

/**
 * A painting in progress: paper, then strokes added as the clock moves.
 * `draw(t)` adds whatever the strokes have reached by time `t`.
 */
export class Painting {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private done: number[] = [];
  private lengths: number[][] = [];
  private sprites = new Map<string, HTMLCanvasElement[]>();
  private grain: HTMLCanvasElement;
  private seed = 11;

  /**
   * `paper: false` gives a transparent sheet (for a layer above another
   * painting, e.g. a stencilled wordmark).
   */
  constructor(canvas: HTMLCanvasElement, private strokes: Stroke[], private opts: { paper?: boolean } = {}) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: opts.paper === false })!;
    this.grain = noiseTile(256, 7);
    this.resize();
  }

  /** Sizes the canvas to its box and repaints everything drawn so far. */
  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, Math.round(this.canvas.clientWidth * this.dpr));
    this.h = Math.max(1, Math.round(this.canvas.clientHeight * this.dpr));
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.lengths = this.strokes.map((s) => pathLength(s.path, this.w, this.h));
    const reached = this.done;
    this.done = this.strokes.map(() => 0);
    this.paper();
    // Bring back what was already drawn, at the new size.
    if (reached.length) this.strokes.forEach((s, i) => reached[i] > 0 && this.advance(i, reached[i]));
  }

  private paper(): void {
    const g = this.g;
    if (this.opts.paper === false) {
      g.clearRect(0, 0, this.w, this.h);
      return;
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = PAPER;
    g.fillRect(0, 0, this.w, this.h);
    // Tooth: grain over everything (also dithers any tone shift).
    const pat = g.createPattern(this.grain, 'repeat')!;
    g.globalAlpha = 0.07;
    g.globalCompositeOperation = 'overlay';
    g.fillStyle = pat;
    g.fillRect(0, 0, this.w, this.h);
    // A few long fibres, as in laid paper.
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 0.035;
    g.strokeStyle = '#e8dcc8';
    g.lineWidth = this.dpr;
    for (let i = 0; i < 60; i++) {
      const y = ((i * 97) % 100) / 100 * this.h;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(this.w * 0.3, y + 6 * this.dpr, this.w * 0.7, y - 6 * this.dpr, this.w, y + 2 * this.dpr);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  private spritesFor(s: Stroke): HTMLCanvasElement[] {
    const color = s.erase ? PAPER : s.color;
    const key = `${color}/${s.dry ?? 0.5}`;
    let list = this.sprites.get(key);
    if (!list) {
      list = [0, 1, 2, 3].map((k) => dabSprite(color, s.erase ? 0.15 : s.dry ?? 0.5, (this.seed += 977) + k));
      this.sprites.set(key, list);
    }
    return list;
  }

  /** Stamps stroke `i` from where it got to up to `upTo` (0..1 of its length). */
  private advance(i: number, upTo: number): void {
    const s = this.strokes[i];
    const acc = this.lengths[i];
    const total = acc[acc.length - 1];
    const from = this.done[i] * total;
    const to = upTo * total;
    if (to <= from) return;
    const size = s.width * Math.min(this.w, this.h);
    const gap = Math.max(1, size * 0.12);
    const sprites = this.spritesFor(s);
    const g = this.g;
    g.globalCompositeOperation = 'source-over';
    for (let d = from; d < to; d += gap) {
      const p = at(s.path, acc, d, this.w, this.h);
      // Pressure: the stick lands, presses, then lifts.
      const u = d / total;
      const press = Math.sin(Math.PI * Math.min(1, Math.max(0, u * 1.08)));
      const k = Math.floor((d / gap) % sprites.length);
      const jitter = (Math.sin(d * 0.37) + Math.cos(d * 0.11)) * size * 0.04;
      g.save();
      g.translate(p.x + jitter, p.y - jitter);
      g.rotate(p.a + Math.sin(d * 0.05) * 0.08);
      g.globalAlpha = (s.erase ? 0.9 : 0.5 + press * 0.42) * (0.85 + Math.sin(d * 0.23) * 0.15);
      const len = size * (1.05 + press * 0.25);
      g.drawImage(sprites[k], -len / 2, -size / 2, len, size * (0.55 + press * 0.45));
      g.restore();
    }
    this.done[i] = upTo;
  }

  /** Adds everything the strokes have reached by time `t` (seconds). */
  draw(t: number): void {
    this.strokes.forEach((s, i) => {
      if (t < s.t0 || this.done[i] >= 1) return;
      const p = easeInOut(Math.min(1, (t - s.t0) / Math.max(0.001, s.t1 - s.t0)));
      this.advance(i, p);
    });
  }

  /** Adds a stroke (placed at run time, e.g. under an element on the page). */
  add(stroke: Stroke): void {
    this.strokes.push(stroke);
    this.lengths.push(pathLength(stroke.path, this.w, this.h));
    this.done.push(0);
  }

  /**
   * Keeps only what lies inside `text` (a stencil): whatever was painted
   * outside the letters is cleared. `size` is a fraction of the sheet's
   * height; the text is centred on (cx, cy), in normalised coordinates.
   */
  stencil(text: string, font: string, size: number, cx: number, cy: number): void {
    const g = this.g;
    g.save();
    g.globalCompositeOperation = 'destination-in';
    g.globalAlpha = 1;
    g.fillStyle = '#000';
    g.font = `800 ${Math.round(size * this.h)}px ${font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, cx * this.w, cy * this.h);
    g.restore();
  }

  /** Finishes every stroke at once (skipping the intro, or reduced motion). */
  finish(): void {
    this.strokes.forEach((_, i) => this.advance(i, 1));
  }
}
