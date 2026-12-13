// The silk thread's geometry and the new tab's search rows.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { homeY, loopThread, noteAt, progressThread, silkEase, silkStars, threadDistance, toPath, underlineThread } from '../../src/shared/silk';
import { homeSuggestions, siteToPin } from '../../src/utils/homeSearch';
import type { TabState } from '../../src/types';

const test = (name: string, fn: () => void) => {
  fn();
  console.log('ok -', name);
};
const still = { t: 3, cx: 640, cy: -999, inf: 0 };

test('the thread follows the pointer at the same speed after missed or idle frames', () => {
  for (const rate of [0.12, 0.08, 0.14]) {
    assert.equal(silkEase(rate, 0), 0);
    assert.ok(Math.abs(silkEase(rate, 1000 / 60) - rate) < 1e-10);
    assert.ok(Math.abs(silkEase(rate, 1000 / 30) - (rate + (1 - rate) * rate)) < 1e-10);
  }
});

test('stars are the same every time and inside the design', () => {
  const a = silkStars(60, 0.1, 0.35);
  assert.equal(a.length, 44);
  assert.deepEqual(a, silkStars(60, 0.1, 0.35));
  assert.ok(a.every((s) => s.x >= 0 && s.x <= 1280 && s.y >= 60 && s.y <= 800 && s.r >= 0.5 && s.r <= 1.4 && s.o >= 0.1 && s.o <= 0.45));
});

test('the home thread is flat under the search, waves on the right, and straightens', () => {
  for (let x = -40; x <= 620; x += 20) assert.ok(Math.abs(homeY(x, still, 0) - 512) <= 1.5);
  assert.ok(Math.max(...Array.from({ length: 20 }, (_, i) => Math.abs(homeY(900 + i * 20, still, 0) - 512))) > 10);
  for (let x = 830; x <= 1214; x += 64) assert.equal(homeY(x, still, 1), 512);
});

test('the threads reach past both edges of a wide window, whatever the name', () => {
  for (const w of [20, 118, 1000]) {
    const box = { x: 640, y: 326, w, h: 79 };
    const [under] = underlineThread(still, box, 300);
    assert.ok(under[0][0] <= -360 && under[under.length - 1][0] >= 1640);
    const [a, b] = loopThread(still, box, 0, 300);
    assert.ok(a[a.length - 1][0] >= 1640 && b[b.length - 1][0] <= -360);
    assert.deepEqual(a[0], b[0], 'both strands start at one point');
    assert.doesNotMatch(toPath(a), /NaN/);
  }
});

test('crossing the thread is measured to its nearest part', () => {
  assert.equal(threadDistance([[[0, 0], [100, 0]]], 50, 12), 12);
  assert.equal(noteAt(0), 261.63);
  assert.equal(noteAt(1280), 622.25);
});

test('progress starts each step where the last one ended', () => {
  assert.equal(progressThread(1).from, 1);
  assert.equal(progressThread(2).from, Number((1 - 288 / 636).toFixed(3)));
  assert.match(progressThread(4).d, /L1216 76$/);
});

const tab = (id: string, title: string, url: string) => ({ id, title, url }) as TabState;
const base = { engine: 'google' as const, suggest: true, tabs: [tab('me', 'New Tab', 'serica://newtab'), tab('t1', 'The Rust Book', 'https://doc.rust-lang.org/book/')], activeTabId: 'me' };

test('words search first, an address goes to the site first', () => {
  const words = homeSuggestions({ ...base, query: ' rust book ' });
  assert.deepEqual(words.map((s) => s.kind), ['search', 'tab']);
  assert.equal(words[0].target, 'https://www.google.com/search?q=rust%20book');
  assert.equal(words[1].target, 't1');
  const site = homeSuggestions({ ...base, query: 'example.com/a' });
  assert.deepEqual(site.map((s) => s.kind), ['site', 'search']);
  assert.equal(site[0].target, 'https://example.com/a');
  assert.ok(homeSuggestions({ ...base, query: 'rust' }).length <= 3);
  assert.deepEqual(homeSuggestions({ ...base, query: '  ' }), []);
});

test('with suggestions off, only what was typed', () => {
  assert.deepEqual(homeSuggestions({ ...base, suggest: false, query: 'github' }).map((s) => s.kind), ['search']);
});

test('only a real site can be pinned', () => {
  assert.deepEqual(siteToPin({ ...base, query: 'github.com' }), { url: 'https://github.com', title: 'GitHub' });
  assert.equal(siteToPin({ ...base, query: 'youtub' })?.url, 'https://youtube.com');
  assert.equal(siteToPin({ ...base, query: 'zzqx nothing here' }), null);
  assert.equal(siteToPin({ ...base, query: 'serica://settings' }), null);
});
