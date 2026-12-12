import assert from 'node:assert/strict';
import { normalizeSettings, spaceLookPatch, withSpaceLook } from '../../src/shared/settings';
import type { BrowserSettings } from '../../src/types';
import { hexToOklch } from '../../src/shared/theme';
import { parseThemeFile, THEME_PRESETS, themeFromSettings, themePatch } from '../../src/shared/themeFile';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

test('§5.9 every preset survives its own round trip, and none is purple or indigo', () => {
  for (const p of THEME_PRESETS) {
    assert.deepEqual(parseThemeFile(JSON.stringify(p)), p, p.name);
    const colors = [p.accent, p.background.solid, ...p.background.gradient.stops.map((s) => s.color)];
    for (const c of colors) {
      const o = hexToOklch(c);
      // OKLCH: pure blue #0000ff is hue 264; indigo and purple run from about 270 to 330.
      assert.ok(o.c < 0.03 || o.h < 270 || o.h > 330, `${p.name} ${c} hue ${o.h.toFixed(0)}`);
    }
  }
});

test('§5.9 a theme file is checked: wrong version, bad accent and junk are refused; pictures are dropped', () => {
  assert.equal(parseThemeFile('not json'), null);
  assert.equal(parseThemeFile(JSON.stringify({ 'serica-theme': 2, accent: '#3b6fe0' })), null);
  assert.equal(parseThemeFile(JSON.stringify({ 'serica-theme': 1, accent: 'red' })), null);
  const t = parseThemeFile(JSON.stringify({ 'serica-theme': 1, accent: 'rgb(59 111 224)', radius: -1, uiFont: 'Comic Sans', background: { mode: 'image', image: { file: 'bg-1.png' } }, extra: 1 }))!;
  assert.equal(t.accent, '#3b6fe0');
  assert.equal(t.radius, 0);
  assert.equal(t.uiFont, 'geist');
  assert.equal(t.background.mode, 'theme');
  assert.ok(!('extra' in t));
});

test('§5.9 a theme reaches the open space even when that space has its own background', () => {
  const [ember, paper] = THEME_PRESETS;
  const p = themePatch(ember, [], { a: paper.background, b: paper.background }, 'a');
  assert.deepEqual(p.spaceBackgrounds, { a: ember.background, b: paper.background });
  assert.equal(themePatch(ember, [], { b: paper.background }, 'a').spaceBackgrounds, undefined);
});

test('a theme or accent stays with the space it was picked in', () => {
  const [ember, paper] = THEME_PRESETS;
  const pick = (s: BrowserSettings, id: string, patch: Partial<BrowserSettings>, several = true) => normalizeSettings({ ...s, ...spaceLookPatch(withSpaceLook(s, id), id, several, patch) });
  const start = normalizeSettings({ themeMode: 'dark', accentPreset: 'sage' });
  const s = pick(start, 'a', themePatch(paper, [], {}, 'a'));
  assert.deepEqual([withSpaceLook(s, 'a').themeMode, withSpaceLook(s, 'a').accentCustom, s.spaceBackgrounds.a], ['light', paper.accent, paper.background]);
  const b = withSpaceLook(s, 'b');
  assert.deepEqual([b.themeMode, b.accentPreset, b.cornerRadius, b.homeBackground], ['dark', 'sage', start.cornerRadius, start.homeBackground], 'the other space is untouched');
  assert.equal(withSpaceLook(pick(s, 'b', { themeMode: 'auto' }), 'a').themeMode, 'light', 'light/dark alone is shared, but not over a space with its own');
  assert.equal(withSpaceLook(pick(s, 'a', { themeMode: 'dark' }), 'a').themeMode, 'dark', 'and can still be changed there');
  const one = pick(start, 'a', themePatch(ember, [], {}, 'a'), false);
  assert.deepEqual([one.accentCustom, one.spaceLooks], [ember.accent, {}], 'a single space sets the shared look');
  assert.deepEqual(normalizeSettings({ spaceLooks: { a: { accentPreset: 'nope', junk: 1 }, b: 3 } }).spaceLooks, { a: { accentPreset: 'cobalt' } });
});

test('§5.9 exporting the current look gives a valid version-1 file', () => {
  const s = normalizeSettings({ themeMode: 'dark', cornerRadius: 14, uiFont: 'outfit' });
  const t = themeFromSettings(s, '#2f7556', 'Mine');
  assert.equal(t['serica-theme'], 1);
  assert.deepEqual([t.mode, t.accent, t.radius, t.uiFont], ['dark', '#2f7556', 14, 'outfit']);
});

console.log(`\n${passed} passed`);
