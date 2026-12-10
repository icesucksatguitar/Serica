// Tests for homescreen & search settings (greeting, search engines, URL building).
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { SEARCH_ENGINES, buildSearchUrl, normalizeSettings } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('homeGreeting defaults on and persists false toggle', () => {
  assert.equal(normalizeSettings({}).homeGreeting, true);
  assert.equal(normalizeSettings({ homeGreeting: false }).homeGreeting, false);
});

test('newTabStyle defaults to page and accepts floating', () => {
  assert.equal(normalizeSettings({}).newTabStyle, 'page');
  assert.equal(normalizeSettings({ newTabStyle: 'floating' }).newTabStyle, 'floating');
});

test('extended search engines normalize and build search URLs', () => {
  assert.equal(normalizeSettings({ searchEngine: 'perplexity' }).searchEngine, 'perplexity');
  assert.equal(normalizeSettings({ searchEngine: 'kagi' }).searchEngine, 'kagi');
  assert.equal(normalizeSettings({ searchEngine: 'yahoo' }).searchEngine, 'yahoo');
  assert.equal(buildSearchUrl('perplexity', 'serica browser'), `${SEARCH_ENGINES.perplexity.prefix}serica%20browser`);
  assert.equal(buildSearchUrl('kagi', 'a&b'), `${SEARCH_ENGINES.kagi.prefix}a%26b`);
});


import { blockedThisWeek } from '../../src/shared/shieldsWeek';
test('Shields week counts today and the 6 days before, across a month end', () => {
  const byDay = { '2026-11-27': 100, '2026-11-28': 1, '2026-11-30': 2, '2026-12-04': 4, '2026-12-05': 8 };
  assert.equal(blockedThisWeek(byDay, new Date(2026, 11, 4, 23, 59)), 7);
  assert.equal(blockedThisWeek(undefined), 0);
});

console.log(`\n${passed} passed`);
