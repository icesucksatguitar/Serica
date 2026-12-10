# Fix pass plan (Phase 1)

Source: `serica-prompt.md`. Paths are relative to `rust/` unless noted.
Status: **approved (2026-12-10).** Decisions:
- Pending WIP committed as `chore: pending WIP` (tracked files only), work on branch `fix-pass`.
- ffmpeg install approved.
- Tab groups extend folders.
- MCP tools renamed to the prompt's names.
- **Not approved yet:** moving the refs (they're read from the repo root, with frames written to the scratchpad), the settings/profile **schema changes** (I'll ask at each one, before writing it), and fixed-times-only scheduling (I'll ask in Phase 6).

## 0. Blockers: I need your answer before Phase 2

1. **Uncommitted work in the tree.** About 35 files are modified or deleted (the festive removal, `app.rs`, `Sidebar.tsx`, the onboarding files, and more). "One commit per item" would sweep that work into my commits. Options: (a) you commit it first; (b) I commit it as-is as `chore: pending WIP` before Phase 2; (c) I stage only my own hunks, which is fragile in files we both touched. **Recommended: (a) or (b).**
2. **ffmpeg isn't installed**, so I can't extract frames from `vid.mp4` or `buggedslider.mp4`. Approve `winget install Gyan.FFmpeg`, a system tool that doesn't touch the project's dependencies. Without it, B5, §4.1's sweep and §6.1's glow get built from the written spec alone.
3. **The reference files are in the repo root, not `refs/`.** Should I `git mv` them into `refs/`? That's a file move, which needs your OK. Otherwise I read them from the root and write the frames to the scratchpad.
4. **Schema changes.** Each one gets a one-step migration in `settings.rs` / `store.rs`, in the existing `#[serde(default)]` style:
   - drop `fpsOverlay` (B12);
   - add `perfTier` (stored by the detector) and reuse the existing `reducedEffectsMode` as the "Reduce effects: Auto / On / Off" control, so it doesn't need a new key;
   - add appearance keys (§5), `pinnedExtensions: string[]` (§4.3), `preferredAi` and `pageSummaryMode` (§4.5), and `onboardingDone` in the profile (§6.3);
   - add `color` and `collapsed` to the existing **folder** record, for tab groups (see 6).
5. **No new dependencies are needed.** For B7, `sysinfo` isn't required: `commands.rs::sample_windows_process_tree` already walks the process tree with Win32 (see B7). I don't plan to add any crate or npm package. The only new asset is a bundled Cedarville Cursive font file, which is a font, not a package.
6. **Tab groups: extend the existing folders instead of adding a second grouping model.** `model.rs` already has `FolderRecord` and `tab.folder_id`, and `Sidebar.tsx` already has `moveTabToFolder`. Groups would be folders with a colour and a collapsed flag, created by the 400 ms drag-hold. **Recommended.** The alternative is a separate `groups` model, which is more code and two concepts users have to learn.
7. **MCP tool names.** The prompt names `list_tabs`, `open_url`, `get_page_text` and `close_tab`. The server currently exposes `browser_list_tabs`, `browser_create_tab`, `browser_read_page` and `browser_close_tab`. Renaming them breaks configs already in use. **Recommended:** rename to the prompt's names and note the change in `docs/mcp.md`, without keeping aliases.

## 1. Where I'm pushing back (ultra mode)

- **B7 `sysinfo`:** not needed. The Win32 sampler already exists, and the bug is in how it counts memory (see B7).
- **B12 `--debug-perf` flag:** remove the overlay entirely. Keeping it behind a flag means a CLI parse plus a code path to maintain, for no user.
- **§5.1 Scheduled sunrise/sunset:** this needs a location, which means a network lookup or the geolocation prompt, and that conflicts with local-first. **I'm proposing fixed times only.** Sunrise could be added later, computed offline from a latitude the user types in.
- **§4.5 "never fires on banking pages":** there's no reliable local signal for "banking". I'll use a small hard-coded host list plus any page with a password field. It's a heuristic, and the code comment will say so.
- **§4.2 rail sections:** the current rail has Search, Tabs and Shortcuts. The new list has no Search section, so search engine settings would move into General. Tabs becomes "Sidebar & Tabs", and Shortcuts becomes "Keyboard".
- **§7 export to `C:\Users\Yash\ascii-home\`:** this writes outside the repo. I'll write it with a small `tools/ascii-home/export.mjs` script so it can be reproduced, not by hand.
- **`sidepanel.png`** shows the collapsed icon rail and no groups. I'll take the groups' look from the existing folder row styles.

## 2. How the code is built (what I read)

- **Windows and webviews:** one main window. Each tab is a WebView2 child (`tabhost.rs`, with `reconcile` choosing the one shown). The React UI is one more child window, and `ui_layer.rs` raises it over pages with a region clip ("holes") that a DwmFlush worker animates along the CSS bezier. The AI assistant is its own prewarmed child webview (`tabhost.rs::assistant_*`, starting at about:blank). Overlays marked `coversPage` freeze the page: it's captured, the native view is hidden, and the capture is shown (`hooks/useViewportOverlay.ts`, `ui/motion/presence.tsx`).
- **Layout:** `src/layout/{computeLayout,applyLayout,machine,store}.ts` is the only place that moves the page rectangle.
- **Sidebar:** `components/Sidebar.tsx` (2k lines), `SidebarLibrary.tsx`, `utils/sidebarModel.ts`, `hooks/useSidebarDrag.ts`, and the styles `sidebar*.css`.
- **Settings:** `settings.rs` (serde struct with defaults, plus a `flatten` extra) ↔ `shared/settings.ts` (normalised copy). The UI is `components/settings/SettingsPage.tsx` and `settingsData.ts`, mounted in `App.tsx:1816` as a full-screen `settings-full` Presence with `variant="fade"`.
- **Theming:** `shared/spaceTheme.ts`, `utils/applySpaceTheme.ts`, `accent/*`, `components/ThemeStudio.tsx` (a separate popover), `ui/tokens.css`, and `styles/theme.css` (10.5k lines).
- **AI panel:** `components/McpModal.tsx` (a right-side drawer Presence with `NativeAssistantFrame`) and `styles/ai.css`.
- **MCP:** `mcp.rs` (tools) and `mcp_http.rs` (Streamable HTTP, bearer token, origin check, off by default, port 7531). The UI is `McpConnectCard.tsx` and the AI section of settings.
- **Media:** `tabhost::media_state_js` and `get_media_state` (polled per tab), `types.ts::ActiveMediaState`, and PiP in `tabhost::pip_on_leave` (`reconcile` pass 2).
- **Startup and session:** `lib.rs` setup → `app.rs` → `store.rs` restore. `onboarding.rs` runs a separate setup window, and the UI is in `src/onboarding/*`.
- **Perf tooling:** `tools/perf/lib.mjs` has a CDP client over WebView2's remote-debugging port and launches the isolated test build. I'll use it for the §3 traces (`Tracing.start` + `Emulation.setCPUThrottlingRate 6`).
- **Electron leftovers:** `window.serica` bridge naming and `neutrino://` aliases (`App.tsx:1233`). I'm flagging these only, not changing them.

## 3. Items: diagnosis so far and files

### Phase 2: critical bugs

| ID | What I found / root-cause hypothesis | Files |
|---|---|---|
| B1 | There's no hard-coded claude.ai startup URL. Suspects: (1) the prewarmed assistant webview (`assistant_prewarm`, triggered from `TopBarActions.tsx:15`) gets bounds or `show()` over the page area on first open, so the tab looks redirected; (2) the `cl` shortcut and ghost-suffix ranking in `urlAutocomplete.ts` win over a typed URL; (3) `assistant_resume` reuses a stale last URL. **I'll reproduce it first** on a fresh test profile via CDP, then fix the root cause once. Regression test: a Rust test on the store/navigation path, plus an autocomplete test proving a typed `youtube.com` resolves to youtube. | `tabhost.rs`, `TopBarActions.tsx`, `utils/urlAutocomplete.ts`, `tools/tests/autocomplete.test.ts`, a Rust test in `store.rs` or `app.rs` |
| B2 | The screenshot shows a dark block where the page meets the sidebar's rounded corner: a stale page paint or capture left in the old rectangle after the bounds move. Check `applyLayout` (more than one native bounds update during the slide) against the `ui_layer` hole timing and the backplate. Target: one native resize at the start or end, in sync with the animation. Verify 3 sites × 20 runs with `tools/perf/artifacts.mjs`. | `layout/applyLayout.ts`, `layout/machine.ts`, `ui_layer.rs`, `tabhost.rs` (bounds), `styles/sidebar*.css` |
| B3 | Settings is mounted as the full-screen `settings-full` with `coversPage`, which hides the chrome. Turn it into a sheet over a scrim, with the chrome kept rendered underneath. | `App.tsx`, `SettingsPage.tsx`, `styles/settings*.css`, `ui/motion/presence.tsx` (variant) |
| B4 | The `fade` Presence and the lazy `SettingsPage` mount with `Suspense fallback={null}` cause a flash. Paint the sheet background before first render (CSS on the shell, not inside the lazy chunk), and keep the existing `prewarmSettingsPage()` so the chunk is ready. The animation is §4.1. | same as B3 |
| B11 | `pip_on_leave` only fires when the active tab changes. A panel with `coversPage` hides the native webview, the page gets `visibilitychange: hidden`, and that trips the page-side auto-PiP (`tabhost.rs:220`) or the reconcile pass. I'll confirm at runtime, then gate PiP on "the tab is no longer active" only. | `tabhost.rs` (`reconcile` pass 2, the visibility script) |
| B10 | Pinned tools (VPN and others) open their modals, which are anchored top-right (`VpnModal.tsx`). Route pinned items to the sidebar panel instead. | `Sidebar.tsx`, `SidebarLibrary.tsx`, `VpnModal.tsx`, `App.tsx` |
| B8 | The large text button is `.nsb-new-tab` at `Sidebar.tsx:1467`, with its `kbd` and placeholder. Delete it and its CSS, and point the tour target (`Sidebar.tsx:357`) at the `+`. | `Sidebar.tsx`, `styles/sidebar*.css`, `ProductTour.tsx` / `GuideTour.tsx` |
| B12 | Delete `settings/FpsOverlay.tsx`, `App.tsx:1981`, the `fpsOverlay` entries in `settings.ts`, `settingsData.ts` and `PerformanceView.tsx`, and the field in `settings.rs`, then migrate the key away. Update the existing settings test (`settings.rs:606`). | listed |

### Phase 3: performance

| ID | Plan | Files |
|---|---|---|
| §3 tokens | Set `--ease-out: cubic-bezier(.2,.8,.2,1)`, `--ease-spring`, and `--dur-1/2/3: 120/200/320ms` in `ui/tokens.css`. Replace about 120 hard-coded beziers across 13 files with the tokens. The JS-side ease for `ui_layer` holes reads the token, so the region and the CSS stay in step. | `ui/tokens.css`, the 13 style/TS files, `layout/*` |
| §3 tiers | Detect cores, RAM and the GPU at startup in Rust (`app.rs`, which already has `memory_total_bytes`) and put `perfTier` on `:root[data-tier]`. "Reduce effects" reuses `reducedEffectsMode`. The low tier gets no blur, a short glow, and a 30 fps canvas cap. Blur is capped at 20 px. | `app.rs`, `settings.rs`, `shared/settings.ts`, `App.tsx:370`, CSS |
| §3 anims | Fix the 4 transitions on `width/height/left/top/box-shadow` and the 6 `setInterval`s in UI code (only the animation ones); add `will-change` during animations only. | the files the grep finds |
| §3 verify | Before/after CDP traces of sidebar, settings and AI open/close at 6× throttle, saved to `docs/overhaul/perf/`. | `tools/perf/measure.mjs` |
| B7 | **Root cause:** `commands.rs:1966` reports `PrivateUsage.max(WorkingSetSize)` per process. The working set includes shared pages, so summing it across 17 processes gives 2.50 GB where Task Manager shows 876 MB. Fix: use the private working set (`PROCESS_MEMORY_COUNTERS_EX2`, as Task Manager does), with no new dependency. Per tab: map renderer PIDs to tabs with WebView2 `GetProcessExtendedInfos`. Change the sampling interval from 1 s to 2 s, run it only while the Performance view is visible, and label the units. | `commands.rs`, `perf.rs`, `webview_win.rs`, `settings/PerformanceView.tsx` |

### Phase 4: settings

| ID | Plan | Files |
|---|---|---|
| §4.1 | A sheet of 880×620 (max 90vw/85vh) over a scrim at 40% dim with 12 px blur (none on the low tier). Opening runs scale/translate/opacity at 320 ms spring; closing reverses in 200 ms. Esc, a scrim click and `Ctrl+,` all toggle it. The highlight sweep is one CSS animation with `--i` stagger delays, matched to the `vid.mp4` frames. | `App.tsx`, `SettingsPage.tsx`, `styles/settings*.css` |
| §4.2 | New rail order; search (most of it exists already: `Search settings (/)`) gets focus on open; `serica://settings/<section>#<key>` deep links (`buildSettingsUrl` exists); the changed-dot, reset and reset-section actions, a 5 s undo toast, and arrow keys in the rail. | `SettingsPage.tsx`, `settingsData.ts`, `App.tsx` |
| §4.3 | A pin toggle per extension row, then the top bar icons, drag to reorder and an overflow `⋯`, built from the existing `ExtensionsButton.tsx` / `TopBarActions.tsx`. | those files, `extensions.rs` (order), `settings.rs` |
| B5 | Describe the bug from the frames first. Then use a native `<input type=range>` (min 12, max 24, step 1), which gives 1:1 tracking and arrow keys for free. Show the live value, update a CSS variable for the live preview with no React re-render, and persist on `change` only. | `SettingsPage.tsx`, `settings.css`, a new test in `tools/tests/settings.test.ts` |
| B6 | The screenshot shows the drawer opened **under** the full-screen settings: only the native assistant view shows, mispositioned, and the drawer's HTML header is hidden behind settings. With settings as a sheet (B3), "Open drawer" closes the sheet and then opens the drawer, so it uses the same Presence and animation as the sidebar AI panel. | `SettingsPage.tsx:1374`, `App.tsx`, `McpModal.tsx` |

### Phase 5: features

| ID | Plan | Files |
|---|---|---|
| §4.4 | A media section in the sidebar from the existing per-tab media state. Extend `media_state_js` with mediaSession metadata, artwork and position. Controls call `mediaSession` action handlers, falling back to `<video>`/`<audio>` (`browser_media_control` already does part of this). | `tabhost.rs`, `commands.rs`, `Sidebar.tsx`, a new `components/SidebarMedia.tsx`, CSS |
| §4.5 | `get_page_text` exists (`commands.rs:1423`, about 6k words). Add Preferred AI and Send-summary settings; the flow opens the AI panel and calls `assistant_insert_text`. Add `Ctrl+Shift+S` and the exclusion rules. | `McpModal.tsx`, `commands.rs`, `App.tsx`, `SettingsPage.tsx`, `settings.rs` |
| B9 | Audit `mcp_http.rs` end to end (initialize, tools/list, tools/call, auth, origin). Test with `npx @modelcontextprotocol/inspector`, which runs only as a tool and isn't added to the project. Add the toggle and "copy config" (the card exists), and write `docs/mcp.md`. | `mcp.rs`, `mcp_http.rs`, `McpConnectCard.tsx`, `SettingsPage.tsx`, `docs/mcp.md` |
| §4.6 | Change `ShieldModal` to the sheet variant; add the weekly count to the homescreen line (stats exist in `shields.rs`, but a weekly window may need a dated counter). | `ShieldModal.tsx`, `Homescreen.tsx`, `shields.rs` |
| Groups | Folders + `color`/`collapsed`; a 400 ms hold on drop creates the group; inline rename, drag as a unit, Ungroup in the context menu. Tests go in `store.rs`. | `model.rs`, `store.rs`, `commands.rs`, `Sidebar.tsx`, `useSidebarDrag.ts`, CSS |

### Phase 6: Appearance (§5)

Remove the Space palette (`SettingsPage.tsx`, `utils/applySpaceTheme.ts`). Fold `ThemeStudio.tsx` into the Appearance section as two columns with a live mini preview. Accent: an HSV wheel plus lightness on a `<canvas>`, hex/RGB/OKLCH input, `EyeDropper`, swatches and recents. Generate the palette in OKLCH with an AA contrast nudge (the math goes in `accent/`, tested in `tools/tests/palette.test.ts`). Then background, surfaces, typography, layout, motion and homescreen. Export/import `.serica-theme.json` with a `version` field, plus the 5 presets. One `theme.ts` writes every `:root` variable.
Files: `ThemeStudio.tsx` (folded in, then deleted with your OK), `SettingsPage.tsx`, `shared/spaceTheme.ts`, `utils/applySpaceTheme.ts`, `accent/*`, `styles/studio.css`, `ui/tokens.css`, `settings.rs`.

### Phase 7: intro and onboarding (§6)

The glow is one fixed overlay animated with transform/opacity, matched to the `vid.mp4` frames. Bundle Cedarville Cursive and `OFL.txt` under `src/fonts/`. Onboarding (`src/onboarding/*`, `onboarding.rs`) gets the 8 steps; import reuses `browser_import.rs`. The completion flag moves out of localStorage (`Onboarding.tsx:300`) into the profile. Add "Run setup again" in General.

### Phase 8: music homescreen (§7)

A self-contained `components/home/sandroom.js` (vanilla, one canvas) mounted from `Homescreen.tsx`, triggered by the media state. `tools/ascii-home/export.mjs` writes `index.html` and `manifest.json` to `C:\Users\Yash\ascii-home\`.

## 4. Verification per phase

- `cargo clippy` (no new warnings), `cargo test`, `npm test`, `npm run lint`, `tsc --noEmit`.
- `py .\build.py --test --fresh --dev`, then look at the app (this is the repo's rule), with screenshots in `docs/overhaul/screens/`.
- Things I may not be able to verify myself: Claude Desktop as the MCP client (I'll use MCP Inspector), real low-end hardware (I'll use 6× CPU throttling instead), and the WebView2 GPU blocklist signal.

## 5. What the reference videos show (frames extracted with ffmpeg at 10 fps)

- **`vid.mp4`** (7.2 s, 872×370): a dark card with "Default mode ⌄", a mic and an "I'm feeling lucky" pill, above a row of chips. Clicking "Default mode" opens a popover with a 3-stop slider (DEFAULT · PLAN · MAX). When the thumb is dragged to MAX:
  1. A conic, multi-coloured ring flashes around the thumb for about 2 frames.
  2. A warm yellow-orange **streak of light runs along the card's left and top border** (a curved highlight that follows the rounded corner) for about 0.4 s and fades out.
  3. The track fills with a cool→warm gradient (blue → teal → yellow → orange).
  4. Earlier, while the card is idle, there's a faint teal light on the card's top/right border.
  
  This means the effect is **light running along control borders**, not a fill. For the §4.1 sweep, each control's outline lights up with a travelling highlight (a conic-gradient border mask rotated via transform), staggered. For the §6.1 glow, the light enters from the edges, uses the accent colour (warm by default) and never purple.
- **`buggedslider.mp4`** (8.7 s): the Appearance settings page while the Text size slider is dragged. **The whole settings page rescales on every input event.** Frames alternate between two zoom levels (the heading jumps between about 33 px and 28 px, and the left rail shifts), because the slider writes `textScale` live and that zooms the entire interface, including the slider itself. The track then moves out from under the pointer, so the thumb lags or jumps, and the layout flickers between scales. Root cause for B5: the live preview must not rescale the control being dragged. Preview through a scoped CSS variable while dragging, and persist (which applies the interface zoom) on release.

## Phase 2 result (critical bugs)

| ID | Result | Evidence |
|---|---|---|
| B1 | Not reproduced (fresh first launch; AI used then relaunch). Skipped at the user's request; regression probe kept. | `rust/tools/perf/b1-fresh-nav.mjs` PASS |
| B2 | Not reproduced on this build. Wikipedia, YouTube, GitHub × 20 open/close cycles at 60 fps: settled frames identical (diff 0.00), one native bounds update per open and per close. No code change. | `rust/tools/perf/b2-sidebar-open.mjs`, `b2-check.py`; `screens/fix-pass/B2-*` |
| B3, B4 | Fixed: settings is a centred sheet over a blurred scrim; the entrance plays (Presence gate derived in render). | `screens/fix-pass/B3-*`, `B4-*` |
| B8 | Fixed: sidebar New Tab row removed; the top-bar + stays. | |
| B10 | Fixed: a VPN pinned to the Library opens in the sidebar panel's rectangle. | `screens/fix-pass/B10-after-vpn-in-sidebar-panel.png` |
| B11 | Not reproduced: audible video, then AI panel, VPN (top bar and Library pin), Settings; none starts PiP; leaving the tab does (control). | `rust/tools/perf/b11-panel-pip.mjs` PASS |
| B12 | Fixed: overlay removed, saved key dropped by a settings migration. | |

## Phase 3 result (performance and B7)

Traces: `node rust/tools/perf/anim-trace.mjs --label <name>` on the test build, 6× CPU throttle on the interface, 5 open/close cycles per surface, no rAF probe in the page. Frame outcomes are Chromium's own (PipelineReporter). "Before" was recorded on the pre-Phase-3 code with the same probe. Files: `docs/overhaul/perf/fix-pass/`.

| Surface | Dropped before | Dropped after | Partial before → after | Max frame before → after |
|---|---|---|---|---|
| Sidebar (Ctrl+S) | 50 | 16 | 216 → 60 | 41.9 → 41.9 ms |
| Settings (Ctrl+, / Esc) | 16 | 10 | 9 → 8 | 58.6 → 33.5 ms |
| AI panel (Ctrl+Shift+A) | 37 | 8 | 23 → 33 | 75.3 → 75.3 ms |

Root causes fixed, one commit each:
- The top bar's capsule animated `clip-path` and colours with the sidebar slide. It now slides with `transform`.
- The space theme was re-applied to `:root` on every render, restyling the whole document mid-animation. It now runs only when the theme changes.
- The layout was saved mid-slide. The save waits for the slide to end.
- The AI panel's native page opened during the drawer's entrance and synced its bounds every frame. It now opens when the drawer is in, and follows resize and layout changes instead.
- The flow pill measured itself (forced layout) on every sidebar render.

Also done:
- Motion tokens: four easings and five durations, used everywhere, with a lint rule against hard-coded easings.
- Reduced motion: crossfades only, 150 ms.
- Performance tiers (low: ≤ 4 cores, ≤ 8 GB RAM or a software GPU). Settings → Performance → Reduce effects (Auto/On/Off).
- `will-change` only while something moves.
- No timer-driven animation; no `box-shadow` or `filter` transitions (both linted).

**Not met: zero dropped frames.** What remains falls in the first frames after the key press: React rendering App for the layout change, the `setViewport`/region IPC to the native page, and the settings flush. These are main-thread work before the animation starts, not the animation itself (median and p95 frame time are 8.4 ms, one 120 Hz frame). Removing them means restructuring how App renders on layout changes, which is outside this pass.

B7: memory is now the private working set (Task Manager's figure). Renderers are summed into their tabs through `GetProcessExtendedInfos`, sampled every 2 s only while Performance is open. `rust/tools/perf/b7-metrics.mjs` matched Windows' own counter per process to 0.1 MB (total 1508.4 vs 1508.0 MB). Screenshot: `screens/fix-pass/B7-after-performance.png`.

## Phase 4 result (settings)

Probe: `node rust/tools/perf/phase4-settings.mjs` on the test build, 25 checks, all pass. Screens: `screens/fix-pass/P4-*`.

| ID | Result |
|---|---|
| §4.1 | The sheet open/close already landed in B3/B4. New: a highlight sweep (1.5 px accent outline, 15 ms stagger, ~400 ms hold, opacity only) starts once the sheet has landed. It plays once per open, any input ends it, it's skipped under reduced motion, and there's a toggle in Appearance > Motion. |
| §4.2 | New rail order (Search moved into General; the mini player is under Media). Search is focused on open, and Enter jumps to and flashes the first result. `serica://settings/<section>#<row>` deep links work. Changed rows show a dot (click to reset), plus Reset section and a 5 s Undo toast. Arrow keys work in the rail. |
| §4.3 | Pin per extension in Settings > Extensions. Pinned icons sit in the top bar; drag to reorder; right-click to Move left/right or Unpin. The puzzle menu is the overflow (approved instead of a `⋯`). |
| B5 | Root cause: every input event saved textScale, which zooms the whole interface, slider included. The value now tracks local state (12–24 px, step 1) with a preview line, and saves on release or each arrow key. Old steps migrate to 14/18/20 px. |
| B6 | Root cause: the drawer opened under the settings sheet. Opening the drawer, or the extension manager, now closes settings. |

Not verified: drag-to-reorder with two or more pinned extensions (the probe installs one); the Undo toast's final look after its last style change (tinted surface), because the app wasn't relaunched at the user's request.

## Phase 5 result (features)

Built and unit-tested only. The app was not launched (at the user's request), so nothing here is verified in the running app yet. The test build compiles (`py build.py --test --no-launch`).

| ID | Result |
|---|---|
| B9 | Tools renamed as agreed, with no aliases: `list_tabs`, `open_url`, `get_page_text`, `close_tab` (plus `navigate`, `get_status`, `get_shields_stats`, `sleep_inactive_tabs`, `media_control`). Settings > AI shows the server's error and, while it runs, Copy config (Claude Desktop). Setup is in `docs/mcp.md`. **Still to do:** the end-to-end check with MCP Inspector against the test build. |
| §4.6 | Shields opens with the sheet entrance, centred. A `blockedByDay` counter (last 8 days, approved) feeds "Serica Shields · N trackers blocked this week" at the foot of the new tab. It is live and opens Shields. |
| §4.5 | Settings > AI has Preferred AI (Claude, ChatGPT, Gemini, DeepSeek, Perplexity, a custom URL, Ollama) and Send page summary (Off / On Ctrl+Shift+S, the default / Automatic). The page is read locally (24k chars, about 6k tokens) and the prompt is put in the AI's box; nothing is sent. Automatic mode runs only while the panel is open, and never for file:, private tabs, banking hosts, or pages with a password field. The panel's old localStorage choice moves into the setting once. |
| §4.4 | Sidebar media section: each tab that has played sound, with artwork, favicon, title and artist (Media Session), previous / play-pause / next and a seek bar. The title goes to the tab. The page's Media Session handlers are called when it set them; otherwise the media element is used. It polls only while the sidebar is on screen. |
| Tab groups | These are the pinned folders: drag and hold 400 ms on a tab to group, rename inline, automatic colour (changeable in the header menu), Ungroup, drag the header to move the group with its tabs. Saving needs no schema change. Grouping a Today tab pins it. |

Needs the running app: the media section's look and its next/previous on Spotify, YouTube Music and an embedded player; the hold-to-group feel; the Shields line on the new tab; and the summary landing in each assistant's message box.

## Phase 6 result (Appearance)

Built and unit-tested; the test build compiles (`py build.py --test --no-launch`). The app was **not** launched, so nothing is checked by eye yet. `rust/tools/perf/phase6.mjs` (light/dark, accent variables, palette → background migration) is written but not run.

| ID | Result |
|---|---|
| §5 | Space palette and Theme Studio removed (ThemeStudio.tsx and studio.css deleted, approved). Each space's old palette became that space's gradient background. One `shared/theme.ts` writes every `:root` variable. Appearance is two columns with a live mini preview. |
| §5.1 | Light / Dark / System / Scheduled, with fixed switch times only (as agreed). |
| §5.2 | OKLCH palette from the accent, with an AA nudge and an "Adjusted for readability" note (`themeEngine.test.ts`). The accent has a wheel and lightness slider, one field for hex, rgb() or oklch(), an eyedropper where WebView2 has `EyeDropper`, 12 swatches plus System, and the last 8 colours. |
| §5.3 | Background: Plain / Solid / Gradient (2–3 stops, angle) / Picture (blur 0–40, dim 0–60), for all spaces or this one. Low tier: no blur. Picking a picture no longer deletes the ones other spaces use. |
| §5.4 | Glass 0–100 (translucency only, 0 on the low tier) and corner radius 0–20. Both defaults reproduce today's look. Density gains Spacious. |
| §5.5 | UI font System / Geist / Fira Sans / Outfit and code font Geist Mono / System mono, all bundled. No Inter, as agreed. |
| §5.6 | "Hide sidebar automatically" row added; the other layout rows were already there. |
| §5.7 | Motion: Full / Reduced / Off. Off cuts CSS motion to 0.01 ms. `reduceMotion` is derived, so Performance's switch still works. **The intro glow toggle moves to §6.1**, with the glow it controls. |
| §5.8 | New tab: Clock (off by default) and Shields line (on). The wallpaper is the §5.3 background, so there's no second picker. **Music scene Auto/Always/Never moves to §7**, with the scene. |
| §5.9 | `.serica-theme.json` v1, Import… / Export… through native dialogs, imports fully checked (`themeFile.test.ts`). Presets Ember, Paper, Midnight, Sage, Mono; a test keeps them off purple and indigo. A picture background exports as plain. |
| §5.10 | No code needed: Appearance's existing "Reset section" covers every row and has the 5 s Undo. Recent colours are kept. |

Needs the running app: the wheel drag and save-on-release, the eyedropper in WebView2, the gradient and picture backgrounds per space, glass at 0 and 100 on both themes, Spacious density in the sidebar and top tabs, Motion Off, the clock, and Import/Export through the dialogs. The separate accent window (`AccentPicker.tsx`, `accent.css`, `accent_window.rs`) is now unused; deleting it needs your OK.
