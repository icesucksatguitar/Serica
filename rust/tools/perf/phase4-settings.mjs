// Phase 4 probe (§4.1-4.3, B5, B6) on the isolated test build: drives the
// settings sheet over CDP, checks each behaviour, and saves screenshots.
// usage: node tools/perf/phase4-settings.mjs [--out dir] [--exe path] [--no-ext]
//   --no-ext skips §4.3, which installs Dark Reader from the Chrome Web Store
//   into the test profile.
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { launch, quit, finishSetup, resetTestData, waitFor, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const EXE = resolve(arg('--exe', resolve(here, '../../src-tauri/target-test/release/serica-rust.exe')));
const OUT = resolve(arg('--out', 'phase4-out'));
mkdirSync(OUT, { recursive: true });

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

resetTestData();
{
  const first = await launch(EXE);
  await waitFor(() => first.ui.eval(`!!window.serica`), 15000);
  await finishSetup(first.ui);
  await sleep(1500);
  await quit(first);
}
const app = await launch(EXE);
const ui = app.ui;
await waitFor(() => ui.eval(`!!window.serica`), 15000);
await ui.key('Escape');
await sleep(1200);
const shot = (n) => execFileSync('python', [resolve(here, 'shot.py'), String(app.child.pid), resolve(OUT, n)]);
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const click = (sel) => ui.eval(`(() => { const e = ${q(sel)}; if (!e) return false; e.click(); return true; })()`);
const settings = () => ui.eval(`window.serica.getSettings()`);
const nav = (label) =>
  ui.eval(`(() => { const b = [...document.querySelectorAll('.set-nav-item')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b; })()`);
const mouse = (type, x, y, buttons = 1) => ui.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });

await ui.eval(`window.serica.createTab('https://en.wikipedia.org/wiki/Silk').then(() => true)`);
await sleep(5000);

// ---------------------------------------------------------- §4.1 / §4.2 open
await ui.key(',', { ctrl: true });
const sweep = await waitFor(() => ui.eval(`${q('.set-sweep')}?.children.length || 0`), 3000, 10);
check('§4.1 sweep plays once the sheet lands', sweep > 5, `${sweep} controls`);
await sleep(150);
shot('41-sweep.png');
const gone = await waitFor(() => ui.eval(`!${q('.set-sweep')}`), 3000);
check('§4.1 sweep layer is removed after it ends', !!gone);
check('§4.2 search has focus on open', await ui.eval(`document.activeElement?.classList.contains('set-search-input')`));
const rail = await ui.eval(`[...document.querySelectorAll('.set-nav-item')].map((b) => b.textContent.trim()).join(' · ')`);
check('§4.2 rail sections', rail === 'General · Appearance · Sidebar & Tabs · Privacy & Shields · AI · Media · Extensions · Performance · Keyboard · About', rail);
shot('42-open.png');

// Search + Enter jumps to the first result and flashes it.
await ui.send('Input.insertText', { text: 'accent' });
await sleep(200);
await ui.key('Enter');
await sleep(250);
const jumped = await ui.eval(`[${q('.set-page-title')}?.textContent, !!${q('[data-setting="appearance.accent"].set-flash')}]`);
check('§4.2 Enter jumps to the first result and flashes it', jumped[0] === 'Appearance' && jumped[1], JSON.stringify(jumped));
shot('42-search-enter-flash.png');

// Arrow keys in the rail.
await ui.eval(`${q('.set-nav-item.is-active')}.focus()`);
await ui.key('ArrowDown');
await sleep(200);
check('§4.2 arrow keys move through the rail', (await ui.eval(`${q('.set-page-title')}?.textContent`)) === 'Sidebar & Tabs');

// Changed dot, reset, undo, reset section.
const hover = `[data-setting="tabs.hoverPreviews"]`;
await click(`${hover} [role="switch"]`);
await sleep(400);
check('§4.2 a changed row shows its dot', await ui.eval(`!!${q(`${hover} .set-changed`)}`));
check('§4.2 Reset section appears', await ui.eval(`[...document.querySelectorAll('.set-page-head .set-btn')].some((b) => b.textContent.includes('Reset section'))`));
shot('42-changed-dot.png');
await click(`${hover} .set-changed`);
await sleep(400);
const afterReset = await settings();
check('§4.2 the dot resets the row', afterReset.tabHoverPreviews === true && !(await ui.eval(`!!${q(`${hover} .set-changed`)}`)));
check('§4.2 Undo toast shows', await ui.eval(`!!${q('.set-toast')}`));
shot('42-undo-toast.png');
await ui.eval(`[...document.querySelectorAll('.set-toast .set-btn')].find((b) => b.textContent === 'Undo')?.click()`);
await sleep(400);
check('§4.2 Undo restores the value', (await settings()).tabHoverPreviews === false);
await ui.eval(`[...document.querySelectorAll('.set-page-head .set-btn')].find((b) => b.textContent.includes('Reset section'))?.click()`);
await sleep(400);
check('§4.2 Reset section resets it', (await settings()).tabHoverPreviews === true);
const toastGone = await waitFor(() => ui.eval(`!${q('.set-toast')}`), 6500, 100);
check('§4.2 toast leaves after 5 s', !!toastGone);

// ---------------------------------------------------------- B5 text size
await nav('Appearance');
await sleep(300);
await ui.eval(`${q('[data-setting="appearance.textScale"]')}.scrollIntoView({ block: 'center' })`);
await sleep(200);
shot('B5-before.png');
const r = await ui.eval(`(() => { const r = ${q('.set-scale-input')}.getBoundingClientRect(); return [r.left, r.top + r.height / 2, r.width]; })()`);
const [x0, y0, w] = r;
const at = (px) => x0 + 8 + ((px - 12) / 12) * (w - 16); // thumb centre for a px value
await mouse('mousePressed', at(16), y0);
const seen = [];
for (const px of [17, 18, 19, 20, 21, 22]) {
  await mouse('mouseMoved', at(px), y0);
  await sleep(60);
  seen.push(await ui.eval(`${q('.set-scale-value')}.textContent`));
}
const midDrag = (await settings()).textScale;
const thumbRect = await ui.eval(`(() => { const r = ${q('.set-scale-input')}.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; })()`);
shot('B5-dragging.png');
await mouse('mouseReleased', at(22), y0, 0);
await sleep(600);
const saved = (await settings()).textScale;
check('B5 value tracks the pointer 1:1', seen.join(',') === '17 px,18 px,19 px,20 px,21 px,22 px', seen.join(','));
check('B5 nothing is saved (no zoom) while dragging', midDrag === 1, `textScale ${midDrag}`);
check('B5 the slider does not move while dragging', thumbRect[0] === Math.round(x0) && thumbRect[1] === Math.round(w), JSON.stringify(thumbRect));
check('B5 saved on release as px / 16', saved === 22 / 16, `textScale ${saved}`);
shot('B5-after-release.png');
await ui.eval(`${q('.set-scale-input')}.focus()`);
await ui.key('ArrowLeft');
await sleep(500);
check('B5 arrow keys step by 1 px and save', (await settings()).textScale === 21 / 16);
await ui.eval(`window.serica.updateSettings({ textScale: 1 })`);
await sleep(800);

// ---------------------------------------------------------- B6 open drawer
await nav('AI');
await sleep(300);
await ui.eval(`[...document.querySelectorAll('.set-btn')].find((b) => b.textContent.trim() === 'Open drawer')?.click()`);
await sleep(1200);
const b6 = await ui.eval(`[!!${q('.settings-sheet')}, !!${q('.mcp-drawer')}]`);
check('B6 Open drawer closes settings and opens the drawer', !b6[0] && b6[1], JSON.stringify(b6));
shot('B6-after-open-drawer.png');
await ui.key('a', { ctrl: true, shift: true });
await sleep(800);

// ---------------------------------------------------------- deep link (tab path)
await ui.eval(`window.serica.navigate('serica://settings/appearance#accent')`);
// The flash lasts 1.2 s and then removes itself: catch it while it plays.
const deep = (await waitFor(
  () => ui.eval(`(() => { const r = [${q('.set-page-title')}?.textContent, !!${q('[data-setting="appearance.accent"].set-flash')}]; return r[1] ? r : null; })()`),
  4000,
)) ?? [await ui.eval(`${q('.set-page-title')}?.textContent`), false];
check('§4.2 serica://settings/appearance#accent opens it and flashes the row', deep[0] === 'Appearance' && deep[1], JSON.stringify(deep));
shot('42-deep-link.png');

// ---------------------------------------------------------- §4.3 pins
if (!process.argv.includes('--no-ext')) {
  const id = 'eimadpbcbfnmbkopoojfekhnkhdbieeh'; // Dark Reader: has a popup
  const rec = await ui.eval(`window.serica.installExtension(${JSON.stringify(id)}).then((r) => r?.name ?? 'none', (e) => 'error: ' + e)`);
  log('installed:', rec);
  await sleep(1500);
  await ui.key(',', { ctrl: true });
  await sleep(900);
  await nav('Extensions');
  await sleep(800);
  await click('.set-ext-pin');
  await sleep(600);
  check('§4.3 pin saves the id', ((await settings()).pinnedExtensions ?? []).includes(id));
  shot('43-settings-pinned.png');
  await ui.key('Escape');
  await sleep(700);
  const pinBtn = await ui.eval(`!!${q('.ext-pin-btn')}`);
  check('§4.3 the pinned icon is in the top bar', pinBtn);
  shot('43-topbar-pinned.png');
  await ui.eval(`${q('.ext-top-btn')}.click()`);
  await sleep(500);
  check('§4.3 the puzzle menu leaves out pinned ones', !(await ui.eval(`[...document.querySelectorAll('.ext-menu-item')].some((b) => b.textContent.includes(${JSON.stringify(rec)}))`)));
  shot('43-overflow-menu.png');
  await ui.key('Escape');
  await sleep(300);
  await ui.eval(`${q('.ext-pin-btn')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
  await sleep(400);
  shot('43-context-menu.png');
  await ui.eval(`[...document.querySelectorAll('.ext-menu .nsb-menu-item')].find((b) => b.textContent.includes('Unpin'))?.click()`);
  await sleep(500);
  check('§4.3 unpin from the right-click menu', !((await settings()).pinnedExtensions ?? []).includes(id) && !(await ui.eval(`!!${q('.ext-pin-btn')}`)));
}

await quit(app);
log(fails ? `${fails} FAILED` : 'all passed', 'out:', OUT);
process.exit(fails ? 1 : 0);
