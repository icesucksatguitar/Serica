//! First run. Setup gets a borderless window of its own; the browser window
//! stays hidden (and its interface unrendered, see main.tsx) until setup is
//! finished. The name step is required: closing the window before it quits
//! Serica, so nothing starts with half its first-run state missing.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::app::Shared;

pub const LABEL: &str = "onboarding";

/// The setup this build records as finished.
/// Matches `SETUP_VERSION` in src/shared/settings.ts.
pub const SETUP_VERSION: u64 = 3;

/// True while the setup window is open and the browser window waits for it.
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// The browser window's saved geometry, applied (and the window shown) on finish.
static WINDOW_FILE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// This launch plays the opening because it is the first (setup follows) or
/// the first since an update (the release notes follow, no setup).
static UPDATE: AtomicBool = AtomicBool::new(false);

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Whether this launch starts with the setup window: setup on a new install,
/// the opening and release notes on the first launch of a new version.
pub fn needed(app: &Shared) -> bool {
    let s = app.settings();
    let version = s.extra.get("setupVersion").and_then(|v| v.as_u64()).unwrap_or(0);
    let completed = s.extra.get("onboardingCompleted").and_then(|v| v.as_bool()).unwrap_or(false);
    if setup_needed(version, completed, has_name(app)) {
        return true;
    }
    let seen = s.extra.get("introVersion").and_then(|v| v.as_str()).map(str::to_owned);
    // Installs from before the opening recorded a version play it once too.
    let update = seen.as_deref() != Some(APP_VERSION);
    UPDATE.store(update, Ordering::SeqCst);
    update
}

/// Someone who finished an earlier setup gets the release notes instead:
/// setup saves its own colours over their theme and every space's.
fn setup_needed(version: u64, completed: bool, named: bool) -> bool {
    version < SETUP_VERSION && !(named && (completed || version > 0))
}

/// Whether the setup window shows release notes instead of setup.
#[tauri::command]
pub fn onboarding_mode() -> &'static str {
    if UPDATE.load(Ordering::SeqCst) {
        "update"
    } else {
        "setup"
    }
}

/// The required step (a name to greet) is done.
fn has_name(app: &Shared) -> bool {
    let s = app.settings();
    s.extra.get("userProfile").and_then(|p| p.get("name")).and_then(|n| n.as_str()).map(|n| !n.trim().is_empty()).unwrap_or(false)
}

/// Records setup as finished, so it doesn't open again.
fn mark_done(app: &Shared) {
    app.store.lock().settings.apply_patch(&serde_json::json!({ "setupVersion": SETUP_VERSION, "onboardingCompleted": true, "introVersion": APP_VERSION }));
    app.notify(crate::app::Notice::Settings);
}

pub fn active() -> bool {
    ACTIVE.load(Ordering::SeqCst)
}

/// Opens the setup window. It stays invisible until its page has painted
/// (`onboarding_ready`), with a fallback in case that never arrives.
pub fn open(handle: &AppHandle, window_file: PathBuf) -> tauri::Result<()> {
    let _ = WINDOW_FILE.set(window_file);
    let web_data = handle.path().app_data_dir().map(|d| d.join("onboarding-webview")).unwrap_or_else(|_| std::env::temp_dir().join("serica-onboarding"));
    ACTIVE.store(true, Ordering::SeqCst);
    let builder = WebviewWindowBuilder::new(handle, LABEL, WebviewUrl::App("index.html?onboarding=1".into()))
        // A browser environment of its own: the opening's sound may start
        // without a click there, which the main interface's can't allow.
        .data_directory(web_data);
    #[cfg(windows)]
    let builder = {
        #[allow(unused_mut)]
        let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required");
        // Test builds only: a DevTools port of its own, for driving setup in checks.
        #[cfg(debug_assertions)]
        if let Ok(port) = std::env::var("SERICA_ONBOARDING_DEVTOOLS_PORT") {
            args.push_str(&format!(" --remote-debugging-port={port}"));
        }
        builder.additional_browser_args(&args)
    };
    // Windows: borderless, drawn edge to edge (the page draws its own window
    // buttons). macOS: the native traffic lights over a full-height page.
    #[cfg(windows)]
    let builder = builder.decorations(false).transparent(true).shadow(true);
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(tauri::LogicalPosition::new(16.0, 22.0));
    // 8:5 like the design, at most 1280 x 800 and never more than 86% of the screen.
    let (width, height) = setup_size(handle);
    let window = builder
        .title("Welcome to Serica")
        .inner_size(width, height)
        .resizable(false)
        .maximizable(false)
        .center()
        .visible(false)
        .disable_drag_drop_handler()
        .build()?;
    let h = handle.clone();
    window.on_window_event(move |e| {
        if let tauri::WindowEvent::Destroyed = e {
            // Closed from the taskbar or with Alt+F4 instead of finishing:
            // after the name step that skips the rest; before it, Serica quits.
            if ACTIVE.swap(false, Ordering::SeqCst) {
                match h.try_state::<Shared>() {
                    Some(s) if has_name(&s) || UPDATE.load(Ordering::SeqCst) => {
                        mark_done(&s);
                        show_browser(&h);
                    }
                    _ => h.exit(0),
                }
            }
        }
    });
    let h = handle.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(4));
        if let Some(w) = h.get_webview_window(LABEL) {
            if !w.is_visible().unwrap_or(true) {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
    });
    Ok(())
}

/// The setup window's size in logical pixels: 8:5, at most 1280 x 800, and
/// no more than 86% of the primary screen in either direction.
fn setup_size(handle: &AppHandle) -> (f64, f64) {
    let mut width: f64 = 1280.0;
    if let Ok(Some(m)) = handle.primary_monitor() {
        let scale = m.scale_factor().max(1.0);
        let screen = m.size().to_logical::<f64>(scale);
        width = width.min(screen.width * 0.86).min(screen.height * 0.86 * 8.0 / 5.0);
    }
    let width = width.max(640.0).round();
    (width, (width * 5.0 / 8.0).round())
}

/// The browser window has drawn its interface (`onboarding_browser_ready`).
static BROWSER_READY: AtomicBool = AtomicBool::new(false);

/// The browser window has drawn its interface: setup may fade away over it.
#[tauri::command]
pub fn onboarding_browser_ready() {
    BROWSER_READY.store(true, Ordering::SeqCst);
}

/// The browser window's saved geometry has been applied (it is only ever attached once).
static ATTACHED: AtomicBool = AtomicBool::new(false);

/// The launch showed the browser window directly (no setup).
pub fn mark_attached() {
    ATTACHED.store(true, Ordering::SeqCst);
}

/// Shows the browser window where it was last time and tells its interface to render.
fn show_browser(handle: &AppHandle) {
    if let Some(main) = handle.get_webview_window("main") {
        match WINDOW_FILE.get() {
            Some(file) if !ATTACHED.swap(true, Ordering::SeqCst) => crate::window_state::attach(&main, file.clone()),
            _ => {
                let _ = main.show();
            }
        }
        let _ = main.set_focus();
    }
    // `setup`: setup was just finished (not the release notes after an update),
    // so the browser plays its first-run tour.
    let _ = tauri::Emitter::emit_to(handle, "main", "serica:onboarding-finished", serde_json::json!({ "setup": !UPDATE.load(Ordering::SeqCst) }));
}

/// "Run setup again" (Settings › About): the setup window opens over the browser.
// async: a sync command runs on the main thread, and building a window there deadlocks on Windows.
#[tauri::command]
pub async fn onboarding_open(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.set_focus();
        return Ok(());
    }
    // The browser window is already placed and visible.
    ATTACHED.store(true, Ordering::SeqCst);
    UPDATE.store(false, Ordering::SeqCst);
    let file = WINDOW_FILE.get().cloned().unwrap_or_default();
    open(&app, file).map_err(|e| e.to_string())
}

/// The setup page has painted: show its window.
#[tauri::command]
pub fn onboarding_ready(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Whether the browser interface should wait for setup before rendering.
#[tauri::command]
pub fn onboarding_active() -> bool {
    active()
}

/// Setup is done (its settings are already saved): show the browser window and
/// return once it has drawn its interface. The setup page then fades and closes.
#[tauri::command]
pub async fn onboarding_finish(app: AppHandle) -> Result<(), String> {
    if let Some(s) = app.try_state::<Shared>() {
        if !has_name(&s) && !UPDATE.load(Ordering::SeqCst) {
            return Err("name-required".into());
        }
        mark_done(&s);
    }
    if !ACTIVE.swap(false, Ordering::SeqCst) {
        return Ok(());
    }
    // The setup window stays in front while the browser window appears and
    // renders behind it; the page then fades itself out and closes the
    // window, so nothing of either window shows half drawn.
    let setup = app.get_webview_window(LABEL);
    if let Some(w) = &setup {
        let _ = w.set_always_on_top(true);
    }
    // A first window (no size saved yet) opens filling the screen, so the
    // full-screen welcome hands over to a browser window of the same size.
    let first_window = !WINDOW_FILE.get().map(|f| f.exists()).unwrap_or(false);
    show_browser(&app);
    if first_window && !UPDATE.load(Ordering::SeqCst) {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.maximize();
        }
    }
    if let Some(w) = &setup {
        let _ = w.set_focus();
    }
    // Given up on after 10 s, so a browser window that never reports can't strand setup on top.
    for _ in 0..200 {
        if BROWSER_READY.load(Ordering::SeqCst) {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    Ok(())
}

/// Window controls for the borderless setup window.
#[tauri::command]
pub fn onboarding_window(action: String, app: AppHandle) {
    let Some(w) = app.get_webview_window(LABEL) else { return };
    match action.as_str() {
        "minimize" => {
            let _ = w.minimize();
        }
        "drag" => {
            let _ = w.start_dragging();
        }
        // The welcome at the end of setup fills the screen.
        "fullscreen" => {
            let _ = w.set_resizable(true);
            let _ = w.set_fullscreen(true);
        }
        // Closing before the name step quits; after it, it finishes (see `open`).
        "close" => {
            let _ = w.close();
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::{setup_needed, SETUP_VERSION};

    #[test]
    fn updating_never_runs_setup_over_an_existing_profile() {
        assert!(setup_needed(0, false, false)); // new install
        assert!(setup_needed(0, false, true)); // closed before finishing
        assert!(setup_needed(2, true, false)); // no name to greet
        assert!(!setup_needed(2, true, true)); // 0.5.10
        assert!(!setup_needed(0, true, true)); // before setupVersion existed
        assert!(!setup_needed(SETUP_VERSION, true, true));
    }
}
