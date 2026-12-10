// Shared helpers for the performance and artifact probes: a minimal CDP
// client over WebView2's remote-debugging port, launching the isolated test
// build, and process-tree statistics.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.error('[perf]', ...a);

// ---------------------------------------------------------------- CDP client

export class Cdp {
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((ok, fail) => {
      ws.onopen = ok;
      ws.onerror = () => fail(new Error(`CDP connect failed: ${wsUrl}`));
    });
    return new Cdp(ws);
  }
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    /** Protocol events (no id), e.g. Tracing.dataCollected. */
    this.onEvent = null;
    ws.onmessage = (m) => {
      const msg = JSON.parse(typeof m.data === 'string' ? m.data : m.data.toString());
      if (msg.id === undefined) return this.onEvent?.(msg);
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      msg.error ? p.fail(new Error(msg.error.message)) : p.ok(msg.result);
    };
    // A closed socket fails every call still waiting, instead of leaving it hanging.
    ws.onclose = () => {
      for (const p of this.pending.values()) p.fail(new Error('CDP socket closed'));
      this.pending.clear();
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((ok, fail) => this.pending.set(id, { ok, fail }));
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  async key(key, { ctrl = false, shift = false } = {}) {
    const modifiers = (ctrl ? 2 : 0) | (shift ? 8 : 0);
    const code = key.length === 1 ? (key === ',' ? 'Comma' : `Key${key.toUpperCase()}`) : key;
    const vk = key === ',' ? 188 : key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0;
    for (const type of ['rawKeyDown', 'keyUp']) {
      await this.send('Input.dispatchKeyEvent', { type, key, code, modifiers, windowsVirtualKeyCode: vk });
    }
  }
  close() {
    this.ws.close();
  }
}

// The interface and each profile's pages run in separate WebView2 browser
// processes. Each is started with --remote-debugging-port=0, picks a free
// port and writes it to DevToolsActivePort in its own data directory.
const TEST_ROOTS = [join(process.env.APPDATA ?? '', 'com.serica.browser.test'), join(process.env.LOCALAPPDATA ?? '', 'com.serica.browser.test')];

function portFiles(dir, depth = 0, out = []) {
  if (depth > 5 || !existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    try {
      if (n === 'DevToolsActivePort') out.push(p);
      else if (statSync(p).isDirectory() && !/Cache|Crashpad|Code Cache|IndexedDB|Service Worker/i.test(n)) portFiles(p, depth + 1, out);
    } catch {
      /* removed meanwhile */
    }
  }
  return out;
}

/** Removes the test identity's data (never the user's own profile), so every run starts the same way. */
export function resetTestData() {
  for (const r of TEST_ROOTS) {
    if (!/com\.serica\.browser\.test$/.test(r)) throw new Error(`refusing to delete ${r}`);
    rmSync(r, { recursive: true, force: true });
  }
}

/** All page targets of every browser process of the running test build. */
export async function targets() {
  const ports = new Set();
  for (const f of TEST_ROOTS.flatMap((r) => portFiles(r))) {
    const port = readFileSync(f, 'utf8').split('\n')[0].trim();
    if (port) ports.add(port);
  }
  const lists = await Promise.all(
    [...ports].map((p) =>
      fetch(`http://127.0.0.1:${p}/json/list`)
        .then((r) => r.json())
        .catch(() => []),
    ),
  );
  return lists.flat();
}

export async function waitFor(fn, timeoutMs, stepMs = 25) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* not ready yet */
    }
    if (Date.now() > end) return null;
    await sleep(stepMs);
  }
}

export const isUi = (t) => t.type === 'page' && /^(https?:\/\/tauri\.localhost|tauri:\/\/localhost)/.test(t.url);

// ---------------------------------------------------------------- processes

export function processTree(rootPid) {
  const ps = `Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,PrivatePageCount,WorkingSetSize,KernelModeTime,UserModeTime | ConvertTo-Json -Compress`;
  const all = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  const kids = new Map();
  for (const p of all) {
    if (!kids.has(p.ParentProcessId)) kids.set(p.ParentProcessId, []);
    kids.get(p.ParentProcessId).push(p);
  }
  const out = [];
  const walk = (pid) => {
    for (const c of kids.get(pid) ?? []) {
      out.push(c);
      walk(c.ProcessId);
    }
  };
  const root = all.find((p) => p.ProcessId === rootPid);
  if (root) out.push(root);
  walk(rootPid);
  return out;
}

export function memory(rootPid) {
  const tree = processTree(rootPid);
  const mb = (b) => Math.round(Number(b) / 1048576);
  return {
    processes: tree.length,
    privateMB: mb(tree.reduce((s, p) => s + Number(p.PrivatePageCount), 0)),
    workingSetMB: mb(tree.reduce((s, p) => s + Number(p.WorkingSetSize), 0)),
    largest: tree
      .map((p) => ({ name: p.Name, pid: p.ProcessId, privateMB: mb(p.PrivatePageCount) }))
      .sort((a, b) => b.privateMB - a.privateMB)
      .slice(0, 6),
  };
}

export function cpuSeconds(rootPid) {
  // Kernel + user time, 100 ns units.
  return processTree(rootPid).reduce((s, p) => s + (Number(p.KernelModeTime) + Number(p.UserModeTime)) / 1e7, 0);
}

// ---------------------------------------------------------------- app control

export async function launch(EXE) {
  if (!existsSync(EXE)) throw new Error(`No build at ${EXE}`);
  // Ports from a previous run would point at processes that are gone.
  for (const f of TEST_ROOTS.flatMap((r) => portFiles(r))) rmSync(f, { force: true });
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=0', SERICA_PERF: '1' };
  const t0 = Date.now();
  const child = spawn(EXE, [], { env, stdio: 'ignore', detached: false });
  const target = await waitFor(async () => (await targets()).find(isUi), 30000);
  if (!target) throw new Error('interface never appeared on the debugging port');
  const ui = await Cdp.connect(target.webSocketDebuggerUrl);
  await ui.send('Runtime.enable');
  return { child, ui, t0 };
}

/** Closes the app the way a user would (WM_CLOSE), so it saves its state and
 *  WebView2 flushes local storage; force-kills only if it is still there. */
export async function quit(app) {
  app.ui.close();
  const alive = () => app.child.exitCode === null && app.child.signalCode === null;
  try {
    execFileSync('taskkill', ['/PID', String(app.child.pid)], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
  for (let i = 0; i < 50 && alive(); i++) await sleep(100);
  try {
    execFileSync('taskkill', ['/PID', String(app.child.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    /* already gone */
  }
  await sleep(1500);
}

/** Absolute epoch ms of the interface's first contentful paint. */
export async function firstPaintEpoch(ui) {
  return waitFor(
    () =>
      ui.eval(`(() => { const p = performance.getEntriesByName('first-contentful-paint')[0]; return p ? performance.timeOrigin + p.startTime : 0; })()`),
    20000,
  );
}

/**
 * Completes first-run setup the way the setup window does (a name is
 * required), so later launches open straight to the browser as a returning
 * user's would. Works from either the setup window or the browser interface.
 */
export async function finishSetup(ui) {
  // The interface may still be starting: give it a moment, and let no step's
  // rejection (Tauri rejects with plain strings) abort the others.
  await sleep(1200);
  const step = (js) => ui.eval(`Promise.resolve().then(() => ${js}).then(() => true, (e) => 'failed: ' + String(e))`);
  const results = [
    await step(`window.serica.updateSettings({ userProfile: { name: 'Test' }, tourDone: true })`),
    await step(`window.serica.onboardingFinish ? window.serica.onboardingFinish() : null`),
    await step(`window.serica.updateSettings({ setupVersion: 99 })`),
    await step(`localStorage.setItem('serica_sidebar_guide_v1', '1')`),
    // "What's new" opens when the last version seen differs from this one.
    await step(`window.serica.getUpdateStatus().then((s) => localStorage.setItem('serica_last_seen_version', s.currentVersion))`),
  ];
  const failed = results.filter((r) => r !== true);
  if (failed.length) log('setup steps failed:', failed.join('; '));
}

