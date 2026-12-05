// Tests for Phase 5 QOL parsers, greeting, and date/calendar helpers.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import {
  buildMiniCalendar,
  buildSiteShortcutUrl,
  evaluateMath,
  evaluateTimezoneQuery,
  evaluateUnitConversion,
  extractClipboardUrl,
  filterTabsForSearch,
  findSiteShortcut,
  findTypoDomainSuggestion,
  formatDateLine,
  formatScratchNotesExport,
  fuzzyMatchCommands,
  getGreetingText,
  getIsoWeekNumber,
  greetingsFor,
  msUntilNextGreetingBoundary,
  parseNoteQuery,
} from '../../src/utils/homeQol';
import { normalizeCustomSearchShortcuts, normalizeSearchQol, normalizeSettings } from '../../src/shared/settings';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('greetings come from greetings.md and fit the time of day', () => {
  const mk = (h: number) => new Date(2026, 11, 2, h, 30, 0);
  assert.equal(getGreetingText(mk(8), 'Yash', 0), 'Early bird tinkering, Yash?');
  assert.equal(getGreetingText(mk(14), 'Yash', 0), 'Afternoon noodling, Yash?');
  assert.equal(getGreetingText(mk(19), 'Yash', 0), 'Evening ruminating, Yash?');
  assert.equal(getGreetingText(mk(23), 'Yash', 0), 'Late night spelunking, Yash?');
  assert.equal(getGreetingText(mk(2), 'Yash', 0), 'Late night spelunking, Yash?');
  assert.equal(getGreetingText(mk(20), 'Yash', 0.999), "What's unfurling, Yash?");
  assert.equal(getGreetingText(mk(20), '   ', 0.999), "What's unfurling?");
  // A part of the day never borrows another's greeting.
  for (const h of [1, 6, 13, 18, 22]) {
    const pool = greetingsFor(mk(h)).join('|');
    const others = ['Early bird', 'Afternoon', 'Evening', 'Late night'].filter((w) => pool.includes(w));
    assert.equal(others.length, 1, `hour ${h}: ${others}`);
    assert.equal(greetingsFor(mk(h)).length, 13);
  }
  assert.ok(msUntilNextGreetingBoundary(mk(21)) <= 31 * 60_000);
});

test('date line formats across locales and ISO week number is exact', () => {
  const wedDec2 = new Date(2026, 11, 2, 20, 43, 0);
  assert.equal(getIsoWeekNumber(wedDec2), 49);
  const us = formatDateLine(wedDec2, 'en-US');
  assert.ok(us.dateText.includes('December') && us.dateText.includes('2'));
  assert.equal(us.weekNumber, 49);
  const gb = formatDateLine(wedDec2, 'en-GB');
  assert.ok(gb.dateText.includes('2 December'));

  const cal = buildMiniCalendar(wedDec2, 'en-US');
  assert.equal(cal.weekLabels.length, 7);
  assert.equal(cal.cells.filter((c) => c.isToday).length, 1);
  assert.equal(cal.cells.find((c) => c.isToday)?.day, 2);
});

test('math evaluator handles operators, parens, functions, and ignores plain integers', () => {
  assert.equal(evaluateMath('24*7')?.result, '168');
  assert.equal(evaluateMath('= 24*7')?.result, '168');
  assert.equal(evaluateMath('= 2026')?.result, '2026');
  assert.equal(evaluateMath('2026'), null);
  assert.equal(evaluateMath('(100 + 25) / 5')?.result, '25');
  assert.equal(evaluateMath('sqrt(144) + 2^3')?.result, '20');
  assert.equal(evaluateMath('15% of 200')?.result, '30');
  assert.equal(evaluateMath('10 / 0'), null);
});

test('unit conversions handle length, weight, temperature, data, speed, and volume', () => {
  const kmMi = evaluateUnitConversion('5 km in miles');
  assert.ok(kmMi && Math.abs(parseFloat(kmMi.result) - 3.10686) < 0.01);
  const lbKg = evaluateUnitConversion('180 lb to kg');
  assert.ok(lbKg && Math.abs(parseFloat(lbKg.result) - 81.6466) < 0.01);
  assert.equal(evaluateUnitConversion('350 f to c')?.result, '176.67 °C');
  assert.equal(evaluateUnitConversion('100 c to f')?.result, '212 °F');
  assert.equal(evaluateUnitConversion('2 gib to mib')?.result, '2048 MiB');
  assert.equal(evaluateUnitConversion('5 km in kg'), null);
});

test('timezone queries resolve current local times and zone conversions accurately', () => {
  const ref = new Date(Date.UTC(2026, 0, 15, 12, 0, 0)); // Jan 15 (standard time: PST = UTC-8, IST = UTC+5:30)
  const tokyo = evaluateTimezoneQuery('time in tokyo', ref);
  assert.ok(tokyo && tokyo.subtitle.includes('Tokyo'));

  const istToPst = evaluateTimezoneQuery('9pm ist in pst', ref);
  assert.ok(istToPst);
  // 21:00 IST (UTC+5:30) = 15:30 UTC = 07:30 AM PST same day
  assert.ok(istToPst.result.startsWith('7:30 AM'), `got ${istToPst.result}`);

  const utcToJst = evaluateTimezoneQuery('10pm utc to jst', ref);
  assert.ok(utcToJst && utcToJst.result.includes('7:00 AM') && utcToJst.result.includes('+1 day'));
});

test('site shortcuts match keywords, full domains, and custom entries', () => {
  const yt = findSiteShortcut('yt');
  assert.equal(yt?.name, 'YouTube');
  assert.equal(
    buildSiteShortcutUrl(yt!, 'rust async'),
    'https://www.youtube.com/results?search_query=rust%20async'
  );
  const ytFull = findSiteShortcut('youtube.com');
  assert.equal(ytFull?.name, 'YouTube');

  const custom = normalizeCustomSearchShortcuts([
    { keyword: 'crate', name: 'Crates.io', urlTemplate: 'https://crates.io/search?q=%s' },
    { keyword: 'bad', name: 'Bad', urlTemplate: 'javascript:alert(1)' },
  ]);
  assert.equal(custom.length, 1);
  assert.equal(findSiteShortcut('crate', custom)?.name, 'Crates.io');
});

test('typo domain matcher prioritizes history domains before popular fallback list', () => {
  const g = findTypoDomainSuggestion('gogle.com');
  assert.equal(g?.domain, 'google.com');
  const gcmo = findTypoDomainSuggestion('google.cmo');
  assert.equal(gcmo?.domain, 'google.com');
  const yt = findTypoDomainSuggestion('yotube.com');
  assert.equal(yt?.domain, 'youtube.com');
  const gh = findTypoDomainSuggestion('githb.com');
  assert.equal(gh?.domain, 'github.com');
  assert.equal(findTypoDomainSuggestion('google.com'), null);
  assert.equal(findTypoDomainSuggestion('not a domain'), null);

  const hist = findTypoDomainSuggestion('myblgo.org', ['myblog.org']);
  assert.equal(hist?.domain, 'myblog.org');
  assert.equal(hist?.fromHistory, true);
});

test('clipboard url, command palette, tab search, and scratch notes work cleanly', () => {
  assert.equal(extractClipboardUrl('https://www.example.com/docs/intro')?.label, 'example.com/docs/intro');
  assert.equal(extractClipboardUrl('hello world'), null);

  const cmds = fuzzyMatchCommands('> performance');
  assert.equal(cmds[0]?.id, 'settings-performance');

  const tabs = filterTabsForSearch(
    '@docs',
    [
      { id: 't1', title: 'React Docs', url: 'https://react.dev', spaceId: 's1', favicon: '', isLoading: false, isPinned: false },
      { id: 't2', title: 'News', url: 'https://news.ycombinator.com', spaceId: 's1', favicon: '', isLoading: false, isPinned: false },
    ] as any,
    [{ id: 's1', name: 'Work', icon: '', color: '' }] as any,
    ['t1']
  );
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0]?.inOtherWindow, true);

  assert.deepEqual(parseNoteQuery('note: buy milk'), { kind: 'save', text: 'buy milk' });
  assert.deepEqual(parseNoteQuery('note:'), { kind: 'list' });
  assert.equal(formatScratchNotesExport([{ id: '1', text: 'buy milk', createdAt: 0 }]), '[1970-01-01 00:00] buy milk');
});

test('settings normalizeSearchQol and default newTabStyle to page', () => {
  const def = normalizeSettings({});
  assert.equal(def.newTabStyle, 'page');
  assert.deepEqual(def.searchBarQol, normalizeSearchQol({}));
  const overridden = normalizeSettings({ newTabStyle: 'floating', searchBarQol: { clipboardUrl: false } });
  assert.equal(overridden.newTabStyle, 'floating');
  assert.equal(overridden.searchBarQol?.clipboardUrl, false);
  assert.equal(overridden.searchBarQol?.inlineAnswers, true);
});

console.log(`\n${passed} passed`);
