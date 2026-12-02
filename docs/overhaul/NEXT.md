# Next

**Done:** Phase 0 (audit), on branch `overhaul` from `2f9cf4c` (0.5.9). No product code has changed yet.

**Next: Phase 2, design system tokens + lint + glass removal** (brief §2, Item 12). In order:

1. `rust/src/ui/tokens.css` + `tokens.ts`: the 12-step slate-like neutrals (light and dark), surfaces, borders, text, one accent, status, radius, space, type scale and motion tokens from brief §2. Opaque surfaces only.
2. Fonts (DECISIONS D6): add the `geist` package's woff2 (Latin + Latin Ext subset) under `src/fonts/`, `font-display: block`. Remove the Google Fonts `<link>`s from `index.html:9-11` and the unused faces (Fraunces, Instrument Serif, Pixelify, Outfit, Fira, Anthropic Sans, Claude Serif) once nothing references them.
3. Pre-paint theme: replace the hard-coded `data-theme="dark"` in `index.html:2` with an inline script reading the stored theme (or a value passed from Rust in the URL).
4. `npm run lint` (new; nothing exists today): a small Node script (no stylelint dependency needed) that fails on `backdrop-filter` outside `src/onboarding/**`, raw hex/rgb outside `tokens.css`, `transition: all`, and transitions on layout properties without `/* layout-anim-ok: reason */`. Wire it into CI (`.github/workflows/ci.yml`, Windows job).
5. Glass removal: work through `AUDIT_APPENDIX.md §A` (theme.css has 86 of the 137 `backdrop-filter`s). Set `"transparent": false` and an opaque `backgroundColor` on the main window (`tauri.conf.json:24`), and theme-matched `background_color` on page views (`tabhost.rs:640`, white today).
6. Then Phase 3: the layout store, sidebar machine, `computeLayout` and the single bounds owner (Item 8). Delete `clip_win.rs`/holes/underlays per DECISIONS D3/D4 and drop the `--disable-direct-composition-video-overlays` flag; verify with `npm run perf:artifacts`.

**Things a fresh session needs to know**
- Two frontends: `rust/` (Windows, primary) and `macos/` (fork). Port each phase to `macos/`, or list what's left here.
- Build probe binaries per PERF.md. `tauri build` fails its version check because `Cargo.lock` isn't tracked (DECISIONS D7); fix that separately by committing `Cargo.lock` or pinning `tauri`.
- A release build regenerates `rust/src-tauri/gen/schemas/*.json`. Don't commit those changes.
- `serica_engineering_directive.md` (added in 0.5.9) is an older, overlapping brief. The pasted master prompt wins where they conflict. Its cursor-lockup item (§1.2) isn't covered by the master prompt; fold it into Phase 7.
- The audit's line numbers refer to `2f9cf4c`.
