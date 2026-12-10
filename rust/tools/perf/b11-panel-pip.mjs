// B11 regression: with a video playing, opening a side panel (AI, VPN) must
// not put the video into picture-in-picture; switching tabs still may.
// usage: node tools/perf/b11-panel-pip.mjs [--exe path]   (exit 1 on failure)
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Cdp, targets, waitFor, isUi, launch, quit, finishSetup, resetTestData, sleep, log } from './lib.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf('--exe');
const EXE = resolve(i > 0 ? process.argv[i + 1] : resolve(here, '../../src-tauri/target-test/release/serica-rust.exe'));
const URL_ = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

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
await ui.eval(`window.serica.createTab(${JSON.stringify(URL_)}).then(() => true)`);
const page = await waitFor(async () => (await targets()).find((t) => t.type === 'page' && !isUi(t) && t.url.includes('watch')), 20000);
await sleep(5000);
const pc = await Cdp.connect(page.webSocketDebuggerUrl);
// Audible playback (PiP on leave only applies to audible tabs); userGesture lifts the autoplay block.
const gesture = (expression) => pc.send('Runtime.evaluate', { expression, userGesture: true, awaitPromise: true, returnByValue: true }).then((r) => r.result.value);
const playing = await waitFor(() => gesture(`(() => { const v = document.querySelector('video'); if (!v) return false; v.muted = false; v.volume = 0.05; v.play().catch(() => null); return !v.paused && !v.muted; })()`), 15000, 250);
await sleep(2500); // the tab's audible state reaches the host
log('playing:', !!playing);
const pip = () => pc.eval(`!!document.pictureInPictureElement`);
const results = {};
for (const [name, open, close] of [
  ['ai', () => ui.key('A', { ctrl: true, shift: true }), () => ui.key('Escape')],
  ['vpn', () => ui.eval(`window.dispatchEvent(new CustomEvent('serica:open-vpn')), true`), () => ui.key('Escape')],
  ['settings', () => ui.key(',', { ctrl: true }), () => ui.key('Escape')],
  // B10's path: the VPN pinned to the Library rail, clicked.
  ['vpn-pin', async () => {
    await ui.eval(`document.querySelector('.nsb-foot-btn[aria-label="Library"]').click(), true`);
    await sleep(600);
    await ui.eval(`(document.querySelector('.lib-tab-pinned') ? true : (document.querySelector('.lib-tab-add').click(), true))`);
    await sleep(300);
    await ui.eval(`[...document.querySelectorAll('.lib-rail-menu .nsb-menu-item')].find((b) => b.textContent.includes('VPN'))?.click(), true`);
    await sleep(300);
    await ui.eval(`document.querySelector('.lib-tab-pinned').click(), true`);
    await sleep(800);
    log('vpn docked:', await ui.eval(`(() => { const p = document.querySelector('.vpn-docked .vpn-panel'); if (!p) return 'not docked'; const r = p.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); })()`));
    execFileSync('python', [resolve(here, 'shot.py'), String(app.child.pid), resolve(process.env.TEMP ?? '.', 'b10-vpn-docked.png')]);
  }, () => ui.key('Escape')],
]) {
  await open();
  await sleep(2500);
  results[name] = await pip();
  await close();
  await sleep(1500);
  if (await pip()) await pc.eval(`document.exitPictureInPicture().then(() => true)`);
}
// Control: leaving the tab must still start the mini player.
await ui.eval(`window.serica.createTab('https://example.com').then(() => true)`);
await sleep(3000);
const leavePip = await pip();
await quit(app);
log('pip after leaving the tab (expected true):', leavePip);
log('pip after opening panel:', JSON.stringify(results));
const ok = playing && leavePip && !Object.values(results).some(Boolean);
log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
