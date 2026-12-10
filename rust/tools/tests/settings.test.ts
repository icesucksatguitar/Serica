// Tests for Phase 6 Settings routing, search highlighting, shortcuts conflict detection, and normalization.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import {
  buildSettingsUrl,
  isSettingsUrl,
  parseSettingsUrl,
  searchSettingsRows,
  splitHighlightSegments,
} from '../../src/components/settings/settingsData';
import {
  effectiveShortcut,
  findShortcutConflict,
  formatKeyEventCombo,
  matchesShortcut,
  normalizeCombo,
} from '../../src/shared/shortcuts';
import { ACCENT_PRESETS, normalizeSettings, textScaleToPx } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('settings internal URLs parse and build cleanly', () => {
  assert.equal(isSettingsUrl('browser://settings'), true);
  assert.equal(isSettingsUrl('serica://settings/performance'), true);
  assert.equal(isSettingsUrl('serica://newtab'), false);
  assert.equal(parseSettingsUrl('browser://settings/performance'), 'performance');
  assert.equal(parseSettingsUrl('serica://settings/privacy'), 'privacy');
  assert.equal(parseSettingsUrl('serica://settings/unknown'), 'general');
  assert.equal(buildSettingsUrl('general'), 'serica://settings');
  assert.equal(buildSettingsUrl('performance'), 'serica://settings/performance');
});

test('settings search filters matching rows and highlights tokens', () => {
  const perfHits = searchSettingsRows('hardware accel');
  assert.ok(perfHits.some((r) => r.id === 'performance.hwAccel'));

  const qolHits = searchSettingsRows('clipboard');
  assert.ok(qolHits.some((r) => r.id === 'search.qol.clipboardUrl'));

  assert.deepEqual(searchSettingsRows('nonexistent_setting_xyz'), []);

  const segs = splitHighlightSegments('Use hardware acceleration when available', 'accel');
  assert.ok(segs.some((s) => s.hit && s.text.toLowerCase() === 'accel'));
});

test('shortcut rebinding, normalization, and conflict detection work cleanly', () => {
  assert.equal(normalizeCombo('mod + shift + a'), 'Ctrl+Shift+A');
  assert.equal(effectiveShortcut('open-settings'), 'Ctrl+,');
  assert.equal(effectiveShortcut('open-settings', { 'open-settings': 'Ctrl+Alt+S' }), 'Ctrl+Alt+S');

  // Rebinding open-settings to Ctrl+H conflicts with history
  const conflict = findShortcutConflict('Ctrl+H', 'open-settings');
  assert.equal(conflict?.id, 'history');
  assert.equal(findShortcutConflict('Ctrl+Alt+S', 'open-settings'), null);

  const evt = formatKeyEventCombo({ key: 't', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true });
  assert.equal(evt, 'Ctrl+Shift+T');
  assert.equal(
    matchesShortcut({ key: 'h', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'history'),
    true
  );
  assert.equal(
    matchesShortcut(
      { key: 'y', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },
      'history',
      { history: 'Ctrl+Shift+Y' }
    ),
    true
  );
});

test('Phase 6 settings keys normalize and preserve safe defaults', () => {
  const s = normalizeSettings({
    tabSleepMinutes: 5,
    neverSleepSites: ['https://meet.google.com/abc', 'example.com'],
    hardwareAcceleration: false,
    smoothScrolling: false,
    preloadMode: 'aggressive',
    startupBehavior: 'newtab',
    accentPreset: 'sage',
    sidebarPosition: 'right',
    interfaceDensity: 'compact',
    tabHoverPreviews: false,
    searchSuggestions: false,
    closeTabFocus: 'recent',
  });
  assert.equal(s.tabSleepMinutes, 5);
  assert.deepEqual(s.neverSleepSites, ['example.com', 'meet.google.com']);
  assert.equal(s.hardwareAcceleration, false);
  assert.equal(s.smoothScrolling, false);
  assert.equal(s.preloadMode, 'aggressive');
  assert.equal(s.startupBehavior, 'newtab');
  assert.equal(s.accentPreset, 'sage');
  assert.equal(s.sidebarPosition, 'right');
  assert.equal(s.interfaceDensity, 'compact');
  assert.equal(s.tabHoverPreviews, false);
  assert.equal(s.searchSuggestions, false);
  assert.equal(s.closeTabFocus, 'recent');
  assert.ok(ACCENT_PRESETS.sage.label === 'Sage');
});

test('B5: text size is whole px 12–24, saved as px / 16, old steps migrate', () => {
  assert.equal(textScaleToPx(1), 16);
  assert.equal(textScaleToPx(0.9), 14);
  assert.equal(textScaleToPx(1.1), 18);
  assert.equal(textScaleToPx(1.25), 20);
  assert.equal(textScaleToPx(5), 24);
  assert.equal(textScaleToPx(0.2), 12);
  assert.equal(textScaleToPx('big'), 16);
  assert.equal(normalizeSettings({ textScale: 0.9 }).textScale, 14 / 16);
  assert.equal(normalizeSettings({ textScale: 13 / 16 }).textScale, 13 / 16);
  assert.equal(normalizeSettings({}).textScale, 1);
});

console.log(`\n${passed} passed`);
