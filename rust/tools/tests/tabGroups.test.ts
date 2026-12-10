// Tab groups: which row a held tab groups with, and Rust's colours match the swatches.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUP_HOLD_MS, groupCandidate } from '../../src/hooks/useSidebarDrag';
import { SPACE_COLORS } from '../../src/components/SpaceMenu';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

const row = (id: string, section: string | null = 'today') => ({ id, section, top: 100, height: 32 });

test('hold time is 400 ms', () => assert.equal(GROUP_HOLD_MS, 400));

test('groups only over the middle half of another pinned or Today tab', () => {
  assert.equal(groupCandidate(row('b'), 116, 'a', 'today'), 'b');
  assert.equal(groupCandidate(row('b', 'pinned'), 110, 'a', 'pinned'), 'b');
  assert.equal(groupCandidate(row('b'), 103, 'a', 'today'), null, 'top edge reorders');
  assert.equal(groupCandidate(row('b'), 130, 'a', 'today'), null, 'bottom edge reorders');
  assert.equal(groupCandidate(row('a'), 116, 'a', 'today'), null, 'not onto itself');
  assert.equal(groupCandidate(row('b', 'favorite'), 116, 'a', 'today'), null, 'not onto a favorite');
  assert.equal(groupCandidate(row('b'), 116, 'f', 'favorite'), null, 'a favorite does not group');
  assert.equal(groupCandidate(null, 116, 'a', 'today'), null);
});

test('Rust GROUP_COLORS are the space swatches, in order', () => {
  const rs = readFileSync('src-tauri/src/store.rs', 'utf8');
  const m = rs.match(/GROUP_COLORS: \[&str; \d+\] = \[([^\]]+)\]/);
  assert.ok(m, 'GROUP_COLORS in store.rs');
  const colors = [...m![1].matchAll(/"(#[0-9A-Fa-f]{6})"/g)].map((x) => x[1]);
  assert.deepEqual(colors, [...SPACE_COLORS]);
});

console.log(`\n${passed} passed`);
