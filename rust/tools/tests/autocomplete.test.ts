// Tests for shared URL & history autocomplete ranking + inline ghost completions.
import assert from 'node:assert/strict';
import { computeGhostSuffix, rankUrlSuggestions, resolveAddressInput } from '../../src/utils/urlAutocomplete';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

test('shortcuts prioritize mapped domain', () => {
  const res = rankUrlSuggestions({ query: 'yt' });
  assert.equal(res.topDomain, 'youtube.com');
  assert.equal(res.suggestions[0]?.domain, 'youtube.com');
});

test('inline ghost suffix ignores scheme/www prefixes cleanly', () => {
  assert.equal(computeGhostSuffix('git', 'github.com'), 'hub.com');
  assert.equal(computeGhostSuffix('https://git', 'github.com'), 'hub.com');
  assert.equal(computeGhostSuffix('claude ai', 'claude.ai'), '');
  assert.equal(computeGhostSuffix('>settings', 'settings'), '');
});

test('history entries rank above static catalog matches for full URLs', () => {
  const res = rankUrlSuggestions({
    query: 'github.com/tor',
    history: [
      { id: 'h1', url: 'https://github.com/torvalds/linux', title: 'torvalds/linux', timestamp: Date.now(), visitCount: 4 },
    ],
  });
  assert.equal(res.suggestions[0]?.kind, 'history');
  assert.equal(res.ghostSuffix, 'valds/linux');
});

test('resolveAddressInput uses selected search engine for queries and autocomplete target for domains', () => {
  assert.equal(resolveAddressInput('quantum optics', 'perplexity'), 'https://www.perplexity.ai/search?q=quantum%20optics');
  assert.equal(resolveAddressInput('perp', 'google', 'https://perplexity.ai'), 'https://perplexity.ai');
  assert.equal(resolveAddressInput('kagi.com', 'google'), 'https://kagi.com');
});

console.log(`\n${passed} passed`);
