// Tests for the new tab's widget row: four slots, wide widgets take two.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { SEARCH_ENGINES, buildSearchUrl, freeSlots, homeRow, normalizeSettings, withOrder, type WidgetItem } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};
const w = (id: string, size: WidgetItem['size'], x: number, y = 0): WidgetItem => ({ id, kind: 'notes', size, x, y, config: {} });

test('four standard widgets fill the row', () => {
  const r = homeRow([w('a', 's', 0), w('b', 's', 2), w('c', 's', 4), w('d', 's', 6), w('e', 's', 8)]);
  assert.deepEqual(r.shown.map((i) => i.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(r.hidden.map((i) => i.id), ['e']);
});

test('a wide widget takes two slots', () => {
  const r = homeRow([w('a', 'w', 0), w('b', 's', 2), w('c', 's', 4), w('d', 's', 6)]);
  assert.deepEqual(r.shown.map((i) => i.id), ['a', 'b', 'c']);
  assert.equal(freeSlots([w('a', 'w', 0), w('b', 'w', 2)]), 0);
});

test('order follows saved rows, then columns', () => {
  const r = homeRow([w('late', 's', 0, 3), w('first', 's', 4, 0), w('second', 's', 8, 0)]);
  assert.deepEqual(r.shown.map((i) => i.id), ['first', 'second', 'late']);
});

test('withOrder rewrites positions in the given order', () => {
  const items = withOrder([w('a', 's', 0), w('b', 's', 2)], ['b', 'a']);
  assert.deepEqual(homeRow(items).shown.map((i) => i.id), ['b', 'a']);
});

test('widgets are off for new installs and on for people who had some', () => {
  assert.equal(normalizeSettings({}).homeWidgets.enabled, false);
  const had = normalizeSettings({ homeWidgets: { items: [{ id: 'n1', kind: 'notes', size: 's', x: 0, y: 0 }] } });
  assert.equal(had.homeWidgets.enabled, true);
  const off = normalizeSettings({ homeWidgets: { enabled: false, items: [{ id: 'n1', kind: 'notes', size: 's', x: 0, y: 0 }] } });
  assert.equal(off.homeWidgets.enabled, false);
});

test('homeGreeting defaults on and persists false toggle', () => {
  assert.equal(normalizeSettings({}).homeGreeting, true);
  assert.equal(normalizeSettings({ homeGreeting: false }).homeGreeting, false);
  assert.equal(normalizeSettings({ homeGreeting: 'yes' }).homeGreeting, true);
});

test('extended search engines normalize and build search URLs', () => {
  for (const id of ['google', 'perplexity', 'kagi', 'duckduckgo', 'brave', 'bing', 'ecosia', 'startpage', 'qwant', 'yahoo'] as const) {
    assert.ok(SEARCH_ENGINES[id]);
    assert.equal(normalizeSettings({ searchEngine: id }).searchEngine, id);
    assert.equal(buildSearchUrl(id, 'hello world'), `${SEARCH_ENGINES[id].prefix}hello%20world`);
  }
  assert.equal(normalizeSettings({ searchEngine: 'unknown-engine' }).searchEngine, 'google');
});

console.log(`\n${passed} passed`);
