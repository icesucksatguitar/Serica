// Screenshots of the main surfaces of a test build, for docs/overhaul/screens.
// Usage: node tools/perf/screens.mjs <outdir> [label]
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, quit, finishSetup, resetTestData, sleep, log } from './lib.mjs';

const EXE = join(process.cwd(), 'src-tauri', 'target', 'release', 'serica-rust.exe');
const out = process.argv[2] ?? '../docs/overhaul/screens/after';
const label = process.argv[3] ?? 'shot';
mkdirSync(out, { recursive: true });

const shot = (app, name) => {
  const file = join(out, `${label}-${name}.png`);
  const r = spawnSync('python', [join('tools', 'perf', 'shot.py'), String(app.child.pid), file], { cwd: process.cwd(), encoding: 'utf8' });
  if (r.status !== 0) log('shot failed', name, r.stderr);
  else log('saved', file);
};

resetTestData();
let app = await launch(EXE);
await sleep(1500);
await finishSetup(app.ui);
await quit(app);
app = await launch(EXE);
await sleep(2500);
shot(app, 'home');
await app.ui.key(',', { ctrl: true });
await sleep(900);
shot(app, 'settings');
await app.ui.key('Escape');
await sleep(500);
await app.ui.eval(`window.serica.createTab('https://en.wikipedia.org/wiki/Silk').then(() => true)`);
await sleep(4000);
shot(app, 'page');
await quit(app);
process.exit(0);
