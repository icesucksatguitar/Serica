// §5.2: OKLCH conversions and the accent-generated palette.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { appearanceVars, backgroundLayers, buildPalette, formatColor, hexToOklch, msToNextSwitch, oklchToHex, parseColor, scheduledDark } from '../../src/shared/theme';
import { contrastRatio, hslToHex } from '../../src/shared/spaceTheme';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

const channels = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const near = (a: string, b: string, tol: number) => channels(a).every((v, i) => Math.abs(v - channels(b)[i]) <= tol);

test('hex -> OKLCH -> hex round-trips', () => {
  for (const hex of ['#000000', '#ffffff', '#3b6fe0', '#9e4156', '#52a882', '#f5a524', '#111214', '#7f7f7f']) {
    assert.ok(near(oklchToHex(hexToOklch(hex)), hex, 1), hex);
  }
});

test('out-of-gamut colours keep their lightness and hue, losing chroma', () => {
  const out = hexToOklch(oklchToHex({ l: 0.7, c: 0.4, h: 150 }));
  assert.ok(Math.abs(out.l - 0.7) < 0.01 && Math.abs(out.h - 150) < 3, JSON.stringify(out));
});

test('the ramp keeps the tokens.css lightness steps', () => {
  const ramps = {
    dark: ['#111214', '#18191b', '#212225', '#27292d', '#2e3035', '#363a3f', '#43474e', '#5a6069', '#696f78', '#8b9099', '#b0b4ba', '#edeef0'],
    light: ['#fcfcfd', '#f8f9fa', '#f0f1f3', '#e8eaed', '#e1e3e7', '#d9dce1', '#cdd1d7', '#b8bdc5', '#8a9099', '#6b717a', '#5d636c', '#1c2024'],
  };
  for (const accent of ['#808080', '#3b6fe0', '#c0392b']) {
    for (const mode of ['dark', 'light'] as const) {
      const v = buildPalette(accent, mode === 'dark').vars;
      ramps[mode].forEach((hex, i) => assert.ok(Math.abs(hexToOklch(v[`--gray-${i + 1}`]).l - hexToOklch(hex).l) < 0.006, `${accent} ${mode} gray-${i + 1}`));
    }
  }
});

test('text and accent read at AA on every ground, for any accent, in both modes', () => {
  for (const dark of [false, true]) {
    for (let h = 0; h < 360; h += 30) {
      for (const l of [8, 30, 50, 70, 92]) {
        const { vars } = buildPalette(hslToHex(h, 90, l), dark);
        const grounds = [vars['--gray-1'], vars['--gray-2'], vars['--bg-elevated']];
        for (const k of ['--text-primary', '--text-secondary', '--text-tertiary', '--accent']) {
          for (const g of grounds) assert.ok(contrastRatio(vars[k], g) >= 4.5, `${k} on ${g} (${dark ? 'dark' : 'light'}, h${h} l${l}): ${contrastRatio(vars[k], g).toFixed(2)}`);
        }
        assert.ok(contrastRatio(vars['--accent'], vars['--accent-text']) >= 4.5, `accent text h${h} l${l}`);
      }
    }
  }
});

test('adjusted only when the pick had to move', () => {
  assert.equal(buildPalette('#2456c8', false).adjusted, false);
  assert.equal(buildPalette('#ffe680', false).adjusted, true);
  assert.equal(buildPalette('#0a1a40', true).adjusted, true);
});

test('hover and pressed step away from the ground', () => {
  const l = buildPalette('#2456c8', false).vars;
  assert.ok(hexToOklch(l['--accent-hover']).l < hexToOklch(l['--accent']).l);
  assert.ok(hexToOklch(l['--accent-pressed']).l < hexToOklch(l['--accent-hover']).l);
  const d = buildPalette('#2456c8', true).vars;
  assert.ok(hexToOklch(d['--accent-hover']).l > hexToOklch(d['--accent']).l);
});

test('§5.1 scheduled: dark from the dark time to the light time', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 10, h, m, 0, 0);
  const day = { light: '07:00', dark: '19:00' };
  assert.equal(scheduledDark(day, at(6, 59)), true);
  assert.equal(scheduledDark(day, at(7)), false);
  assert.equal(scheduledDark(day, at(18, 59)), false);
  assert.equal(scheduledDark(day, at(19)), true);
  assert.equal(scheduledDark(day, at(23, 30)), true);
  // A dark stretch inside one day (light at night): 09:00-17:00 dark.
  const inverted = { light: '17:00', dark: '09:00' };
  assert.equal(scheduledDark(inverted, at(12)), true);
  assert.equal(scheduledDark(inverted, at(20)), false);
  assert.equal(msToNextSwitch(day, at(18, 30)), 30 * 60_000);
  assert.equal(msToNextSwitch(day, at(19)), 12 * 60 * 60_000);
  assert.equal(msToNextSwitch(day, at(23)), 8 * 60 * 60_000);
});

test('§5.2 colour text: hex, rgb() and oklch() in, any format out', () => {
  assert.equal(parseColor('#3B6FE0'), '#3b6fe0');
  assert.equal(parseColor('3b6fe0'), '#3b6fe0');
  assert.equal(parseColor('#abc'), '#aabbcc');
  assert.equal(parseColor('rgb(59, 111, 224)'), '#3b6fe0');
  assert.equal(parseColor('rgb(59 111 224)'), '#3b6fe0');
  assert.equal(parseColor('rgb(300 0 0)'), null);
  assert.equal(parseColor('nonsense'), null);
  for (const fmt of ['hex', 'rgb', 'oklch'] as const) {
    const back = parseColor(formatColor('#3b6fe0', fmt))!;
    assert.ok(near(back, '#3b6fe0', 1), `${fmt}: ${formatColor('#3b6fe0', fmt)} -> ${back}`);
  }
  assert.ok(parseColor('oklch(0.6 0.15 260)')!.startsWith('#'));
  assert.equal(parseColor('oklch(160% 0.1 20)'), null);
});

test('§5.4 surfaces are solid and the small radii follow the large one', () => {
  const look = (dark: boolean, radius = 10) =>
    appearanceVars({ accent: '#3b6fe0', dark, background: 'none', backgroundBlur: 0, backgroundColors: [], radius, uiFont: 'geist', monoFont: 'geist' }).vars;
  for (const k of ['--surface', '--bg-sidebar', '--theme-surface']) assert.equal(look(true)[k], 'var(--bg-elevated)');
  const r = look(true);
  assert.deepEqual([r['--radius-sm'], r['--radius-md'], r['--radius-lg'], r['--radius-xl']], ['4px', '6px', '10px', '14px']);
  assert.equal(look(true, 0)['--radius-xl'], '0px');
});

test('a backdrop follows light and dark mode, and stays readable in both', () => {
  for (const solid of ['#1c120d', '#5c2a12', '#0a0f1a', '#1a4838', '#f3eee4', '#ff0000', '#808080', '#000000', '#ffffff'])
    for (const dark of [true, false]) {
      const [c] = backgroundLayers({ mode: 'solid', solid, gradient: { type: 'linear', angle: 0, stops: [] }, image: { file: '', dim: 0, blur: 0 } }, dark).colors;
      const ink = buildPalette('#3b6fe0', dark).vars['--text-primary'];
      assert.ok(contrastRatio(ink, c) >= 4.5, `${solid} ${dark ? 'dark' : 'light'} -> ${c} ${contrastRatio(ink, c)}`);
    }
});

console.log(`\n${passed} passed`);
