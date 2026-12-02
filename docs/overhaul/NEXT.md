# Next

Branch `overhaul` (from 0.5.9, `2f9cf4c`). Commits so far:

| Commit | Phase | What |
|---|---|---|
| `b616f65` | 0 | Audit, performance baseline, probe tooling |
| `9a4c9a1` | 2 | Tokens (`src/ui/tokens.css/.ts`), Geist bundled, theme before first paint, glass removed outside onboarding, opaque window and page backgrounds, `npm run lint` |
| `47af040` | 3 (core) | `src/layout/` engine: sidebar machine, `computeLayout`, one store, `applyLayout` as the only bounds caller; docked sidebar; holes, underlays, rounded page region and the global overlay flag removed; top bar modes full/slim/hidden + Ctrl+Shift+B |

## Where Phase 3 stands

Done: Item 8 (store, machine, pure layout, single bounds owner, dev invariants, 10k fuzz test, persistence before first paint) and Item 1 (sidebar never over a live page; capture probe clean, see SIDEBAR_ARTIFACTS.md "After").

Also done: Item 5 (`9794a4d`: modes, Settings → Appearance → Top bar, right-click menu on the bar, Ctrl+Shift+B, persistence tests) and Item 4 (`SiteControls.tsx`: one component; `layout.siteControlsHost` picks the top bar, slim bar or sidebar; FLIP move and focus carried between hosts; with the bar hidden and no sidebar, a peeked bar or Ctrl+L shows them).

Still to do in Phase 3:
1. **macOS port** (`macos/`): not started for any phase. `clip_mac.rs` and the overlay sidebar are still there.
2. Cleanup: Sidebar.tsx has dead constants and helpers from the hole code (`SLIDE_IN_MS`, `FRESH_VIDEO_CAPTURE`, `nextFrames`, `sleepMs`, the `.nsb-snap` CSS). Run `tsc --noUnusedLocals` on it.

## Then

Phases 4-10 as in the brief §9: motion layer + panel flash (Items 7, 14), homescreen (2, 3, 11, 17), Settings rebuild with Performance (6, 15), performance (16), polish (10), intro/onboarding/tour (9, §4, 13), verification.

## Things a fresh session needs to know

- Probe builds and scripts: PERF.md. `tauri build` fails its version check because `Cargo.lock` isn't tracked (DECISIONS D7); use the cargo command there.
- A release build regenerates `rust/src-tauri/gen/schemas/*.json`: `git restore` them, don't commit.
- `npm run build` only updates `dist/`; a release exe embeds the interface at compile time, so rebuild the exe to test interface changes.
- Probes capture the window's own pixels (`tools/perf/shot.py`, PrintWindow), never the screen: a screen grab once recorded another app that was on top. PrintWindow doesn't see hardware video planes.
- `window.__sericaLayout` is the layout store, for probes.
- `serica_engineering_directive.md` (added in 0.5.9) overlaps the brief; the brief wins. Fold its cursor-lockup item into Phase 7.
- The audit's line numbers refer to `2f9cf4c`.
