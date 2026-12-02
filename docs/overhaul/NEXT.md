# Next: where the overhaul stands, and how to pick it up

Branch `overhaul`, from 0.5.9 (`2f9cf4c`). Not pushed. Work stopped at the end of **Phase 3**, as the user asked; Phase 4 hasn't started.

## Done

| Commit | Phase | What |
|---|---|---|
| `b616f65` | 0 | Audit (AUDIT.md), performance baseline (PERF.md), sidebar artifact analysis (SIDEBAR_ARTIFACTS.md), probe tooling (`rust/tools/perf`) |
| `9a4c9a1` | 2 | Design tokens (`src/ui/tokens.css`, `tokens.ts`), Geist bundled locally (Google Fonts CDN gone), theme applied before first paint, glass removed outside `src/onboarding`, `transition: all` gone, opaque window, page and detached-window backgrounds that follow the theme, `npm run lint` in CI |
| `47af040` | 3 | Layout engine `src/layout/` (Item 8): sidebar state machine with a full transition table and watchdog, pure `computeLayout` with device-pixel snapping and invariants, one store persisted before first paint, `applyLayout.ts` as the only caller of `setViewport` (lint-enforced). Item 1: the sidebar docks beside the page (reserve-then-reveal); peek and resize draw over a frozen snapshot; window-region holes, underlays, the rounded page region (`clip_win.rs`) and the global `--disable-direct-composition-video-overlays` flag are deleted |
| `9794a4d` | 3 | Item 5: top bar full / slim (32px) / hidden, in Settings → Appearance → Top bar, the bar's right-click menu and Ctrl+Shift+B; hidden peeks over a frozen page; persists, migrates the old "hide on websites" switch |
| `2d830f5` | 3 | Item 4: one `SiteControls` component; `layout.siteControlsHost` picks the top bar, slim bar or sidebar; moves between hosts (FLIP) and keeps focus |
| (last) | 3 | Cleanup of code the hole removal left unused; this file |

Checks at the last commit: `tsc` clean; `npm test` 67 passed, including the 10,000-sequence layout fuzz test; `npm run lint` ok; `npm run build` ok; `cargo test --lib` 78 passed; clippy has no new warnings (the ones it shows were already in 0.5.9).

## Behaviour changes a user will notice

- The expanded sidebar now **pushes the page aside** instead of floating over it. Pointing at the left edge still peeks it, over a frozen picture of the page.
- Pages are **plain rectangles**: no 12px rounded corners.
- Menus or panels that overlap a page briefly freeze it (show a still picture) instead of cutting through it (DECISIONS D11). One that needs a fresh capture can appear 100-300ms later than before.
- With the top bar hidden, pointing at the top edge peeks it over a frozen page; with the sidebar open, back/forward/reload and the address are at the top of the sidebar.

## Next steps, in order

1. **macOS port of Phases 2-3** (`macos/`): not started. It still has `clip_mac.rs`, the overlay sidebar and glass. Port tokens, lint, `src/layout/` and `SiteControls` the same way.
2. **Phase 4: motion layer + panel flash** (Items 7, 14). Panel flash causes are in AUDIT.md §7 (freeze race at `BrowserViewport.tsx` `applyFreeze`, stale previews, the assistant's white webview at `tabhost.rs`). Tab switching cuts instantly (`reconcile`).
3. Phases 5-10 per the brief §9: homescreen (Items 2, 3, 11, 17), Settings rebuild with Performance (6, 15), performance (16), polish (10), intro/onboarding/tour (9, §4, 13), verification.

Still open from Phase 3's acceptance criteria (for the verification pass): a screen recording with the app in front, to check video playback while toggling, at 125/150/200% scale and in light theme. The probes here capture the window's own pixels, which don't include hardware video planes.

## How to work on it

- **Build a probe binary** (test identity, never the real profile): see PERF.md. `tauri build` fails its version check because `Cargo.lock` isn't tracked (DECISIONS D7); use the `cargo build --release --features custom-protocol` command with `TAURI_CONFIG` there. A release build takes about 7 minutes and embeds the interface, so `npm run build` alone doesn't update it.
- After a release build, `git restore rust/src-tauri/gen/schemas`: it rewrites those files, and they shouldn't be committed.
- **Probes**: `npm run perf`, `npm run perf:artifacts`, `node tools/perf/screens.mjs <dir>`. They wipe only `%APPDATA%`/`%LOCALAPPDATA%\com.serica.browser.test`. They capture the window itself (`tools/perf/shot.py`, PrintWindow), never the screen, because a screen grab once recorded another app that was on top. The real mouse pointer near the test window's left edge makes the sidebar peek in captures.
- `window.__sericaLayout` is the layout store, so probes can read and drive it (`get()`, `layout()`, `send('TOGGLE')`, `setTopBar('slim')`).
- `npm run lint` ratchets raw colours (1,356 left) and layout transitions (14 left) per file in `tools/lint/baseline.json`. Lower them as you rebuild files (`npm run lint -- --update-baseline`); new code can't add any.
- Decisions so far: DECISIONS.md D1-D12. `serica_engineering_directive.md` (from 0.5.9) overlaps the brief, and the brief wins; fold its cursor-lockup item into Phase 7.
- AUDIT.md line numbers refer to `2f9cf4c`, not to this branch.
