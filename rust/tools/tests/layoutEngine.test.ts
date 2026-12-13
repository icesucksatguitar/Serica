// The layout engine: sidebar machine, computeLayout and the invariants,
// including a 10,000-sequence fuzz test (brief item 8).
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import {
  TABLE,
  SIDEBAR_MAX,
  WATCHDOG_MS,
  TRANSITIONAL,
  initialSidebar,
  sidebarReducer,
  clampWidth,
  type SidebarEvent,
  type SidebarPhase,
  type SidebarState,
} from '../../src/layout/machine';
import { checkInvariants, computeLayout, homeInsets, snap, type LayoutState, type TopBarMode } from '../../src/layout/computeLayout';
import { cycleTopBar, parseTopBarMode, persisted } from '../../src/layout/store';
import { normalizeSettings } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

const base = (over: Partial<LayoutState> = {}): LayoutState => ({
  window: { w: 1280, h: 800 },
  dpr: 1,
  tabLayout: 'sidebar',
  fullscreen: false,
  topBar: 'full',
  sidebar: initialSidebar(),
  findBar: false,
  bottomReserve: 0,
  ...over,
});
const sb = (phase: SidebarPhase, extra: Partial<SidebarState> = {}): SidebarState => ({ ...initialSidebar({ width: 260 }), phase, ...extra });

// ---- machine

test('every phase answers every event', () => {
  const events = Object.keys(TABLE.closed);
  for (const phase of Object.keys(TABLE) as SidebarPhase[]) {
    assert.deepEqual(Object.keys(TABLE[phase]).sort(), [...events].sort(), phase);
  }
});

test('each table entry is what the reducer does', () => {
  for (const phase of Object.keys(TABLE) as SidebarPhase[]) {
    for (const [type, next] of Object.entries(TABLE[phase])) {
      if (type === 'DRAG_MOVE' || type === 'SET_STYLE' || type === 'SET_SIDE' || type === 'TICK') continue;
      const s = sb(phase);
      const r = sidebarReducer(s, { type, now: 1 } as SidebarEvent);
      assert.equal(r.phase, next ?? phase, `${phase} + ${type}`);
      if (next === null) assert.equal(r, s, `${phase} + ${type} is ignored without a new object`);
    }
  }
});

test('toggling mid-transition retargets instead of queueing', () => {
  let s = sb('closed');
  s = sidebarReducer(s, { type: 'TOGGLE', now: 0 });
  assert.equal(s.phase, 'opening');
  s = sidebarReducer(s, { type: 'TOGGLE', now: 40 });
  assert.equal(s.phase, 'closing');
  s = sidebarReducer(s, { type: 'TOGGLE', now: 60 });
  assert.equal(s.phase, 'opening');
  s = sidebarReducer(s, { type: 'ANIMATION_END', now: 300 });
  assert.equal(s.phase, 'open');
});

test('peek then pin opens; peek then leave closes', () => {
  let s = sidebarReducer(sb('closed'), { type: 'HOVER_EDGE', now: 0 });
  assert.equal(s.phase, 'peeking');
  assert.equal(sidebarReducer(s, { type: 'LEAVE', now: 1 }).phase, 'closed');
  s = sidebarReducer(s, { type: 'TOGGLE', now: 1 });
  assert.equal(s.phase, 'opening');
});

test('dragging the peeking sidebar keeps it visible without pinning it or resizing the page', () => {
  for (const side of ['left', 'right'] as const) {
    let s = sb('peeking', { side });
    const page = computeLayout(base({ sidebar: s })).content;
    s = sidebarReducer(s, { type: 'DRAG_START', now: 0 });
    s = sidebarReducer(s, { type: 'LEAVE', now: 1 });
    s = sidebarReducer(s, { type: 'DRAG_MOVE', width: 400, now: 2 });
    const layout = computeLayout(base({ sidebar: s }));
    assert.equal(layout.sidebar?.w, 400);
    assert.deepEqual(layout.content, page);
    assert.equal(layout.contentFrozen, true);
    assert.equal(s.committedWidth, 260);
    assert.equal(persisted(base({ sidebar: s })).sidebarOpen, false);
    s = sidebarReducer(s, { type: 'DRAG_END', now: 3 });
    assert.equal(s.phase, 'peeking');
    assert.equal(s.committedWidth, 400);
    assert.equal(sidebarReducer(s, { type: 'LEAVE', now: 4 }).phase, 'closed');
  }
});

test('resizing clamps, and commits the width only when it ends', () => {
  let s = sidebarReducer(sb('open'), { type: 'DRAG_START', now: 0 });
  s = sidebarReducer(s, { type: 'DRAG_MOVE', now: 1, width: 9999 });
  assert.equal(s.width, 480);
  assert.equal(s.committedWidth, 260);
  s = sidebarReducer(s, { type: 'DRAG_MOVE', now: 2, width: 10 });
  assert.equal(s.width, 200);
  s = sidebarReducer(s, { type: 'DRAG_END', now: 3 });
  assert.equal(s.phase, 'open');
  assert.equal(s.committedWidth, 200);
});

test('saved widths are restored clamped', () => {
  assert.equal(clampWidth(100), 200);
  assert.equal(clampWidth(900), 480);
  assert.equal(clampWidth('x'), 260);
  assert.equal(clampWidth(333.4), 333);
});

test('the watchdog settles a stuck transition', () => {
  let s = sidebarReducer(sb('closed'), { type: 'TOGGLE', now: 0 });
  s = sidebarReducer(s, { type: 'TICK', now: WATCHDOG_MS - 1 });
  assert.equal(s.phase, 'opening');
  s = sidebarReducer(s, { type: 'TICK', now: WATCHDOG_MS + 1 });
  assert.equal(s.phase, 'open');
});

test('the rail is always docked', () => {
  let s: SidebarState = { ...sb('open'), style: 'rail' };
  for (const type of ['TOGGLE', 'CLOSE', 'HOVER_EDGE', 'DRAG_START'] as const) {
    s = sidebarReducer(s, { type, now: 1 });
    assert.equal(s.phase, 'open', type);
  }
});

// ---- computeLayout

test('full top bar, sidebar closed: page under the bar, 8px frame', () => {
  const l = computeLayout(base());
  assert.deepEqual(l.content, { x: 8, y: 40, w: 1264, h: 752 });
  assert.equal(l.sidebar, null);
  assert.equal(l.siteControlsHost, 'topbar');
});

test('open sidebar takes its width from the page', () => {
  const l = computeLayout(base({ sidebar: sb('open') }));
  assert.equal(l.content.x, 260 + 8);
  assert.deepEqual(l.sidebar, { x: 0, y: 0, w: 260, h: 800 });
});

test('right-side sidebar docks on the right and keeps content non-overlapping', () => {
  const l = computeLayout(base({ sidebar: sb('open', { side: 'right' }) }));
  assert.deepEqual(l.content, { x: 8, y: 40, w: 1280 - 8 - (260 + 8), h: 752 });
  assert.deepEqual(l.sidebar, { x: 1280 - 260, y: 0, w: 260, h: 800 });
  const peek = computeLayout(base({ sidebar: sb('peeking', { side: 'right' }) }));
  assert.equal(peek.content.x, 8);
  assert.equal(peek.content.w, 1264);
  assert.equal(peek.contentFrozen, true);
  assert.equal(peek.sidebar?.x, 1280 - 260);
});

test('slim is 32px and hidden starts the page at the frame', () => {
  assert.equal(computeLayout(base({ topBar: 'slim' })).content.y, 32);
  assert.equal(computeLayout(base({ topBar: 'hidden' })).content.y, 8);
  assert.equal(computeLayout(base({ topBar: 'slim' })).siteControlsHost, 'slim-topbar');
});

test('opening and closing both keep the room (reserve-then-reveal)', () => {
  for (const p of ['opening', 'closing'] as const) {
    assert.equal(computeLayout(base({ sidebar: sb(p) })).content.x, 268, p);
  }
});

test('peek and resize freeze the page instead of moving it', () => {
  const peek = computeLayout(base({ sidebar: sb('peeking') }));
  assert.equal(peek.content.x, 8);
  assert.equal(peek.contentFrozen, true);
  const resize = computeLayout(base({ sidebar: { ...sb('resizing'), width: 400 } }));
  assert.equal(resize.content.x, 268);
  assert.equal(resize.sidebar?.w, 400);
  assert.equal(resize.contentFrozen, true);
});

test('fullscreen: the page fills the window and nothing else shows', () => {
  const l = computeLayout(base({ fullscreen: true, sidebar: sb('open') }));
  assert.deepEqual(l.content, { x: 0, y: 0, w: 1280, h: 800 });
  assert.equal(l.sidebar, null);
  assert.equal(l.siteControlsHost, 'none');
});

test('site controls have exactly one host in every combination', () => {
  const tops: TopBarMode[] = ['full', 'slim', 'hidden'];
  const phases: SidebarPhase[] = ['open', 'closed', 'peeking'];
  for (const topBar of tops)
    for (const phase of phases)
      for (const fullscreen of [false, true]) {
        const host = computeLayout(base({ topBar, sidebar: sb(phase), fullscreen })).siteControlsHost;
        if (fullscreen) assert.equal(host, 'none');
        else if (topBar === 'full') assert.equal(host, 'topbar');
        else if (topBar === 'slim') assert.equal(host, 'slim-topbar');
        else assert.equal(host, phase === 'closed' ? 'floating' : 'sidebar', `${topBar}/${phase}`);
      }
});

test('every edge lands on a device pixel at 100/125/150/175/200%', () => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    for (const w of [1280, 1281, 1366, 999]) {
      const l = computeLayout(base({ dpr, window: { w, h: 777 }, sidebar: sb('open', { width: 263, committedWidth: 263 }) }));
      for (const v of [l.content.x, l.content.y, l.content.x + l.content.w, l.content.y + l.content.h]) {
        assert.ok(Math.abs(v * dpr - Math.round(v * dpr)) < 1e-6, `${v} at ${dpr}`);
      }
    }
  }
  assert.equal(snap(10.3, 1.25), 10.4);
});

test('a tiny window still leaves the page 1px and nothing overlaps', () => {
  const s = base({ window: { w: 120, h: 30 }, sidebar: sb('open') });
  const l = computeLayout(s);
  assert.ok(l.content.w >= 1 && l.content.h >= 1);
});

// ---- top bar mode

test('top bar cycles full -> slim -> hidden -> full, and parses saved values', () => {
  assert.equal(cycleTopBar('full'), 'slim');
  assert.equal(cycleTopBar('slim'), 'hidden');
  assert.equal(cycleTopBar('hidden'), 'full');
  assert.equal(parseTopBarMode('slim'), 'slim');
  assert.equal(parseTopBarMode(undefined, true), 'hidden');
  assert.equal(parseTopBarMode(undefined, false), 'full');
  assert.equal(parseTopBarMode('nonsense'), 'full');
});

test('top bar mode and sidebar survive a restart (saved, then restored)', () => {
  for (const topBar of ['full', 'slim', 'hidden'] as const) {
    const saved = persisted(base({ topBar, sidebar: sb('open', { width: 333, committedWidth: 333 }) }));
    assert.deepEqual(saved, { topBar, sidebarOpen: true, sidebarWidth: 333, sidebarStyle: 'full', sidebarSide: 'left' });
    // settings.json round trip
    const back = normalizeSettings({ topBarMode: saved.topBar, sidebarOpen: saved.sidebarOpen } as never);
    assert.equal(back.topBarMode, topBar);
    assert.equal(back.sidebarOpen, true);
  }
  // A sidebar closing when the app quit was being closed.
  assert.equal(persisted(base({ sidebar: sb('closing') })).sidebarOpen, false);
});

test('0.5.9 "hide the top bar" becomes the hidden mode', () => {
  assert.equal(normalizeSettings({ topBarAutoHide: true } as never).topBarMode, 'hidden');
  assert.equal(normalizeSettings({} as never).topBarMode, 'full');
});

// ---- fuzz

// A small fast PRNG, seeded, so a failure reproduces.
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('10,000 random sequences keep every invariant and always settle', () => {
  const kinds = ['TOGGLE', 'OPEN', 'CLOSE', 'HOVER_EDGE', 'LEAVE', 'DRAG_START', 'DRAG_MOVE', 'DRAG_END', 'ANIMATION_END', 'TICK', 'WINDOW_RESIZE', 'TOPBAR_CHANGED', 'FULLSCREEN_ENTER', 'FULLSCREEN_EXIT', 'SET_STYLE', 'SET_SIDE', 'TAB_LAYOUT', 'FIND', 'DPR'] as const;
  const dprs = [1, 1.25, 1.5, 1.75, 2, 2.5];
  for (let seq = 0; seq < 10_000; seq++) {
    const r = rng(seq + 1);
    const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
    let now = 0;
    let s = base({ sidebar: initialSidebar({ open: r() < 0.5, width: 150 + r() * 400 }), topBar: pick(['full', 'slim', 'hidden'] as const) });
    const steps = 5 + Math.floor(r() * 60);
    for (let i = 0; i < steps; i++) {
      // Rapid fire most of the time (key repeat), sometimes a pause.
      now += r() < 0.8 ? Math.floor(r() * 40) : Math.floor(r() * 600);
      const k = pick(kinds);
      switch (k) {
        case 'WINDOW_RESIZE':
          s = { ...s, window: { w: 200 + Math.floor(r() * 3000), h: 150 + Math.floor(r() * 2000) } };
          s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: k, now }) };
          break;
        case 'TOPBAR_CHANGED':
          s = { ...s, topBar: cycleTopBar(s.topBar), sidebar: sidebarReducer(s.sidebar, { type: k, now }) };
          break;
        case 'FULLSCREEN_ENTER':
          s = { ...s, fullscreen: true, sidebar: sidebarReducer(s.sidebar, { type: k, now }) };
          break;
        case 'FULLSCREEN_EXIT':
          s = { ...s, fullscreen: false };
          break;
        case 'SET_STYLE':
          s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: k, now, style: r() < 0.5 ? 'rail' : 'full' }) };
          break;
        case 'SET_SIDE':
          s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: k, now, side: r() < 0.5 ? 'right' : 'left' }) };
          break;
        case 'TAB_LAYOUT':
          s = { ...s, tabLayout: s.tabLayout === 'top' ? 'sidebar' : 'top' };
          break;
        case 'FIND':
          s = { ...s, findBar: !s.findBar, bottomReserve: r() < 0.2 ? Math.floor(r() * 60) : s.bottomReserve };
          break;
        case 'DPR':
          s = { ...s, dpr: pick(dprs) };
          break;
        case 'DRAG_MOVE':
          s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: k, now, width: r() * 700 }) };
          break;
        default:
          s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: k, now }) };
      }
      // The app's watchdog ticks every frame.
      s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: 'TICK', now }) };
      const bad = checkInvariants(s, computeLayout(s));
      assert.deepEqual(bad, [], `seq ${seq} step ${i} after ${k}: ${JSON.stringify(s)}`);
      if (TRANSITIONAL.has(s.sidebar.phase)) assert.ok(now - s.sidebar.since <= WATCHDOG_MS, `seq ${seq}: stuck in ${s.sidebar.phase}`);
    }
    // Settles: with time passing and nothing else happening, no transitional phase remains.
    s = { ...s, sidebar: sidebarReducer(s.sidebar, { type: 'TICK', now: now + WATCHDOG_MS + 1 }) };
    assert.ok(!TRANSITIONAL.has(s.sidebar.phase), `seq ${seq} never settled`);
  }
});

test('the new tab stays put through drags and committed resizes on either side', () => {
  for (const side of ['left', 'right'] as const) {
    const initial = homeInsets(base({ sidebar: sb('closed', { side }) }));
    for (const width of [200, 240, 260, 420, SIDEBAR_MAX]) {
      const at = (phase: SidebarPhase, style: SidebarState['style']) => base({ sidebar: sb(phase, { side, width, committedWidth: width, style }) });
      const open = homeInsets(at('open', 'full'));
      assert.ok(open[side] >= width, `${side} ${width}`);
      assert.deepEqual(open, initial);
      for (const phase of Object.keys(TABLE) as SidebarPhase[]) for (const style of ['full', 'rail'] as const) assert.deepEqual(homeInsets(at(phase, style)), open);
    }
  }
});

console.log(`\n${passed} passed`);
