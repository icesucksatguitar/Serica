// Tests for the shared spring model and WAAPI motion layer (`src/ui/motion/`).
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { SPRINGS, springAt, springCss, springSettle } from '../../src/shared/motion';
import { animate, cancelMotion } from '../../src/ui/motion/animate';
import { flip } from '../../src/ui/motion/flip';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('springs start at 0 and come to rest at 1', () => {
  for (const cfg of Object.values(SPRINGS)) {
    assert.equal(springAt(cfg, 0), 0);
    assert.ok(Math.abs(springAt(cfg, springSettle(cfg)) - 1) < 0.002);
  }
});

test('UI springs settle quickly; only drift is slow', () => {
  assert.ok(springSettle(SPRINGS.snap) < 0.45, `snap ${springSettle(SPRINGS.snap)}`);
  assert.ok(springSettle(SPRINGS.glide) < 0.7, `glide ${springSettle(SPRINGS.glide)}`);
  assert.ok(springSettle(SPRINGS.lift) < 0.8, `lift ${springSettle(SPRINGS.lift)}`);
});

test('overshoot stays small enough to read as weight, not wobble', () => {
  for (const [name, cfg] of Object.entries(SPRINGS)) {
    let peak = 0;
    for (let t = 0; t < 2; t += 1 / 240) peak = Math.max(peak, springAt(cfg, t));
    assert.ok(peak < 1.12, `${name} overshoots to ${peak.toFixed(3)}`);
  }
});

test('css easing is a valid linear() ending at 1', () => {
  const { easing, ms } = springCss('glide');
  assert.match(easing, /^linear\(0\.0000, .*, 1\)$/);
  assert.ok(ms > 100 && ms < 1000);
});

function withDomStubs(reduced: boolean, fn: () => void) {
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevMatch = g.matchMedia;
  const prevCs = g.getComputedStyle;
  g.document = { documentElement: { dataset: { reduceMotion: reduced ? 'on' : 'off' } } };
  g.matchMedia = () => ({ matches: reduced });
  g.getComputedStyle = (el: { __computed?: Record<string, string> }) => ({
    getPropertyValue: (k: string) => el.__computed?.[k] ?? '',
  });
  try {
    fn();
  } finally {
    g.document = prevDoc;
    g.matchMedia = prevMatch;
    g.getComputedStyle = prevCs;
  }
}

function makeFakeEl(computed: Record<string, string> = {}) {
  const calls: Array<{ frames: unknown; options: KeyframeAnimationOptions; cancelled: boolean }> = [];
  const el = {
    isConnected: true,
    __computed: computed,
    rect: { left: 0, top: 0, width: 100, height: 32 },
    getBoundingClientRect() {
      return this.rect as DOMRect;
    },
    animate(frames: Keyframe[] | PropertyIndexedKeyframes, options: KeyframeAnimationOptions) {
      const rec = { frames, options, cancelled: false };
      calls.push(rec);
      const anim = {
        playState: 'running' as AnimationPlayState,
        finished: Promise.resolve({} as Animation),
        cancel() {
          rec.cancelled = true;
          this.playState = 'idle';
        },
        finish() {
          this.playState = 'finished';
        },
      };
      return anim as unknown as Animation;
    },
    calls,
  };
  return el;
}

test('animate interrupts running animations from current computed pose', () => {
  withDomStubs(false, () => {
    const el = makeFakeEl({ opacity: '0.45', transform: 'matrix(1, 0, 0, 1, 0, 2)' });
    animate(el as unknown as Element, [{ opacity: 0 }, { opacity: 1 }], { token: 'fast' });
    animate(el as unknown as Element, [{ opacity: 1 }, { opacity: 0 }], { durationMs: 112, ease: 'in' });
    assert.equal(el.calls.length, 2);
    assert.equal(el.calls[0].cancelled, true);
    const secondFrames = el.calls[1].frames as Keyframe[];
    assert.equal(secondFrames[0].opacity, '0.45');
    assert.equal(secondFrames[1].opacity, 0);
    assert.equal(el.calls[1].options.duration, 112);
    cancelMotion(el as unknown as Element);
  });
});

test('animate strips spatial transforms and caps fades to <= 100ms under reduced motion', () => {
  withDomStubs(true, () => {
    const el = makeFakeEl();
    animate(
      el as unknown as Element,
      [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
      { token: 'slow', reduce: 'fade' },
    );
    assert.equal(el.calls.length, 1);
    const frames = el.calls[0].frames as Keyframe[];
    assert.equal('transform' in frames[0], false);
    assert.equal(frames[0].opacity, 0);
    assert.ok((el.calls[0].options.duration as number) <= 100);
  });
});

test('flip measures before/after rects and inverts moved elements', () => {
  withDomStubs(false, () => {
    const a = makeFakeEl();
    const b = makeFakeEl();
    b.rect = { left: 100, top: 0, width: 100, height: 32 };
    const handles = flip([a as unknown as Element, b as unknown as Element], () => {
      b.rect = { left: 200, top: 0, width: 100, height: 32 };
    });
    assert.equal(handles.length, 1);
    assert.equal(a.calls.length, 0);
    assert.equal(b.calls.length, 1);
    const frames = b.calls[0].frames as Keyframe[];
    assert.equal(frames[0].transform, 'translate3d(-100px, 0px, 0)');
    assert.equal(frames[1].transform, 'none');
  });
});

console.log(`\n${passed} passed`);
