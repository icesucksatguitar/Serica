//! The accent colour picker: a small window of its own (Settings ›
//! Appearance › Accent color). It loads the interface with `?accent=1`,
//! shares the browser window's storage (so it opens in the same light or
//! dark mode), and saves the choice through the settings like the page did;
//! the browser window repaints as the colour changes.
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "accent";

/// Opens the picker, or brings it forward if it is already open.
#[tauri::command]
pub async fn open_accent_window(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let mut b = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html?accent=1".into()))
        .title("Accent color")
        .inner_size(400.0, 610.0)
        .min_inner_size(360.0, 520.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .visible(false)
        .focused(true);
    // Windows: borderless with the system shadow (the page draws its own
    // title row and close button), centred over the browser window.
    #[cfg(windows)]
    {
        b = b.decorations(false).shadow(true);
    }
    if let Some(main) = app.get_webview_window("main") {
        b = b.parent(&main).map_err(|e| e.to_string())?;
        if let (Ok(pos), Ok(size), Ok(sf)) = (main.outer_position(), main.outer_size(), main.scale_factor()) {
            let x = (pos.x as f64 + size.width as f64 / 2.0) / sf - 200.0;
            let y = (pos.y as f64 + size.height as f64 / 2.0) / sf - 280.0;
            b = b.position(x.max(0.0), y.max(0.0));
        } else {
            b = b.center();
        }
    } else {
        b = b.center();
    }
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone()).map_err(|e| e.to_string())?;
    }
    b.build().map_err(|e| e.to_string())?;
    Ok(())
}

/// The picker's page is drawn: show it (no blank frame first).
#[tauri::command]
pub async fn accent_window_ready(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Done (or Esc): the picker closes.
#[tauri::command]
pub async fn close_accent_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
}
