// B2 probe: a site is open with the sidebar closed; the sidebar is opened and
// closed N times (each slide completes) while ffmpeg records the window's
// left part at 60 fps from the composed desktop (what the user sees).
// usage: node tools/perf/b2-sidebar-open.mjs [--url u] [--n 20] [--out dir] [--exe path]
import { spawn, execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { targets, waitFor, isUi, launch, quit, finishSetup, resetTestData, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const EXE = resolve(arg('--exe', resolve(here, '../../src-tauri/target-test/release/serica-rust.exe')));
const URL_ = arg('--url', 'https://en.wikipedia.org/wiki/Silk');
const N = Number(arg('--n', '20'));
const OUT = resolve(arg('--out', 'b2-out'));
mkdirSync(OUT, { recursive: true });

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
const host = new URL(URL_).host;
await waitFor(async () => (await targets()).find((t) => t.type === 'page' && !isUi(t) && t.url.includes(host)), 20000);
await sleep(5000);
const sidebarOpen = () => ui.eval(`!!document.querySelector('.nsb.expanded')`);
if (await sidebarOpen()) {
  await ui.key('s', { ctrl: true });
  await sleep(1200);
}
// Count native page-bounds updates per open and per close (must be one each).
await ui.eval(`(() => { const api = window.serica; const real = api.setViewport.bind(api); window.__vp = []; api.setViewport = (...a) => { window.__vp.push(a.slice(0, 4).join(',')); return real(...a); }; return true; })()`);
const [x, y, w, h] = execFileSync('python', [resolve(here, 'winrect.py'), String(app.child.pid)]).toString().trim().split(/\s+/).map(Number);
const capW = Math.min(w, 520) & ~1;
const capH = Math.min(h, 420) & ~1;
const secs = N * 1.6 + 1;
const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'gdigrab', '-framerate', '60', '-offset_x', String(x), '-offset_y', String(y), '-video_size', `${capW}x${capH}`, '-draw_mouse', '0', '-t', String(secs), '-i', 'desktop', '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', resolve(OUT, 'cap.mkv')], { stdio: 'inherit' });
const done = new Promise((r) => ff.on('exit', r));
await sleep(500);
const t0 = Date.now();
const marks = [];
const bounds = [];
for (let i = 0; i < N; i++) {
  marks.push(Date.now() - t0);
  await ui.eval(`(window.__vp = [], true)`);
  await ui.key('s', { ctrl: true }); // open
  await sleep(800);
  const opened = await ui.eval(`window.__vp.splice(0)`);
  await ui.key('s', { ctrl: true }); // close
  await sleep(800);
  const closed = await ui.eval(`window.__vp.splice(0)`);
  bounds.push([opened.length, closed.length]);
  if (i === 0) log('bounds on open:', JSON.stringify(opened), 'on close:', JSON.stringify(closed));
}
const extra = bounds.filter(([o, c]) => o !== 1 || c !== 1);
log('bounds updates per cycle', extra.length ? `NOT one each: ${JSON.stringify(extra)}` : 'one each, every cycle');
await done;
await quit(app);
log('marks (ms after capture start ~500ms):', marks.join(','));
log('capture:', resolve(OUT, 'cap.mkv'));
