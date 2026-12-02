// Tests for the theme palette: neutral defaults and readable text in both modes.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { computeThemePalette, contrastRatio, getDefaultSpaceTheme, hexToHsl, SPACE_THEME_PRESETS } from '../../src/shared/spaceTheme';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

const solid = (c: string) => (c.startsWith('#') ? c : '#000000');

test('every space starts on Graphite', () => {
  for (const id of ['space-study', 'space-work', 'space-leisure', 'space-abc123']) {
    const t = getDefaultSpaceTheme(id);
    const graphite = SPACE_THEME_PRESETS.find((p) => p.id === 'graphite')!.theme;
    assert.deepEqual(t.points.map((p) => p.color), graphite.points.map((p) => p.color), id);
  }
});

test('the default ground has no green cast', () => {
  for (const mode of ['dark', 'light'] as const) {
    const p = computeThemePalette({ ...getDefaultSpaceTheme('space-study'), mode }, mode === 'dark');
    for (const c of [p.bgApp, p.surfaceSolid, p.surfaceHover]) {
      const { h, s } = hexToHsl(c);
      assert.ok(s < 12 || h < 90 || h > 200, `${mode} ${c} is tinted green (h ${h}, s ${s})`);
    }
  }
});

test('light surfaces are off-white, never pure white', () => {
  const p = computeThemePalette({ ...getDefaultSpaceTheme('space-study'), mode: 'light' }, false);
  for (const c of [p.bgApp, p.surfaceSolid, p.bgCard]) {
    assert.notEqual(c.toUpperCase(), '#FFFFFF');
    assert.ok(hexToHsl(c).l < 98, `${c} is too bright`);
  }
  // The raised surface still sits above the ground.
  assert.ok(hexToHsl(p.surfaceSolid).l > hexToHsl(p.bgApp).l, 'surface not above ground');
});

test('text meets AA on ground and surface for every preset, in both modes', () => {
  // Switching Light/Dark keeps a space's colours, so every preset has to
  // read well on either side.
  for (const preset of SPACE_THEME_PRESETS) {
    for (const mode of ['dark', 'light'] as const) {
      const p = computeThemePalette({ ...preset.theme, mode }, mode === 'dark');
      for (const bg of [p.bgApp, solid(p.surfaceSolid)]) {
        assert.ok(contrastRatio(p.fg, bg) >= 7, `${preset.id}/${mode} fg ${contrastRatio(p.fg, bg).toFixed(2)}`);
        assert.ok(contrastRatio(p.fgMuted, bg) >= 4.5, `${preset.id}/${mode} muted ${contrastRatio(p.fgMuted, bg).toFixed(2)}`);
      }
    }
  }
});

test('a dark theme switched to light gets a light ground, not grey', () => {
  for (const preset of SPACE_THEME_PRESETS.filter((p) => p.theme.mode === 'dark')) {
    const p = computeThemePalette({ ...preset.theme, mode: 'light' }, false);
    assert.ok(hexToHsl(p.bgApp).l >= 85, `${preset.id} light ground ${p.bgApp}`);
  }
  for (const preset of SPACE_THEME_PRESETS.filter((p) => p.theme.mode === 'light')) {
    const p = computeThemePalette({ ...preset.theme, mode: 'dark' }, true);
    assert.ok(hexToHsl(p.bgApp).l <= 22, `${preset.id} dark ground ${p.bgApp}`);
  }
});

console.log(`\n${passed} passed`);
