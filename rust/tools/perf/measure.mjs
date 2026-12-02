// Performance probe for Serica on Windows.
//
// Launches a build (the isolated "Serica Test" identity by default, so the
// user's own profile is never touched), drives its interface over the Chrome
// DevTools Protocol exposed by WebView2, and records:
//   - cold start: launch -> first paint of the interface; launch -> new tab ready
//   - Ctrl+T -> address input focused
//   - tab switch: select -> the incoming page reports itself visible
//   - memory (private bytes) of the whole process tree with 1, 10 and 30 tabs
//   - idle CPU with 10 tabs over 30 s
//   - frame intervals in the interface during sidebar toggles, Settings
//     open/close and tab switches
//
// Usage: node tools/perf/measure.mjs [--exe path] [--out file.json] [--quick]
// Writes JSON to --out (default: stdout). Requires network access for the
// site list. Numbers from one machine and one run: compare like with like.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Cdp, targets, waitFor, isUi, memory, cpuSeconds, launch as launchExe, quit, firstPaintEpoch, finishSetup, resetTestData, sleep, log } from './lib.mjs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const EXE = resolve(opt('--exe', resolve(here, '../../src-tauri/target/release/serica-rust.exe')));
const OUT = opt('--out', null);
const QUICK = args.includes('--quick');

// Real, logged-out pages that stay up. Order matters: the first ones are the
// heavy media pages the brief calls out.
const SITES = [
  'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  'https://www.twitch.tv/directory',
  'https://docs.google.com/document/u/0/',
  'https://github.com/microsoft/vscode',
  'https://www.bbc.com/news',
  'https://www.figma.com/community',
  'https://en.wikipedia.org/wiki/Web_browser',
  'https://www.reddit.com/r/programming/',
  'https://news.ycombinator.com/',
  'https://developer.mozilla.org/en-US/docs/Web/CSS',
  'https://www.theguardian.com/international',
  'https://stackoverflow.com/questions',
  'https://www.nytimes.com/',
  'https://www.amazon.com/',
  'https://www.apple.com/',
];

const launch = () => launchExe(EXE);

/** Records rAF intervals while `action` runs, then for `tailMs`. */
async function frames(ui, action, tailMs = 700) {
  await ui.eval(`(() => {
    window.__ft = []; window.__ftOn = true; let last = 0;
    const f = (t) => { if (last) window.__ft.push(t - last); last = t; if (window.__ftOn) requestAnimationFrame(f); };
    requestAnimationFrame(f); return true; })()`);
  await sleep(100);
  await action();
  await sleep(tailMs);
  const iv = await ui.eval(`(window.__ftOn = false, window.__ft)`);
  return iv;
}

function frameStats(all) {
  const sorted = [...all].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 16.7;
  const budget = median * 1.5;
  const dropped = all.reduce((s, v) => s + (v > budget ? Math.round(v / median) - 1 : 0), 0);
  return {
    frames: all.length,
    medianMs: +median.toFixed(2),
    p95Ms: +(sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(2),
    maxMs: +(sorted[sorted.length - 1] ?? 0).toFixed(2),
    dropped,
  };
}

async function stateTabs(ui) {
  return ui.eval(`window.serica.getState().then(s => s.tabs.map(t => t.id))`);
}

async function openTabs(ui, urls) {
  for (const u of urls) {
    await ui.eval(`window.serica.createTab(${JSON.stringify(u)}).then(() => true)`);
    await sleep(QUICK ? 600 : 2500);
  }
}

/** Selects `tabId` and waits until its page reports visible; returns ms. */
async function switchTo(ui, tabId, url) {
  const t = Date.now();
  await ui.eval(`window.serica.selectTab(${JSON.stringify(tabId)}).then(() => true)`);
  const host = new URL(url).host;
  const page = await waitFor(async () => (await targets()).find((x) => x.type === 'page' && !isUi(x) && x.url.includes(host)), 5000, 10);
  if (!page) return null;
  const c = await Cdp.connect(page.webSocketDebuggerUrl);
  try {
    const ok = await waitFor(() => c.eval(`document.visibilityState === 'visible'`), 5000, 5);
    return ok ? Date.now() - t : null;
  } finally {
    c.close();
  }
}

// ---------------------------------------------------------------- run

const result = { exe: EXE, at: new Date().toISOString(), node: process.version };

resetTestData();

// First launch: a fresh profile goes through setup; mark it done so later
// launches open straight to the new tab, as a returning user's would.
{
  log('first launch (setup)');
  const app = await launch();
  await waitFor(() => app.ui.eval(`!!window.serica`), 15000);
  await finishSetup(app.ui);
  await sleep(2000);
  await quit(app);
}

// Cold starts (warm OS cache).
result.coldStart = [];
for (let i = 0; i < (QUICK ? 1 : 3); i++) {
  const app = await launch();
  const fcp = await firstPaintEpoch(app.ui);
  // New tab "ready": the interface is mounted and React has committed.
  const ready = await waitFor(() => app.ui.eval(`document.querySelector('.arc-app-shell') ? Date.now() : 0`), 20000);
  result.coldStart.push({ toFirstPaintMs: fcp ? Math.round(fcp - app.t0) : null, toNewTabReadyMs: ready ? ready - app.t0 : null });
  log('cold start', result.coldStart.at(-1));
  if (i < (QUICK ? 0 : 2)) await quit(app);
  else result._app = app;
}

const app = result._app;
delete result._app;
const ui = app.ui;
const pid = app.child.pid;
await sleep(1500);

// Ctrl+T -> address input focused.
result.newTabToFocus = [];
for (let i = 0; i < 5; i++) {
  await ui.eval(`(() => { document.activeElement && document.activeElement.blur(); return true; })()`);
  const t = Date.now();
  await ui.key('t', { ctrl: true });
  const ok = await waitFor(() => ui.eval(`document.activeElement && document.activeElement.tagName === 'INPUT'`), 3000, 2);
  result.newTabToFocus.push(ok ? Date.now() - t : null);
  await ui.key('Escape');
  await sleep(400);
}
log('ctrl+t', result.newTabToFocus);

result.memory = { tabs1: null, tabs10: null, tabs30: null };
await openTabs(ui, SITES.slice(0, 1));
await sleep(5000);
result.memory.tabs1 = memory(pid);
log('memory 1', result.memory.tabs1.privateMB);

// Frame timing on a playing video page.
result.frames = {};
{
  const toggles = [];
  for (let i = 0; i < 6; i++) toggles.push(...(await frames(ui, () => ui.key('s', { ctrl: true }), 600)));
  result.frames.sidebarToggle = frameStats(toggles);
  const panel = [];
  for (let i = 0; i < 4; i++) {
    panel.push(...(await frames(ui, () => ui.key(',', { ctrl: true }), 700)));
    panel.push(...(await frames(ui, () => ui.key('Escape'), 500)));
  }
  result.frames.settingsOpenClose = frameStats(panel);
  log('frames', result.frames);
}

await openTabs(ui, SITES.slice(1, 10));
await sleep(8000);
result.memory.tabs10 = memory(pid);
log('memory 10', result.memory.tabs10.privateMB);

// Tab switches between loaded tabs.
{
  const ids = await stateTabs(ui);
  const st = await ui.eval(`window.serica.getState().then(s => s.tabs.map(t => [t.id, t.url]))`);
  const loaded = st.filter(([, u]) => /^https?:/.test(u)).slice(-6);
  result.tabSwitchMs = [];
  const sw = [];
  for (let round = 0; round < 2; round++) {
    for (const [id, url] of loaded) {
      let ms = null;
      sw.push(...(await frames(ui, async () => { ms = await switchTo(ui, id, url); }, 300)));
      result.tabSwitchMs.push(ms);
    }
  }
  result.frames.tabSwitch = frameStats(sw);
  result.tabCount10 = ids.length;
  log('tab switch', result.tabSwitchMs);
}

// Idle CPU, 10 tabs, nothing happening (30 s).
{
  await sleep(5000);
  const a = cpuSeconds(pid);
  const t = Date.now();
  await sleep(QUICK ? 10000 : 30000);
  const b = cpuSeconds(pid);
  const cores = Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors'], { encoding: 'utf8' }).trim());
  const wall = (Date.now() - t) / 1000;
  result.idleCpu10 = { cpuSeconds: +(b - a).toFixed(2), wallSeconds: wall, percentOfOneCore: +(((b - a) / wall) * 100).toFixed(2), percentOfMachine: +(((b - a) / wall / cores) * 100).toFixed(2) };
  log('idle cpu', result.idleCpu10);
}

if (!QUICK) {
  await openTabs(ui, [...SITES, ...SITES].slice(10, 30));
  await sleep(10000);
  result.memory.tabs30 = memory(pid);
  log('memory 30', result.memory.tabs30.privateMB);
}

await quit(app);

const json = JSON.stringify(result, null, 2);
if (OUT) writeFileSync(OUT, json);
else console.log(json);
