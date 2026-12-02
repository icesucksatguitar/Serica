//! First run. Setup gets a borderless window of its own; the browser window
//! stays hidden (and its interface unrendered, see main.tsx) until setup is
//! finished. The name step is required: closing the window before it quits
//! Serica, so nothing starts with half its first-run state missing.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::app::Shared;

pub const LABEL: &str = "onboarding";

/// Setup screens people who finished an earlier setup see again once.
/// Matches `SETUP_VERSION` in src/shared/settings.ts.
pub const SETUP_VERSION: u64 = 3;

/// True while the setup window is open and the browser window waits for it.
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// The browser window's saved geometry, applied (and the window shown) on finish.
static WINDOW_FILE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// Whether this launch starts with setup.
pub fn needed(app: &Shared) -> bool {
    let s = app.settings();
    s.extra.get("setupVersion").and_then(|v| v.as_u64()).unwrap_or(0) < SETUP_VERSION
}

/// The required step (a name to greet) is done.
fn has_name(app: &Shared) -> bool {
    let s = app.settings();
    s.extra.get("userProfile").and_then(|p| p.get("name")).and_then(|n| n.as_str()).map(|n| !n.trim().is_empty()).unwrap_or(false)
}

/// Records setup as finished, so it doesn't open again.
fn mark_done(app: &Shared) {
    app.store.lock().settings.apply_patch(&serde_json::json!({ "setupVersion": SETUP_VERSION, "onboardingCompleted": true }));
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
    let window = builder
        .title("Welcome to Serica")
        .inner_size(1040.0, 680.0)
        .min_inner_size(860.0, 600.0)
        .resizable(true)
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
                    Some(s) if has_name(&s) => {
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
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
    });
    Ok(())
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
    let _ = tauri::Emitter::emit_to(handle, "main", "serica:onboarding-finished", ());
}

/// "Run setup again" (Settings › About): the setup window opens over the browser.
#[tauri::command]
pub fn onboarding_open(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.set_focus();
        return Ok(());
    }
    // The browser window is already placed and visible.
    ATTACHED.store(true, Ordering::SeqCst);
    let file = WINDOW_FILE.get().cloned().unwrap_or_default();
    open(&app, file).map_err(|e| e.to_string())
}

/// The setup page has painted: show its window.
#[tauri::command]
pub fn onboarding_ready(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Whether the browser interface should wait for setup before rendering.
#[tauri::command]
pub fn onboarding_active() -> bool {
    active()
}

/// Setup is done (its settings are already saved): show the browser window,
/// then close the setup window once the browser has had a moment to paint.
#[tauri::command]
pub async fn onboarding_finish(app: AppHandle) -> Result<(), String> {
    if let Some(s) = app.try_state::<Shared>() {
        if !has_name(&s) {
            return Err("name-required".into());
        }
        mark_done(&s);
    }
    if !ACTIVE.swap(false, Ordering::SeqCst) {
        return Ok(());
    }
    show_browser(&app);
    tokio::time::sleep(std::time::Duration::from_millis(260)).await;
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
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
        // Closing before the name step quits; after it, it finishes (see `open`).
        "close" => {
            let _ = w.close();
        }
        _ => {}
    }
}
