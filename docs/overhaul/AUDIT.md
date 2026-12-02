# Phase 0 audit

Written before any product code changed. **Commit audited: `2f9cf4c` (main, version 0.5.9).** An earlier draft was written against a stale local checkout (0.5.6) by mistake and has been replaced. Every line number below refers to 0.5.9.

Machine for the measurements: Intel i5-12450HX (12 threads), Intel UHD + RTX 3050 Laptop GPU, 15.7 GB RAM, Windows 11 build 26300, 144 Hz panel at 100% scale.

Where the brief assumes Electron, the platform is different. Each section says what the Electron term maps to here; conflicts are in [DECISIONS.md](DECISIONS.md).

---

## 1. Stack

| | Windows (`rust/`) | macOS (`macos/`) |
|---|---|---|
| Shell | **Tauri 2** (Rust), not Electron | Tauri 2 (Rust) |
| Tab content | **WebView2** (Edge Chromium): one native child webview per live tab (`Window::add_child`), each its own HWND | **WKWebView**, one per live tab |
| Interface | A separate WebView2 (label `main`) filling the window, running the React app | Same, in a WKWebView |
| First run | A separate borderless, transparent window (`onboarding.rs:70`) running `src/onboarding/` | Same |
| UI framework | React 18; no state library (useState plus a few `useSyncExternalStore` modules) | Same codebase, forked |
| Styling | Plain global CSS: 24 files, 24,151 lines (`theme.css` alone 10,918), 131 `!important` | Forked |
| Code size | 27,436 lines TS/TSX, 17,409 lines Rust | — |
| Build | Vite 6 + `tsc --noEmit`; cargo. `Cargo.lock` isn't tracked, so `tauri build` now fails its version check (crate `tauri` 2.13 vs npm `@tauri-apps/api` 2.12.4); `build.py` sidesteps it with `cargo build --release --features custom-protocol` | Same |
| Tests | 38 unit tests (`tools/tests/*.test.ts`), `cargo test`. All pass on `2f9cf4c`; `tsc` is clean | Same + `macos.test.ts` |
| Lint | **None** | None |

`diff -rq rust/src macos/src` lists 69 differing files: the frontends are forks. **Decision D1:** Windows is the primary target and macOS follows each phase.

What the brief calls `BrowserView`/`WebContentsView` is a **Tauri child `Webview`**: an HWND hosting a WebView2 controller that always draws **above** the interface webview. HTML can't draw over a live page, which is the same constraint Electron has.

## 2. Process and view map

```mermaid
flowchart TB
  subgraph Host["serica-rust.exe (Rust; main thread = UI thread)"]
    TabHost["TabHost (tabhost.rs)<br/>page views: bounds, show/hide, reconcile()"]
    Clip["serica-clip thread (clip_win.rs)<br/>SetWindowRgn on every page HWND:<br/>rounded corners + holes, animated per DwmFlush"]
    Store["Store (store.rs): tabs, spaces, settings"]
  end
  subgraph Main["Main window (decorations off, transparent: true)"]
    UI["Webview 'main': React interface"]
    P1["Child webview tab-N (active page)<br/>own HWND above the UI, white background"]
    P2["Hidden child webviews (other tabs)"]
    AI["Child webview assistant-N (on demand)"]
    EXT["Child webview: extension popup (ext_popup.rs)"]
  end
  subgraph Setup["Setup window (onboarding.rs, transparent)"]
    OB["Onboarding + Cinematic intro"]
  end
  subgraph Det["Detached windows (detached.rs)"]
    DUI["Toolbar webview"]
    DP["Page webview"]
  end
  UI -- "set_viewport(x,y,w,h,radius)" --> TabHost
  UI -- "set_viewport_hole(id, rect, anim)" --> Clip
  UI -- "freeze_viewport / thaw_viewport" --> TabHost
  TabHost -- "set_bounds / show / hide" --> P1
  TabHost -- "set_pages(rects, radius)" --> Clip
  Clip -- "SetWindowRgn" --> P1
  Store -- "state-update events" --> UI
```

### Every call that sets bounds, visibility or a region on a native view

| Call | File:line | Triggered by |
|---|---|---|
| `TabHost::apply_bounds` → `wv.set_bounds` | `src-tauri/src/tabhost.rs:737-743` | `set_bounds`, `reconcile`, split |
| `TabHost::set_bounds(b, corner_radius)` | `tabhost.rs:1095` | `set_viewport` (`commands.rs:457`) ← `BrowserViewport.reportBounds` (`BrowserViewport.tsx:295`) |
| `add_child` at creation | `tabhost.rs:722`, `:1216` (profile probe), `:1387` (assistant); `ext_popup.rs:141`; `detached.rs:102` | `reconcile`, assistant, extension popups, detached windows |
| `show()` / `hide()` (tab switch, sleep) | `tabhost.rs:864`, `:894`, `:1009`, `:1217`, `:1375`; `detached.rs:147`, `:224` | `reconcile` |
| `TabHost::set_visible` (freeze/thaw) | `tabhost.rs:1322`; `commands.rs:594`, `:604` | `BrowserViewport` freeze |
| Extension popup bounds | `ext_popup.rs:105` | extension button |
| Detached toolbar bounds | `detached.rs:62` | detached resize |
| **`SetWindowRgn` on page HWNDs** | `clip_win.rs:287-311` (worker), `webview_win.rs:1943-1947` (clear) | every bounds change (rounded corners) and every hole (18 ids, `useViewportOverlay.ts:467-471`, plus `sidebar-lib`, `sidebar-lib-panel`) |
| Window show / geometry | `lib.rs:94`, `window_state.rs:69`, `onboarding.rs:103,125,150` | startup, setup hand-off |

There are **three independent mechanisms** for putting interface over a page, each with state on both sides of the IPC boundary:
1. moving or resizing it (`set_viewport`);
2. cutting holes in its window region and drawing a snapshot ("underlay") underneath (`set_viewport_hole`);
3. hiding it behind a snapshot (`freeze_viewport`).

New in 0.5.9, the region isn't only for holes: **every page always carries a rounded-rectangle window region** (12px radius, `App.tsx:1037-1044`, `clip_win.rs:257-284`). It's applied by the clip thread after `set_bounds` runs on the main thread.

## 3. Layout state inventory

| State | Lives in | Written by | Read by | Problem |
|---|---|---|---|---|
| Sidebar open (intent) | `App.tsx:185` `useState sidebarOpen` | Ctrl+S/E (`App.tsx:869`), toggle button, `closeSidebar` | `Sidebar` (`pinnedOpen`) | not persisted |
| Sidebar expanded vs rail | `settings.sidebarExpanded` → `App.tsx:1031` | Settings, `toggleSidebar` (`:187-194` also writes it) | App (`collapsedSidebar`), Sidebar (`expanded` **and** `autoHide`, `:1270-1271`) | the same flag drives two props |
| Sidebar visible (effective) | `Sidebar.tsx:580` `visible = sidebarVisibility(autoHide, pointerX, isOverOrActive)` | pointer, menus, drag, guide, `pinnedOpen` | hole effect | derived separately from `sidebarOpen` |
| Sidebar hole state | `Sidebar.tsx:641` `holeShown` ref, `:583` `holeReady`, `:635` `snap` | the hole effect (`:655-743`) | `shown` (`:630`) | three copies of "on screen" |
| Sidebar on screen (DOM) | `html.sidebar-covering` + `--sidebar-cover` (`Sidebar.tsx:849-850`) | Sidebar effect | `chrome.css` (14 rules), `sidebar.css` (4) | a fourth copy |
| Sidebar hole (native) | Rust `Clipper.holes["sidebar"]` | `set_viewport_hole` | clip thread | a fifth copy, across IPC |
| Sidebar width | `settings.sidebarWidth`, `App.tsx:1060` `useState` (synced by effect), `Sidebar.tsx:390` `startWidthRef`, `holeWidth = effWidth + SIDEBAR_INSET + 18` (`:636`) | drag, settings | Sidebar, hole | four copies; clamped 160–520 in App only |
| Top bar auto-hide | `settings.topBarAutoHide` → `topBarAutoHideOn` (`App.tsx:1049`) → `useTopBarAutoHide` | settings, pointer | App, `contentTop` | plus the `topbar` hole and underlay |
| Top bar height | `TOP_BAR_HEIGHT = 40` (`useTopBarAutoHide.ts:14`) → `--topbar-h` (`App.tsx:1211`) | — | CSS | fallbacks disagree three ways: 3× `30px`, 3× `35px`, 10× `40px` |
| Content rect | `BrowserViewport` `geometryRef` (CSS px, `Math.round`) → Rust `host.bounds` (× text scale) → `pane_bounds` → clip thread (floor/ceil in device px) | `reportBounds` | TabHost, clip worker | three rounding sites, two threads |
| Page frame | `SHELL_PAD 8`, `PAGE_CORNER_RADIUS 12`, `COLLAPSED_SIDEBAR_W 56` (`App.tsx:1033-1044`) | constants | `BrowserViewport`, clip | — |
| Page covered by overlay | `useViewportOverlay.ts` `count` and `covered`; `BrowserViewport` `freezeApplied` and `wantFrozen`; Rust `host.visible` | panels (`App.tsx:1181`) | BrowserViewport, menus | four copies |
| HTML fullscreen | `App.tsx:292` | `BrowserViewport.onFullscreenChange` | App | — |
| Device scale factor | never in JS; `GetDpiForWindow` per region in Rust | — | clip worker only | JS rounds without knowing it |

**Conclusion:** "is the sidebar on screen" has five representations. Async effects reconcile them, guarded by sequence counters (`holeSeq`) and fixed sleeps (`sleepMs(SLIDE_IN_MS + 40)`, `Sidebar.tsx:684`). An event that arrives between those awaits leaves the copies disagreeing until the next event. That's the structural root of the sidebar bug family (Item 8).

## 4. Glass inventory

| File | `backdrop-filter` |
|---|---|
| `src/styles/theme.css` | 86 |
| `src/styles/panels.css` | 12 |
| `src/styles/sidebar.css` | 10 |
| `src/styles/home.css`, `home3.css` | 6 + 6 |
| `src/styles/motion2.css` | 4 |
| `src/onboarding/intro.css` | 4 (allowed) |
| `src/styles/settings.css`, `settings3.css`, `chrome.css` | 2 + 2 + 2 |
| `src/onboarding/onboarding.css` | 2 (allowed) |
| `src/styles/toptabs.css` | 1 |

There are also 97 `blur(` / `filter: blur` uses. Window materials: `"transparent": true` on the main window (`tauri.conf.json:24`) and on the setup window (`onboarding.rs:70`); no Mica or Acrylic calls. **Page views are created opaque white** (`tabhost.rs:640`) in every theme. Line-by-line list: [AUDIT_APPENDIX.md §A](AUDIT_APPENDIX.md).

## 5. Animation inventory

| Measure | Count |
|---|---|
| `@keyframes` | 85 |
| `transition: all` | 41 |
| Transitions on layout properties | 17 |
| Transitions on `box-shadow` / `filter` / `backdrop-filter` | 31 |
| Raw hex / `rgb()` in CSS | 1,197 |
| Raw hex in TSX | 55 |

Motion values are repeated in CSS, in TypeScript (`Sidebar.tsx:729`, `cubic-bezier(0.32, 0.72, 0, 1)`), and in Rust: the clip thread replays the same curve with a hand-tuned lead of +8 / −12ms to keep up with the CSS (`Sidebar.tsx:729`, `:740`). Durations disagree: sidebar 320ms in and 240ms out (`Sidebar.tsx:58-59`), top bar 200ms (`theme.css:10564`). Full lists: [AUDIT_APPENDIX.md §B–D](AUDIT_APPENDIX.md).

## 6. Performance baseline

Measured with `rust/tools/perf/measure.mjs` on a release build of `2f9cf4c` with the isolated test identity (`com.serica.browser.test`). Results: [§9](#9-performance-baseline-results). Frame-level artifact evidence: `rust/tools/perf/artifacts.mjs` + `seamcap.py` ([SIDEBAR_ARTIFACTS.md](SIDEBAR_ARTIFACTS.md)).

## 7. Bug repros and confirmed causes

### Item 1: sidebar artifacts on YouTube and other media sites
Repro: open a YouTube video, play it, press Ctrl+S repeatedly. Full analysis with captured frames: [SIDEBAR_ARTIFACTS.md](SIDEBAR_ARTIFACTS.md).

0.5.9 already tries one fix from the brief's list: it passes `--disable-direct-composition-video-overlays` to every page (`tabhost.rs:604-610`), turning hardware video overlays off globally. The artifacts persist with it on, so overlays aren't the main cause. The brief also asks not to ship this flag globally, because it moves every video onto the slower composition path.

### Item 4: site controls missing when the top bar is hidden
Repro: Settings → "Hide the top bar on websites" on; open a site; let the bar hide; press Ctrl+S. The sidebar opens with an empty toolbar row.
**Cause (confirmed in code):** back, forward, reload and the URL exist only inside `.floating-top-chrome-capsule` in `App.tsx`. `Sidebar.tsx` has no site controls. "Moving them into the sidebar" is a CSS transform of the capsule's children under `html.sidebar-covering` (14 rules in `chrome.css`). When the bar auto-hides, the whole capsule is translated above the window (`theme.css:10561-10562`) and made non-interactive (`:10577-10580`). The sidebar still reserves the row (`chrome.css:161`, `sidebar3.css:241`), which stays empty.

### Item 5: the slim top bar no longer works
**Cause (`git log -G"TOP_BAR_HEIGHT = "`):** slim was never a setting, only the fixed height `TOP_BAR_HEIGHT`.

| Commit | Height |
|---|---|
| `17115c7` (0.4.5) | 30 ("slim top bar") |
| `a77185c` (0.4.6) | 40 |
| `9235111` | 30 ("Top bar back to 30px") |
| `e43fc5d` | 35 |
| **`2f9cf4c` (0.5.9)** | **40** ("uniform 40px across New Tab and websites", `App.tsx:1045`) |

The last two commits each changed the constant without a setting to go back. `2f9cf4c` is the one that removed the slim bar in the version you're running. The CSS fallbacks were left at 30, 35 and 40px.

### Item 7: flashing when panels open
**Causes (confirmed in code):**
- **Settings, History, Downloads, Extensions, Shields, VPN, command bar, Theme Studio:** each is an overlay in the interface webview, so opening one over a live page runs the freeze (`App.tsx:1181` → `BrowserViewport.tsx:459-520`). The freeze captures the page, raced against 70ms. If that loses, it shows the tab's cached preview, which can be old, and swaps in the fresh capture when it arrives (`:477`). Then it hides the native view. On screen, the page jumps to an older frame and back before the panel appears.
- Panels are code-split (`lazy(panel(...))`) and preloaded on idle. A panel opened before its chunk arrives renders nothing for a frame.
- **AI assistant:** `assistant_open` (`tabhost.rs:1355`) creates a new WebView2 on first open, with the white page background (`:640`): a white frame in either theme.
- **Theme at startup:** `index.html:2` hard-codes `data-theme="dark" class="dark-mode"`. The real theme arrives through React after settings load over IPC, so light mode starts dark.
- **Fonts:** `index.html:9-11` loads DM Sans, Newsreader and IBM Plex Mono **from Google Fonts over the network** on every start (`display=swap`), next to 14 bundled font files. Text can repaint when they arrive, and offline the request waits until it fails.

### Item 13: the tour
`GuideTour.tsx` finds targets with `document.querySelector(step.target)`. The targets are CSS class names (`.nsb-switcher`, `.wtile`, …), and the tour re-measures only on window resize. Captured on 0.5.6 and still present in 0.5.9 (same code): the sidebar guide opens by itself on the first sidebar open and **pins the sidebar open**, because `guideOpen` is part of `isOverOrActive` (`Sidebar.tsx:579`), so every later Ctrl+S is ignored. Its callout is wider than the sidebar, and the live page draws over its right half.

### Item 14: tab switching hard-cuts
`reconcile` (`tabhost.rs:745`) shows the incoming view and hides the outgoing one in one pass (`:864`, `:894`): no snapshot, no crossfade.

### Item 9 context: the existing intro
0.5.9 ships a cinematic intro (`src/onboarding/Cinematic.tsx`, 3,765 lines in `src/onboarding/` with sound and an oil-pastel backdrop) in a separate setup window. The browser window stays hidden until setup finishes, so the intro's last frame can't be the real browser, which the brief requires ("there is never a cut").

## 8. Plan

The section 9 order holds, with two changes the audit forces:

1. **Phase 2 also deletes the region/underlay mechanism, not just the glass.** Once nothing is drawn over a live page (Item 1's required design), `clip_win.rs`, `clip_mac.rs`, `set_viewport_hole`, the underlays, the 20 hole ids and the always-on rounded region are dead weight. The 12px page corners become a square frame (or a corner mask drawn by the interface *outside* the page rect), not a GDI region. Removing all of that is what keeps the layout engine (Item 8) small. The global `--disable-direct-composition-video-overlays` flag goes too, once the capture probe shows it's not needed.
2. **The expanded sidebar docks (pushes the page) instead of overlaying it.** "The content rect never overlaps any visible chrome rect" rules the overlay out. Peek, the Library panel and menus become snapshot overlays drawn while the page is hidden, never over a live page.

Risks:
- **Size.** ~27k lines of TS and 24k of CSS in the Windows target, forked for macOS. The full brief is many sessions of work; each phase ends with a commit and `NEXT.md`.
- **Two frontends.** Every phase has to be ported to `macos/`, which can't be run here.
- **Frame evidence:** GDI capture samples about 1 frame in 4 on this 144 Hz panel (`seamcap.py`). A clean result is strong evidence but not proof of zero single-frame artifacts.
- **Visible behaviour changes:** the docked sidebar, the square page frame and the move away from the auto-hiding top bar follow from the brief's invariants. They're recorded in DECISIONS.md.

## 9. Performance baseline (results)

`node rust/tools/perf/measure.mjs` on a release build of `2f9cf4c` (test identity, fresh profile, real network). Raw JSON: `docs/overhaul/perf/baseline-0.5.9.json`. Frame figures are rAF intervals in the **interface** webview only: they show interface jank, not seams between the interface and the page (those are in SIDEBAR_ARTIFACTS.md).

| Metric | 0.5.9 baseline | Brief's target |
|---|---|---|
| Cold start → interface first paint | 570 / 594 / 540 ms (3 runs) | < 400 ms |
| Cold start → new tab rendered | 618 / 643 / 591 ms | < 700 ms *to typable*; today the new tab has no address field to type in |
| Ctrl+T → address input focused | 57, 40, 42, 39, 36 ms | < 50 ms |
| Tab switch → incoming page reports visible | 59–133 ms, median 72 ms (12 switches, loaded tabs) | < 50 ms |
| Interface frames, sidebar toggles (6 toggles) | median 6.9 ms (144 Hz), p95 7.2, max 20.7, **3 dropped** | 0 dropped |
| Interface frames, Settings open/close (4×) | median 6.9 ms, p95 7.3, max **55.6** (one long task), **8 dropped** | 0 dropped, no task > 50 ms |
| Interface frames, tab switches | median 6.9 ms, max 13.9, **10 dropped** | 0 dropped |
| Memory, 1 tab (YouTube) | 967 MB private / 1,428 MB working set, 14 processes | — |
| Memory, 10 tabs | 2,078 MB private / 3,031 MB WS, 24 processes | — |
| Memory, 30 tabs | 1,988 MB private / 2,804 MB WS, 28 processes ¹ | — |
| Idle CPU, 10 tabs, 30 s | 9.6 CPU-s: 31% of one core, **2.6% of the machine** ² | < 1% |

¹ Lower than 10 tabs because the memory saver was active. Above 75% memory load, hidden pages are trimmed after 30 s and suspended after 5 min (`tabhost.rs:71-72`); the machine crossed that while loading 30 real sites. The 30-tab figure is "memory saver on, under pressure", not "everything live".
² Includes the pages' own work (YouTube, Twitch and news sites keep timers and media running). Splitting the browser's processes from the pages' needs WebView2's process info API in-app (Item 15's live view).
