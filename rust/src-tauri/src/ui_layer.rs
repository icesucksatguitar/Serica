//! The interface over the page.
//!
//! Every page is a native WebView2 child window, and the interface is one
//! more child window beside them (all `WRY_WEBVIEW`). Normally the interface
//! sits at the bottom of that stack and the pages cover their rectangle.
//!
//! When chrome has to sit over a live page (the peeking sidebar, a menu that
//! runs past the sidebar, a hover card), the interface is raised above the
//! pages and clipped with a window region to "everything except the pages,
//! plus these holes". The page itself is never touched beyond its rounded
//! corners (`round_page`, set once with its bounds): no hole in it, no capture, no freeze, it keeps playing and stays clickable everywhere the
//! holes don't reach. Only one native thing changes per frame (this region),
//! and whatever it uncovers is the interface's own, already painted content,
//! so there is nothing to fall out of step with the page (the 0.5.9
//! artifacts came from cutting holes in the page and painting a capture
//! behind them: SIDEBAR_ARTIFACTS.md).
//!
//! Holes may be animated (a sidebar sliding in or out): one worker thread
//! steps the region once per display refresh (`DwmFlush`) along the same
//! cubic-bezier curve as the interface's CSS transition. The interface paints
//! an opaque backplate under the moving element, so the region and the CSS
//! never have to agree on the exact frame.
//!
//! Win32 calls on the interface window are made from the worker thread and
//! are delivered to the main thread as sent messages; no lock is held while
//! making them.
use parking_lot::{Condvar, Mutex};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    fn lerp(a: Rect, b: Rect, t: f64) -> Rect {
        let l = |p: f64, q: f64| p + (q - p) * t;
        Rect { x: l(a.x, b.x), y: l(a.y, b.y), w: l(a.w, b.w), h: l(a.h, b.h) }
    }
}

/// CSS `cubic-bezier(x1, y1, x2, y2)` at time `t` (0..1).
pub fn cubic_bezier([x1, y1, x2, y2]: [f64; 4], t: f64) -> f64 {
    if t <= 0.0 {
        return 0.0;
    }
    if t >= 1.0 {
        return 1.0;
    }
    let bez = |a: f64, b: f64, s: f64| {
        let u = 1.0 - s;
        3.0 * u * u * s * a + 3.0 * u * s * s * b + s * s * s
    };
    // Solve x(s) = t by bisection (monotonic for 0 <= x1, x2 <= 1).
    let (mut lo, mut hi) = (0.0f64, 1.0f64);
    let mut s = t;
    for _ in 0..40 {
        let x = bez(x1, x2, s);
        if (x - t).abs() < 1e-6 {
            break;
        }
        if x < t {
            lo = s;
        } else {
            hi = s;
        }
        s = (lo + hi) / 2.0;
    }
    bez(y1, y2, s)
}

#[derive(Clone, Copy)]
struct Anim {
    from: Rect,
    to: Rect,
    start: Instant,
    ms: f64,
    ease: [f64; 4],
    remove: bool,
}

impl Anim {
    fn progress(&self, now: Instant) -> f64 {
        (now.saturating_duration_since(self.start).as_secs_f64() * 1000.0 / self.ms).clamp(0.0, 1.0)
    }
    fn at(&self, now: Instant) -> Rect {
        Rect::lerp(self.from, self.to, cubic_bezier(self.ease, self.progress(now)))
    }
}

#[derive(Clone, Copy)]
enum Slot {
    Still(Rect),
    Moving(Anim),
}

#[derive(Default)]
struct State {
    /// The interface's `WRY_WEBVIEW` container window.
    ui: isize,
    holes: HashMap<String, Slot>,
    /// Interface zoom (text size): CSS px to logical px.
    z: f64,
    seq: u64,
    applied: u64,
}

pub struct UiLayer {
    st: Mutex<State>,
    wake: Condvar,
    done: Condvar,
}

/// Corner radius of the sites in logical px (Settings > Appearance > Corners).
static PAGE_RADIUS: AtomicU32 = AtomicU32::new(0);

pub fn set_page_radius(px: f64) {
    PAGE_RADIUS.store(px.clamp(0.0, 64.0).round() as u32, Ordering::Relaxed);
}

/// Cuts a page's own window to rounded corners at its current size (`rounded`
/// false: back to a plain rectangle). Call after its bounds are set.
pub fn round_page(wv: &tauri::Webview, rounded: bool) {
    #[cfg(windows)]
    let _ = wv.with_webview(move |pw| unsafe {
        let mut host = windows::Win32::Foundation::HWND::default();
        if pw.controller().ParentWindow(&mut host).is_ok() && win::is_wry(host) {
            win::round(host, if rounded { PAGE_RADIUS.load(Ordering::Relaxed) } else { 0 });
        }
    });
    #[cfg(not(windows))]
    let _ = (wv, rounded);
}

static LAYER: OnceLock<Arc<UiLayer>> = OnceLock::new();

pub fn get() -> &'static Arc<UiLayer> {
    LAYER.get_or_init(|| {
        let l = Arc::new(UiLayer { st: Mutex::new(State { z: 1.0, ..Default::default() }), wake: Condvar::new(), done: Condvar::new() });
        let w = l.clone();
        std::thread::Builder::new().name("serica-ui-layer".into()).spawn(move || w.run()).expect("ui layer thread");
        l
    })
}

/// Something changed beside the holes (a page shown, moved or created):
/// re-check the stack now instead of at the next poll.
pub fn kick() {
    if let Some(l) = LAYER.get() {
        let mut st = l.st.lock();
        if !st.holes.is_empty() {
            st.seq += 1;
            l.wake.notify_one();
        }
    }
}

impl UiLayer {
    pub fn set_ui_window(&self, hwnd: isize) {
        let mut st = self.st.lock();
        st.ui = hwnd;
        st.seq += 1;
        self.wake.notify_one();
    }

    /// Sets, animates (`from` + `ms`) or removes hole `id` (CSS px of the
    /// interface). A change mid-animation continues from where the hole is.
    pub fn set_hole(&self, id: String, rect: Rect, from: Option<Rect>, ms: u32, ease: [f64; 4], remove: bool, z: f64) -> u64 {
        let mut st = self.st.lock();
        st.z = if z.is_finite() && z > 0.0 { z } else { 1.0 };
        let now = Instant::now();
        let current = st.holes.get(&id).map(|s| match s {
            Slot::Still(h) => *h,
            Slot::Moving(a) => a.at(now),
        });
        if ms > 0 && (from.is_some() || current.is_some()) {
            let start = current.or(from).unwrap_or(rect);
            st.holes.insert(id, Slot::Moving(Anim { from: start, to: rect, start: now, ms: ms as f64, ease, remove }));
        } else if remove {
            st.holes.remove(&id);
        } else {
            st.holes.insert(id, Slot::Still(rect));
        }
        st.seq += 1;
        self.wake.notify_one();
        st.seq
    }

    /// Waits until change `seq` is on screen, or (`gone`) until hole `id` has
    /// finished animating out.
    pub fn wait(&self, seq: u64, gone: Option<&str>, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        let mut st = self.st.lock();
        loop {
            let ok = st.applied >= seq && gone.is_none_or(|id| !st.holes.contains_key(id));
            if ok || self.done.wait_until(&mut st, deadline).timed_out() {
                return;
            }
        }
    }

    fn run(self: Arc<Self>) {
        let mut last: Option<Spec> = None;
        let mut raised = false;
        loop {
            let (seq, ui, holes, z, animating) = {
                let mut st = self.st.lock();
                let moving = |st: &State| st.holes.values().any(|s| matches!(s, Slot::Moving(_)));
                if st.applied == st.seq && !moving(&st) {
                    if st.holes.is_empty() && !raised {
                        while st.applied == st.seq {
                            self.wake.wait(&mut st);
                        }
                    } else {
                        // Holes held still: follow the pages (resizes, tab
                        // switches) at a calm pace.
                        let _ = self.wake.wait_for(&mut st, Duration::from_millis(32));
                    }
                }
                let now = Instant::now();
                let mut holes = Vec::with_capacity(st.holes.len());
                let mut finished = Vec::new();
                for (id, slot) in st.holes.iter() {
                    match slot {
                        Slot::Still(h) => holes.push(*h),
                        Slot::Moving(a) if a.progress(now) >= 1.0 => {
                            finished.push(id.clone());
                            if !a.remove {
                                holes.push(a.to);
                            }
                        }
                        Slot::Moving(a) => holes.push(a.at(now)),
                    }
                }
                for id in finished {
                    if let Some(Slot::Moving(a)) = st.holes.get(&id).copied() {
                        if a.remove {
                            st.holes.remove(&id);
                        } else {
                            st.holes.insert(id, Slot::Still(a.to));
                        }
                    }
                }
                (st.seq, st.ui, holes, st.z, moving(&st))
            };
            #[cfg(windows)]
            if ui != 0 {
                let spec = win::spec(ui, &holes, z);
                match &spec {
                    Some(s) => {
                        if last.as_ref() != Some(s) {
                            let _p = crate::perf::span("ui_layer.region");
                            win::set_region(ui, Some(s));
                        }
                        // Raised after the region is in place; re-raised when a
                        // page created meanwhile went on top.
                        if !raised || !win::is_top(ui) {
                            win::raise(ui, true);
                            raised = true;
                        }
                    }
                    None => {
                        if raised {
                            win::raise(ui, false);
                            raised = false;
                        }
                        if last.is_some() {
                            win::set_region(ui, None);
                        }
                    }
                }
                last = spec;
            }
            #[cfg(not(windows))]
            let _ = (ui, &holes, z, &mut last, &mut raised);
            {
                let mut st = self.st.lock();
                if st.applied < seq {
                    st.applied = seq;
                }
                self.done.notify_all();
            }
            if animating {
                #[cfg(windows)]
                if unsafe { windows::Win32::Graphics::Dwm::DwmFlush() }.is_err() {
                    std::thread::sleep(Duration::from_millis(4));
                }
                #[cfg(not(windows))]
                std::thread::sleep(Duration::from_millis(8));
            }
        }
    }
}

/// The interface's region, physical px in its own client coordinates.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Spec {
    cw: i32,
    ch: i32,
    pages: Vec<[i32; 4]>,
    /// The pages' corner radius.
    radius: i32,
    holes: Vec<[i32; 4]>,
}

/// CSS px to the interface's physical client px, rounded inward so a hole
/// never shows more than its element.
fn to_physical(h: &Rect, z: f64, sf: f64) -> Option<[i32; 4]> {
    if !(h.w > 0.5 && h.h > 0.5) {
        return None;
    }
    let k = z * sf;
    let l = (h.x * k).ceil() as i32;
    let t = (h.y * k).ceil() as i32;
    let r = ((h.x + h.w) * k).floor() as i32;
    let b = ((h.y + h.h) * k).floor() as i32;
    (r > l && b > t).then_some([l, t, r, b])
}

#[cfg(windows)]
mod win {
    use super::{to_physical, Rect, Spec};
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, MapWindowPoints, SetWindowRgn, HGDIOBJ, HRGN, RGN_DIFF, RGN_OR};
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetClientRect, GetParent, GetWindow, GetWindowRect, IsWindow, IsWindowVisible, SetWindowPos, GW_CHILD, GW_HWNDNEXT, GW_HWNDPREV, HWND_BOTTOM, HWND_TOP,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE,
    };

    fn hwnd(h: isize) -> HWND {
        HWND(h as _)
    }

    pub fn is_wry(h: HWND) -> bool {
        let mut class = [0u16; 64];
        let n = unsafe { GetClassNameW(h, &mut class) } as usize;
        String::from_utf16_lossy(&class[..n]) == "WRY_WEBVIEW"
    }

    fn scale(h: HWND) -> f64 {
        match unsafe { GetDpiForWindow(h) } {
            0 => 1.0,
            dpi => dpi as f64 / 96.0,
        }
    }

    /// GDI leaves out a round rect's last row and column, hence the + 1.
    unsafe fn page_region([l, t, r, b]: [i32; 4], radius: i32) -> HRGN {
        if radius > 0 {
            CreateRoundRectRgn(l, t, r + 1, b + 1, radius * 2, radius * 2)
        } else {
            CreateRectRgn(l, t, r, b)
        }
    }

    pub fn round(page: HWND, radius: u32) {
        unsafe {
            let mut r = RECT::default();
            if radius == 0 || GetWindowRect(page, &mut r).is_err() {
                let _ = SetWindowRgn(page, None, true);
                return;
            }
            let rgn = page_region([0, 0, r.right - r.left, r.bottom - r.top], (radius as f64 * scale(page)).round() as i32);
            // The system owns the region from here on.
            let _ = SetWindowRgn(page, Some(rgn), true);
        }
    }

    /// `None`: nothing to put over a page (no visible page, or no hole).
    pub fn spec(ui: isize, holes: &[Rect], z: f64) -> Option<Spec> {
        let ui = hwnd(ui);
        unsafe {
            if holes.is_empty() || !IsWindow(Some(ui)).as_bool() {
                return None;
            }
            let mut rc = RECT::default();
            GetClientRect(ui, &mut rc).ok()?;
            let (cw, ch) = (rc.right, rc.bottom);
            let parent = GetParent(ui).ok()?;
            let mut pages = Vec::new();
            let mut c = GetWindow(parent, GW_CHILD).ok();
            while let Some(w) = c {
                if w != ui && IsWindowVisible(w).as_bool() && is_wry(w) {
                    let mut r = RECT::default();
                    if GetWindowRect(w, &mut r).is_ok() {
                        let mut pts = [POINT { x: r.left, y: r.top }, POINT { x: r.right, y: r.bottom }];
                        MapWindowPoints(None, Some(ui), &mut pts);
                        let [a, b] = pts;
                        let (l, t, rr, bb) = (a.x.max(0), a.y.max(0), b.x.min(cw), b.y.min(ch));
                        if rr > l && bb > t {
                            pages.push([l, t, rr, bb]);
                        }
                    }
                }
                c = GetWindow(w, GW_HWNDNEXT).ok();
            }
            if pages.is_empty() {
                return None;
            }
            let sf = scale(ui);
            let radius = (super::PAGE_RADIUS.load(super::Ordering::Relaxed) as f64 * sf).round() as i32;
            let holes: Vec<[i32; 4]> = holes.iter().filter_map(|h| to_physical(h, z, sf)).collect();
            // Holes entirely outside the pages change nothing.
            let over = |h: &[i32; 4]| pages.iter().any(|p| h[0] < p[2] && p[0] < h[2] && h[1] < p[3] && p[1] < h[3]);
            let holes: Vec<[i32; 4]> = holes.into_iter().filter(over).collect();
            if holes.is_empty() {
                return None;
            }
            Some(Spec { cw, ch, pages, radius, holes })
        }
    }

    pub fn set_region(ui: isize, spec: Option<&Spec>) {
        let ui = hwnd(ui);
        unsafe {
            let Some(s) = spec else {
                let _ = SetWindowRgn(ui, None, true);
                return;
            };
            let rgn = CreateRectRgn(0, 0, s.cw, s.ch);
            for p in &s.pages {
                let r = page_region(*p, s.radius);
                CombineRgn(Some(rgn), Some(rgn), Some(r), RGN_DIFF);
                let _ = DeleteObject(HGDIOBJ(r.0));
            }
            for h in &s.holes {
                let r = CreateRectRgn(h[0], h[1], h[2], h[3]);
                CombineRgn(Some(rgn), Some(rgn), Some(r), RGN_OR);
                let _ = DeleteObject(HGDIOBJ(r.0));
            }
            // The system owns the region from here on.
            let _ = SetWindowRgn(ui, Some(rgn), true);
        }
    }

    pub fn is_top(ui: isize) -> bool {
        unsafe { GetWindow(hwnd(ui), GW_HWNDPREV).is_err() }
    }

    pub fn raise(ui: isize, top: bool) {
        let after = if top { HWND_TOP } else { HWND_BOTTOM };
        unsafe {
            let _ = SetWindowPos(hwnd(ui), Some(after), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        }
    }
}

/// Finds the interface webview's container window once it exists.
#[cfg(windows)]
pub fn register_ui(wv: &tauri::Webview) {
    let _ = wv.with_webview(move |pw| unsafe {
        let mut host = windows::Win32::Foundation::HWND::default();
        if pw.controller().ParentWindow(&mut host).is_err() || host.0.is_null() {
            return;
        }
        // Only ever the interface's own container, never the app window.
        if win::is_wry(host) {
            get().set_ui_window(host.0 as isize);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bezier_endpoints_and_linear() {
        assert_eq!(cubic_bezier([0.4, 0.0, 0.2, 1.0], 0.0), 0.0);
        assert_eq!(cubic_bezier([0.4, 0.0, 0.2, 1.0], 1.0), 1.0);
        let mid = cubic_bezier([0.0, 0.0, 1.0, 1.0], 0.5);
        assert!((mid - 0.5).abs() < 1e-3);
        // ease-out is ahead of linear halfway through.
        assert!(cubic_bezier([0.32, 0.72, 0.0, 1.0], 0.5) > 0.5);
    }

    #[test]
    fn physical_rounds_inward() {
        let r = Rect { x: 0.0, y: 0.0, w: 240.4, h: 100.0 };
        assert_eq!(to_physical(&r, 1.0, 1.25), Some([0, 0, 300, 125]));
        let r = Rect { x: 10.3, y: 0.0, w: 10.0, h: 10.0 };
        assert_eq!(to_physical(&r, 1.0, 1.0), Some([11, 0, 20, 10]));
        assert_eq!(to_physical(&Rect { x: 0.0, y: 0.0, w: 0.2, h: 5.0 }, 1.0, 1.0), None);
    }
}
