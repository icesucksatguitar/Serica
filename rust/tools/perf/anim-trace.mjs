// §3 verify: opens and closes the sidebar, Settings and the AI panel 5 times
// each over a live page, with the interface's CPU throttled 6x (as DevTools'
// Performance panel does), and records a DevTools Performance trace of each
// surface. No script runs in the page while tracing (a rAF loop would mark
// every frame as animated). Writes <out>/<label>-<surface>.json.gz (load in
// DevTools > Performance) and <out>/<label>-frames.txt, the frame outcomes
// from trace-frames.py.
// usage: node tools/perf/anim-trace.mjs --label before|after [--out dir] [--exe path] [--only surface] [--css text]
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { targets, waitFor, isUi, launch, quit, finishSetup, resetTestData, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const EXE = resolve(arg('--exe', resolve(here, '../../src-tauri/target-test/release/serica-rust.exe')));
const LABEL = arg('--label', 'run');
const OUT = resolve(arg('--out', resolve(here, '../../../docs/overhaul/perf/fix-pass')));
const CYCLES = 5;
// Experiments: --css injects a stylesheet into the interface first; --only runs one surface.
const CSS = arg('--css', '');
const ONLY = arg('--only', '');
mkdirSync(OUT, { recursive: true });

resetTestData();
{
  const first = await launch(EXE);
  await waitFor(() => first.ui.eval(`!!window.serica`), 15000);
  await finishSetup(first.ui);
  // The AI panel loads ChatGPT, which needs no sign-in.
  await first.ui.eval(`(localStorage.setItem('serica_ai_assistant', 'chatgpt'), true)`);
  await sleep(1500);
  await quit(first);
}
const app = await launch(EXE);
const ui = app.ui;
await waitFor(() => ui.eval(`!!window.serica`), 15000);
await ui.key('Escape');
await sleep(1200);
await ui.eval(`window.serica.createTab('https://en.wikipedia.org/wiki/Silk').then(() => true)`);
await waitFor(async () => (await targets()).find((t) => t.type === 'page' && !isUi(t) && t.url.includes('wikipedia')), 20000);
await sleep(4000);
if (await ui.eval(`!!document.querySelector('.nsb.expanded')`)) {
  await ui.key('s', { ctrl: true });
  await sleep(1200);
}
// Warm each surface once unthrottled (lazy chunks, the AI webview), so the
// trace measures the animation, not first-load work.
const SURFACES = {
  sidebar: { open: () => ui.key('s', { ctrl: true }), close: () => ui.key('s', { ctrl: true }) },
  settings: { open: () => ui.key(',', { ctrl: true }), close: () => ui.key('Escape') },
  ai: { open: () => ui.key('a', { ctrl: true, shift: true }), close: () => ui.key('a', { ctrl: true, shift: true }) },
};
if (CSS) await ui.eval(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(CSS)}; document.head.append(s); return true; })()`);
if (ONLY) for (const k of Object.keys(SURFACES)) if (k !== ONLY) delete SURFACES[k];
for (const s of Object.values(SURFACES)) {
  await s.open();
  await sleep(2500);
  await s.close();
  await sleep(1200);
}
await ui.send('Emulation.setCPUThrottlingRate', { rate: 6 });

for (const [name, s] of Object.entries(SURFACES)) {
  const events = [];
  ui.onEvent = (m) => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
  };
  const done = new Promise((r) => {
    const prev = ui.onEvent;
    ui.onEvent = (m) => (m.method === 'Tracing.tracingComplete' ? r() : prev(m));
  });
  await ui.send('Tracing.start', {
    traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink.user_timing', 'v8.execute', 'cc', 'gpu'] },
    transferMode: 'ReportEvents',
  });
  for (let i = 0; i < CYCLES; i++) {
    await s.open();
    await sleep(name === 'ai' ? 1600 : 1000);
    await s.close();
    await sleep(1000);
  }
  await ui.send('Tracing.end');
  await done;
  ui.onEvent = null;
  writeFileSync(resolve(OUT, `${LABEL}-${name}.json.gz`), gzipSync(JSON.stringify({ traceEvents: events })));
}
await ui.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await quit(app);

const summary = execFileSync('python', [resolve(here, 'trace-frames.py'), ...Object.keys(SURFACES).map((n) => resolve(OUT, `${LABEL}-${n}.json.gz`))]).toString();
writeFileSync(resolve(OUT, `${LABEL}-frames.txt`), summary);
console.log(summary);
