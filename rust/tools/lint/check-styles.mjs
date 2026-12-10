// Style lint: `npm run lint`.
//
// Hard rules (any occurrence fails):
//   - backdrop-filter / blur() outside src/onboarding (no glass in the interface),
//     except a line marked `allow-glass` (the modal scrim, which the fix pass asks to blur)
//   - `transition: all`
//   - setViewport() outside src/layout/applyLayout.ts (one owner of page bounds)
//   - a hard-coded easing (cubic-bezier(), or ease / ease-in / ease-out /
//     ease-in-out in CSS) outside src/ui/tokens.*: use --ease-* / easing.*
//
// Ratcheted rules (counts per file may only go down; tools/lint/baseline.json
// records today's counts, `npm run lint -- --update-baseline` lowers them):
//   - raw colours (#hex, rgb(), rgba(), hsl()) outside src/ui/tokens.css and src/shared/theme.ts
//   - transitions on layout properties (width, height, top, left, right,
//     bottom, margin, padding) or on box-shadow / filter without a `layout-anim-ok: <reason>` comment
//     on the same line
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.cwd();
const src = join(root, 'src');
const baselinePath = join(root, 'tools', 'lint', 'baseline.json');
const update = process.argv.includes('--update-baseline');

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const files = walk(src).filter((f) => /\.(css|tsx?)$/.test(f));
const rel = (f) => relative(root, f).split(sep).join('/');
const isOnboarding = (f) => rel(f).startsWith('src/onboarding/');
// shared/theme.ts generates the palette from the accent (§5): it is where colours come from.
const isTokens = (f) => rel(f) === 'src/ui/tokens.css' || rel(f) === 'src/ui/tokens.ts' || rel(f) === 'src/shared/theme.ts' || rel(f) === 'src/shared/themeFile.ts';

const stripComments = (text, css) =>
  css ? text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')) : text;

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;
const LAYOUT_TRANSITION = /transition(?:-property)?\s*:[^;]*\b(width|height|top|left|right|bottom|margin[\w-]*|padding[\w-]*|box-shadow|filter)\b/;

// The only files that may call setViewport (the page's native bounds).
const BOUNDS_OWNERS = new Set(['src/layout/applyLayout.ts', 'src/adapter/tauriBridge.ts', 'src/types.ts']);

const errors = [];
const counts = {};

for (const f of files) {
  const css = f.endsWith('.css');
  const raw = readFileSync(f, 'utf8');
  const text = stripComments(raw, css);
  const lines = text.split('\n');
  const rawLines = raw.split('\n');
  let colours = 0;
  let layout = 0;
  lines.forEach((line, i) => {
    const at = `${rel(f)}:${i + 1}`;
    if (!isOnboarding(f) && /backdrop-filter|backdropFilter|\bblur\(/.test(line) && !/allow-glass/.test(rawLines[i] ?? '')) {
      errors.push(`${at}  glass (backdrop-filter/blur) is only allowed in src/onboarding`);
    }
    if (!css && /\bsetViewport\b\s*(\?\.)?\s*\(/.test(line) && !BOUNDS_OWNERS.has(rel(f))) {
      errors.push(`${at}  page bounds are set only by src/layout/applyLayout.ts (brief item 8)`);
    }
    if (!/src[\\/]ui[\\/]tokens\.(css|ts)$/.test(f) && (/cubic-bezier\(/.test(line) || (css && /(?<![\w-])(ease|ease-in|ease-out|ease-in-out)(?![\w-])/.test(line)))) {
      errors.push(`${at}  hard-coded easing — use the motion tokens (--ease-*, easing.*)`);
    }
    if (/transition\s*:\s*all\b/.test(line) || /transition:\s*'all\b/.test(line)) {
      errors.push(`${at}  transition: all — name the properties`);
    }
    if (css && !isTokens(f)) {
      // Colours in a selector (e.g. [data-color='#fff']) are rare; counted anyway.
      colours += (line.match(RAW_COLOUR) || []).length;
      if (LAYOUT_TRANSITION.test(line) && !/layout-anim-ok:/.test(rawLines[i])) layout++;
    }
    if (!css && !isTokens(f)) {
      // In TS/TSX only colours inside string literals count.
      colours += (line.match(/['"`][^'"`]*?(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\()[^'"`]*['"`]/g) || []).length;
    }
  });
  if (colours || layout) counts[rel(f)] = { colours, layout };
}

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
} catch {
  // First run: everything is new.
}

if (update) {
  const next = {};
  for (const [f, c] of Object.entries(counts)) {
    const b = baseline[f] ?? c;
    next[f] = { colours: Math.min(b.colours, c.colours), layout: Math.min(b.layout, c.layout) };
    if (!(f in baseline)) next[f] = c;
  }
  writeFileSync(baselinePath, JSON.stringify(next, null, 2) + '\n');
  console.log(`baseline written: ${Object.keys(next).length} files`);
}

for (const [f, c] of Object.entries(counts)) {
  const b = baseline[f] ?? { colours: 0, layout: 0 };
  if (c.colours > b.colours) errors.push(`${f}  raw colours: ${c.colours} (baseline ${b.colours}) — use tokens from src/ui/tokens.css`);
  if (c.layout > b.layout) errors.push(`${f}  layout-property transitions: ${c.layout} (baseline ${b.layout}) — animate transform/opacity, or add /* layout-anim-ok: reason */`);
}

const total = Object.values(counts).reduce((a, c) => ({ colours: a.colours + c.colours, layout: a.layout + c.layout }), { colours: 0, layout: 0 });
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s)`);
  process.exit(1);
}
console.log(`lint ok — remaining debt: ${total.colours} raw colours, ${total.layout} layout transitions (ratcheted in tools/lint/baseline.json)`);
