// Settings sheet probe (B3/B4/§4.1): opens a site, presses Ctrl+, and records
// the window (seamcap) through the open and close animations, then saves
// still shots of the open sheet. usage: node tools/perf/settings-sheet.mjs [--out dir] [--exe path]
import { spawn, execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { launch, quit, finishSetup, resetTestData, waitFor, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const EXE = resolve(arg('--exe', resolve(here, '../../src-tauri/target-test/release/serica-rust.exe')));
const OUT = resolve(arg('--out', 'settings-sheet-out'));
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
await ui.eval(`window.serica.createTab('https://en.wikipedia.org/wiki/Silk').then(() => true)`);
await sleep(6000);
const shot = (n) => execFileSync('python', [resolve(here, 'shot.py'), String(app.child.pid), resolve(OUT, n)]);
shot('page.png');
const cap = spawn('python', [resolve(here, 'seamcap.py'), String(app.child.pid), '3', resolve(OUT, 'frames'), '4000'], { stdio: ['ignore', 'pipe', 'inherit'] });
const done = new Promise((r) => cap.on('exit', r));
await sleep(500);
await ui.key(',', { ctrl: true });
await sleep(1100);
await ui.key(',', { ctrl: true });
await done;
await sleep(300);
await ui.key(',', { ctrl: true });
await sleep(900);
shot('settings-open.png');
log('sheet:', await ui.eval(`(() => { const s = document.querySelector('.settings-sheet'); if (!s) return 'missing'; const r = s.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), getComputedStyle(document.querySelector('.settings-scrim')).backdropFilter, !!document.querySelector('.nsb')].join(' '); })()`));
await ui.key('Escape');
await sleep(500);
log('after Esc:', await ui.eval(`!!document.querySelector('.settings-sheet')`));
await quit(app);
log('out:', OUT);
