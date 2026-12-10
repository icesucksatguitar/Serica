// Phase 6 probe (§5 Appearance) on the isolated test build: drives the
// look over CDP, checks it, and saves screenshots.
// usage: node tools/perf/phase6.mjs [--out dir] [--exe path]
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { launch, quit, finishSetup, resetTestData, waitFor, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const EXE = resolve(arg('--exe', resolve(here, '../../src-tauri/target-test/release/serica-rust.exe')));
const OUT = resolve(arg('--out', 'phase6-out'));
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
const settings = () => ui.eval(`window.serica.getSettings()`);
const set = async (patch) => {
  await ui.eval(`window.serica.updateSettings(${JSON.stringify(patch)}).then(() => true)`);
  await sleep(900);
};
const rootVar = (name) => ui.eval(`getComputedStyle(document.documentElement).getPropertyValue(${JSON.stringify(name)}).trim()`);
const space = async () => (await ui.eval(`window.serica.getState()`)).activeSpaceId;

// ---------------------------------------------------------- §5 palette from the accent
await set({ themeMode: 'dark', accentPreset: 'cobalt' });
check('§5.1 dark mode', (await ui.eval(`document.documentElement.dataset.theme`)) === 'dark');
check('§5.2 accent comes from theme.ts', (await rootVar('--accent')).startsWith('#'), await rootVar('--accent'));
shot('5-dark-default.png');
await set({ themeMode: 'light' });
check('§5.1 light mode', (await ui.eval(`document.documentElement.dataset.theme`)) === 'light');
shot('5-light-default.png');
await set({ themeMode: 'dark' });

// ---------------------------------------------------------- migration of a space palette
const sid = await space();
const coloured = {
  mode: 'dark',
  intensity: 0.6,
  grain: 0,
  points: [
    { color: '#c0392b', x: 0.3, y: 0.35 },
    { color: '#e67e22', x: 0.7, y: 0.4 },
    { color: '#8e44ad', x: 0.5, y: 0.75 },
  ],
};
await set({ spaceThemes: { [sid]: coloured } });
await sleep(800);
const s = await settings();
check('§5 a space palette becomes the space background', s.spaceBackgrounds?.[sid]?.mode === 'gradient' && Object.keys(s.spaceThemes ?? {}).length === 0, JSON.stringify(s.spaceBackgrounds?.[sid]?.mode));
check('§5.3 the window shows it', (await rootVar('--app-bg')).startsWith('linear-gradient'), (await rootVar('--app-bg')).slice(0, 40));
shot('5-migrated-space-background.png');

await quit(app);
log(fails ? `${fails} FAILED` : 'all passed', 'out:', OUT);
process.exit(fails ? 1 : 0);
