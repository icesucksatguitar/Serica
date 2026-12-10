// Phase 5 probe on the isolated test build: Shields line, media section,
// page summary (Ollama path, all local) and hold-to-group. Serves its own
// audio page on 127.0.0.1, so nothing leaves the machine.
// usage: node tools/perf/phase5.mjs [--out dir] [--exe path]
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { launch, quit, finishSetup, resetTestData, waitFor, sleep, log } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const EXE = resolve(arg('--exe', resolve(here, '../../src-tauri/target-test/release/serica-rust.exe')));
const OUT = resolve(arg('--out', 'phase5-out'));
mkdirSync(OUT, { recursive: true });

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

// 20 s of a quiet 440 Hz tone, as a WAV.
function tone() {
  const rate = 8000, n = rate * 20, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 3000), 44 + i * 2);
  return b;
}
const wav = tone();
const art = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#c63"/></svg>');
const page = `<!doctype html><title>Fixture player</title><h1>Fixture player</h1><p>Some text to summarize.</p>
<audio id="a" src="/tone.wav" loop></audio>
<script>
navigator.mediaSession.metadata = new MediaMetadata({ title: 'Fixture Song', artist: 'Probe Artist', artwork: [{ src: ${JSON.stringify(art)}, sizes: '96x96' }] });
navigator.mediaSession.setActionHandler('nexttrack', () => { document.title = 'NEXT'; });
</script>`;
const server = createServer((req, res) => {
  if (req.url === '/tone.wav') return res.writeHead(200, { 'content-type': 'audio/wav' }), res.end(wav);
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(page);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const FIX = `http://127.0.0.1:${server.address().port}/`;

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
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const state = () => ui.eval(`window.serica.getState()`);
const mouse = (type, x, y, buttons = 1) => ui.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });

// ---------------------------------------------------------- §4.6 Shields line
await ui.eval(`window.serica.createTab().then(() => true)`);
await sleep(1500);
const line = await waitFor(() => ui.eval(`${q('.home-shields')}?.textContent ?? null`), 5000);
check('§4.6 the new tab shows the Shields line', /Serica Shields · [\d,]+ trackers? blocked this week/.test(line ?? ''), line);
const centre = () => ui.eval(`(() => { const r = ${q('.home-shields')}.getBoundingClientRect(); return Math.round(r.left + r.width / 2); })()`);
const c1 = await centre();
shot('46-shields-line.png');
await ui.key('s', { ctrl: true });
await sleep(900);
const c2 = await centre();
shot('46-shields-line-sidebar-toggled.png');
await ui.key('s', { ctrl: true });
await sleep(900);
const winMid = await ui.eval(`Math.round(innerWidth / 2)`);
check('§4.6 the line stays put when the sidebar toggles', Math.abs(c1 - c2) <= 1 && Math.abs(c1 - winMid) <= 1, `${c1} / ${c2}, window centre ${winMid}`);
await ui.eval(`${q('.home-shields')}.click()`);
await sleep(700);
check('§4.6 clicking it opens Shields', await ui.eval(`[...document.querySelectorAll('[role="dialog"], h2, h3, div')].some((e) => e.textContent?.trim().startsWith('Serica Shields') && e.textContent.includes('Trackers blocked'))`));
shot('46-shields-sheet.png');
await ui.key('Escape');
await sleep(500);

// ---------------------------------------------------------- §4.4 media
await ui.eval(`window.serica.createTab(${JSON.stringify(FIX)}).then(() => true)`);
await sleep(3000);
const fixTab = (await state()).tabs.find((t) => t.url?.startsWith(FIX));
check('fixture tab opened', !!fixTab);
await ui.eval(`window.serica.mediaControl('play', { tabId: ${JSON.stringify(fixTab.id)} }).then(() => true, (e) => String(e))`);
const row = await waitFor(() => ui.eval(`${q('.nsb-media-item')} ? ${q('.nsb-media-title')}?.textContent : null`), 10000, 200);
check('§4.4 the sidebar shows the playing tab', row === 'Fixture Song', row);
await sleep(2600);
const by = await ui.eval(`${q('.nsb-media-by')}?.textContent`);
check('§4.4 artist from the media session', by === 'Probe Artist', by);
check('§4.4 artwork shown', await ui.eval(`!!${q('.nsb-media-art img')}`));
shot('44-media.png');
const nextBtn = await ui.eval(`(() => { const b = [...document.querySelectorAll('.nsb-media-ctl button')].find((b) => /next/i.test(b.getAttribute('aria-label') ?? '')); if (!b || b.disabled) return false; b.click(); return true; })()`);
check('§4.4 next is enabled with a handler', nextBtn);
await sleep(1500);
const t2 = (await state()).tabs.find((t) => t.id === fixTab.id)?.title;
check("§4.4 next calls the page's handler", t2 === 'NEXT', t2);
await ui.eval(`(() => { const b = [...document.querySelectorAll('.nsb-media-ctl button')].find((b) => /pause/i.test(b.getAttribute('aria-label') ?? '')); b?.click(); return !!b; })()`);
await sleep(3000);
shot('44-media-paused.png');

// ---------------------------------------------------------- §4.5 summary (Ollama: local)
await ui.eval(`window.serica.updateSettings({ preferredAi: 'ollama', pageSummaryMode: 'click' }).then(() => true)`);
await ui.eval(`window.serica.selectTab(${JSON.stringify(fixTab.id)}, true).then(() => true, () => false)`);
await sleep(800);
await ui.key('s', { ctrl: true, shift: true });
// The box is only there when a local model runs; without Ollama, check the Local tab opened.
const local = await waitFor(() => ui.eval(`[...document.querySelectorAll('.mcp-drawer button')].find((b) => b.textContent.trim() === 'Local')?.className || null`), 5000, 100);
const prefilled = await ui.eval(`${q('.mcp-drawer textarea')}?.value ?? 'no model running'`);
check('§4.5 Ctrl+Shift+S opens the Local tab', !!local, `${local}; box: ${prefilled}`);
shot('45-summary-ollama.png');
await ui.eval(`${q('.mcp-drawer')}?.querySelector('button[aria-label*="lose"]')?.click()`);
await sleep(800);
check('drawer closed', !(await ui.eval(`!!${q('.mcp-drawer')}`)));
await ui.eval(`window.serica.updateSettings({ pageSummaryMode: 'off' }).then(() => true)`);
await sleep(800);
await ui.key('s', { ctrl: true, shift: true });
await sleep(1200);
check('§4.5 Off: the shortcut does nothing', !(await ui.eval(`!!${q('.mcp-drawer')}`)));

// ---------------------------------------------------------- tab groups
await ui.eval(`window.serica.createTab(${JSON.stringify(FIX + '?b')}).then(() => true)`);
await sleep(2000);
const ids = (await state()).tabs.filter((t) => t.url?.startsWith(FIX)).map((t) => t.id);
const rect = (id) => ui.eval(`(() => { const e = document.querySelector('[data-sidebar-id=${JSON.stringify(id)}]'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const [a, b] = [await rect(ids[1]), await rect(ids[0])];
check('two fixture rows in the sidebar', !!a && !!b);
const before = ((await state()).folders ?? []).length;
await mouse('mousePressed', a[0], a[1]);
await mouse('mouseMoved', a[0], a[1] + 6); // starts the drag; the list can shift when it does
await sleep(100);
const b2 = await rect(ids[0]); // aim where the target is now, as a person would
for (let i = 1; i <= 8; i++) {
  await mouse('mouseMoved', a[0], a[1] + 6 + ((b2[1] - a[1] - 6) * i) / 8);
  await sleep(30);
}
await sleep(600);
const tgt = await ui.eval(`${q('.nsb-group-target')}?.getAttribute('data-sidebar-id') ?? null`);
const order = await ui.eval(`[...document.querySelectorAll('[data-sidebar-item]')].map((e) => e.getAttribute('data-sidebar-id').slice(-4) + ':' + e.textContent.trim().slice(0, 12)).join(' | ')`);
check('hold highlights the row under the pointer', tgt === ids[0], `target ${tgt?.slice(-4)}, wanted ${ids[0].slice(-4)}, dragged ${ids[1].slice(-4)}; ${order}`);
shot('groups-hold.png');
await mouse('mouseReleased', b2[0], b2[1], 0);
await sleep(1200);
const after = await state();
const grouped = after.tabs.filter((t) => ids.includes(t.id) && t.folderId);
check('hold-to-group makes a group with both tabs', (after.folders ?? []).length === before + 1 && grouped.length === 2, `${(after.folders ?? []).length - before} new, ${grouped.length} grouped`);
check('the new group opens for renaming', await ui.eval(`document.activeElement?.tagName === 'INPUT'`));
shot('groups-new.png');
await ui.key('Escape');
await sleep(400);
shot('groups-done.png');

await quit(app);
server.close();
log(fails ? `${fails} FAILED` : 'all passed', 'out:', OUT);
process.exit(fails ? 1 : 0);
