// Tests for Phase 6 Settings routing, search highlighting, shortcuts conflict detection, and normalization.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import {
  ROW_KEYS,
  SETTINGS_SECTIONS,
  buildSettingsUrl,
  isRowChanged,
  isSettingsUrl,
  parseSettingsUrl,
  resetPatch,
  rowSection,
  searchSettingsRows,
  sectionRows,
  settingsAnchorRow,
  splitHighlightSegments,
  undoPatch,
} from '../../src/components/settings/settingsData';
import {
  effectiveShortcut,
  findShortcutConflict,
  formatKeyEventCombo,
  matchesShortcut,
  normalizeCombo,
} from '../../src/shared/shortcuts';
import { ACCENT_PRESETS, applySettingsPatch, migrateSpacePalettes, normalizeSettings, textScaleToPx } from '../../src/shared/settings';
import { SPACE_THEME_PRESETS } from '../../src/shared/spaceTheme';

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

test('§4.2: rail order, and every row lives in a section on the rail', () => {
  assert.deepEqual(
    SETTINGS_SECTIONS.map((s) => s.label),
    ['General', 'Appearance', 'Sidebar & tabs', 'Privacy & Shields', 'AI', 'Media', 'Extensions', 'Performance', 'Keyboard', 'About']
  );
  const ids = new Set(SETTINGS_SECTIONS.map((s) => s.id));
  for (const id of Object.keys(ROW_KEYS)) assert.ok(ids.has(rowSection(id)), id);
  assert.equal(rowSection('search.engine'), 'general');
  assert.equal(rowSection('media.pip'), 'media');
  assert.equal(parseSettingsUrl('serica://settings/search'), 'general');
});

test('§4.2: deep links name a row, with or without its section', () => {
  assert.equal(settingsAnchorRow('serica://settings/appearance#accent'), 'appearance.accent');
  assert.equal(settingsAnchorRow('serica://settings/general#engine'), 'search.engine');
  assert.equal(settingsAnchorRow('serica://settings#pip'), 'media.pip');
  assert.equal(settingsAnchorRow('serica://settings/appearance#textscale'), 'appearance.textScale');
  assert.equal(settingsAnchorRow('serica://settings/appearance'), null);
  assert.equal(settingsAnchorRow('serica://settings/appearance#nothing-here'), null);
  assert.equal(parseSettingsUrl('serica://settings/appearance#accent'), 'appearance');
});

test('§4.2: changed-from-default, reset and undo', () => {
  const base = normalizeSettings({});
  assert.equal(Object.keys(ROW_KEYS).some((id) => isRowChanged(base, id)), false, 'defaults show no dots');

  const s = normalizeSettings({ searchEngine: 'kagi', textScale: 1.25, searchBarQol: { tabSearch: false }, mcpServerEnabled: true });
  assert.equal(isRowChanged(s, 'search.engine'), true);
  assert.equal(isRowChanged(s, 'appearance.textScale'), true);
  assert.equal(isRowChanged(s, 'search.qol.tabSearch'), true);
  assert.equal(isRowChanged(s, 'search.qol.commands'), false);
  assert.equal(isRowChanged(s, 'ai.mcp'), true);

  const patch = resetPatch(s, ['search.qol.tabSearch', 'search.engine', 'ai.mcp']);
  assert.equal(patch.searchEngine, 'google');
  assert.equal(patch.mcpServerEnabled, false);
  assert.equal((patch.searchBarQol as Record<string, boolean>).tabSearch, true);
  const after = normalizeSettings({ ...s, ...patch });
  assert.equal(isRowChanged(after, 'search.qol.tabSearch'), false);
  assert.equal(isRowChanged(after, 'search.engine'), false);

  const undo = undoPatch(s, patch);
  assert.equal(undo.searchEngine, 'kagi');
  assert.equal(undo.mcpServerEnabled, true);
  assert.equal(normalizeSettings({ ...after, ...undo }).searchEngine, 'kagi');

  const accent = resetPatch(normalizeSettings({ accentPreset: 'custom', accentCustom: '#123456' }), ['appearance.accent']);
  assert.deepEqual(accent, { accentPreset: 'cobalt', accentCustom: null });

  assert.ok(sectionRows('general').includes('search.engine'));
  assert.ok(sectionRows('media').includes('media.pip'));
});

test('§4.1/§4.3: new keys normalize', () => {
  assert.equal(normalizeSettings({}).homeSolar, false);
  assert.equal(normalizeSettings({ homeSolar: true }).homeSolar, true);
  assert.deepEqual(normalizeSettings({}).pinnedExtensions, []);
  assert.deepEqual(normalizeSettings({ pinnedExtensions: ['b', 'a', 'b', 3, ''] }).pinnedExtensions, ['b', 'a']);
});


import { autoSummaryAllowed, isBankingHost } from '../../src/shared/pageSummary';
test('§4.5 AI settings default and normalize', () => {
  const d = normalizeSettings({});
  assert.equal(d.preferredAi, 'claude');
  assert.equal(d.pageSummaryMode, 'click');
  assert.equal(d.preferredAiUrl, '');
  const n = normalizeSettings({ preferredAi: 'ollama', pageSummaryMode: 'auto', preferredAiUrl: 'https://chat.example.com/' });
  assert.equal(n.preferredAi, 'ollama');
  assert.equal(n.pageSummaryMode, 'auto');
  assert.equal(n.preferredAiUrl, 'https://chat.example.com/');
  const bad = normalizeSettings({ preferredAi: 'x', pageSummaryMode: 'always', preferredAiUrl: 'javascript:alert(1)' });
  assert.equal(bad.preferredAi, 'claude');
  assert.equal(bad.pageSummaryMode, 'click');
  assert.equal(bad.preferredAiUrl, '');
});

test('§4.5 automatic summaries skip file, private and banking pages', () => {
  assert.equal(autoSummaryAllowed('https://en.wikipedia.org/wiki/Tea', false), true);
  assert.equal(autoSummaryAllowed('file:///C:/notes.txt', false), false);
  assert.equal(autoSummaryAllowed('serica://settings', false), false);
  assert.equal(autoSummaryAllowed('https://en.wikipedia.org/wiki/Tea', true), false);
  for (const h of ['www.paypal.com', 'secure.chase.com', 'netbanking.hdfcbank.com', 'www.icicibank.com', 'online.bank.example', 'my-bank.de']) {
    assert.equal(isBankingHost(h), true, h);
  }
  for (const h of ['en.wikipedia.org', 'github.com', 'news.ycombinator.com', 'banksy.co.uk']) {
    assert.equal(isBankingHost(h), false, h);
  }
});

test('§5 migration: space palettes become space backgrounds, light/dark becomes global', () => {
  const graphite = SPACE_THEME_PRESETS.find((p) => p.id === 'graphite')!.theme;
  const coloured = { ...graphite, mode: 'light' as const, points: graphite.points.map((p, i) => ({ ...p, color: ['#c0392b', '#e67e22', '#8e44ad'][i] })) };
  const raw = {
    spaceThemes: { grey: { ...graphite, mode: 'dark' }, red: coloured, kept: coloured },
    spaceBackgrounds: { kept: { mode: 'solid', solid: '#123456' } },
  };
  const m = migrateSpacePalettes(raw, 'red', true)!;
  assert.equal(m.themeMode, 'light', 'mode comes from the active space');
  assert.equal(m.spaceBackgrounds.grey, undefined, 'a grey palette is no override');
  assert.equal(m.spaceBackgrounds.red.mode, 'gradient');
  assert.equal(m.spaceBackgrounds.red.gradient.stops.length, 3);
  assert.equal(m.spaceBackgrounds.kept.solid, '#123456', 'an existing background is kept');
  const optimistic = applySettingsPatch(normalizeSettings(raw), { ...m, spaceThemes: {}, customThemePresets: [] });
  assert.equal(migrateSpacePalettes(optimistic, 'red', true), null, 'the migration must stop before the backend replies');
  assert.equal(optimistic.spaceBackgrounds.red.mode, 'gradient');
  assert.equal(migrateSpacePalettes({ spaceThemes: {} }, 'red', true), null);
  assert.equal(migrateSpacePalettes({ themeMode: 'dark', spaceThemes: { red: coloured } }, 'red', true)!.themeMode, 'dark', 'a saved global mode wins');
  // Normalising no longer invents palettes for the default spaces (which would re-run the migration).
  assert.deepEqual(normalizeSettings({}).spaceThemes, {});
  assert.equal(normalizeSettings({}).themeMode, 'auto');
  assert.equal(normalizeSettings({ homeBackground: { mode: 'image', image: { file: 'bg-1.png', blur: 99, dim: 2 } } }).homeBackground.image.blur, 40);
});

console.log(`\n${passed} passed`);
