// spaceOrderOf (App's cheap Ctrl+1..9 order) must equal the order the
// sidebar model builds. Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { buildSidebarView, spaceOrderOf, type SidebarSource } from '../../src/utils/sidebarModel';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log('ok -', name);
};

const sp = (id: string, profileId: string | undefined, order: number) =>
  ({ id, name: id, icon: 'Compass', color: '#888', profileId, order }) as unknown as SidebarSource['spaces'][number];

const src = (spaces: SidebarSource['spaces'], profiles?: SidebarSource['profiles']): SidebarSource =>
  ({
    tabs: [],
    spaces,
    activeSpaceId: spaces[0]?.id ?? '',
    activeTabId: null,
    favorites: [],
    profiles,
    activeProfileId: profiles?.[0]?.id,
    folders: [],
    splits: [],
    detachedTabs: [],
  }) as unknown as SidebarSource;

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

test('one profile: same order as the sidebar view', () => {
  const s = src([sp('b', undefined, 2), sp('a', undefined, 0), sp('c', undefined, 1)]);
  assert.deepEqual(ids(spaceOrderOf(s)), ids(buildSidebarView(s).spaceOrder));
});

test('several profiles: grouped by profile, same order as the sidebar view', () => {
  const profiles = [
    { id: 'p2', name: 'Work', createdAt: 2 },
    { id: 'p1', name: 'Me', createdAt: 1 },
  ] as unknown as SidebarSource['profiles'];
  const s = src([sp('w1', 'p2', 0), sp('m2', 'p1', 1), sp('m1', 'p1', 0), sp('w2', 'p2', 1)], profiles);
  const order = ids(spaceOrderOf(s));
  assert.deepEqual(order, ids(buildSidebarView(s).spaceOrder));
  assert.equal(order.length, 4);
});

console.log(`\n${passed} passed`);
