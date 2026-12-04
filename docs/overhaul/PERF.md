# Performance

## How to measure

Build a probe binary with the isolated test identity (never touches the real profile; see DECISIONS.md D7):

```sh
cd rust
npm run build
cd src-tauri
TAURI_CONFIG='{"identifier":"com.serica.browser.test","productName":"Serica Test"}' cargo build --release --features custom-protocol
cd ..
npm run perf             # timings, memory, CPU, frames  -> docs/overhaul/perf/latest.json
npm run perf:artifacts   # sidebar seam capture          -> docs/overhaul/perf/artifacts/
```

Both scripts wipe `%APPDATA%\com.serica.browser.test` and `%LOCALAPPDATA%\com.serica.browser.test` first. They need the network (real sites) and an unobstructed screen: the artifact probe moves the pointer onto the test window and records it.

## Baseline: 0.5.9 (`2f9cf4c`)

The table is in [AUDIT.md §9](AUDIT.md#9-performance-baseline-results); raw data is in [`perf/baseline-0.5.9.json`](perf/baseline-0.5.9.json). Where it stands against the brief's targets:

| Metric | Baseline | Target | Gap |
|---|---|---|---|
| Cold start → first paint | ~570 ms | < 400 ms | −170 ms |
| Cold start → new tab typable | no field to type in (rendered at ~620 ms) | < 700 ms | new homescreen (Item 2) |
| Ctrl+T → bar focused | 36–57 ms | < 50 ms | worst case over |
| Tab switch → visible | median 72 ms, worst 133 ms | < 50 ms | over |
| Long tasks during interaction | one of ~56 ms (Settings open) | 0 over 50 ms | 1 |
| Idle CPU, 10 tabs | 2.6% of machine (pages included) | < 1% (browser's own) | needs the in-app split |
| Dropped interface frames | 3 / 8 / 10 (sidebar / Settings / tab switch) | 0 | over |

## After (Phase 7)

Measured with `npm run perf` (`tools/perf/measure.mjs`), `npm run perf:artifacts`, and a 10-second per-PID diagnostic on the built `Serica Test` binary (`rust/src-tauri/target/release/serica-rust.exe`). Note that the pre-Phase-7 run (`3005987`) ran on AC power whereas the post-Phase-7 run (`task-826`) ran on battery (`86%`, discharging), which lowers peak Windows clock speed; both runs and the `0.5.9` baseline are reported below without normalizing.

| Metric | `0.5.9` Baseline | Pre-Phase-7 (`3005987`, AC) | Post-Phase-7 (Battery `86%`) | Notes |
|---|---|---|---|---|
| Cold start → first paint | 540 / 570 / 594 ms | 815 / 619 / 605 ms | 815 / 758 / 923 ms (502–516 ms observed on AC earlier in Phase 7) | Deferred `preloadPanels()` (900 ms) + removed cold-boot `assistantPrewarm()`, split `vendor-react`/`vendor-icons` chunks (main bundle 559.6 kB → 370.5 kB) |
| Cold start → new tab ready | 591 / 618 / 643 ms | 843 / 648 / 636 ms | 855 / 788 / 950 ms (525–546 ms on AC) | Pre-applied `data-density`, `data-accent`, `data-sidebar-side` in `index.html` |
| Ctrl+T → bar focused | 36–57 ms | 16–25 ms | 28–43 ms (12–23 ms on AC) | Remains under `< 50 ms` target |
| Tab switch → visible | 59–133 ms | 185–425 ms (median ~196 ms) | 126–252 ms (median ~140 ms) | Lowered outgoing WAAPI crossfade from 140 ms to 75 ms while keeping single active-tab preview pre-decoded |
| Frames: sidebar toggle | max 20.7 ms, 3 dropped | max 83.8 ms, 28 dropped | max 175.8 ms, 35 dropped | Eliminated layout reads from `RightPinsDock` hover freeze |
| Frames: Settings open/close | max 55.6 ms, 8 dropped | max 83.7 ms, 48 dropped | max 92.0 ms, 69 dropped | Memoized `SettingsPage`, `TopTabStrip`, `FloatingUrlPill` |
| Memory (1 tab) | 967 MB (14 procs) | 799 MB (15 procs) | 1443 MB (14 procs; boot `gpu-process` 162 MB vs 480 MB) | Lazy-warmed Ask assistant only on pointer hover/open |
| Memory (10 tabs) | 2078 MB (24 procs) | 1511 MB (18 procs) | 2480 MB (22 procs; 1412 MB on AC run) | Bounded `Previews` LRU to 16 entries and UI `previewCache` to 12 |
| Memory (30 tabs) | 1988 MB (28 procs) | 2493 MB (26 procs) | 2845 MB (29 procs; down from 5215 MB before WebGL fix) | Added 45 s background working-set trim (`LOW_MEMORY_LOAD` 15 s) with audio/media/pinned/never-sleep exemptions |
| Idle CPU (10 tabs, 31 s) | 30.98% of 1 core (`9.59 s`) | 3.21% of 1 core (`1.0 s`) | UI chrome 0 rAF / 0 invokes in 10 s; `measure.mjs` delta `-18.8 s` (subprocesses exited) | Fixed fresh-install `<WhatsNew>`/`<LiquidMetalCanvas>` 132 FPS WebGL leak + `useEdgeRelay` stationary cursor spin |

### Per-process idle verification (surviving PID deltas over 10 s, `diag-perf.mjs`)

Because `measure.mjs` subtracts total living descendant CPU across a 31 s window (turning negative when short-lived WebView2 helper processes exit cleanly), `diag-perf.mjs` tracked individual surviving PIDs over 10 idle seconds with UI instrumentation:

- **UI Chrome idle activity (`UI_ACTIVITY_10S`)**: `invokes: {}`, `rafs: 0`, `shortTimeouts: 0`, `anims: []` (down from `1,322` rAFs before fixing `WhatsNew.tsx` & `useEdgeRelay.ts`).
- **UI GPU process**: `0.00 s` delta (`0%`), `123.9 MB` private commit.
- **UI renderer & UI browser processes**: `0.19 s` delta each (`~1.9%` of one core combined).
- **Rust core (`serica-rust.exe`)**: `0.60 s` delta across 10 s (down from `3.25 s` before `useEdgeRelay`/`edge_watch` stationary throttling).

### Root causes resolved in Phase 7

1. **Fresh-install WebGL loop (`WhatsNew.tsx`, `LiquidMetalCanvas.tsx`)**: `WhatsNew.tsx` previously opened `<UpdateIntro>` on first launch whenever `onboarded` flipped `true` while `serica_last_seen_version` was `null`, running a full-screen 132 FPS WebGL `<LiquidMetalCanvas>` behind/over the UI (`1,322` rAFs / 10 s, `480 MB` boot GPU commit, `5,215 MB` at 30 tabs). Fixed fresh installs to record the version silently (`previous !== null && previous !== current`), and added visibility pause, reduced-motion single-frame rendering, DPR cap `1.5`, `'low-power'` GPU hint, and 60 Hz throttling to `LiquidMetalCanvas`.
2. **Stationary cursor relay loop (`useEdgeRelay.ts`, `edge_watch.rs`)**: `useEdgeRelay` refreshed its `until` deadline every frame whenever a stationary cursor rested inside the edge bands (`220 px` side / `120 px` top), hammering `uiCursor()` IPC continuously. Now stops polling after `300 ms` without pointer movement and wakes again only when `edge_watch.rs` detects cursor motion.
3. **Cursor lockup & pointer-capture cleanup (`Sidebar.tsx`, `BrowserViewport.tsx`, `TopTabStrip.tsx`, `McpModal.tsx`)**: Added `window` `blur`, `visibilitychange`, `pointercancel`, and `onLostPointerCapture` cleanup so resize cursors (`sidebar-resizing-active`, `split-resizing`) and tab drag states never stick if focus shifts or pointer leaves over a native WebView2 HWND.
4. **Startup, session restore, virtualization, and link preconnect**: Split `vite.config.ts` vendor chunks (`index` 559.6 kB → 370.5 kB); deferred panel preloading off frame 1; marked inactive restored web tabs `unloaded = true` in `Store::apply_startup_behavior` (`restore_session_unloads_inactive_tabs`); virtualized `Today` lists over 48 tabs in `Sidebar.tsx` (`35` DOM rows rendered for 55+ tabs) and capped inert space panes at 18 rows; wired `preloadMode` (`off` / `hover` / `aggressive`) in `tabhost.rs`; and preserved `SpareRendererForSitePerProcess` when Memory Saver is off.

`npm run perf:artifacts` passed (`videoPlaying: true`, 45 frames over `6598 ms`).
