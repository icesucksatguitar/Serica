// tokens.ts must say the same as tokens.css, and the text colours must meet
// WCAG AA on the app background in both themes.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { duration, easing, radius, nativeBackground } from '../../src/ui/tokens';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

// Tests are bundled into a temp folder; npm test runs from rust/.
const css = readFileSync(join(process.cwd(), 'src/ui/tokens.css'), 'utf8');
const [lightBlock, darkBlock] = css.split("html[data-theme='dark'] {");
const value = (block: string, name: string): string => {
  const m = block.match(new RegExp(`${name}:\\s*([^;]+);`));
  assert.ok(m, `${name} is defined`);
  return m[1].trim();
};
/** Resolves var(--x) chains inside one theme block (falling back to light). */
const resolve = (block: string, name: string): string => {
  let v = block.includes(`${name}:`) ? value(block, name) : value(lightBlock, name);
  for (let i = 0; i < 5 && v.startsWith('var('); i++) {
    const inner = v.slice(4, -1);
    v = block.includes(`${inner}:`) ? value(block, inner) : value(lightBlock, inner);
  }
  return v;
};

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('durations match tokens.css', () => {
  for (const [k, ms] of Object.entries(duration)) assert.equal(value(lightBlock, `--dur-${k}`), `${ms}ms`);
});

test('easings match tokens.css', () => {
  for (const [k, e] of Object.entries(easing)) assert.equal(value(lightBlock, `--ease-${k}`), e);
});

test('radii match tokens.css', () => {
  for (const [k, px] of Object.entries(radius)) assert.equal(value(lightBlock, `--radius-${k}`), `${px}px`);
});

test('native background matches --bg-app in both themes', () => {
  assert.equal(resolve(lightBlock, '--bg-app'), nativeBackground.light);
  assert.equal(resolve(darkBlock, '--bg-app'), nativeBackground.dark);
});

for (const [theme, block] of [['light', lightBlock], ['dark', darkBlock]] as const) {
  test(`${theme}: text meets AA on the app, surface and elevated backgrounds`, () => {
    for (const bg of ['--bg-app', '--bg-surface', '--bg-elevated']) {
      const b = resolve(block, bg);
      assert.ok(contrast(resolve(block, '--text-primary'), b) >= 4.5, `primary on ${bg}`);
      assert.ok(contrast(resolve(block, '--text-secondary'), b) >= 4.5, `secondary on ${bg}`);
      assert.ok(contrast(resolve(block, '--text-tertiary'), b) >= 4.5, `tertiary on ${bg}`);
    }
  });
  test(`${theme}: accent text is readable on the accent`, () => {
    assert.ok(contrast(resolve(block, '--accent-text'), resolve(block, '--accent')) >= 4.5);
  });
}

console.log(`\n${passed} passed`);
