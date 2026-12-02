//! An extension's toolbar popup in a small native view of its own, hung
//! under the extensions button, as Chrome shows it: on any page (the new
//! tab and Serica's own pages included), sized to the popup's content, and
//! gone when the user clicks elsewhere or presses Escape. A side panel
//! (an extension with no popup) docks down the right edge instead and stays
//! until its button is pressed again.
//!
//! The view is a child webview of the main window in the active profile, so
//! the extension's own storage and permissions are the ones its pages use.

use crate::app::{ui_emit, Shared};
use parking_lot::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::{LogicalPosition, LogicalSize, Manager, Webview};

static SEQ: AtomicU64 = AtomicU64::new(1);

struct Open {
    id: String,
    wv: Webview,
    panel: bool,
    /// Where the button is (window CSS px): the popup hangs from its right edge.
    anchor: [f64; 4],
    opened: Instant,
}

static OPEN: Mutex<Option<Open>> = Mutex::new(None);
/// The popup that last closed because focus left it, and when: a click on
/// its own button closes it that way first, which must not reopen it.
static CLOSED_BY_BLUR: Mutex<Option<(String, Instant)>> = Mutex::new(None);

const GAP: f64 = 6.0;
const EDGE: f64 = 8.0;
const MAX_W: f64 = 800.0;
const MAX_H: f64 = 600.0;

/// Runs in the popup's own page: reports its size, and turns window.close()
/// and Escape into closing the popup.
const POPUP_SCRIPT: &str = r#"(() => {
  if (window.top !== window || location.protocol !== 'chrome-extension:' || window.__sericaNativePopup) return;
  Object.defineProperty(window, '__sericaNativePopup', { value: 1 });
  const post = (m) => { try { window.chrome.webview.postMessage(JSON.stringify(Object.assign({ __serica: 1 }, m))); } catch (e) {} };
  window.close = () => post({ t: 'ext-popup-close' });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') post({ t: 'ext-popup-close' }); }, true);
  let last = '';
  const measure = () => {
    const d = document.documentElement, b = document.body;
    if (!b) return;
    if (!d.hasAttribute('data-serica-popup')) {
      d.setAttribute('data-serica-popup', '');
      const st = document.createElement('style');
      st.textContent = 'html[data-serica-popup]{width:max-content;min-width:25px;max-width:800px}';
      (document.head || d).appendChild(st);
    }
    const w = Math.ceil(Math.max(d.getBoundingClientRect().width, b.getBoundingClientRect().width, b.scrollWidth));
    const h = Math.ceil(Math.max(d.scrollHeight, b.scrollHeight, b.getBoundingClientRect().height));
    const key = w + 'x' + h;
    if (key === last || !w || !h) return;
    last = key;
    post({ t: 'ext-popup-size', w, h });
  };
  let queued = false;
  const queue = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; measure(); }); };
  const start = () => {
    measure();
    try { const ro = new ResizeObserver(queue); ro.observe(document.documentElement); if (document.body) ro.observe(document.body); } catch (e) {}
    try { new MutationObserver(queue).observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true }); } catch (e) {}
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})()"#;

/// The main window's client size in logical px.
fn window_size(app: &Shared) -> (f64, f64) {
    app.handle
        .get_window("main")
        .and_then(|w| {
            let scale = w.scale_factor().ok()?;
            let s = w.inner_size().ok()?;
            Some((s.width as f64 / scale, s.height as f64 / scale))
        })
        .unwrap_or((1280.0, 800.0))
}

/// Where a popup of `w`×`h` goes: under the button, right edges aligned,
/// kept inside the window.
fn popup_rect(app: &Shared, anchor: [f64; 4], w: f64, h: f64) -> (f64, f64, f64, f64) {
    let (ww, wh) = window_size(app);
    let w = w.clamp(25.0, MAX_W.min(ww - 2.0 * EDGE));
    let h = h.clamp(25.0, MAX_H.min(wh - anchor[1] - anchor[3] - GAP - EDGE));
    let x = (anchor[0] + anchor[2] - w).clamp(EDGE, (ww - w - EDGE).max(EDGE));
    let y = anchor[1] + anchor[3] + GAP;
    (x, y, w, h)
}

fn panel_rect(app: &Shared, anchor: [f64; 4]) -> (f64, f64, f64, f64) {
    let (ww, wh) = window_size(app);
    let w = 400f64.min(ww - 2.0 * EDGE);
    let y = anchor[1] + anchor[3] + GAP;
    (ww - w - EDGE, y, w, (wh - y - EDGE).max(100.0))
}

fn place(wv: &Webview, (x, y, w, h): (f64, f64, f64, f64)) {
    let _ = wv.set_bounds(tauri::Rect { position: LogicalPosition::new(x, y).into(), size: LogicalSize::new(w.max(1.0), h.max(1.0)).into() });
}

/// Opens the extension's popup (or side panel) under the button at `anchor`.
/// Pressing the button of the popup that is open closes it.
pub fn open(app: &Shared, ext_id: &str, url: &str, panel: bool, anchor: [f64; 4]) -> Result<(), String> {
    // Its own button again: close, don't reopen.
    let same_open = OPEN.lock().as_ref().is_some_and(|o| o.id == ext_id);
    if same_open {
        close(app);
        return Ok(());
    }
    let just_blurred = CLOSED_BY_BLUR
        .lock()
        .take()
        .is_some_and(|(id, at)| id == ext_id && at.elapsed() < Duration::from_millis(400));
    if just_blurred {
        return Ok(());
    }
    close(app);

    let parsed = url::Url::parse(url).map_err(|e| e.to_string())?;
    let window = app.handle.get_window("main").ok_or("no window")?;
    let profile = app.store.lock().active_profile_id();
    let label = format!("extpopup-{}", SEQ.fetch_add(1, Ordering::Relaxed));
    let builder = app
        .host
        .lock()
        .builder(app, label, parsed, &profile, None)
        .initialization_script(POPUP_SCRIPT)
        .focused(true);
    // Built out of sight at 1×1 and shown once the page reports its size, so
    // it never flashes in at the wrong size. A panel has its size at once.
    let (x, y, w, h) = if panel { panel_rect(app, anchor) } else { (-10000.0, -10000.0, 1.0, 1.0) };
    // Never hold the host lock across `add_child` (see `TabHost::build`).
    let wv = window
        .add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(w, h))
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        crate::webview_win::attach_permissions(app, "ext-popup", &wv);
        crate::webview_win::attach_ext_popup(app, &wv, panel);
    }
    let _ = wv.set_focus();
    *OPEN.lock() = Some(Open { id: ext_id.to_string(), wv, panel, anchor, opened: Instant::now() });
    ui_emit(&app.handle, "serica:ext-popup", serde_json::json!({ "id": ext_id, "open": true }));
    Ok(())
}

/// The popup's page reported its content size.
pub fn resize(app: &Shared, w: f64, h: f64) {
    let guard = OPEN.lock();
    let Some(o) = guard.as_ref() else { return };
    if o.panel {
        return;
    }
    place(&o.wv, popup_rect(app, o.anchor, w, h));
}

/// Focus left the popup (a click on the page or the browser's own UI).
pub fn blurred(app: &Shared) {
    // Focus settles while the view is being shown: a change in its first
    // moments is not the user clicking elsewhere.
    let id = match OPEN.lock().as_ref() {
        Some(o) if !o.panel && o.opened.elapsed() > Duration::from_millis(300) => o.id.clone(),
        _ => return,
    };
    *CLOSED_BY_BLUR.lock() = Some((id, Instant::now()));
    close(app);
}

/// Closes the popup or panel, if one is open.
pub fn close(app: &Shared) {
    let Some(o) = OPEN.lock().take() else { return };
    let _ = o.wv.close();
    ui_emit(&app.handle, "serica:ext-popup", serde_json::json!({ "id": o.id, "open": false }));
}

/// The window changed size: a panel follows its height.
pub fn relayout(app: &Shared) {
    let guard = OPEN.lock();
    if let Some(o) = guard.as_ref().filter(|o| o.panel) {
        place(&o.wv, panel_rect(app, o.anchor));
    }
}
