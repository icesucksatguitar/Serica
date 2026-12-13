// The Mac wording of the shared interface, and the Mac's shortcut keys.
// Run: node tools/tests/run.mjs
import assert from 'node:assert/strict';
import { macText } from '../../src/shared/platform';
import { SHORTCUT_DEFS, formatKeyEventCombo } from '../../src/shared/shortcuts';

for (const [windows, mac] of [
  ['New tab (Ctrl+T)', 'New tab (⌘T)'],
  ['Ctrl+Shift+B switches', '⇧⌘B switches'],
  ['Ctrl ,', '⌘,'],
  ['Ctrl+1-9,', '⌘1-9,'],
  ['Ctrl+Tab', '⌃Tab'],
  ['Ctrl+Shift+Tab', '⌃⇧Tab'],
  ['Back (Alt+Left)', 'Back (⌘[)'],
  ['Open a file on this PC', 'Open a file on this Mac'],
  ["e.key === 'Control' && Altitude + Ctrlish", "e.key === 'Control' && Altitude + Ctrlish"],
])
  assert.equal(macText(windows), mac);
for (const d of SHORTCUT_DEFS) assert.doesNotMatch(macText(d.defaultCombo), /Ctrl|Alt/, d.id);

const key = (k: string, mods: object) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
assert.equal(formatKeyEventCombo(key('t', { metaKey: true }), true), 'Ctrl+T');
assert.equal(formatKeyEventCombo(key('e', { ctrlKey: true }), true), null); // end of line on a Mac
assert.equal(formatKeyEventCombo(key('Tab', { ctrlKey: true }), true), 'Ctrl+Tab');
assert.equal(formatKeyEventCombo(key('e', { ctrlKey: true }), false), 'Ctrl+E');
console.log('platform: ok');
