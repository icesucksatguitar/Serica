// Tests for the shared spring model.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { SPRINGS, springAt, springCss, springSettle } from '../../src/shared/motion';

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

console.log(`\n${passed} passed`);
