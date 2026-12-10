// B7: Settings > Performance against Windows' own counters.
//   node tools/perf/b7-metrics.mjs
// Opens three sites, then compares get_browser_metrics with each process's
// private working set as Windows reports it (Task Manager's Memory column),
// checks that every web tab got its renderer, that the view polls every 2 s
// only while it is open, and saves a screenshot.
import { waitFor, launch, quit, finishSetup, resetTestData, sleep, processTree } from './lib.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXE = path.resolve(HERE, '../../src-tauri/target-test/release/serica-rust.exe');
const SHOT = path.resolve(HERE, '../../../docs/overhaul/screens/fix-pass/B7-after-performance.png');
const SITES = ['https://en.wikipedia.org/wiki/Web_browser', 'https://www.youtube.com/', 'https://github.com/'];

resetTestData();
{
  const f = await launch(EXE);
  await waitFor(() => f.ui.eval(`!!window.serica`), 15000);
  await finishSetup(f.ui);
  await sleep(1500);
  await quit(f);
}
const app = await launch(EXE);
const ui = app.ui;
await waitFor(() => ui.eval(`!!window.serica`), 15000);
await ui.key('Escape');
for (const u of SITES) {
  await ui.eval(`window.serica.createTab(${JSON.stringify(u)}).then(() => true)`);
  await sleep(4000);
}
await sleep(3000);

// Windows' figure for each process in the tree, sampled now.
function windowsPrivate(rootPid) {
  const pids = new Set(processTree(rootPid).map((p) => p.ProcessId));
  const ps = `Get-CimInstance Win32_PerfRawData_PerfProc_Process | Select-Object IDProcess,WorkingSetPrivate | ConvertTo-Json -Compress`;
  const all = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  const by = new Map();
  for (const p of all) if (pids.has(p.IDProcess)) by.set(p.IDProcess, Number(p.WorkingSetPrivate) / 1048576);
  return by;
}

await ui.eval(`window.serica.getBrowserMetrics().then(() => true)`); // primes CPU deltas
await sleep(1000);
// Windows is read just before and just after, so a process whose memory moves
// while we sample shows as a range.
const before = windowsPrivate(app.child.pid);
const m = await ui.eval(`window.serica.getBrowserMetrics()`);
const after = windowsPrivate(app.child.pid);
const total = (w) => [...w.values()].reduce((a, b) => a + b, 0);
console.log(`processes: serica ${m.processCount}, windows ${after.size}`);
console.log(`total private working set: serica ${m.totalMemoryMb.toFixed(1)} MB, windows ${total(before).toFixed(1)}..${total(after).toFixed(1)} MB`);
console.log('rows (windows before..after, for rows that are one process):');
for (const r of m.processes) {
  const w = r.kind !== 'tab' && before.has(r.pid) ? `${before.get(r.pid).toFixed(1)}..${after.get(r.pid)?.toFixed(1)}` : '';
  console.log(`  ${r.kind.padEnd(7)} pid ${String(r.pid).padEnd(6)} ${r.memoryMb.toFixed(1).padStart(7)} MB ${r.cpuPct.toFixed(1).padStart(5)}%  ${w.padEnd(16)} ${r.name.slice(0, 40)}`);
}
const tabs = m.processes.filter((r) => r.kind === 'tab');
const unassigned = tabs.filter((r) => !r.isSleeping && r.memoryMb === 0);
console.log(`web tabs: ${tabs.length}, awake without memory: ${unassigned.length}`);

// Polling: count calls while the view is open, then while it is closed.
await ui.eval(`(() => { const s = window.serica; const f = s.getBrowserMetrics; window.__b7 = 0; s.getBrowserMetrics = (...a) => { window.__b7++; return f.apply(s, a); }; return true; })()`);
await ui.key(',', { ctrl: true });
await sleep(900);
await ui.eval(`([...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Performance')?.click(), true)`);
await sleep(600);
await ui.eval(`(window.__b7 = 0, true)`);
await sleep(10_000);
const open = await ui.eval(`window.__b7`);
await ui.eval(`(document.querySelector('.act')?.scrollIntoView({ block: 'start' }), true)`);
await sleep(2500);
execFileSync('python', [path.resolve(HERE, 'shot.py'), String(app.child.pid), SHOT]);
await ui.key('Escape');
await sleep(800);
await ui.eval(`(window.__b7 = 0, true)`);
await sleep(6000);
const closed = await ui.eval(`window.__b7`);
console.log(`metrics calls: ${open} in 10 s with Performance open, ${closed} in 6 s after closing`);
console.log(`screenshot: ${SHOT}`);
await quit(app);
