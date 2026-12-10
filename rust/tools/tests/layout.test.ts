// Tests for settings normalization and preferences migration.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { normalizeSettings } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('legacy new-tab widget/background payloads normalize cleanly without crashing', () => {
  const s = normalizeSettings({
    homeWidgets: { enabled: true, items: [{ id: 'w', kind: 'weather', size: 's' }] },
    homeBackground: { mode: 'image', image: { file: '../../etc/passwd' } },
  });
  assert.equal(s.newTabStyle, 'page');
  assert.equal(s.homeGreeting, true);
});

test('setup, tour, glass, and search QOL defaults', () => {
  const s = normalizeSettings({});
  assert.equal(s.setupVersion, 0);
  assert.equal(s.tourDone, false);
  assert.equal(s.glassIntensity, 58);
  assert.equal(s.cornerRadius, 10);
  assert.equal(normalizeSettings({ glassIntensity: 140, cornerRadius: -3 }).glassIntensity, 100);
  assert.equal(normalizeSettings({ glassIntensity: 140, cornerRadius: -3 }).cornerRadius, 0);
  assert.equal(s.reduceMotion, false);
  assert.equal(s.searchBarQol?.inlineAnswers, true);
  assert.equal(s.searchBarQol?.clipboardUrl, true);
  assert.deepEqual(s.customSearchShortcuts, []);

  assert.equal(normalizeSettings({ setupVersion: 2, tourDone: true }).tourDone, true);
  assert.equal(normalizeSettings({ glassPanels: true }).glassPanels, true);
  assert.equal(normalizeSettings({ reduceMotion: true }).reduceMotion, true);
  // §5.7 an old profile's reduceMotion becomes 'reduced'; a saved motionMode wins and sets reduceMotion.
  assert.equal(normalizeSettings({ reduceMotion: true }).motionMode, 'reduced');
  assert.equal(normalizeSettings({}).motionMode, 'full');
  assert.equal(normalizeSettings({ motionMode: 'off', reduceMotion: false }).reduceMotion, true);
  assert.equal(normalizeSettings({ motionMode: 'full', reduceMotion: true }).reduceMotion, false);
});

console.log(`\n${passed} passed`);
