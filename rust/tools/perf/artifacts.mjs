// Sidebar artifact probe: plays a video page, toggles the sidebar (slowly,
// so each slide completes, then rapidly, to interrupt them) while
// seamcap.py records the left part of the window, and leaves the frames and
// contact sheets in --out for review.
//
// usage: node tools/perf/artifacts.mjs [--exe path] [--out dir] [--url url]
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, targets, waitFor, isUi, launch, quit, finishSetup, resetTestData, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const EXE = resolve(opt('--exe', resolve(here, '../../src-tauri/target/release/serica-rust.exe')));
const OUT = resolve(opt('--out', 'artifacts-out'));
const URL_ = opt('--url', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');

resetTestData();
{
  // A fresh profile opens setup; mark it done and start again as a returning user.
  const first = await launch(EXE);
  await waitFor(() => first.ui.eval(`!!window.serica`), 15000);
  await finishSetup(first.ui);
  await sleep(1500);
  await quit(first);
}
const app = await launch(EXE);
const ui = app.ui;
await waitFor(() => ui.eval(`!!window.serica`), 15000);
// The sidebar guide would open on the first toggle and pin the sidebar open.
await ui.eval(`localStorage.setItem('serica_sidebar_guide_v1', '1'), true`);
// If "what's new" is up anyway (storage not flushed), close it.
await ui.key('Escape');
await sleep(1500);
await ui.eval(`window.serica.createTab(${JSON.stringify(URL_)}).then(() => true)`);
const host = new URL(URL_).host;
const page = await waitFor(async () => (await targets()).find((t) => t.type === 'page' && !isUi(t) && t.url.includes(host)), 20000);
if (!page) throw new Error('page never appeared');
await sleep(6000);
const pc = await Cdp.connect(page.webSocketDebuggerUrl);
// Muted autoplay is always allowed; start the video and skip to a busy part.
const playing = await waitFor(
  () => pc.eval(`(() => { const v = document.querySelector('video'); if (!v) return false; v.muted = true; v.play().catch(() => null); if (v.currentTime < 30) v.currentTime = 60; return !v.paused; })()`),
  15000,
  250,
);
log('video playing:', !!playing);
await sleep(2000);

const SECONDS = 9;
const cap = spawn('python', [resolve(here, 'seamcap.py'), String(app.child.pid), String(SECONDS), OUT, '700'], { stdio: ['ignore', 'pipe', 'inherit'] });
cap.stdout.on('data', (d) => log('capture:', d.toString().trim()));
const capDone = new Promise((r) => cap.on('exit', r));
await sleep(400);
const marks = [];
const t0 = Date.now();
// Slow toggles: each slide finishes.
for (let i = 0; i < 6; i++) {
  marks.push({ at: Date.now(), what: `toggle ${i} (slow)` });
  await ui.key('s', { ctrl: true });
  await sleep(650);
}
// Rapid toggles: every slide is interrupted.
for (let i = 0; i < 10; i++) {
  marks.push({ at: Date.now(), what: `toggle ${i} (rapid)` });
  await ui.key('s', { ctrl: true });
  await sleep(90);
}
log('toggles done in', Date.now() - t0, 'ms');
await capDone;
console.log(JSON.stringify({ out: OUT, videoPlaying: !!playing, marks }, null, 2));
pc.close();
await quit(app);
