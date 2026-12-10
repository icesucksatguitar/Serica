// B1 regression: on a fresh profile (after the AI panel has loaded Claude and
// the app restarted), typing youtube.com must load YouTube in the tab.
// usage: node tools/perf/b1-fresh-nav.mjs [--exe path]   (exit 1 on failure)
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { targets, waitFor, isUi, launch, quit, finishSetup, resetTestData, sleep, log } from './lib.mjs';
const i = process.argv.indexOf('--exe');
const EXE = resolve(i > 0 ? process.argv[i + 1] : 'src-tauri/target-test/release/serica-rust.exe');
const DIR = resolve(process.env.TEMP ?? '.', 'serica-b1');
mkdirSync(DIR, { recursive: true });
const shot = async (ui, n) => { const { data } = await ui.send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${DIR}/${n}.png`, Buffer.from(data, 'base64')); };
const pages = async () => (await targets()).filter((t) => !isUi(t) && t.type === 'page').map((t) => t.url).join(' | ');
const tabs = (ui) => ui.eval(`window.serica.getState().then(s => JSON.stringify((s.tabs||[]).map(t => t.url)))`);
async function typeUrl(ui, text) {
  await ui.key('Escape'); await sleep(300);
  await ui.key('t', { ctrl: true }); await sleep(600);
  for (const ch of text) { await ui.send('Input.insertText', { text: ch }); await sleep(80); }
  await sleep(300);
  for (const type of ['rawKeyDown', 'keyUp']) await ui.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
}
const fresh = true;
if (fresh) resetTestData();
let app = await launch(EXE);
await waitFor(() => app.ui.eval(`!!window.serica`), 15000);
if (fresh) {
  await finishSetup(app.ui);
  await sleep(2500);
  await app.ui.key('Escape');
  // Use the AI panel once (Ask), as a user would.
  await app.ui.key('A', { ctrl: true, shift: true });
  await sleep(5000);
  log('with AI open:', await pages());
  await shot(app.ui, 'b-ai');
  execFileSync('python', ['tools/perf/shot.py', String(app.child.pid), `${DIR}/win-ai.png`]);
  await app.ui.key('Escape');
  await sleep(1000);
  await quit(app);
  app = await launch(EXE);
  await waitFor(() => app.ui.eval(`!!window.serica`), 15000);
}
await sleep(2500);
log('cold start pages:', await pages(), await tabs(app.ui));
await typeUrl(app.ui, 'youtube.com');
for (let i = 0; i < 8; i++) {
  await sleep(1000);
  log(i, await tabs(app.ui), '::', await pages());
  if (i === 2 || i === 7) execFileSync('python', ['tools/perf/shot.py', String(app.child.pid), `${DIR}/win-${i}.png`]);
}
await shot(app.ui, 'b-after');
const urls = JSON.parse(await tabs(app.ui));
const live = await pages();
await quit(app);
const ok = urls.some((u) => /^https:\/\/(www\.)?youtube\.com\//.test(u)) && !urls.some((u) => /claude\.ai/.test(u)) && !/claude\.ai/.test(live.split(' | ').filter((u) => !/accounts\.google/.test(u)).join(' '));
log(ok ? 'PASS: youtube.com loaded' : `FAIL: tabs ${JSON.stringify(urls)} pages ${live}`);
log('window shots in', DIR);
process.exit(ok ? 0 : 1);
