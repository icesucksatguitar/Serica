# Serica overhaul plan

Source brief: `prompt.md`. Two trees ship: `rust/` (Windows, WebView2) and `macos/` (WKWebView).
Their frontends have diverged (~21k diff lines), so every UI change lands in `rust/src` first and is
then ported by hand into `macos/src`, keeping macOS wording ("this Mac", Cmd, Finder).

## Constraints found while planning

- **SF Pro licensing.** Apple's license only allows SF Pro on Apple platforms. macOS uses the system
  stack (`-apple-system, "SF Pro Text", "SF Pro Display"`). Windows keeps the bundled Inter variable
  font, set with SF-like tracking and optical sizing, so the two read the same without shipping
  Apple's files.
- **macOS can't be built from this Windows machine.** `macos/` gets the same changes, a frontend
  type-check and Vite build, and a cross-target `cargo check` if the toolchain allows. A full build
  and run has to happen on a Mac.
- **"Search" browser** is treated as a reference for restraint (small circular swatches, quiet
  surfaces), not something to copy.

## Design direction

- Who: someone setting up a new daily browser, then living in it for hours.
- Feel: quiet, neutral, tactile. Color is reserved for the user's own theme tint.
- Palette (dark): `--ink #0f1012` canvas, `--slate #17181b` raised, `--rule rgba(255,255,255,.08)`,
  text `#ececee / #a3a4aa / #6c6d73`. Light: warm off-white `#f6f5f3` canvas, `#fbfbfa` raised,
  `#e7e5e1` rule, text `#1d1d1f / #55565c / #86878d` (all AA on their surfaces).
- Default accent: neutral graphite. Replaces the green default.
- Motion: one spring model (`stiffness/damping/mass`) shared by everything; transform + opacity only;
  `prefers-reduced-motion` keeps fades and drops movement.
- Signature: the skirted active tab that flows into the toolbar, and the onboarding cinematic that
  morphs into the name field.

## Phases

### 1. Foundations
- `shared/motion.ts`: spring solver (CSS `linear()` easing generator + rAF spring for JS-driven values),
  `usePressable` helpers, reduced-motion guard.
- Tokens: rebuild light theme tokens; neutral default palette (`graphite`) replacing green default.
- Typography stack per platform.

### 2. Onboarding as its own window
- Rust: on launch, if `setupVersion < SETUP_VERSION`, open a borderless `onboarding` window
  (`index.html?onboarding=1`) and keep `main` hidden. Commands `onboarding_finish` (shows main,
  closes onboarding, emits `onboarding-finished`) and `onboarding_close` (quit if mandatory steps
  are not done).
- Main frontend: while onboarding runs, mount nothing heavy; render the shell on `onboarding-finished`.
- Onboarding app: cinematic (canvas/CSS, Web Audio synthesized swell, clicks, release) morphing into
  the name field; name (mandatory) → import ("[Name], bring your stuff over", select + Continue runs
  the import with live progress) → theme (circular swatches, Custom HSL wheel with saturation and
  opacity sliders, small preview) → tabs (sidebar / top) → dock (enable + pick sites) → shortcuts
  (keycaps; Enter → "Welcome to Serica" → finish).

### 3. Top tabs rework
- Row: avatar + chevron (tab search / spaces) · pinned-app pill (icons only) · tabs · `+` · window controls.
- Active tab with concave fillets joining the toolbar; no hairline under it. Toolbar below.

### 4. Sidebar
- Pinned apps + `+` at the top, space dots in the vertical middle (active dot morphs to a pill),
  nothing space-related at the bottom.

### 5. New tab
- Centered greeting; magnifier that springs open into the search bar (sidebar mode).
- Widgets opt-in, max four slots (a wide widget counts as two), customize moved to Settings.
- No clock; date bottom-right; Shields counter bottom-center; stronger dock magnification.
- Replace the tour with short callouts anchored to real zones.

### 6. Chrome cleanup
- Settings gear instead of `⋮`; only "Ask" pinned in the top bar.
- Remove Focus (blocker, stats, button, settings, Rust module and commands).
- Remove competitor names from UI copy; everything is Serica Shields.

### 7. Settings
- New Tab section merged into Appearance; wireframe preview cards for mode and tabs; Theme Studio
  banner with live swatch; 660px column; grouped cards with inset dividers; no per-row icons;
  segmented controls with sliding pill; 36px nav rows; blurred sticky header.

### 8. Bug fixes
1. Extension popups vs. auto-hiding top bar (anchor + z-order).
2. Light theme tokens (phase 1).
3. Pinch zoom: damped, rAF-batched, clamped.
4. YouTube under Shields: never block playback/manifest endpoints.
5. Miniplayer state machine + black band under the PiP player.
6. Sidebar animation on the compositor.
7. Dock favicons: persistent cache + generated fallback.
8. Downloads: finished state, drag out / drag in, restyle Downloads, History, Dock panels.
9. Typography + macOS window chrome checks.

### 9. Motion pass
- Springs for tab open/close/reorder, dock fisheye, space dots, segmented pills, modals; press
  compression and staggered entrances.

### 10. Port to `macos/`

### 11. Audit
- unslop, impeccable audit + polish, design review over changed components and copy.

### 12. Build and verify
- Windows: `npm run build`, `tsc`, `cargo build`, `npm test`, launch and check flows.
- macOS: frontend build + type-check; cross `cargo check` if possible; list what needs a Mac.

## Progress log
- Phase 1 done: neutral palette in computeThemePalette (green cast gone, off-white light surfaces),
  Graphite default for every space, SF-first type stack, shared springs (motion.ts) + tests.
- Phase 2 done: onboarding.rs (own window + own WebView2 environment, required name step, close =
  quit before name / skip after), Onboarding UI (silk-thread opening + Web Audio, line morphs into the
  name field), background import with live stages, Web Store extension import. Verified on a cold
  test profile through DevTools (screen was locked): every step renders, settings persist, the
  browser window appears on finish.
- Phase 3 done: strip row with avatar/chevron switcher, pinned pill, skirted active tab, bare +,
  window controls on the tab row; toolbar below.
- Phase 6 done: Focus removed (Rust modules, commands, hooks, UI, widget, settings), Shields copy
  rebranded, Ask + Settings gear replace the tools menu, Ctrl+Shift+A.
- Phase 4 done: sidebar top row (pinned apps + "+" menu: pin page / new space), space dots with a
  sliding pill between the apps and the tabs, bottom switcher removed.
- Phase 5 done: new tab (greeting, magnifier that springs into a search field, widgets opt-in in
  a 4-slot row, date bottom-right, Shields count bottom-centre), Countdown and Downloads widgets,
  callouts in place of the tour, spring-driven dock magnification, What's New silent on first run.
- Phase 7 done: Settings with preview cards, Theme Studio banner, New Tab merged into Appearance,
  widget manager, sliding-pill segmented controls, 660px column, blurred sticky header, no row icons.
- Phase 8 done: popups keep the top bar down and anchor to its resting place; light theme points
  toned per mode; pinch zoom eased and anchored (Windows; macOS keeps WebKit magnification);
  YouTube playback endpoints never blocked (engine + WebKit rule lists); mini player hole instead of
  a page-wide band, auto PiP not gated on audio; sidebar contained; dock icons cached on disk with
  a monogram fallback; download snapshot race + backend reconcile; panels restyled in neutral ink.
- Phase 9 done: motion2.css (press, hover light, magnetic lift, menus, sidebar tabs), tab close exit.
- Phase 10 done: macOS frontend merged (3-way) with macOS wording; backend ported and type-checked
  for aarch64-apple-darwin on Windows with a stand-in C toolchain (nothing links).
- Phase 11: unslop (spacing to 4px grid, banner wash, spinning +, odd weights), impeccable audit via
  CDP detector (dot targets 24px, AA contrast fixes, side stripe removed, switcher keyboard focus,
  selection colours; spring easing recorded as a brief-required exception).
- Follow-up from review: intro rebuilt as a live oil-pastel painting (onboarding/pastel.ts, scene.ts):
  ~18 s in five chapters (Serica, one window, spaces, Shields, privacy), skippable, waxy strokes on
  grained paper (no banding), settles into a blurred, grained backdrop for every setup step. Click
  sounds removed; chapter chimes. Name step centred, copy shortened. Progress dots. New tab: greeting
  centred on the page, name in Pinyon Script, date in the bottom-right corner at 17px.


### Round 4 (2026-12-02): feedback pass
- Intro replaced again: Serica now assembles itself as real interface. The name rises letter by letter. A browser window opens, tabs slide in, and the address bar types. The camera turns through three spaces (Work, Study, Home), each with its own tint and tabs. Trackers stream into a shield as a counter climbs. A lock scene follows, then the address bar glides to centre and lands on the name field. Sound: an opening hit, a chime per scene, a release on the hand-off. (`onboarding/Cinematic.tsx`, `onboarding/intro.css`)
- Top tabs are a single row: back/forward/reload, address bar, Ask and tools sit on the tab line (`toptabs.css`); the avatar menu holds every browser place and tool, then spaces with aligned icons.
- Sidebar floats, inset 8px with rounded corners. Space dots and the Library button are at the foot. The Library (Downloads, History, Media, Spaces, AI, Extensions) opens inside the sidebar (`SidebarLibrary.tsx`).
- Settings: About uses the shared rows (nothing cut off). Nav uses icon tiles with a solid current-page pill. Panels open on one 220ms ease-out, with no full-window backdrop blur, and pages switch with a 140ms fade. Size pickers share one width. The Downloads folder setting is removed. There is a New tab option (floating bar or new tab page) on Windows too.
- Greeting name uses Dancing Script (near-upright) instead of Pinyon Script.
- Shields modal centred; mini player flash gone (HTML player removed); light-mode command bar text uses theme tokens.
- Round 4 follow-up (`rust/` + `macos/`):
  - `Homescreen` (`09:45` + follow-up): greeting sits on neutral system ink (`font: inherit`) and `.home-date`/`.home-shields` sit at `z-index: 2` clear of `.home-center`.
  - Tour callouts (`ProductTour.tsx`): top-tabs callout targets `.ttab.active` instead of the hidden `.top-floating-url-pill`, and tour skips `display: none` targets.
  - Floating sidebar (`Sidebar.tsx`, `chrome.css`, `sidebar3.css`, `App.tsx`): `uiCursor` tracks `effWidth` so hovering the widened Library doesn't auto-hide the sidebar; absorbed top-bar controls translate 10px down (and +4px right on Windows) inside the enlarged `.nsb-chrome-row` / `.lib` clearance so they don't touch the sidebar's top or top-left borders.
  - Top tabs (`App.tsx`, `toptabs.css`): dynamically measures `.site-nav-controls` and `.minimal-top-right-cluster` into `--tt-nav-w`/`--tt-tools-w` so Extensions/Downloads/VPN never overlap tabs, and mirrors `--traffic-lights-inset` onto `.arc-app-shell` on macOS.
  - Settings (`Settings2.tsx`, `settings3.css`, `parts.tsx`): `general.search` row marked `wide` with equal-width constrained segmented buttons so 7 engines fit inside 660px; `appearance.newtab` added to macOS `SETTINGS_INDEX`.
  - Glass panels (`settings.ts`, `App.tsx`, `Settings2.tsx`, `layout.test.ts`): `glassPanels` defaults to `false` across both trees.
  - macOS startup & metadata (`lib.rs`, `tauri.conf.json`, `.impeccable/config.json`): `main` window remains hidden during onboarding, `Reopen` focuses the onboarding window while active, stale `"Focus Mode, "` removed from macOS `longDescription`, and `macos/src/styles/toptabs.css` added to `.impeccable/config.json` `side-tab` ignore list.
- Verified: tsc, unit tests and vite build (both trees); cargo test (Windows, 77 passed); macOS cargo check; test copy rebuilt and screenshotted (intro, top tabs, Settings).
