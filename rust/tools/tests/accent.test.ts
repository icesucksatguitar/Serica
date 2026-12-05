import assert from 'node:assert/strict';
import { customAccentVars, isAccentHex } from '../../src/shared/accent';
import { contrastRatio, hexToHsl } from '../../src/shared/spaceTheme';
import { normalizeSettings } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('a custom accent keeps its hue and stays readable in both modes', () => {
  for (const hex of ['#1a237e', '#ffeb3b', '#e91e63', '#00bcd4', '#222222', '#f5f5f5', '#3b6fe0']) {
    for (const dark of [false, true]) {
      const v = customAccentVars(hex, dark);
      assert.ok(contrastRatio(v.accent, v.text) >= 3, `${hex} ${dark}: text on accent ${contrastRatio(v.accent, v.text)}`);
      const l = hexToHsl(v.accent).l;
      assert.ok(dark ? l >= 57 : l <= 47, `${hex} ${dark}: lightness ${l}`);
      if (hexToHsl(hex).s > 20) assert.ok(Math.abs(hexToHsl(v.accent).h - hexToHsl(hex).h) < 4, `${hex}: hue kept`);
      assert.match(v.focusRing, /^rgb\(\d+ \d+ \d+ \/ 0\.4/);
    }
  }
});

test('custom accent settings are validated', () => {
  assert.ok(isAccentHex('#A1b2C3') && !isAccentHex('red') && !isAccentHex('#abc'));
  const s = normalizeSettings({ accentPreset: 'custom', accentCustom: '#AABBCC' });
  assert.equal(s.accentPreset, 'custom');
  assert.equal(s.accentCustom, '#aabbcc');
  assert.equal(normalizeSettings({ accentCustom: 'nope' }).accentCustom, undefined);
});

console.log(`${passed} passed`);
