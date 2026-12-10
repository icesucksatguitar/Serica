import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BrowserMetrics, ProcessMetric } from '../../types';

/**
 * Live browser activity: memory and CPU over the last two minutes, from the
 * real process samples (get_browser_metrics). Two charts on one time axis,
 * never one chart with two scales. Each is stacked by what the processes are,
 * in the same colours, so a colour always means the same kind of process.
 */

export const GROUPS = [
  { id: 'pages', label: 'Pages' },
  { id: 'engine', label: 'Web engine & helpers' },
  { id: 'gpu', label: 'Graphics' },
  { id: 'core', label: 'Browser core' },
] as const;
type GroupId = (typeof GROUPS)[number]['id'];
type Split = Record<GroupId, number>;

export interface ActivitySample {
  t: number;
  mem: Split;
  cpu: Split;
  processes: number;
}

const WINDOW_MS = 120_000;
/** Samples further apart than this (the section was closed) break the line. */
const GAP_MS = 4_500;

function groupOf(p: ProcessMetric): GroupId {
  if (p.kind === 'browser') return 'core';
  // A tab's row carries its renderer processes; a renderer no tab claims
  // (a closing tab, a worker) is still page work.
  if (p.kind === 'tab' || p.name === 'Page renderer') return 'pages';
  if (p.name === 'Graphics (GPU)') return 'gpu';
  return 'engine';
}

const zero = (): Split => ({ pages: 0, engine: 0, gpu: 0, core: 0 });
const sum = (s: Split) => s.pages + s.engine + s.gpu + s.core;

export function toSample(m: BrowserMetrics, t: number): ActivitySample {
  const mem = zero();
  const cpu = zero();
  for (const p of m.processes) {
    const g = groupOf(p);
    mem[g] += p.memoryMb;
    cpu[g] += p.cpuPct;
  }
  return { t, mem, cpu, processes: m.processCount };
}

/** Kept between visits to the section, so the chart does not start empty. */
const history: ActivitySample[] = [];
export function pushSample(s: ActivitySample): ActivitySample[] {
  history.push(s);
  while (history.length && history[0].t < s.t - WINDOW_MS - GAP_MS) history.shift();
  return history.slice();
}
export function getHistory(): ActivitySample[] {
  return history.slice();
}

/** A round top for the scale and its step, e.g. 1,830 MB -> 2,000 by 500. */
function niceScale(max: number, ticks = 4): { top: number; step: number } {
  const raw = Math.max(max, 1e-6) / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? 10 * mag;
  return { top: Math.ceil(max / step) * step || step, step };
}

export const fmtMb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(mb >= 10240 ? 1 : 2)} GB` : `${Math.round(mb)} MB`);
const fmtPct = (p: number) => `${p < 10 ? p.toFixed(1) : Math.round(p)}%`;
const ago = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s <= 1 ? 'now' : s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s ago`;
};

const PAD = { l: 68, r: 14, t: 10, b: 6 };

interface PlotProps {
  title: string;
  samples: ActivitySample[];
  pick: (s: ActivitySample) => Split;
  fmt: (v: number) => string;
  floorMax: number;
  width: number;
  height: number;
  now: number;
  hover: number | null;
}

/** One stacked area chart. Index `hover` draws the crosshair. */
const Plot: React.FC<PlotProps> = ({ title, samples, pick, fmt, floorMax, width, height, now, hover }) => {
  const iw = Math.max(1, width - PAD.l - PAD.r);
  const ih = Math.max(1, height - PAD.t - PAD.b);
  const max = Math.max(floorMax, ...samples.map((s) => sum(pick(s))));
  const { top, step } = niceScale(max * 1.08);
  const x = (t: number) => PAD.l + (1 - (now - t) / WINDOW_MS) * iw;
  const y = (v: number) => PAD.t + ih - (v / top) * ih;

  // Runs of samples without a gap; each run is drawn on its own.
  const runs = useMemo(() => {
    const out: ActivitySample[][] = [];
    let cur: ActivitySample[] = [];
    for (const s of samples) {
      if (cur.length && s.t - cur[cur.length - 1].t > GAP_MS) {
        out.push(cur);
        cur = [];
      }
      cur.push(s);
    }
    if (cur.length) out.push(cur);
    return out.filter((r) => r.length > 1);
  }, [samples]);

  const layers = GROUPS.map((g, gi) => {
    const fills: string[] = [];
    const edges: string[] = [];
    for (const run of runs) {
      const lower = run.map((s) => {
        const v = pick(s);
        return GROUPS.slice(0, gi).reduce((a, k) => a + v[k.id], 0);
      });
      const upper = run.map((s, i) => lower[i] + pick(s)[g.id]);
      const topPts = run.map((s, i) => `${x(s.t).toFixed(1)},${y(upper[i]).toFixed(1)}`);
      const botPts = run.map((s, i) => `${x(s.t).toFixed(1)},${y(lower[i]).toFixed(1)}`).reverse();
      fills.push(`M${topPts.join('L')}L${botPts.join('L')}Z`);
      edges.push(`M${topPts.join('L')}`);
    }
    return { g, gi, fill: fills.join(''), edge: edges.join('') };
  });

  const grid: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) grid.push(v);
  const hs = hover !== null ? samples[hover] : null;

  return (
    <svg className="act-plot" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
      <defs>
        <clipPath id={`act-clip-${title.replace(/\W/g, '')}`}>
          <rect x={PAD.l} y={0} width={iw} height={height} />
        </clipPath>
      </defs>
      {grid.map((v) => (
        <g key={v}>
          <line className={v === 0 ? 'act-base' : 'act-grid'} x1={PAD.l} x2={PAD.l + iw} y1={y(v)} y2={y(v)} />
          <text className="act-tick" x={PAD.l - 8} y={y(v)} dy="0.32em" textAnchor="end">
            {fmt(v)}
          </text>
        </g>
      ))}
      <g clipPath={`url(#act-clip-${title.replace(/\W/g, '')})`}>
        {layers.map((l) => (
          <path key={l.g.id} className={`act-fill s${l.gi + 1}`} d={l.fill} />
        ))}
        {layers.map((l) => (
          <path key={l.g.id} className="act-edge" d={l.edge} />
        ))}
        {hs && (
          <>
            <line className="act-cross" x1={x(hs.t)} x2={x(hs.t)} y1={PAD.t} y2={PAD.t + ih} />
            <circle className="act-dot" cx={x(hs.t)} cy={y(sum(pick(hs)))} r={4} />
          </>
        )}
      </g>
    </svg>
  );
};

interface ActivityChartProps {
  samples: ActivitySample[];
}

export const ActivityChart: React.FC<ActivityChartProps> = ({ samples }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The axis ends at the newest sample, so the chart moves with the data.
  useEffect(() => {
    if (samples.length) setNow(samples[samples.length - 1].t);
  }, [samples]);

  const visible = useMemo(() => samples.filter((s) => s.t >= now - WINDOW_MS - GAP_MS), [samples, now]);
  const latest = visible[visible.length - 1];
  const shown = hover !== null && visible[hover] ? visible[hover] : latest;
  const peakMem = visible.reduce((a, s) => Math.max(a, sum(s.mem)), 0);
  const avgCpu = visible.length ? visible.reduce((a, s) => a + sum(s.cpu), 0) / visible.length : 0;

  const iw = Math.max(1, width - PAD.l - PAD.r);
  const indexAt = (clientX: number) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r || !visible.length) return null;
    const t = now - (1 - (clientX - r.left - PAD.l) / iw) * WINDOW_MS;
    let best = 0;
    for (let i = 1; i < visible.length; i++) if (Math.abs(visible[i].t - t) < Math.abs(visible[best].t - t)) best = i;
    return best;
  };

  const tipX = shown && hover !== null ? PAD.l + (1 - (now - shown.t) / WINDOW_MS) * iw : 0;

  return (
    <div className="act">
      <div className="act-stats">
        <div className="act-stat">
          <span className="act-stat-k">Memory in RAM</span>
          <span className="act-stat-v">{latest ? fmtMb(sum(latest.mem)) : '—'}</span>
          <span className="act-stat-s">peak {visible.length ? fmtMb(peakMem) : '—'}</span>
        </div>
        <div className="act-stat">
          <span className="act-stat-k">CPU, % of all cores</span>
          <span className="act-stat-v">{latest ? fmtPct(sum(latest.cpu)) : '—'}</span>
          <span className="act-stat-s">average {visible.length ? fmtPct(avgCpu) : '—'}</span>
        </div>
        <div className="act-stat">
          <span className="act-stat-k">Processes</span>
          <span className="act-stat-v">{latest ? latest.processes : '—'}</span>
          <span className="act-stat-s">sampled every 2 seconds</span>
        </div>
      </div>

      <ul className="act-legend" aria-label="Process kinds">
        {GROUPS.map((g, i) => (
          <li key={g.id}>
            <span className={`act-key s${i + 1}`} aria-hidden="true" />
            <span className="act-legend-name">{g.label}</span>
            <span className="act-legend-v">{shown ? `${fmtMb(shown.mem[g.id])} · ${fmtPct(shown.cpu[g.id])}` : '—'}</span>
          </li>
        ))}
      </ul>

      <div
        ref={boxRef}
        className="act-charts"
        tabIndex={0}
        aria-label="Memory and CPU over the last two minutes. Use the arrow keys to read earlier samples."
        onPointerMove={(e) => setHover(indexAt(e.clientX))}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (!visible.length) return;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const d = e.key === 'ArrowLeft' ? -1 : 1;
            setHover((h) => Math.max(0, Math.min(visible.length - 1, (h ?? visible.length - 1) + d)));
          } else if (e.key === 'Escape') setHover(null);
        }}
      >
        <div className="act-chart-title">Memory in RAM, not shared with other processes</div>
        <Plot title="Memory" samples={visible} pick={(s) => s.mem} fmt={fmtMb} floorMax={256} width={width} height={170} now={now} hover={hover} />
        <div className="act-chart-title">CPU, share of all cores</div>
        <Plot title="CPU" samples={visible} pick={(s) => s.cpu} fmt={fmtPct} floorMax={4} width={width} height={110} now={now} hover={hover} />
        <div className="act-axis" style={{ paddingLeft: PAD.l, paddingRight: PAD.r }} aria-hidden="true">
          <span>2 min ago</span>
          <span>1 min</span>
          <span>now</span>
        </div>

        {shown && hover !== null && (
          <div className={`act-tip${tipX > width / 2 ? ' left' : ''}`} style={{ left: tipX }} role="status">
            <div className="act-tip-time">{ago(now - shown.t)}</div>
            <div className="act-tip-total">
              <strong>{fmtMb(sum(shown.mem))}</strong>
              <strong>{fmtPct(sum(shown.cpu))}</strong>
            </div>
            {GROUPS.slice()
              .reverse()
              .map((g) => (
                <div key={g.id} className="act-tip-row">
                  <span className={`act-tip-key s${GROUPS.indexOf(g) + 1}`} aria-hidden="true" />
                  <span className="act-tip-name">{g.label}</span>
                  <span className="act-tip-v">{fmtMb(shown.mem[g.id])}</span>
                  <span className="act-tip-v">{fmtPct(shown.cpu[g.id])}</span>
                </div>
              ))}
          </div>
        )}
        {!visible.length && <div className="act-empty">Sampling browser processes…</div>}
      </div>
    </div>
  );
};
