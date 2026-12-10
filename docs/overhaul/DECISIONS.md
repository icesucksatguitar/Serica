# Decisions

Each entry: what the brief says, what the platform or codebase allows, and what we do.

## D1. Windows first, macOS follows
The repo has two forked frontends (`rust/` for Windows, `macos/` for macOS) and two Rust backends. The brief is written as if there were one. Each phase lands in `rust/` first, verified on this Windows machine. It's then ported to `macos/` in the same phase where the code is shared in shape, or listed in `NEXT.md` where it isn't. The macOS port can't be run or measured here (no Mac), only typechecked and unit-tested.

## D2. "Electron" maps to Tauri 2 + WebView2
- `BrowserView`/`WebContentsView` → Tauri child `Webview` (one HWND hosting a WebView2 controller per live tab).
- `webContents.capturePage()` → `ICoreWebView2::CapturePreview` (`webview_win::capture`), 100–300ms per call measured in code comments; the audit measures it again.
- `app.getAppMetrics()` → process tree of `serica-rust.exe` plus its `msedgewebview2.exe` children (CIM in the probe; `ICoreWebView2Environment8::GetProcessInfos` in-app).
- `ready-to-show` → the window is created `visible: false` and shown by the app once the interface signals it has painted.
- Playwright for Electron → not available for Tauri. End-to-end tests drive the real app over WebView2's CDP port (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port`), which is what `tools/perf/*.mjs` already does.

## D3. Nothing is drawn over a live page; the sidebar docks
The brief's invariant "the content rect never overlaps any visible chrome rect" and Item 1's "the web content area is never covered by chrome" rule out today's overlay sidebar. Today it covers the page through window-region holes plus snapshot underlays, and that mechanism is the artifact source (SIDEBAR_ARTIFACTS.md). Open, the sidebar now takes its width from the page area. Peek (pointer at the edge) shows the sidebar over a **frozen snapshot** of the page, never over the live page. The hole machinery (`clip_win.rs`, `clip_mac.rs`, `set_viewport_hole`, underlays) is removed.

Two 0.5.9 features depend on that machinery and change with it:
- **The 12px rounded page corners** are a GDI window region on every page (`clip_win.rs`), aliased at fractional scales and applied a beat after every resize. The page becomes a plain rectangle inside the frame. If rounded corners are kept, the interface draws them as corner masks *outside* the page rect, on its own layer: never as a region on the page.
- **`--disable-direct-composition-video-overlays`** (`tabhost.rs:604-610`) is removed once the capture probe shows zero artifacts without it. With nothing drawn over a page, hardware video overlays have nothing to tear against, and the brief asks not to ship that flag globally.

## D4. Content motion during sidebar transitions: option (b), reserve-then-reveal
For a 240px sidebar, (b) moves the page once: its bounds are committed in one step when the sidebar opens (before the slide) or closes (after the slide), and the sidebar slides in or out over a solid strip of `--bg-app`. That needs no capture, so a playing video never freezes and capture latency can't stall the animation. (a) snapshot handoff is kept for tab switching (Item 14) and peek, where a capture already exists. Measurements: [PERF.md](PERF.md).

## D5. Top bar "hidden" is a real mode, not an overlay
Today's auto-hide slides the bar over the live page through the same hole mechanism. With D3, `hidden` means the page starts at the 8px frame. Pointing at the top edge (the frame, which is interface, not page) **peeks** the bar over a frozen snapshot of the page, as the sidebar peeks; leaving it puts the page back. Ctrl+Shift+B cycles full, slim and hidden; Ctrl+L still opens the address field.

## D7. Measurement builds
`Cargo.lock` isn't tracked, so a fresh `cargo` resolve picks `tauri` 2.13 while npm pins `@tauri-apps/api` 2.12.4, and `tauri build` refuses the mismatch. Probe builds use `build.py`'s path, `cargo build --release --features custom-protocol`, with `TAURI_CONFIG='{"identifier":"com.serica.browser.test","productName":"Serica Test"}'`. The probe then runs under its own data folder and never touches the real profile. Tracking `Cargo.lock` (or pinning the crate) is a separate fix, recorded in NEXT.md.

## D6. Fonts
Geist Sans / Geist Mono (SIL OFL 1.1), bundled as woff2 from the `geist` npm package, subset to Latin + Latin Extended. The Google Fonts CDN link in `index.html` and the unused display faces are removed.

## D8. Style lint: hard rules plus a ratchet

`npm run lint` (`rust/tools/lint/check-styles.mjs`, no new dependency) fails outright on glass outside `src/onboarding` and on `transition: all`. Raw colours (1,356 left) and layout-property transitions (14) can't all be rewritten in one phase without visual regressions, so they are ratcheted: `tools/lint/baseline.json` holds per-file counts that may only go down, and each later phase lowers them for the files it rebuilds. New code can't add any.

## D9. Opaque window

The main window is no longer `transparent` (`tauri.conf.json`). Its background, the page views' and the detached window's all follow the theme (`Shared::background_for`, the same values as `--bg-app`), set by `set_theme_mode`. Before this, an unpainted page was white and the 8px frame showed the desktop. `index.html` sets the theme from `localStorage['serica_theme_mode']` (written by `applySpaceTheme`) before the first paint, so a light-mode user no longer sees the hard-coded dark theme first.

## D10. Fonts

Geist 1.9.2 (OFL, `src/fonts/geist/OFL.txt`): Sans 400/500/600 and Mono 400/500 as woff2, copied from the `geist` npm package rather than added as a dependency, `font-display: block`. Not subset (no font tooling on the build machine; 290 KB in total, loaded from disk). The Google Fonts CDN links are gone. Inter and the Jacquard faces are still imported in `main.tsx` because the homescreen's greeting styles use them; they go with the homescreen rebuild (Phase 5).

## D11. Menus and popovers over the page freeze it; they don't cut holes

With the hole machinery gone (D3), anything the interface draws over the page rectangle (a context menu, the Library, the pins dock, a notice) freezes the page while it's there: `setViewportHole`/`useElementHole` in `useViewportOverlay.ts` now register a viewport overlay **only if the element overlaps `computeLayout`'s content rect**, and the page is shown as a snapshot meanwhile. A menu inside the sidebar or top bar freezes nothing. The cost: an overlay that needs a fresh capture shows 100-300 ms later than a hole did, unless one was prewarmed (pointer approach). Item 7 (Phase 4) works on that latency for panels. Nothing is ever composited over a live page, so these surfaces can't produce the seam artifacts.

## D12. Layout engine

`src/layout/`: `machine.ts` (sidebar state machine with a full transition table), `computeLayout.ts` (pure geometry, device-pixel snapping, invariants), `store.ts` (the one store, persisted to localStorage before first paint and to settings.json), `applyLayout.ts` (the only caller of `setViewport`; enforced by `npm run lint`). Two values per sidebar width: `width` (drawn, follows a resize drag) and `committedWidth` (what the page makes room for; changes when the drag ends), so page bounds never change per frame. Peek and resize draw the sidebar over a frozen page. In a window too narrow for the sidebar, the sidebar gives way and the page keeps at least 240px. `tools/tests/layoutEngine.test.ts` runs the table, the matrix of top bar × sidebar × fullscreen states at five scale factors, and 10,000 random event sequences.

## D13. WebView2 preload, renderer prewarm, and memory saver controls

WebView2 exposes `ICoreWebView2_19::SetMemoryUsageTargetLevel`, `ICoreWebView2_3::TrySuspend`, and Chromium feature flags per browser process rather than Electron's per-tab Chromium preload APIs:

- **Link preloading (`preloadMode`: `off` / `hover` / `aggressive`)**: Implemented via a lightweight initialization script (`PRELOAD_SCRIPT` + `sync_preload_mode`) inside page webviews. `'hover'` injects bounded `dns-prefetch` + `preconnect` hints after a 65 ms hover settle; `'aggressive'` lowers the hover delay to 20 ms and appends a document-level `speculationrules` prefetch tag where supported by Chromium and allowed by page CSP.
- **Spare renderer & tab memory trimming**: When Memory Saver (`zen_sleep_enabled`) is off, `SpareRendererForSitePerProcess` stays enabled for faster new-tab navigation and background views are not trimmed/suspended except above `CRITICAL_MEMORY_LOAD`. When Memory Saver is on, hidden tabs trim purgeable caches (`LOW`) after 45 s (15 s under high RAM load) and call `TrySuspend` per configured idle delay while skipping pinned, private, audio/media, and `neverSleepSites` tabs. Inactive restored tabs stay `unloaded = true` at boot (`lazy session restore`) and hydrate when selected.
- **Native port scope**: `macos/` porting (Phase 10) is skipped per user direction; this branch targets Windows WebView2 only.

## D14. The new tab is a solar system, baked once per space

The new tab shows one star and one planet per space (`rust/src/solar/`); being on a space puts the camera in that planet's orbit, and switching spaces flies there. Nothing is generated at runtime:

- **Bake once.** When a space is created (`useBrowser.createSpace`), its planet is generated from a random seed and baked in a pool of workers (`bake.worker.ts`): 2048×1024 albedo, object-space normals and a data map (clouds, water/ice specular, city lights or lava glow), a 512 px copy for distant views, ring profile, moons, and the asteroid belt that sometimes forms inside its orbit. The result is stored in IndexedDB (`serica-solar`), keyed by space id, and deleted with the space. Spaces that predate the feature are baked the first time the new tab sees them, the active one first. A bake takes about 2–5 s, off the main thread; the caption reads "A planet is forming…" meanwhile.
- **Atmospheres.** Single scattering, Rayleigh + Mie with an optional absorbing layer (ozone, methane), integrated at bake time into a transmittance table, a ground-irradiance table and two 3D in-scattering tables (half floats). The camera is always outside the atmosphere, so a view ray is fully described by its impact parameter and the sun's direction in the ray's frame; the tables are exact for that case, including the planet's shadow in its own air. Per pixel the shaders do one table lookup and the phase functions. The sun's in-plane axis is stored as an angle, not a disc, so no texel is invalid (a disc domain drew a line where the sun lies in the ray's plane).
- **Re-bakes.** `BAKE_FORMAT` versions the stored data; a planet in an older format is re-baked from its own seed and orbit, so it stays the same world.
- **Runtime cost.** One WebGL2 context for the session, moved between new tabs; three.js is in a lazy chunk. 24 fps when nothing is steered, full rate only during flights and drags, stopped when the new tab is closed or the window hidden; full-resolution maps are released a minute after the new tab closes. With a software WebGL renderer (hardware acceleration off) it draws only on change. No WebGL2: the plain new tab.
- One system per profile: the planets of the active space's profile.
- **Deliberately unrealistic, for legibility.** Atmospheres are 3.6–4.5× thicker than physical and a little denser, and airless worlds get a thin exosphere, so every planet fades into space instead of ending at a hard edge; an airglow column baked into the Rayleigh table's alpha rings the night limb too. The sky (4096×2048, `SKY_FORMAT`) is far denser than a real one: a broad Milky Way, coloured haze, ~20 nebulae, small galaxies, clusters, 60k point stars and pulsing novae, plus dust that travels with the camera so motion reads.
- **Camera.** A critically damped spring toward a goal recomputed every frame (position and look direction): heavy on long trips (~5 s), responsive in orbit. Switching spaces mid-trip bends the path; nothing restarts or jumps. Full-resolution maps load only when the camera is close, so quick switching never waits on texture uploads. A new tab opens directly in orbit; the camera flies only when the space changes, or its planet finishes forming, while the tab is open.
- **HUD.** Dashed orbit and belt guides (the orbit being followed in a cool accent, with a trail behind each planet) and DOM markers (corner brackets, space name, class, distance in AU; the star's spectral class), positioned by projection each frame with transforms only.
