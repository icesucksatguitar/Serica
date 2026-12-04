# Next: where the overhaul stands, and how to pick it up

Branch `main` (from 0.5.9 / `b7f18a1`). Work completed through **Phase 7**; Phase 8 (Polish pass & remaining animations) is next.

## Done

| Commit | Phase | What |
|---|---|---|
| `b616f65` | 0 | Audit (AUDIT.md), performance baseline (PERF.md), sidebar artifact analysis (SIDEBAR_ARTIFACTS.md), probe tooling (`rust/tools/perf`) |
| `9a4c9a1` | 2 | Design tokens (`src/ui/tokens.css`, `tokens.ts`), Geist bundled locally (Google Fonts CDN gone), theme applied before first paint, glass removed outside `src/onboarding`, `transition: all` gone, opaque window, page and detached-window backgrounds that follow the theme, `npm run lint` in CI |
| `47af040` | 3 | Layout engine `src/layout/` (Item 8): sidebar state machine with a full transition table and watchdog, pure `computeLayout` with device-pixel snapping and invariants, one store persisted before first paint, `applyLayout.ts` as the only caller of `setViewport` (lint-enforced). Item 1: the sidebar docks beside the page (reserve-then-reveal); peek and resize draw over a frozen snapshot; window-region holes, underlays, the rounded page region (`clip_win.rs`) and the global `--disable-direct-composition-video-overlays` flag are deleted |
| `9794a4d` | 3 | Item 5: top bar full / slim (32px) / hidden, in Settings → Appearance → Top bar, the bar's right-click menu and Ctrl+Shift+B; hidden peeks over a frozen page; persists, migrates the old "hide on websites" switch |
| `2d830f5` | 3 | Item 4: one `SiteControls` component; `layout.siteControlsHost` picks the top bar, slim bar or sidebar; moves between hosts (FLIP) and keeps focus |
| `b7f18a1` | 3 | Cleanup of code the hole removal left unused; this file |
| `ba1fd7c` | 4 | WAAPI motion layer (`src/ui/motion/`): interruptible `animate()`, compositor-only `flip()`/`flipFromRect()`, variant-driven `Presence` (`panel`/`drawer`/`command`/`fade`) with `coversPage` gating, full-chain `reduceMotion` setting & parity rules |
| `f86bc24` | 4 | Panel flash elimination, settled-preview capture & `switch_holding` WAAPI tab-switch crossfade + loading placeholder/progress bar, prewarmed warm-reused native assistant view (`assistant_prewarm`), idle panel/history preloading, module caches |
| `2d419b1` | 5 | Local QOL evaluators (`homeQol.ts`: math, units, tz, `@` tabs, `>` commands, Tab site shortcuts, typo domains, `note:` scratchpad), closed-tab/clipboard backend & bridge APIs, unit tests |
| `a289d8c` | 5 | Rebuilt minimal Homescreen from scratch (`Homescreen.tsx`, `styles/home.css`, old widgets/backgrounds/Jacquard/Inter fonts removed), Geist greeting + boundary crossfade, locale date/time + mini calendar popover, optimistic `<50ms` Ctrl+T focus |
| `3005987` | 6 | Rebuilt `serica://settings` (`SettingsPage.tsx`, `PerformanceView.tsx`, `settingsData.ts`, `shortcuts.ts`, `FpsOverlay.tsx`), deep links (`serica://settings/<section>`), instant search + highlighting, keyboard shortcut rebinding with conflict detection, live Windows browser/WebView2 process/CPU/memory metrics & sparkline + tab sleep/end actions, OS Windows DWM accent option, left/right sidebar docking, smooth scrolling toggle, compact/comfortable density, and download behavior controls |
| (next) | 7 | Split Vite vendor chunks (`index` 559.6→370.5 kB), pre-applied density/accent/side in `index.html`, deferred idle panel preloads & hover-warmed Ask assistant, lazy session restore (`restore_session_unloads_inactive_tabs`), bounded `Previews` LRU + active-tab-only preview decode, virtualized `Sidebar` lists (>48 Today tabs) + `React.memo` chrome panels, 75 ms tab-switch crossfade, wired `preloadMode` (`off`/`hover`/`aggressive`) + Memory Saver `SpareRendererForSitePerProcess` & 45 s trim, fixed fresh-install `<WhatsNew>`/`<LiquidMetalCanvas>` 132 FPS WebGL bug, fixed stationary-cursor `useEdgeRelay`/`edge_watch` polling, and added blur/pointer-capture cursor-lockup cleanup (`PERF.md`, `DECISIONS.md` D13) |

Checks at Phase 7: `tsc` clean; `npm test` 69 passed; `npm run lint` ok (1,251 raw colours, 14 layout transitions); `npm run build` ok (zero chunk warnings); `cargo test --lib` 82 passed (3 ignored); `npm run perf` & `npm run perf:artifacts` (`videoPlaying: true`, 45 frames); live smoke passed (55-tab virtualization 35 DOM rows, blur resize unlock, `preloadInstalled: true`).

## Behaviour changes a user will notice

- The expanded sidebar now **pushes the page aside** instead of floating over it. Pointing at the left edge still peeks it, over a frozen picture of the page.
- Pages are **plain rectangles**: no 12px rounded corners.
- New tabs open to a clean minimal homescreen (Geist greeting, focused 52px search bar without buttons/widgets/wallpapers, quiet locale date + time with hover mini calendar) and support local math, unit conversions, time zones, `@` tab search, `>` commands, `yt`+Tab site shortcuts, typo correction, `note:` scratchpad, recently closed tabs (`Shift+Delete` dismiss), and clipboard URL offer.
- Menus, settings, command bar, history, shields, extensions, downloads, and the AI panel are prewarmed after first paint and enter via interruptible WAAPI motion only once the viewport cover is ready (no initial blank/half-painted flash, no unmounted cache flicker on reopen).
- Tab switches hold until the target webview surfaces and crossfade smoothly across a settled snapshot (or calm favicon/title placeholder on uncached loads); pointing at top-bar actions prewarms their chunks.
- With the top bar hidden, pointing at the top edge peeks it over a frozen page; with the sidebar open, back/forward/reload and the address are at the top of the sidebar.

## Next steps, in order

1. **Phase 8: Polish pass & remaining animations** (`POLISH_LOG.md`, light/dark screenshots, Items 10, 14).
2. **Phase 9: Intro, compact onboarding & interactive tour** (Items 9, §4, 13).
3. **Final verification & §8 checklist** (macOS port skipped per user request).

Still open from Phase 3's acceptance criteria (for the verification pass): a screen recording with the app in front, to check video playback while toggling, at 125/150/200% scale and in light theme. The probes here capture the window's own pixels, which don't include hardware video planes.

## How to work on it

- **Build a probe binary** (test identity, never the real profile): see PERF.md. `tauri build` fails its version check because `Cargo.lock` isn't tracked (DECISIONS D7); use the `cargo build --release --features custom-protocol` command with `TAURI_CONFIG` there. A release build takes about 7 minutes and embeds the interface, so `npm run build` alone doesn't update it.
- After a release build, `git restore rust/src-tauri/gen/schemas`: it rewrites those files, and they shouldn't be committed.
- **Probes**: `npm run perf`, `npm run perf:artifacts`, `node tools/perf/screens.mjs <dir>`. They wipe only `%APPDATA%`/`%LOCALAPPDATA%\com.serica.browser.test`. They capture the window itself (`tools/perf/shot.py`, PrintWindow), never the screen, because a screen grab once recorded another app that was on top. The real mouse pointer near the test window's left edge makes the sidebar peek in captures.
- `window.__sericaLayout` is the layout store, so probes can read and drive it (`get()`, `layout()`, `send('TOGGLE')`, `setTopBar('slim')`).
- `npm run lint` ratchets raw colours (1,356 left) and layout transitions (14 left) per file in `tools/lint/baseline.json`. Lower them as you rebuild files (`npm run lint -- --update-baseline`); new code can't add any.
- Decisions so far: DECISIONS.md D1-D12. `serica_engineering_directive.md` (from 0.5.9) overlaps the brief, and the brief wins; fold its cursor-lockup item into Phase 7.
- AUDIT.md line numbers refer to `2f9cf4c`, not to this branch.
