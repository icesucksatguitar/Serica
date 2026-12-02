# Sidebar artifacts on YouTube and other media sites

Version analysed: **0.5.9 (`2f9cf4c`)**, release build, Windows 11, 100% scale, 144 Hz.

## How the sidebar gets on screen today

The page is a native WebView2 child window drawn above the interface webview. To show the expanded sidebar "over" it, `Sidebar.tsx:655-743` does this on every open:

1. **Capture** the page (`preparePageUnderlay` → `capture_viewport` → `ICoreWebView2::CapturePreview`). For a playing video it wants a capture younger than `FRESH_VIDEO_CAPTURE` and waits a bounded time for one; otherwise it accepts one up to 60 s old (`useViewportOverlay.ts:180`).
2. **Underlay:** the cropped capture is drawn in the *interface* webview where the sidebar will be.
3. **Hole:** `set_viewport_hole('sidebar', …)` goes over IPC. The `serica-clip` thread rebuilds the page's window region (the 12px rounded frame minus the hole) and calls `SetWindowRgn` (`clip_win.rs:287-311`). The main thread applies it when it next pumps messages.
4. **Slide:** a CSS transition in the interface webview (320ms in / 240ms out, `Sidebar.tsx:58-59`).
5. **Cleanup:** after `sleepMs(SLIDE_IN_MS + 40)` (a timer, not an event) the underlay is dropped (`:684`).

With a playing video and no fresh capture in time, a separate "one step" path shows the sidebar first and cuts the hole two frames later. In the docked-rail mode, the Library panel does the same through `sidebar-lib` and `sidebar-lib-panel` holes (`:778-828`).

0.5.9 also passes `--disable-direct-composition-video-overlays` to every page (`tabhost.rs:604-610`), to stop video drawing on a hardware plane past the region.

## What the capture shows

Probe: `node rust/tools/perf/artifacts.mjs` plays a muted YouTube video and toggles the sidebar 6 times slowly (650ms apart), then 10 times rapidly (90–110ms apart). Meanwhile `seamcap.py` records the left 700px of the window with GDI at ~40 frames/s, about one display frame in four.

| Finding | Frames | Evidence |
|---|---|---|
| **A dark vertical band inside the page** (hole cut, nothing painted in it yet, or underlay already gone) | **16 of 362** sampled frames; 7 bursts of 25–100ms, one on each slow open and the rest during rapid toggles | [`screens/before/sidebar-black-bar-0.5.9.jpg`](screens/before/sidebar-black-bar-0.5.9.jpg), left panel |
| **A blank ~20px column at the hole's right edge**: the interface background shows instead of the page. The video title reads "4K - ▮ficial", with "Of" missing, and the header changes shade at the same x | every frame while the hole is cut | [`screens/before/sidebar-seam-0.5.9.jpg`](screens/before/sidebar-seam-0.5.9.jpg), top middle |
| **A frozen strip beside the live page**: player controls stuck at "1:00 / 10:34" in the underlay while the page next to it has hidden them | during and after each slide, until the underlay is dropped | same image, bottom row; rapid-toggle sheet row 4 |
| **The desktop shows through the window**: the 8px frame at the left edge shows fragments of the window behind Serica | every frame | left edge of every capture |
| After the rapid toggles, the page needs **~1.5 s** to settle back to one consistent picture | frames 158–235 | [`screens/before/sidebar-rapid-toggles-0.5.9.jpg`](screens/before/sidebar-rapid-toggles-0.5.9.jpg) |

Limits: one frame in four is sampled, so the real count of bad frames is higher, not lower. YouTube was buffering for much of the run, so the video was mostly still; with moving video, the frozen strip would differ from the live page even more.

## Hypotheses

| # | Hypothesis | Status | Evidence |
|---|---|---|---|
| 1 | Per-frame native bounds updates | **RULED OUT for bounds:** the expanded sidebar doesn't change `set_viewport` (`pageInsetLeft` is `SHELL_PAD` while expanded, `App.tsx:1036-1040`). **CONFIRMED in region form:** when the page isn't live (`instant = false`), the clip thread animates the region once per `DwmFlush` on its own clock, with a hand-tuned lead of +8 / −12ms to keep pace with the CSS (`Sidebar.tsx:729`, `:740`). | code |
| 2 | Hardware video overlays | **RULED OUT as the main cause:** overlays are already disabled globally in 0.5.9, and every artifact above still occurs. That flag costs video efficiency on every page and should go once nothing draws over a page. | capture + `tabhost.rs:604-610` |
| 3 | Chrome drawn over native views | **CONFIRMED.** The design depends on it: the expanded sidebar, Library panel, menus, hover cards and prompts all sit over the page through holes (20 hole ids). | code |
| 4 | Translucency and blur | **CONFIRMED present:** `sidebar.css` has 10 `backdrop-filter` uses, and the window is `transparent: true`. Under the sidebar, the blur samples the underlay bitmap, not the live page. | code |
| 5 | Missing or mismatched background colours | **CONFIRMED:** the window is transparent, so the 8px frame shows the desktop behind it (on screen). Page views are created opaque **white** (`tabhost.rs:640`) in every theme. | capture + code |
| 6 | Device-pixel rounding | **CONFIRMED (structurally):** rects are rounded in CSS px in JS (`Math.round`), scaled by text size in Rust, then floored/ceiled in device px in `region_for`. The blank column at the hole's edge is a mismatch between the hole's rect and the underlay's rect. | code + capture |
| 7 | Racing writers | **CONFIRMED:** five copies of "sidebar on screen" (AUDIT.md §3), reconciled through `await`s guarded by `holeSeq`, plus a resize branch that re-sends the hole while an open or close is in flight. The ~1.5 s settle after rapid toggles is that race unwinding. | code + capture |
| 8 | Two compositors, no shared frame | **CONFIRMED:** the underlay and sidebar are presented by the interface WebView2, the page by another WebView2, and the region by a GDI call on the UI thread. Each lands on whichever DWM frame it reaches. The dark bands are frames where the region is cut and the interface hasn't yet presented what goes in it. | capture |
| 9 | Stale underlay beside live content | **CONFIRMED on screen:** the underlay is a still frame by design; the frozen player controls sit beside the live page. | capture |

## Root cause

Not one bug: an architecture that requires three separately composited things (a GDI window region, the page's WebView2 frame and the interface's WebView2 frame) to change on the same display frame, with nothing that can make them agree. Every patch so far (capture freshness windows, timers, sequence counters, lead/lag tuning, disabling video overlays) narrows the window in which they disagree. None of them closes it, and it can't be closed from inside that design.

## Fix

DECISIONS.md D3 and D4:
- **Nothing is ever drawn over a live page.** The sidebar docks. The page's bounds change once per transition, at the boundary (before an open's slide, after a close's slide). The slide happens over an opaque `--bg-app` strip in the interface.
- The window and every native view get an opaque `--bg-app` background; the transparent window goes.
- All bounds go through one function that rounds to device pixels once.
- The region/underlay mechanism, the always-on rounded region and the global overlay flag are deleted.

Acceptance is checked with the same probe: zero dark bands, zero blank columns and zero frozen strips over the same 16-toggle script, at 100/125/150/200% scale.

## After the fix (Phase 3)

Same probe (`npm run perf:artifacts`: YouTube 60fps playing muted, 6 slow and 10 rapid Ctrl+S toggles), on the Phase 3 build: the sidebar docks (reserve-then-reveal), and there are no holes, underlays, window regions or global overlay flag.

- 187 frames over 9 s. No dark bands, no blank column at the sidebar edge, no stale strips, nothing of the desktop showing through. The only non-page area beside the page is the planned `--bg-app` strip the sidebar slides into ([rapid toggles](screens/after/sidebar-rapid-toggles-phase3.jpg), [slow toggles](screens/after/sidebar-slow-toggles-phase3.jpg)).
- The page moves once at the start of an open and once at the end of a close; YouTube relayouts its player at those two moments, as in any browser whose sidebar docks.
- After the last of 10 rapid toggles (every slide interrupted) the machine settled in the right state with no backlog.

Caveat: these frames come from `PrintWindow` (the window's own composited content), because a screen grab records whatever window is on top, and once that was another app. PrintWindow doesn't see hardware video overlay planes, so the video looks still in the frames. Checking playback smoothness and overlay behaviour needs a screen recording with the app in front: still open for the final verification pass (brief §6), along with 125/150/200% scale and light theme.
