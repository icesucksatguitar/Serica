# Next

Branch `overhaul` (from 0.5.9, `2f9cf4c`). Commits so far:

| Commit | Phase | What |
|---|---|---|
| `b616f65` | 0 | Audit, performance baseline, probe tooling |
| `9a4c9a1` | 2 | Tokens (`src/ui/tokens.css/.ts`), Geist bundled, theme before first paint, glass removed outside onboarding, opaque window and page backgrounds, `npm run lint` |
| `47af040` | 3 (core) | `src/layout/` engine: sidebar machine, `computeLayout`, one store, `applyLayout` as the only bounds caller; docked sidebar; holes, underlays, rounded page region and the global overlay flag removed; top bar modes full/slim/hidden + Ctrl+Shift+B |

## Where Phase 3 stands

Done: Item 8 (store, machine, pure layout, single bounds owner, dev invariants, 10k fuzz test, persistence before first paint) and Item 1 (sidebar never over a live page; capture probe clean, see SIDEBAR_ARTIFACTS.md "After").

Still to do in Phase 3:
1. **Item 5, the rest.** The modes exist in the store, settings (`topBarMode`) and the shortcut. Left: the slim look (32px, 24px buttons, centred read-only domain + path at 12px `--text-secondary` that turns into the editable field on click or Ctrl+L): CSS on `.floating-top-chrome-capsule.topbar-mode-slim`. Then the 3-way control in Settings → Appearance (`Settings2.tsx:345` still has the old "Hide the top bar on websites" switch bound to `topBarAutoHide`), the top bar's right-click menu, and a test for persistence across restart.
2. **Item 4.** One `<SiteControls variant>` component; its host comes from `layout.siteControlsHost` (`computeLayout.ts`). Today the controls are inline in App.tsx's `.macos-window-controls-cluster` and "absorbed" into the sidebar row by CSS (`sidebar-covering`). Add the sidebar variant (28px nav buttons above a 32px URL field) and the `floating` host (Ctrl+L field when the top bar is hidden and the sidebar closed), with a FLIP move between hosts and focus/caret carried over.
3. **macOS port** (`macos/`): not started for any phase. `clip_mac.rs` and the overlay sidebar are still there.
4. Cleanup: Sidebar.tsx has dead constants and helpers from the hole code (`SLIDE_IN_MS`, `FRESH_VIDEO_CAPTURE`, `nextFrames`, `sleepMs`, the `.nsb-snap` CSS). Run `tsc --noUnusedLocals` on it.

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
