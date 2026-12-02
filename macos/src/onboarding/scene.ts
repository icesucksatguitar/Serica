// The opening, as a painting in five passes. Each chapter adds strokes and
// says one thing about Serica; the painting stays as setup's backdrop.
import { smooth, type Pt, type Stroke } from './pastel';

const ULTRAMARINE = '#3552a8';
const PRUSSIAN = '#213d63';
const VIOLET = '#5b4796';
const OCHRE = '#d9a344';
const MADDER = '#c2566a';
const SAP = '#6f9a52';
const TERRACOTTA = '#c0603f';
const CREAM = '#efe4cc';

export interface Chapter {
  t0: number;
  t1: number;
  /** Empty for the first chapter: its title is the painted wordmark. */
  title: string;
  /** One short line under the title. */
  line?: string;
}

/** Seconds. The hand-off to the name field starts at `HANDOFF`. */
export const CHAPTERS: Chapter[] = [
  { t0: 1.4, t1: 4.2, title: '', line: 'A quieter way to use the web' },
  { t0: 4.6, t1: 7.4, title: 'One calm window', line: 'Tabs down the side or across the top' },
  { t0: 7.8, t1: 10.6, title: 'Spaces', line: 'Work, study and home, each with its own tabs' },
  { t0: 11.0, t1: 13.8, title: 'Serica Shields', line: 'Ads and trackers stopped before they load' },
  { t0: 14.2, t1: 16.6, title: 'Yours alone', line: 'Your history and passwords stay on this device' },
];
export const HANDOFF = 16.6;
export const END = 18.2;

/** A rounded rectangle as a path (for the sketched window). */
function rect(x0: number, y0: number, x1: number, y1: number, r: number): Pt[] {
  const pts: Pt[] = [];
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    for (let k = 0; k <= 6; k++) {
      const a = a0 + ((a1 - a0) * k) / 6;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 1.6]);
    }
  };
  arc(x0 + r, y0 + r * 1.6, Math.PI, Math.PI * 1.5);
  arc(x1 - r, y0 + r * 1.6, Math.PI * 1.5, Math.PI * 2);
  arc(x1 - r, y1 - r * 1.6, 0, Math.PI * 0.5);
  arc(x0 + r, y1 - r * 1.6, Math.PI * 0.5, Math.PI);
  pts.push([x0, y0 + r * 1.6]);
  return pts;
}

/** A hand-drawn line: slight wobble, so it reads as drawn, not ruled. */
function line(a: Pt, b: Pt, wobble = 0.004): Pt[] {
  const pts: Pt[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    const w = Math.sin(t * Math.PI * 2.3 + a[0] * 9) * wobble * Math.sin(t * Math.PI);
    pts.push([a[0] + (b[0] - a[0]) * t + w, a[1] + (b[1] - a[1]) * t + w]);
  }
  return pts;
}

export function introStrokes(): Stroke[] {
  const s: Stroke[] = [];
  const add = (path: Pt[], color: string, width: number, t0: number, t1: number, dry = 0.5) => s.push({ path, color, width, t0, t1, dry });

  // 1. The ground: broad, layered sweeps across the whole sheet.
  add(smooth([[-0.08, 0.2], [0.25, 0.13], [0.55, 0.24], [0.8, 0.15], [1.08, 0.22]]), PRUSSIAN, 0.26, 0.3, 1.9, 0.45);
  add(smooth([[-0.08, 0.5], [0.3, 0.6], [0.62, 0.46], [1.08, 0.58]]), ULTRAMARINE, 0.24, 0.7, 2.3, 0.5);
  add(smooth([[-0.08, 0.86], [0.35, 0.8], [0.72, 0.92], [1.08, 0.84]]), VIOLET, 0.22, 1.0, 2.6, 0.55);
  add(smooth([[-0.08, 0.36], [0.2, 0.42], [0.5, 0.34], [0.86, 0.4], [1.08, 0.33]]), PRUSSIAN, 0.14, 1.3, 2.9, 0.6);
  add(smooth([[0.08, 0.7], [0.32, 0.62], [0.6, 0.68], [0.92, 0.6]]), OCHRE, 0.07, 2.0, 3.4, 0.65);
  add(smooth([[0.62, 0.08], [0.78, 0.05], [1.06, 0.12]]), MADDER, 0.08, 2.4, 3.6, 0.6);
  add(smooth([[-0.05, 0.98], [0.3, 0.94], [0.6, 1.0]]), MADDER, 0.07, 2.8, 3.9, 0.65);

  // 2. One calm window: the browser, sketched in cream.
  const W = { x0: 0.31, y0: 0.14, x1: 0.69, y1: 0.56 };
  add(rect(W.x0, W.y0, W.x1, W.y1, 0.012), CREAM, 0.009, 4.6, 6.0, 0.35);
  add(line([0.385, W.y0 + 0.02], [0.385, W.y1 - 0.02]), CREAM, 0.007, 5.8, 6.4, 0.4);
  add(line([0.4, 0.2], [0.67, 0.2]), CREAM, 0.006, 6.2, 6.7, 0.45);
  for (const [k, y] of [0.25, 0.29, 0.33, 0.37].entries()) {
    add(line([0.325, y], [0.37 - k * 0.006, y], 0.002), CREAM, 0.006, 6.4 + k * 0.18, 6.8 + k * 0.18, 0.4);
  }
  add(line([0.42, 0.27], [0.6, 0.27], 0.002), CREAM, 0.005, 6.8, 7.3, 0.55);
  add(line([0.42, 0.31], [0.65, 0.31], 0.002), CREAM, 0.005, 7.0, 7.5, 0.55);

  // 3. Spaces: three patches of colour in the sidebar, and their dots.
  add(smooth([[0.322, 0.25], [0.346, 0.243], [0.372, 0.252]]), OCHRE, 0.03, 7.8, 8.4, 0.35);
  add(smooth([[0.322, 0.29], [0.35, 0.285], [0.37, 0.293]]), MADDER, 0.03, 8.3, 8.9, 0.35);
  add(smooth([[0.322, 0.33], [0.344, 0.326], [0.37, 0.334]]), SAP, 0.03, 8.8, 9.4, 0.35);
  for (const [k, c] of [OCHRE, MADDER, SAP].entries()) {
    const x = 0.335 + k * 0.016;
    add(line([x, 0.5], [x + 0.004, 0.502], 0.001), c, 0.016, 9.3 + k * 0.2, 9.5 + k * 0.2, 0.3);
  }
  // The page takes the colour of the space in use.
  add(smooth([[0.4, 0.45], [0.52, 0.41], [0.67, 0.46]]), OCHRE, 0.06, 9.6, 10.6, 0.7);

  // 4. Serica Shields: a shield on the page; trackers streak in and stop at it.
  const cx = 0.53;
  const cy = 0.36;
  const shield: Pt[] = smooth([
    [cx, cy - 0.075],
    [cx + 0.045, cy - 0.06],
    [cx + 0.05, cy - 0.01],
    [cx + 0.03, cy + 0.04],
    [cx, cy + 0.07],
    [cx - 0.03, cy + 0.04],
    [cx - 0.05, cy - 0.01],
    [cx - 0.045, cy - 0.06],
    [cx, cy - 0.075],
  ]);
  add(shield, CREAM, 0.01, 11.0, 12.0, 0.3);
  const tracks: [Pt, Pt][] = [
    [[0.36, 0.2], [cx - 0.052, cy - 0.03]],
    [[0.74, 0.18], [cx + 0.05, cy - 0.04]],
    [[0.78, 0.44], [cx + 0.045, cy + 0.01]],
    [[0.34, 0.5], [cx - 0.04, cy + 0.035]],
    [[0.6, 0.62], [cx + 0.02, cy + 0.058]],
  ];
  tracks.forEach(([a, b], k) => add(line(a, b, 0.003), TERRACOTTA, 0.008, 12.0 + k * 0.22, 12.5 + k * 0.22, 0.6));

  // 5. Yours alone: a warm glow settles over the window.
  add(smooth([[0.3, 0.58], [0.5, 0.62], [0.7, 0.57]]), OCHRE, 0.05, 14.2, 15.2, 0.7);
  add(smooth([[0.28, 0.1], [0.5, 0.07], [0.72, 0.1]]), MADDER, 0.04, 14.6, 15.6, 0.7);
  return s;
}
