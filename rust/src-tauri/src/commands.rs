//! IPC commands exposed to the UI (`window.serica` in `src/adapter/tauriBridge.ts`).

use crate::app::{normalize_input, ui_emit, Notice, Shared};
use crate::history::{HistoryEntry, HistoryQuery};
use crate::model::*;
use crate::settings::{BrowserSettings, PerformanceStatus};
use crate::store::MoveOp;
use crate::tabhost::{Bounds, TabHost};
use serde_json::{json, Value};
use std::collections::HashMap;
use tauri::{Manager, State, Window};

type R<T> = Result<T, String>;

fn ok() -> Value {
    json!({ "ok": true })
}
fn err(code: &str) -> Value {
    json!({ "ok": false, "error": code })
}

/// Awaits a callback-style native operation.
async fn await_cb<T: Send + 'static>(start: impl FnOnce(Box<dyn FnOnce(T) + Send>)) -> Option<T> {
    await_cb_for(std::time::Duration::from_secs(5), start).await
}

async fn await_cb_for<T: Send + 'static>(limit: std::time::Duration, start: impl FnOnce(Box<dyn FnOnce(T) + Send>)) -> Option<T> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    start(Box::new(move |v| {
        let _ = tx.send(v);
    }));
    tokio::time::timeout(limit, rx).await.ok()?.ok()
}

/// A page capture the interface is waiting on to cover the page: short, so
/// a page that never answers can't hold an overlay (and the page) hostage.
const CAPTURE_WAIT: std::time::Duration = std::time::Duration::from_millis(900);

// ------------------------------------------------------------------ state

#[tauri::command]
pub async fn get_browser_state(app: State<'_, Shared>) -> R<BrowserAppState> {
    Ok(app.snapshot())
}

#[tauri::command]
pub async fn create_tab(url: Option<String>, space_id: Option<String>, app: State<'_, Shared>) -> R<TabState> {
    let prefix = app.settings().search_prefix();
    let url = url.and_then(|u| normalize_input(&u, prefix));
    Ok(app.mutate(|s| s.create_tab(url, space_id, true, None)))
}

/// A private tab (InPrivate: nothing kept once it closes), made active.
#[tauri::command]
pub async fn create_private_tab(url: Option<String>, app: State<'_, Shared>) -> R<TabState> {
    let prefix = app.settings().search_prefix();
    let url = url.and_then(|u| normalize_input(&u, prefix));
    Ok(app.mutate(|s| s.create_private_tab(url)))
}

#[tauri::command]
pub async fn close_tab(tab_id: String, app: State<'_, Shared>) -> R<()> {
    app.mutate(|s| s.close_tab(&tab_id));
    Ok(())
}

#[tauri::command]
pub async fn select_tab(tab_id: String, keep_ui_focus: Option<bool>, app: State<'_, Shared>) -> R<()> {
    // A tab in a window of its own: that window comes to the front.
    if crate::detached::focus(&tab_id) {
        return Ok(());
    }
    if keep_ui_focus == Some(true) {
        app.host.lock().keep_ui_focus = true;
    }
    app.mutate(|s| s.activate_tab(&tab_id));
    Ok(())
}

/// Split view: shows `dragged` beside `target` (`left`: on its left).
#[tauri::command]
pub async fn split_tabs(dragged: String, target: String, left: bool, app: State<'_, Shared>) -> R<bool> {
    Ok(app.mutate(|s| s.split_with(&dragged, &target, left)))
}

/// Moves a tab into a window of its own, near `x`, `y` (screen, physical px).
#[tauri::command]
pub async fn detach_tab(tab_id: String, x: Option<f64>, y: Option<f64>, app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    let at = x.zip(y);
    tauri::async_runtime::spawn_blocking(move || crate::detached::detach(&app, &tab_id, at)).await.map_err(|e| e.to_string())?
}

/// Brings a tab from its own window back into the main window.
#[tauri::command]
pub async fn reattach_tab(tab_id: String, app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    tauri::async_runtime::spawn_blocking(move || crate::detached::reattach(&app, &tab_id)).await.map_err(|e| e.to_string())?
}

/// Back, forward, reload or stop on one tab's page (a tab window's toolbar).
#[tauri::command]
pub async fn tab_action(tab_id: String, action: String, app: State<'_, Shared>) -> R<()> {
    let Some(wv) = TabHost::webview(app.inner(), &tab_id) else { return Ok(()) };
    #[cfg(windows)]
    {
        let a: &'static str = match action.as_str() {
            "back" => "back",
            "forward" => "forward",
            "reload" => "reload",
            "hard-reload" => "hard-reload",
            "stop" => "stop",
            _ => return Ok(()),
        };
        crate::webview_win::nav(&wv, a);
    }
    #[cfg(not(windows))]
    let _ = (wv, action);
    Ok(())
}

/// Ends the split `tab_id` is in; the tab stays the active one.
#[tauri::command]
pub async fn unsplit_tab(tab_id: String, app: State<'_, Shared>) -> R<bool> {
    Ok(app.mutate(|s| s.unsplit(&tab_id)))
}

/// The left pane's share of the width (0.2-0.8). While the divider is being
/// dragged (`commit` false) the panes only resize; the release saves it and
/// tells the UI.
#[tauri::command]
pub async fn set_split_ratio(tab_id: String, ratio: f64, commit: Option<bool>, app: State<'_, Shared>) -> R<bool> {
    let changed = if commit.unwrap_or(true) {
        app.mutate(|s| s.set_split_ratio(&tab_id, ratio))
    } else {
        app.store.lock().set_split_ratio(&tab_id, ratio)
    };
    if changed {
        // Resize at once, not after the next state broadcast.
        let app = app.inner().clone();
        let _ = tauri::async_runtime::spawn_blocking(move || TabHost::reconcile(&app)).await;
    }
    Ok(changed)
}

#[tauri::command]
pub async fn reopen_closed_tab(app: State<'_, Shared>) -> R<Option<TabState>> {
    Ok(app.mutate(|s| s.reopen_closed_tab()))
}

#[tauri::command]
pub async fn reopen_closed_entry(tab_id: String, app: State<'_, Shared>) -> R<Option<TabState>> {
    Ok(app.mutate(|s| s.reopen_closed_entry(&tab_id)))
}

#[tauri::command]
pub async fn dismiss_closed_entry(tab_id: String, app: State<'_, Shared>) -> R<bool> {
    Ok(app.mutate(|s| s.dismiss_closed_entry(&tab_id)))
}

#[tauri::command]
pub async fn reopen_all_closed(app: State<'_, Shared>) -> R<Vec<TabState>> {
    Ok(app.mutate(|s| s.reopen_all_closed()))
}

#[tauri::command]
pub async fn cycle_tab(direction: i32, app: State<'_, Shared>) -> R<Option<TabState>> {
    Ok(app.mutate(|s| s.cycle_tab(direction)))
}

/// UI-originated tab updates. Navigation state is owned by the webview, so
/// only presentation fields are accepted here.
#[tauri::command]
pub async fn update_tab(tab_id: String, partial: Value, app: State<'_, Shared>) -> R<()> {
    let zoom = partial.get("zoomFactor").and_then(Value::as_f64);
    app.mutate(|s| {
        if let Some(t) = s.tab_mut(&tab_id) {
            if let Some(title) = partial.get("title").and_then(Value::as_str) {
                if is_internal_url(&t.url) {
                    t.title = title.to_string();
                }
            }
            if partial.get("isLoading") == Some(&Value::Bool(false)) {
                t.is_loading = false;
            }
        }
    });
    if let Some(z) = zoom {
        set_zoom_factor(z, Some(tab_id), app).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn toggle_pin_tab(tab_id: String, app: State<'_, Shared>) -> R<()> {
    app.mutate(|s| {
        let pinned = s.tab(&tab_id).map(|t| t.is_pinned).unwrap_or(false);
        s.set_pinned(&tab_id, !pinned)
    });
    Ok(())
}

#[tauri::command]
pub async fn pin_tab(tab_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.set_pinned(&tab_id, true)) { ok() } else { err("not-found") })
}

#[derive(serde::Deserialize)]
pub struct PinnedSiteInput {
    url: String,
    title: String,
}

/// Pins sites in a space without loading them (chosen during onboarding).
#[tauri::command]
pub async fn add_pinned_sites(sites: Vec<PinnedSiteInput>, space_id: Option<String>, app: State<'_, Shared>) -> R<usize> {
    let sites: Vec<(String, String, Option<String>)> = sites
        .into_iter()
        .take(24)
        .filter_map(|s| {
            let parsed = url::Url::parse(&s.url).ok().filter(|u| matches!(u.scheme(), "http" | "https"))?;
            let favicon = parsed.host_str().map(|h| format!("https://www.google.com/s2/favicons?domain={h}&sz=64"));
            let title: String = s.title.trim().chars().take(80).collect();
            Some((parsed.to_string(), if title.is_empty() { parsed.host_str().unwrap_or_default().to_string() } else { title }, favicon))
        })
        .collect();
    Ok(app.mutate(|s| sites.into_iter().filter_map(|(u, t, f)| s.add_pinned_site(u, t, f, space_id.clone())).count()))
}

#[tauri::command]
pub async fn unpin_tab(tab_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.set_pinned(&tab_id, false)) { ok() } else { err("not-found") })
}

#[tauri::command]
pub async fn toggle_sleep_tab(tab_id: String, app: State<'_, Shared>) -> R<()> {
    app.mutate(|s| {
        let is_active = s.active_tab_id.as_deref() == Some(tab_id.as_str());
        if let Some(t) = s.tab_mut(&tab_id) {
            if t.is_sleeping {
                t.is_sleeping = false;
                t.last_active_at = Some(now_ms());
            } else if !is_internal_url(&t.url) && !t.unloaded {
                t.is_sleeping = true;
                t.is_loading = false;
                t.has_active_media = false;
            }
            let _ = is_active;
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn reorder_tabs(dragged_tab_id: String, target_tab_id: String, app: State<'_, Shared>) -> R<()> {
    app.mutate(|s| {
        let (Some(d), Some(t)) = (s.tab(&dragged_tab_id).cloned(), s.tab(&target_tab_id).cloned()) else { return };
        let section = if t.is_pinned { "pinned" } else { "today" };
        let order = s.visible_order(&t.space_id);
        let list: Vec<&String> = order.iter().filter(|id| s.tab(id).map(|x| x.is_pinned == t.is_pinned).unwrap_or(false)).collect();
        let to = list.iter().position(|id| **id == target_tab_id).unwrap_or(0) as i64;
        if d.is_pinned == t.is_pinned && d.space_id == t.space_id {
            s.apply_move(&MoveOp::Reorder { section: section.into(), id: dragged_tab_id.clone(), to_index: to, folder_id: None });
        } else {
            let from = if d.is_pinned { "pinned" } else { "today" };
            s.apply_move(&MoveOp::Section { id: dragged_tab_id.clone(), from: from.into(), to: section.into(), space_id: t.space_id.clone(), to_index: Some(to), folder_id: None });
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn duplicate_tab(id: String, space_id: Option<String>, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.duplicate_tab(&id, space_id)) {
        Some(tab) => json!({ "ok": true, "tab": tab }),
        None => err("not-found"),
    })
}

#[tauri::command]
pub async fn move_tab(op: MoveOp, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.apply_move(&op)) {
        Some(needs_reload) => json!({ "ok": true, "needsReload": needs_reload }),
        None => err("invalid-move"),
    })
}

#[tauri::command]
pub async fn add_favorite(tab_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.add_favorite(&tab_id)) { ok() } else { err("not-found") })
}

#[tauri::command]
pub async fn remove_favorite(favorite_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.remove_favorite(&favorite_id)) { ok() } else { err("not-found") })
}

#[tauri::command]
pub async fn create_folder(space_id: String, name: String, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.create_folder(&space_id, &name)) {
        Some(f) => json!({ "ok": true, "folder": f }),
        None => err("unknown-space"),
    })
}

#[tauri::command]
pub async fn update_folder(folder_id: String, patch: Value, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.update_folder(&folder_id, &patch)) {
        Some(f) => json!({ "ok": true, "folder": f }),
        None => err("not-found"),
    })
}

#[tauri::command]
pub async fn delete_folder(folder_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.delete_folder(&folder_id)) { ok() } else { err("not-found") })
}

/// Tab groups: `dragged_id` dropped and held on `target_id` (see Store::group_tabs).
#[tauri::command]
pub async fn group_tabs(target_id: String, dragged_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.group_tabs(&target_id, &dragged_id)) {
        Some(f) => json!({ "ok": true, "folder": f }),
        None => err("not-found"),
    })
}

#[tauri::command]
pub async fn move_folder(folder_id: String, to_index: usize, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.move_folder(&folder_id, to_index)) { ok() } else { err("not-found") })
}

#[tauri::command]
pub async fn move_tab_to_folder(tab_id: String, folder_id: Option<String>, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.move_tab_to_folder(&tab_id, folder_id.as_deref())) { ok() } else { err("not-found") })
}

// ------------------------------------------------------------------ navigation

/// Navigates the active (or given) tab. Accepts URLs or search text.
#[tauri::command]
pub async fn navigate(url: String, tab_id: Option<String>, app: State<'_, Shared>) -> R<()> {
    do_navigate(app.inner(), &url, tab_id);
    Ok(())
}

pub fn do_navigate(app: &Shared, url: &str, tab_id: Option<String>) {
    let prefix = app.settings().search_prefix();
    let Some(target) = normalize_input(url, prefix) else { return };
    let tab_id = match tab_id.or_else(|| app.store.lock().active_tab_id.clone()) {
        Some(id) => id,
        None => return,
    };
    let internal = is_internal_url(&target);
    let target = if internal { normalize_internal_url(&target) } else { target };
    app.mutate(|s| {
        s.record_nav(&tab_id, &target);
        let (ib, ifwd) = s.nav_bounds(&tab_id);
        if let Some(t) = s.tab_mut(&tab_id) {
            t.url = target.clone();
            t.is_sleeping = false;
            t.unloaded = false;
            if internal {
                t.title = internal_tab_title(&target);
                t.favicon = None;
                t.is_loading = false;
                t.can_go_back = ib;
                t.can_go_forward = ifwd;
            } else {
                t.is_loading = true;
            }
        }
    });
    if !internal {
        TabHost::navigate(app, &tab_id, &target);
    }
}

/// Back/forward/reload/hard-reload/stop/home for the active tab.
#[tauri::command]
pub async fn site_action(action: String, app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    if action == "home" {
        do_navigate(&app, NEW_TAB_URL, None);
        return Ok(());
    }
    if action == "back" || action == "forward" {
        let forward = action == "forward";
        let active_info = {
            let s = app.store.lock();
            s.active_tab().map(|t| (t.id.clone(), is_internal_url(&t.url)))
        };
        if let Some((tab_id, is_internal)) = active_info {
            let wv_opt = TabHost::active_webview(&app);
            if !is_internal {
                if let Some(wv) = wv_opt {
                    #[cfg(windows)]
                    {
                        let (tx, rx) = std::sync::mpsc::channel();
                        let _ = wv.with_webview(move |pw| unsafe {
                            let ok = pw
                                .controller()
                                .CoreWebView2()
                                .map(|c| {
                                    let mut can = windows_core::BOOL::from(false);
                                    if forward {
                                        let _ = c.CanGoForward(&mut can);
                                        if can.as_bool() {
                                            let _ = c.GoForward();
                                            return true;
                                        }
                                    } else {
                                        let _ = c.CanGoBack(&mut can);
                                        if can.as_bool() {
                                            let _ = c.GoBack();
                                            return true;
                                        }
                                    }
                                    false
                                })
                                .unwrap_or(false);
                            let _ = tx.send(ok);
                        });
                        if rx.recv_timeout(std::time::Duration::from_millis(300)).unwrap_or(false) {
                            return Ok(());
                        }
                    }
                    #[cfg(not(windows))]
                    {
                        let _ = wv.eval(if forward { "history.forward()" } else { "history.back()" });
                        return Ok(());
                    }
                }
            }
            let target = app.mutate(|s| {
                let next_url = s.step_nav(&tab_id, forward)?;
                let (ib, ifwd) = s.nav_bounds(&tab_id);
                let internal_target = is_internal_url(&next_url);
                if let Some(t) = s.tab_mut(&tab_id) {
                    t.url = next_url.clone();
                    t.is_sleeping = false;
                    t.unloaded = false;
                    t.can_go_back = ib;
                    t.can_go_forward = ifwd;
                    if internal_target {
                        t.title = internal_tab_title(&next_url);
                        t.favicon = None;
                        t.is_loading = false;
                    } else {
                        t.is_loading = true;
                    }
                }
                Some((next_url, internal_target))
            });
            if let Some((url, internal_target)) = target {
                if !internal_target {
                    TabHost::navigate(&app, &tab_id, &url);
                }
            }
            return Ok(());
        }
    }
    let Some(wv) = TabHost::active_webview(&app) else {
        // Unloaded/sleeping/new tab: reload re-creates the page.
        if action == "reload" || action == "hard-reload" {
            app.mutate(|s| {
                if let Some(id) = s.active_tab_id.clone() {
                    s.activate_tab(&id);
                }
            });
        }
        return Ok(());
    };
    if action == "stop" {
        app.mutate(|s| {
            if let Some(t) = s.active_tab_id.clone().and_then(|id| s.tab_mut(&id).map(|t| t.id.clone())) {
                if let Some(t) = s.tab_mut(&t) {
                    t.is_loading = false;
                }
            }
        });
    }
    #[cfg(windows)]
    {
        let a: &'static str = match action.as_str() {
            "back" => "back",
            "forward" => "forward",
            "reload" => "reload",
            "hard-reload" => "hard-reload",
            "stop" => "stop",
            _ => return Ok(()),
        };
        crate::webview_win::nav(&wv, a);
    }
    #[cfg(not(windows))]
    {
        match action.as_str() {
            "reload" | "hard-reload" => {
                let _ = wv.reload();
            }
            "back" => {
                let _ = wv.eval("history.back()");
            }
            "forward" => {
                let _ = wv.eval("history.forward()");
            }
            "stop" => {
                let _ = wv.eval("window.stop()");
            }
            _ => {}
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn open_external_url(url: String) -> R<bool> {
    let parsed = url::Url::parse(&url).map_err(|e| e.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https" | "mailto") {
        return Err("unsupported url".into());
    }
    Ok(open::that_detached(parsed.as_str()).is_ok())
}

/// Answers a page dialog (alert/confirm/prompt/"Leave site?"/"Open in app?") shown by the UI.
#[tauri::command]
pub async fn answer_page_dialog(id: u64, accept: bool, text: Option<String>, app: State<'_, Shared>) -> R<()> {
    #[cfg(windows)]
    let _ = app.handle.run_on_main_thread(move || crate::webview_win::answer_dialog(id, accept, text));
    #[cfg(not(windows))]
    let _ = (id, accept, text, app);
    Ok(())
}

/// Answers a site's permission request shown by the UI (`permission-request`
/// event): "allow" / "block" are remembered for the site, "allow-once" and
/// "deny" apply this time only.
#[tauri::command]
pub async fn answer_permission(id: u64, decision: String, app: State<'_, Shared>) -> R<()> {
    if !matches!(decision.as_str(), "allow" | "allow-once" | "block" | "deny") {
        return Err("bad decision".into());
    }
    #[cfg(windows)]
    {
        let a = app.inner().clone();
        let _ = app.handle.run_on_main_thread(move || crate::webview_win::answer_permission(&a, id, &decision));
    }
    #[cfg(not(windows))]
    let _ = (id, app);
    Ok(())
}

/// Opens files dropped on Serica's own interface (not on a page) in new tabs.
#[tauri::command]
pub async fn open_dropped_paths(paths: Vec<String>, app: State<'_, Shared>) -> R<usize> {
    let urls: Vec<String> = paths.iter().take(20).filter_map(|p| crate::files::file_url(std::path::Path::new(p))).collect();
    let n = urls.len();
    let app = app.inner();
    for (i, url) in urls.into_iter().enumerate() {
        app.mutate(|s| s.create_tab(Some(url), None, i == 0, None));
    }
    Ok(n)
}

// ------------------------------------------------------------------ viewport

#[tauri::command]
pub async fn set_viewport(x: f64, y: f64, width: f64, height: f64, radius: Option<f64>, app: State<'_, Shared>) -> R<()> {
    if [x, y, width, height].iter().all(|v| v.is_finite()) {
        // The UI reports CSS px; the interface is zoomed by the text size.
        let z = app.settings().text_scale;
        // `radius` is accepted from older interfaces and ignored: the page is
        // a plain rectangle (no window region on it; DECISIONS D3).
        let _ = radius;
        TabHost::set_bounds(app.inner(), Bounds { x: x * z, y: y * z, w: (width * z).max(0.0), h: (height * z).max(0.0) });
    }
    Ok(())
}

/// The pick from Serica's page context menu (`page-context-menu` event):
/// an engine command id, one of Serica's own entries, or neither (dismissed).
#[tauri::command]
pub fn page_menu_select(id: u64, command: Option<i32>, custom: Option<usize>, refocus: Option<bool>, app: State<'_, Shared>) {
    #[cfg(windows)]
    {
        let app = app.inner().clone();
        let handle = app.handle.clone();
        let refocus = refocus.unwrap_or(false);
        let _ = handle.run_on_main_thread(move || crate::webview_win::finish_page_menu(&app, id, command, custom, refocus));
    }
    #[cfg(not(windows))]
    let _ = (id, command, custom, refocus, app);
}

/// Where the cursor is over the app window: `[x, y, clientWidth]` in physical
/// client px, or `None` when it is outside. The UI cannot see the pointer over
/// a page (a separate native window), so floating UI asks this to know when
/// the pointer has left it. Reads the OS cursor directly: never waits on the
/// main thread.
#[tauri::command]
pub fn ui_cursor(app: State<'_, Shared>) -> Option<[f64; 3]> {
    #[cfg(windows)]
    {
        use tauri::Manager;
        use windows::Win32::Foundation::{HWND, POINT, RECT};
        use windows::Win32::Graphics::Gdi::ScreenToClient;
        use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetCursorPos};
        let win = app.handle.get_window("main")?;
        let hwnd = HWND(win.hwnd().ok()?.0 as _);
        unsafe {
            let mut p = POINT::default();
            GetCursorPos(&mut p).ok()?;
            if !ScreenToClient(hwnd, &mut p).as_bool() {
                return None;
            }
            let mut rc = RECT::default();
            GetClientRect(hwnd, &mut rc).ok()?;
            if p.x < 0 || p.y < 0 || p.x >= rc.right || p.y >= rc.bottom {
                return None;
            }
            Some([p.x as f64, p.y as f64, rc.right as f64])
        }
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        None
    }
}

/// Captures a page while it is on screen (for the UI to show in its place),
/// without hiding it: the active tab's, or `tab_id`'s (a pane of a split).
#[tauri::command]
pub async fn viewport_capture(tab_id: Option<String>, app: State<'_, Shared>) -> R<Option<String>> {
    let app = app.inner().clone();
    // The tab being captured (read before: a switch may happen meanwhile).
    let active_id = tab_id.or_else(|| app.store.lock().active_tab_id.clone());
    let mut image = None;
    #[cfg(windows)]
    if let Some(id) = &active_id {
        let wv = {
            let host = app.host.lock();
            host.views.get(id).filter(|v| host.visible && v.shown).map(|v| v.webview.clone())
        };
        if let Some(wv) = wv {
            image = await_cb_for(CAPTURE_WAIT, |done| crate::webview_win::capture(&wv, done)).await.flatten();
        }
    }
    Ok(match (image, active_id) {
        (Some(img), Some(id)) => Some(app.previews.put(&id, img)),
        _ => None,
    })
}

/// Hides the native webview so UI overlays can cover the page. With `capture`
/// (the default) it first captures the page and returns the image; the UI
/// passes `false` after painting a capture from `viewport_capture`.
#[tauri::command]
pub async fn viewport_freeze(capture: Option<bool>, app: State<'_, Shared>) -> R<Option<String>> {
    let app = app.inner().clone();
    let active_id = app.store.lock().active_tab_id.clone();
    let mut image = None;
    #[cfg(windows)]
    if capture.unwrap_or(true) {
        if let Some(wv) = TabHost::active_webview(&app) {
            if app.host.lock().visible {
                image = await_cb_for(CAPTURE_WAIT, |done| crate::webview_win::capture(&wv, done)).await.flatten();
            }
        }
    }
    let a2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || TabHost::set_visible(&a2, false)).await.map_err(|e| e.to_string())?;
    Ok(match (image, active_id) {
        (Some(img), Some(id)) => Some(app.previews.put(&id, img)),
        _ => None,
    })
}

#[tauri::command]
pub async fn viewport_thaw(app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    tauri::async_runtime::spawn_blocking(move || TabHost::set_visible(&app, true)).await.map_err(|e| e.to_string())
}

/// Puts interface chrome over a live page (or takes it away): hole `id`,
/// a rectangle in interface CSS px, optionally animated from `from` over
/// `ms` along `ease` (CSS cubic-bezier). Resolves once it is on screen, or,
/// for an animated removal, once the hole is gone. See `ui_layer`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ui_hole(id: String, rect: [f64; 4], from: Option<[f64; 4]>, ms: Option<u32>, ease: Option<[f64; 4]>, remove: Option<bool>, app: State<'_, Shared>) -> R<()> {
    use crate::ui_layer::Rect;
    let ok = |r: &[f64; 4]| r.iter().all(|v| v.is_finite());
    if !ok(&rect) || from.as_ref().is_some_and(|f| !ok(f)) {
        return Ok(());
    }
    // Widths may be negative: an edge panel slides past the window edge (its shadow).
    let r = |a: [f64; 4]| Rect { x: a[0], y: a[1], w: a[2], h: a[3] };
    let z = app.settings().text_scale;
    let ms = ms.unwrap_or(0).min(2000);
    let remove = remove.unwrap_or(false);
    let layer = crate::ui_layer::get();
    let seq = layer.set_hole(id.clone(), r(rect), from.map(r), ms, ease.unwrap_or([0.4, 0.0, 0.2, 1.0]), remove, z);
    let layer = layer.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let gone = (remove && ms > 0).then_some(id.as_str());
        layer.wait(seq, gone, std::time::Duration::from_millis(u64::from(ms) + 250));
    })
    .await;
    Ok(())
}

#[tauri::command]
pub async fn finish_tab_switch(app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    tauri::async_runtime::spawn_blocking(move || TabHost::finish_tab_switch(&app)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn find_in_page(query: Option<String>, forward: Option<bool>, find_next: Option<bool>, app: State<'_, Shared>) -> R<()> {
    #[cfg(windows)]
    if let Some(wv) = TabHost::active_webview(app.inner()) {
        let q = query.filter(|q| !q.is_empty());
        crate::webview_win::find(&wv, q, forward.unwrap_or(true), find_next.unwrap_or(false));
    }
    #[cfg(not(windows))]
    let _ = (query, forward, find_next, app);
    Ok(())
}

#[tauri::command]
pub async fn set_zoom_factor(factor: f64, tab_id: Option<String>, app: State<'_, Shared>) -> R<()> {
    let factor = if factor.is_finite() { factor.clamp(0.25, 5.0) } else { 1.0 };
    let app = app.inner().clone();
    let id = tab_id.or_else(|| app.store.lock().active_tab_id.clone());
    if let Some(id) = id {
        let remembered = app.mutate(|s| {
            let url = s.tab_mut(&id).map(|t| {
                t.zoom_factor = Some(factor);
                t.url.clone()
            });
            // Zoom is per site, as in other browsers.
            url.is_some_and(|u| s.settings.remember_zoom(&u, factor))
        });
        if remembered {
            app.notify(Notice::Settings);
        }
        if let Some(wv) = TabHost::webview(&app, &id) {
            #[cfg(windows)]
            crate::webview_win::set_zoom(&wv, factor);
            #[cfg(not(windows))]
            let _ = wv.set_zoom(factor);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn capture_tab_preview(tab_id: String, app: State<'_, Shared>) -> R<Option<String>> {
    let app = app.inner().clone();
    #[cfg(windows)]
    {
        let visible = app.host.lock().views.get(&tab_id).map(|v| v.shown).unwrap_or(false);
        if visible {
            if let Some(wv) = TabHost::webview(&app, &tab_id) {
                if let Some(Some(img)) = await_cb(|done| crate::webview_win::capture(&wv, done)).await {
                    return Ok(Some(app.previews.put(&tab_id, img)));
                }
            }
        }
    }
    Ok(app.previews.url(&tab_id))
}

#[tauri::command]
pub async fn get_tab_preview(tab_id: String, app: State<'_, Shared>) -> R<Option<String>> {
    Ok(app.previews.url(&tab_id))
}

#[tauri::command]
pub async fn open_devtools(app: State<'_, Shared>) -> R<()> {
    if let Some(wv) = TabHost::active_webview(app.inner()) {
        wv.open_devtools();
    }
    Ok(())
}

// ------------------------------------------------------------------ media

#[tauri::command]
pub async fn get_media_state(tab_id: String, app: State<'_, Shared>) -> R<Option<Value>> {
    #[cfg(windows)]
    if let Some(wv) = TabHost::webview(app.inner(), &tab_id) {
        let js = crate::tabhost::media_state_js();
        let v = await_cb(|done| crate::webview_win::media_eval(&wv, tab_id, js, true, done)).await.flatten();
        return Ok(v.filter(|v| v.is_object()));
    }
    #[cfg(not(windows))]
    let _ = (tab_id, app);
    Ok(None)
}

/// Mini player controls. They act on the playing media element wherever it
/// is: in the page, in a web component, or in a player embedded from another
/// site (see `webview_win::media_eval`).
#[tauri::command]
pub async fn media_control(tab_id: String, action: String, value: Option<f64>, app: State<'_, Shared>) -> R<()> {
    let Some(wv) = TabHost::webview(app.inner(), &tab_id) else { return Ok(()) };
    let js = match (action.as_str(), value) {
        ("pip", _) => crate::tabhost::pip_enter_js(),
        ("exit-pip", _) => crate::tabhost::PIP_EXIT_JS.to_string(),
        ("mute", _) => {
            #[cfg(windows)]
            crate::webview_win::set_muted(&wv, true);
            return Ok(());
        }
        ("unmute", _) => {
            #[cfg(windows)]
            crate::webview_win::set_muted(&wv, false);
            return Ok(());
        }
        (a, v) => crate::tabhost::media_control_js(a, v).ok_or("unknown media action")?,
    };
    #[cfg(windows)]
    crate::webview_win::media_eval(&wv, tab_id, js, true, |_| {});
    #[cfg(not(windows))]
    let _ = (wv.eval(js), tab_id);
    Ok(())
}

// ------------------------------------------------------------------ spaces & profiles

/// `keep_ui_focus`: the switch was made from the open sidebar, so the page
/// that comes on screen leaves focus in the UI (see `TabHost::keep_ui_focus`).
#[tauri::command]
pub async fn select_space(space_id: String, keep_ui_focus: Option<bool>, app: State<'_, Shared>) -> R<()> {
    if keep_ui_focus == Some(true) {
        app.host.lock().keep_ui_focus = true;
    }
    app.mutate(|s| s.activate_space(&space_id));
    Ok(())
}

/// Ends a `select_space(.., keep_ui_focus)` session: pages take focus as usual
/// again, and the page on screen gets it now unless `focus` is false (the
/// UI has moved on to something else that has focus, like the address bar).
#[tauri::command]
pub fn focus_page(focus: Option<bool>, app: State<'_, Shared>) {
    TabHost::focus_page(app.inner(), focus.unwrap_or(true));
}

#[tauri::command]
pub async fn create_space(name: String, color: Option<String>, profile_id: Option<String>, app: State<'_, Shared>) -> R<Option<Space>> {
    Ok(app.mutate(|s| s.create_space(&name, color, profile_id)))
}

#[tauri::command]
pub async fn delete_space(space_id: String, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.delete_space(&space_id)) {
        Ok(()) => ok(),
        Err(e) => err(e),
    })
}

#[tauri::command]
pub async fn update_space(space_id: String, patch: Value, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.update_space(&space_id, &patch)) {
        Some(space) => json!({ "ok": true, "space": space }),
        None => err("not-found"),
    })
}

#[tauri::command]
pub async fn reorder_space(space_id: String, to_index: usize, app: State<'_, Shared>) -> R<Value> {
    Ok(if app.mutate(|s| s.reorder_space(&space_id, to_index)) { ok() } else { err("not-found") })
}

fn profile_json(app: &Shared, p: &Profile) -> Value {
    let mut v = serde_json::to_value(p).unwrap_or_default();
    v["partition"] = json!(app.host.lock().profile_dir(&p.id).to_string_lossy());
    v
}

#[tauri::command]
pub async fn list_profiles(app: State<'_, Shared>) -> R<Value> {
    let app = app.inner();
    let s = app.store.lock();
    let profiles: Vec<Profile> = s.profiles.clone();
    let spaces = s.spaces.clone();
    let (active_profile, active_space) = (s.active_profile_id(), s.active_space_id.clone());
    drop(s);
    Ok(json!({
        "profiles": profiles.iter().map(|p| profile_json(app, p)).collect::<Vec<_>>(),
        "spaces": spaces,
        "activeProfileId": active_profile,
        "activeSpaceId": active_space,
    }))
}

#[tauri::command]
pub async fn create_profile(name: Option<String>, app: State<'_, Shared>) -> R<Value> {
    let (p, space) = app.mutate(|s| s.create_profile(name.as_deref()));
    Ok(json!({ "ok": true, "profile": profile_json(app.inner(), &p), "space": space }))
}

#[tauri::command]
pub async fn rename_profile(profile_id: String, name: String, app: State<'_, Shared>) -> R<Value> {
    Ok(match app.mutate(|s| s.rename_profile(&profile_id, &name)) {
        Some(p) => json!({ "ok": true, "profile": profile_json(app.inner(), &p) }),
        None => err("invalid-name"),
    })
}

#[tauri::command]
pub async fn delete_profile(profile_id: String, app: State<'_, Shared>) -> R<Value> {
    let app = app.inner().clone();
    match app.mutate(|s| s.delete_profile(&profile_id)) {
        Ok(()) => {
            // Remove the profile's cookies/storage once its webviews are gone.
            let dir = app.host.lock().profile_dir(&profile_id);
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                let _ = std::fs::remove_dir_all(dir);
            });
            Ok(ok())
        }
        Err(e) => Ok(err(e)),
    }
}

// ------------------------------------------------------------------ archive

#[tauri::command]
pub async fn list_archive(app: State<'_, Shared>) -> R<Vec<Value>> {
    Ok(app.store.lock().archive_list())
}

#[tauri::command]
pub async fn restore_archived_tab(archived_id: String, app: State<'_, Shared>) -> R<Value> {
    let r = app.mutate(|s| s.restore_archived(&archived_id));
    let list = app.store.lock().archive_list();
    ui_emit(&app.handle, "serica:archive-updated", list);
    Ok(match r {
        Ok(tab) => json!({ "ok": true, "tab": tab }),
        Err(e) => err(e),
    })
}

// ------------------------------------------------------------------ settings

#[tauri::command]
pub async fn get_settings(app: State<'_, Shared>) -> R<BrowserSettings> {
    Ok(app.settings())
}

#[tauri::command]
pub async fn update_settings(patch: Value, app: State<'_, Shared>) -> R<BrowserSettings> {
    let (updated, old_scale) = {
        let mut s = app.store.lock();
        let old = s.settings.text_scale;
        s.settings.apply_patch(&patch);
        (s.settings.clone(), old)
    };
    if (updated.text_scale - old_scale).abs() > 0.001 {
        apply_text_scale(app.inner(), old_scale, updated.text_scale);
    }
    app.shields.configure(updated.adblock_enabled, &updated.shield_whitelist);
    app.notify(Notice::Settings);
    Ok(updated)
}

/// Zooms the interface to the text size.
pub fn apply_ui_zoom(app: &Shared, scale: f64) {
    if let Some(main) = app.handle.get_webview("main") {
        let _ = main.set_zoom(scale);
    }
}

/// A new text size: zooms the interface, and moves pages still at the old
/// default size to the new one (pages the user zoomed by hand keep their zoom).
fn apply_text_scale(app: &Shared, old: f64, new: f64) {
    apply_ui_zoom(app, new);
    let moved: Vec<String> = {
        let mut s = app.store.lock();
        s.tabs
            .iter_mut()
            .filter(|t| t.zoom_factor.map(|z| (z - old).abs() < 0.001).unwrap_or(true))
            .map(|t| {
                t.zoom_factor = Some(new);
                t.id.clone()
            })
            .collect()
    };
    for id in moved {
        if let Some(wv) = TabHost::webview(app, &id) {
            #[cfg(windows)]
            crate::webview_win::set_zoom(&wv, new);
            #[cfg(not(windows))]
            let _ = wv.set_zoom(new);
        }
    }
    app.notify(Notice::State);
}

#[tauri::command]
pub async fn set_theme_mode(mode: String, window: Window, app: State<'_, Shared>) -> R<Value> {
    let theme = match mode.as_str() {
        "dark" => Some(tauri::Theme::Dark),
        "light" => Some(tauri::Theme::Light),
        _ => None,
    };
    let _ = window.set_theme(theme);
    let dark = match theme {
        Some(t) => t == tauri::Theme::Dark,
        None => window.theme().map(|t| t == tauri::Theme::Dark).unwrap_or(true),
    };
    app.set_ui_dark(dark);
    Ok(json!({ "success": true, "isDark": mode == "dark" }))
}

// ------------------------------------------------------------------ new-tab widgets

#[tauri::command]
pub async fn widget_github(user: String) -> Result<crate::widgets::Contributions, String> {
    crate::widgets::github_contributions(&user).await
}

#[tauri::command]
pub async fn widget_geocode(query: String) -> Result<Value, String> {
    crate::widgets::geocode(&query).await
}

#[tauri::command]
pub async fn widget_weather(lat: f64, lon: f64, fahrenheit: bool) -> Result<Value, String> {
    crate::widgets::weather(lat, lon, fahrenheit).await
}

/// A site's icon, cached on disk (see widgets::site_icon).
#[tauri::command]
pub async fn site_icon(host: String, app: State<'_, Shared>) -> Result<String, String> {
    use tauri::Manager;
    let dir = app.handle.path().app_data_dir().map_err(|e| e.to_string())?;
    crate::widgets::site_icon(dir, &host).await
}

/// Dark-PDF state of a tab (top-bar toggle on PDF tabs).
#[tauri::command]
pub fn get_pdf_dark_tab(tab_id: String, app: State<'_, Shared>) -> Value {
    json!({ "available": app.pdf_dark_global(), "dark": app.pdf_dark_for(&tab_id) })
}

#[tauri::command]
pub fn set_pdf_dark_tab(tab_id: String, dark: bool, app: State<'_, Shared>) {
    app.set_pdf_dark_tab(&tab_id, dark);
}

#[tauri::command]
pub async fn get_performance_status(app: State<'_, Shared>) -> R<PerformanceStatus> {
    let mode = app.settings().reduced_effects_mode;
    let software = crate::app::software_gpu();
    let tier = crate::app::perf_tier();
    let mut gpu = HashMap::new();
    let status = if software { "disabled_software" } else { "enabled" };
    for k in ["gpu_compositing", "rasterization", "webgl"] {
        gpu.insert(k.to_string(), status.to_string());
    }
    Ok(PerformanceStatus {
        hardware_acceleration: !software,
        gpu_disabled_flag: software,
        software_rasterized: software,
        reduced_effects_active: mode == "on" || (mode == "auto" && tier == "low"),
        reduced_effects_mode: mode,
        perf_tier: tier.to_string(),
        gpu_feature_status: gpu,
    })
}

// ------------------------------------------------------------------ shields

#[tauri::command]
pub async fn toggle_shields(app: State<'_, Shared>) -> R<bool> {
    let enabled = {
        let mut s = app.store.lock();
        s.settings.adblock_enabled = !s.settings.adblock_enabled;
        s.settings.adblock_enabled
    };
    let wl = app.settings().shield_whitelist;
    app.shields.configure(enabled, &wl);
    app.notify(Notice::Settings);
    Ok(enabled)
}

#[tauri::command]
pub async fn toggle_site_whitelist(domain_or_url: String, app: State<'_, Shared>) -> R<Value> {
    let host = crate::settings::normalize_host(&domain_or_url);
    if host.is_empty() {
        return Err("invalid domain".into());
    }
    let (whitelisted, list, enabled) = {
        let mut s = app.store.lock();
        let wl = &mut s.settings.shield_whitelist;
        let whitelisted = if let Some(pos) = wl.iter().position(|w| *w == host) {
            wl.remove(pos);
            false
        } else {
            wl.push(host.clone());
            true
        };
        (whitelisted, wl.clone(), s.settings.adblock_enabled)
    };
    app.shields.configure(enabled, &list);
    app.notify(Notice::Settings);
    Ok(json!({ "domain": host, "whitelisted": whitelisted, "shieldWhitelist": list }))
}

#[tauri::command]
pub async fn get_shield_stats(app: State<'_, Shared>) -> R<ShieldStats> {
    Ok(app.shields.stats())
}

#[tauri::command]
pub async fn reset_shield_stats(app: State<'_, Shared>) -> R<ShieldStats> {
    let s = app.shields.reset_stats();
    app.notify(Notice::State);
    Ok(s)
}

#[tauri::command]
pub async fn get_shields_info(app: State<'_, Shared>) -> R<crate::shields::ShieldsInfo> {
    Ok(app.shields.info.lock().clone())
}

#[tauri::command]
pub async fn update_filter_lists(app: State<'_, Shared>) -> R<()> {
    app.shields.spawn_updater(true);
    Ok(())
}

#[tauri::command]
pub async fn zen_optimize(app: State<'_, Shared>) -> R<Value> {
    let slept = app.mutate(|s| s.sleep_inactive(0));
    Ok(json!({ "memorySavedMb": slept as f64 * crate::store::MB_PER_SLEEPING_TAB, "sleepingCount": slept }))
}

// ------------------------------------------------------------------ window

#[tauri::command]
pub async fn window_control(action: String, window: Window, app: State<'_, Shared>) -> R<()> {
    match action.as_str() {
        "minimize" => {
            let _ = window.minimize();
        }
        "maximize" => {
            if window.is_fullscreen().unwrap_or(false) {
                let _ = window.set_fullscreen(false);
            } else if window.is_maximized().unwrap_or(false) {
                let _ = window.unmaximize();
            } else {
                let _ = window.maximize();
            }
        }
        // A press on the window's chrome (shared/windowDrag.ts): the system
        // moves the window until the button is released.
        "drag" => {
            let _ = window.start_dragging();
        }
        "close" => {
            app.save_now();
            #[cfg(windows)]
            clear_cookies_for_exit(app.inner()).await;
            let _ = window.close();
        }
        _ => return Err("unknown action".into()),
    }
    Ok(())
}

// ------------------------------------------------------------------ cookies

/// The active space's profile and one of its page webviews.
#[cfg(windows)]
fn active_profile_webview(app: &Shared) -> Option<tauri::Webview> {
    let profile = {
        let s = app.store.lock();
        s.space_profile(&s.active_space_id)
    };
    TabHost::profile_webview(app, &profile)
}

/// Sites with cookies in the current profile.
#[tauri::command]
pub async fn cookie_sites(app: State<'_, Shared>) -> R<Value> {
    #[cfg(windows)]
    {
        let Some(wv) = active_profile_webview(app.inner()) else {
            return Ok(err("no-page"));
        };
        let (tx, rx) = tokio::sync::oneshot::channel();
        crate::webview_win::cookie_sites(&wv, move |v| {
            let _ = tx.send(v);
        });
        let sites = tokio::time::timeout(std::time::Duration::from_secs(5), rx).await.ok().and_then(Result::ok).unwrap_or_default();
        let list: Vec<Value> = sites.into_iter().map(|(site, count)| json!({ "site": site, "count": count })).collect();
        Ok(json!({ "ok": true, "sites": list }))
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Ok(err("unavailable"))
    }
}

/// Deletes the current profile's cookies for `site` (and its subdomains), or
/// all of them without a site.
#[tauri::command]
pub async fn delete_cookies(site: Option<String>, app: State<'_, Shared>) -> R<Value> {
    #[cfg(windows)]
    {
        let Some(wv) = active_profile_webview(app.inner()) else {
            return Ok(err("no-page"));
        };
        let sites: Option<Vec<String>> = site.map(|s| vec![s]);
        let (tx, rx) = tokio::sync::oneshot::channel();
        crate::webview_win::delete_cookies(
            &wv,
            move |domain| sites.as_ref().map(|s| crate::webview_win::cookie_in_sites(domain, s)).unwrap_or(true),
            move |n| {
                let _ = tx.send(n);
            },
        );
        let n = tokio::time::timeout(std::time::Duration::from_secs(5), rx).await.ok().and_then(Result::ok).unwrap_or(0);
        Ok(json!({ "ok": true, "deleted": n }))
    }
    #[cfg(not(windows))]
    {
        let _ = (site, app);
        Ok(err("unavailable"))
    }
}

/// "Clear cookies when Serica closes": deletes every open profile's cookies
/// except the kept sites. Bounded, so closing never hangs on it; whatever is
/// missed is cleared before the next session's first page loads.
#[cfg(windows)]
async fn clear_cookies_for_exit(app: &Shared) {
    let s = app.settings();
    if !s.clear_cookies_on_exit {
        return;
    }
    let mut waits = Vec::new();
    for (_, wv) in TabHost::profile_webviews(app) {
        let keep = s.cookie_keep_sites.clone();
        let (tx, rx) = tokio::sync::oneshot::channel();
        crate::webview_win::delete_cookies(&wv, move |d| !crate::webview_win::cookie_in_sites(d, &keep), move |n| {
            let _ = tx.send(n);
        });
        waits.push(rx);
    }
    let _ = tokio::time::timeout(std::time::Duration::from_millis(1500), futures_join(waits)).await;
}

#[cfg(windows)]
async fn futures_join(waits: Vec<tokio::sync::oneshot::Receiver<usize>>) {
    for w in waits {
        let _ = w.await;
    }
}

// ------------------------------------------------------------------ history

#[tauri::command]
pub async fn get_history(options: Option<HistoryQuery>, app: State<'_, Shared>) -> R<Vec<HistoryEntry>> {
    Ok(app.history.lock().query(&options.unwrap_or_default()))
}

#[tauri::command]
pub async fn history_suggest(text: String, limit: Option<usize>, app: State<'_, Shared>) -> R<Vec<HistoryEntry>> {
    let limit = limit.unwrap_or(6).min(20);
    let mut out = app.history.lock().suggest(&text, limit);
    // Bookmarks brought over from other browsers fill in after history.
    if out.len() < limit {
        let have: std::collections::HashSet<String> = out.iter().map(|e| e.url.clone()).collect();
        let extra: Vec<HistoryEntry> = app.bookmarks.lock().suggest(&text, limit).into_iter().filter(|b| !have.contains(&b.url)).collect();
        out.extend(extra.into_iter().take(limit - out.len()));
    }
    Ok(out)
}

#[tauri::command]
pub async fn delete_history_entry(target: Value, app: State<'_, Shared>) -> R<bool> {
    let changed = app.history.lock().delete(target.get("id").and_then(Value::as_str), target.get("url").and_then(Value::as_str));
    if changed {
        app.notify(Notice::History);
    }
    Ok(changed)
}

#[tauri::command]
pub async fn clear_history(range: Option<String>, app: State<'_, Shared>) -> R<usize> {
    let n = app.history.lock().clear(range.as_deref());
    app.notify(Notice::History);
    Ok(n)
}

// ------------------------------------------------------------------ VPN

fn emit_vpn(app: &Shared, status: &crate::vpn::VpnStatus) {
    ui_emit(&app.handle, "serica:vpn-status-updated", status.clone());
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || TabHost::sync_network(&app));
}

#[tauri::command]
pub async fn get_vpn_status(app: State<'_, Shared>) -> R<crate::vpn::VpnStatus> {
    Ok(app.vpn.status())
}

#[tauri::command]
pub async fn connect_vpn(patch: Option<Value>, app: State<'_, Shared>) -> R<crate::vpn::VpnStatus> {
    let vpn = app.vpn.clone();
    let st = vpn.connect(patch.as_ref()).await;
    emit_vpn(app.inner(), &st);
    Ok(st)
}

#[tauri::command]
pub async fn disconnect_vpn(app: State<'_, Shared>) -> R<crate::vpn::VpnStatus> {
    let st = app.vpn.disconnect();
    emit_vpn(app.inner(), &st);
    Ok(st)
}

#[tauri::command]
pub async fn update_vpn_config(patch: Value, app: State<'_, Shared>) -> R<crate::vpn::VpnStatus> {
    let vpn = app.vpn.clone();
    let st = vpn.update_config(&patch).await;
    emit_vpn(app.inner(), &st);
    Ok(st)
}

#[tauri::command]
pub async fn check_vpn_ip(app: State<'_, Shared>) -> R<Value> {
    let vpn = app.vpn.clone();
    let r = vpn.check_ip().await;
    emit_vpn(app.inner(), &vpn.status());
    Ok(match r {
        Ok(c) => serde_json::to_value(c).unwrap_or_default(),
        Err(e) => json!({ "error": e }),
    })
}

// ------------------------------------------------------------------ MCP & assistant

#[tauri::command]
pub async fn mcp_call(method: String, params: Option<Value>, app: State<'_, Shared>) -> R<Value> {
    Ok(crate::mcp::handle(app.inner(), &method, params.unwrap_or(Value::Null)).await)
}

/// State of the local MCP endpoint (URL, token, running, last error).
#[tauri::command]
pub async fn mcp_server_status(app: State<'_, Shared>) -> R<Value> {
    let (enabled, port) = {
        let s = app.store.lock();
        (s.settings.mcp_server_enabled, s.settings.mcp_server_port)
    };
    Ok(app.mcp_http.status(enabled, port))
}

/// Issues a new access token; clients using the old one stop working.
#[tauri::command]
pub async fn mcp_regenerate_token(app: State<'_, Shared>) -> R<Value> {
    app.mcp_http.regenerate_token();
    mcp_server_status(app).await
}

#[tauri::command]
pub async fn get_mcp_logs(app: State<'_, Shared>) -> R<Vec<Value>> {
    Ok(app.mcp_logs.lock().iter().rev().take(50).rev().cloned().collect())
}

#[tauri::command]
pub async fn assistant_prewarm(app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    tauri::async_runtime::spawn_blocking(move || TabHost::assistant_prewarm(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn assistant_open(url: String, x: f64, y: f64, width: f64, height: f64, app: State<'_, Shared>) -> R<()> {
    let app = app.inner().clone();
    let z = app.settings().text_scale;
    let b = Bounds { x: x * z, y: y * z, w: width * z, h: height * z };
    tauri::async_runtime::spawn_blocking(move || TabHost::assistant_open(&app, &url, b))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn assistant_bounds(x: f64, y: f64, width: f64, height: f64, app: State<'_, Shared>) -> R<()> {
    let z = app.settings().text_scale;
    TabHost::assistant_bounds(app.inner(), Bounds { x: x * z, y: y * z, w: width * z, h: height * z });
    Ok(())
}

#[tauri::command]
pub async fn assistant_close(app: State<'_, Shared>) -> R<()> {
    TabHost::assistant_close(app.inner());
    Ok(())
}

/// Types text into the assistant page's prompt box.
#[tauri::command]
pub async fn assistant_insert_text(text: String, app: State<'_, Shared>) -> R<bool> {
    let Some(wv) = TabHost::assistant_webview(app.inner()) else { return Ok(false) };
    // True only when a message box took the text: signed out, there is none.
    let js = format!(
        "(() => {{ const el = document.querySelector('textarea, div[contenteditable=\"true\"]'); if (!el) return false; el.focus(); document.execCommand('insertText', false, {}); return true; }})()",
        serde_json::to_string(&text).unwrap_or_default()
    );
    #[cfg(windows)]
    return Ok(await_cb(|done| crate::webview_win::media_eval(&wv, "assistant".into(), js, false, done)).await.flatten() == Some(Value::Bool(true)));
    #[cfg(not(windows))]
    {
        let _ = wv.eval(js);
        Ok(true)
    }
}

// ------------------------------------------------------------------ page text

/// Most of a page an assistant is given, in characters (about 6,000 words):
/// enough for an article, small enough for a local model's context.
const PAGE_TEXT_MAX: usize = 24_000;

/// The readable text of the page: the selection if there is one, else the
/// element holding most of its paragraphs (falling back to article / main /
/// the body), without the menus inside it.
const PAGE_TEXT_JS: &str = r#"(() => { try {
  const sel = String(getSelection() || '').trim();
  const password = !!document.querySelector('input[type=password]');
  const clean = (t) => t.replace(/[ \t ]+/g, ' ').replace(/\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (sel.length > 40) return { title: document.title, url: location.href, selection: true, password, text: clean(sel) };
  // The article: the element holding most of the page's paragraph text.
  const score = new Map();
  let all = 0;
  for (const p of document.querySelectorAll('p')) {
    const n = p.innerText.trim().length;
    if (n < 25 || !p.parentElement) continue;
    all += n;
    score.set(p.parentElement, (score.get(p.parentElement) || 0) + n);
  }
  let best = null, top = 0;
  for (const [el, n] of score) if (n > top) { best = el; top = n; }
  let root = best && top > 400 && top > all * 0.5 ? best : document.querySelector('article, [role=main], main') || document.body;
  if (root.innerText.trim().length < 200) root = document.body;
  let text = root.innerText;
  // Menus and asides inside it are not the page's content.
  for (const el of root.querySelectorAll('nav, aside, header, footer, menu, [role=navigation], [role=complementary], [role=banner], [role=contentinfo]')) {
    const t = el.innerText.trim();
    if (t) text = text.replace(t, '');
  }
  const h1 = document.querySelector('h1');
  const heading = h1 && !root.contains(h1) ? h1.innerText.trim() + '\n\n' : '';
  return { title: document.title, url: location.href, selection: false, password, text: clean(heading + text) };
} catch (e) { return null; } })()"#;

/// Reads the text of a tab (the active one by default). Pages that are not
/// web pages, and tabs that are asleep, give a plain error to show.
pub async fn page_text(app: &Shared, tab_id: Option<String>, allow_private: bool) -> Result<Value, String> {
    let tab = {
        let s = app.store.lock();
        match tab_id.as_deref() {
            Some(id) => s.tab(id).cloned(),
            None => s.active_tab().cloned(),
        }
    }
    .ok_or("There is no tab to read.")?;
    if tab.private && !allow_private {
        return Err("That is a private tab; its pages are not shared.".into());
    }
    if !(tab.url.starts_with("http://") || tab.url.starts_with("https://")) {
        return Err("This tab isn't showing a web page.".into());
    }
    let wv = TabHost::webview(app, &tab.id).ok_or("This tab is asleep. Open it, then try again.")?;
    #[cfg(windows)]
    let v = await_cb(|done| crate::webview_win::media_eval(&wv, tab.id.clone(), PAGE_TEXT_JS.to_string(), false, done)).await.flatten();
    #[cfg(not(windows))]
    let v: Option<Value> = {
        let _ = wv;
        None
    };
    let v = v.filter(|v| v.is_object()).ok_or("The page didn't answer. Wait for it to finish loading, then try again.")?;
    let text = v["text"].as_str().unwrap_or("");
    if text.trim().is_empty() {
        return Err("This page has no text to read.".into());
    }
    let total = text.chars().count();
    let kept: String = text.chars().take(PAGE_TEXT_MAX).collect();
    Ok(json!({
        "tabId": tab.id,
        "title": v["title"].as_str().filter(|t| !t.is_empty()).unwrap_or(&tab.title),
        "url": v["url"].as_str().unwrap_or(&tab.url),
        "selection": v["selection"].as_bool().unwrap_or(false),
        // A sign-in or payment form: automatic summaries leave it alone.
        "password": v["password"].as_bool().unwrap_or(false),
        "text": kept,
        "chars": total,
        "truncated": total > PAGE_TEXT_MAX,
    }))
}

#[tauri::command]
pub async fn read_page_text(tab_id: Option<String>, app: State<'_, Shared>) -> R<Value> {
    page_text(app.inner(), tab_id, true).await.map_err(Into::into)
}

// ------------------------------------------------------------------ passwords

/// The password vault is not part of this build; say so instead of faking it.
#[tauri::command]
pub async fn passwords_status() -> R<Value> {
    Ok(json!({ "ok": false, "error": "unavailable", "message": "The password manager is not available in this build yet." }))
}

#[tauri::command]
pub async fn passwords_list() -> R<Vec<Value>> {
    Ok(Vec::new())
}

// ------------------------------------------------------------------ extensions

#[tauri::command]
pub async fn list_extensions(app: State<'_, Shared>) -> R<Vec<crate::extensions::ExtensionRecord>> {
    Ok(app.extensions.list())
}

/// Installs from a Chrome Web Store URL or a bare extension id.
#[tauri::command]
pub async fn install_extension(input: String, app: State<'_, Shared>) -> R<crate::extensions::ExtensionRecord> {
    let id = crate::extensions::parse_extension_id(&input).ok_or("Enter a Chrome Web Store link or a 32-letter extension ID")?;
    let record = app.extensions.install(&id).await?;
    crate::extensions::refresh(&app);
    Ok(record)
}

#[tauri::command]
pub async fn set_extension_enabled(id: String, enabled: bool, app: State<'_, Shared>) -> R<bool> {
    let changed = app.extensions.set_enabled(&id, enabled);
    if changed {
        crate::extensions::refresh(&app);
    }
    Ok(changed)
}

#[tauri::command]
pub async fn remove_extension(id: String, app: State<'_, Shared>) -> R<bool> {
    let removed = app.extensions.remove(&id);
    if removed {
        crate::extensions::refresh(&app);
        // Give live profiles a moment to unload it before deleting its files.
        let path = app.extensions.path_of(&id);
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            let _ = std::fs::remove_dir_all(path);
        });
    }
    Ok(removed)
}

/// Opens an extension's popup or options page in a new tab.
#[tauri::command]
pub async fn open_extension_page(id: String, page: String, app: State<'_, Shared>) -> R<bool> {
    let Some(url) = app.extensions.get(&id).and_then(|r| r.page_url(&page)) else { return Ok(false) };
    app.mutate(|s| s.create_tab(Some(url), None, true, None));
    Ok(true)
}

/// Opens an extension's popup over the site in the active tab, as Chrome's
/// toolbar does. False when the active tab has no site (the new tab, a
/// Serica page): the UI then opens the popup in a tab of its own.
#[tauri::command]
pub async fn open_extension_popup(id: String, dark: bool, anchor: Option<[f64; 4]>, app: State<'_, Shared>) -> R<bool> {
    let Some(rec) = app.extensions.get(&id).filter(|r| r.enabled) else { return Ok(false) };
    // A side panel (Claude) shows docked in the same way when there is no popup.
    let panel = rec.popup.is_none();
    let Some(url) = rec.page_url(if panel { "panel" } else { "popup" }) else { return Ok(false) };
    // From the toolbar button: a native popup under it, on any page, as in
    // Chrome. Otherwise (no anchor, or it could not be built) the popup is
    // shown inside the site, as before.
    if let Some(anchor) = anchor {
        match crate::ext_popup::open(app.inner(), &id, &url, panel, anchor) {
            Ok(()) => return Ok(true),
            Err(e) => tracing::warn!("native extension popup failed: {e}"),
        }
    }
    let is_site = {
        let s = app.store.lock();
        s.active_tab_id.as_deref().and_then(|t| s.tab(t)).is_some_and(|t| t.url.starts_with("http://") || t.url.starts_with("https://"))
    };
    let Some(wv) = TabHost::active_webview(app.inner()).filter(|_| is_site) else { return Ok(false) };
    wv.eval(crate::extensions::popup_open_js(&id, &url, dark, panel, &crate::tabhost::ipc_secret(wv.label()))).map_err(|e| e.to_string())?;
    // Keys go to the popup, not the address bar.
    let _ = wv.set_focus();
    Ok(true)
}

/// Closes any extension popup (tab switch, the UI taking the screen).
#[tauri::command]
pub async fn close_extension_popup(app: State<'_, Shared>) -> R<()> {
    crate::ext_popup::close(app.inner());
    let views: Vec<_> = app.host.lock().views.values().map(|v| v.webview.clone()).collect();
    for wv in views {
        let _ = wv.eval(crate::extensions::POPUP_CLOSE_JS);
    }
    Ok(())
}

/// Install requested by the "Add to Serica" button on a Chrome Web Store page.
pub fn spawn_store_install(app: &Shared, tab_id: &str, ext_id: &str) {
    let (app, tab_id, ext_id) = (app.clone(), tab_id.to_string(), ext_id.to_string());
    tauri::async_runtime::spawn(async move {
        let result = app.extensions.install(&ext_id).await;
        let js = match &result {
            Ok(_) => crate::extensions::store_state_js(&ext_id, "installed", None),
            Err(e) if e == "already installing" => return,
            Err(e) => crate::extensions::store_state_js(&ext_id, "error", Some(e)),
        };
        if let Ok(rec) = &result {
            crate::extensions::refresh(&app);
            ui_emit(&app.handle, "serica:extension-installed", rec.clone());
        }
        if let Some(wv) = TabHost::webview(&app, &tab_id) {
            let _ = wv.eval(js);
        }
    });
}

// ------------------------------------------------------------------ downloads

#[tauri::command]
pub async fn list_downloads(app: State<'_, Shared>) -> R<Vec<crate::downloads::DownloadItem>> {
    Ok(app.downloads.list())
}

/// Starts dragging finished downloads out of the Downloads panel as files
/// (to a folder, the desktop, or a web page). Only files Serica downloaded
/// and that still exist can be dragged.
#[tauri::command]
pub async fn start_download_drag(ids: Vec<String>, app: State<'_, Shared>) -> R<bool> {
    let paths: Vec<std::path::PathBuf> = ids
        .iter()
        .filter_map(|id| app.downloads.get(id))
        .filter(|d| d.state == crate::downloads::DownloadState::Completed)
        .map(|d| std::path::PathBuf::from(d.path))
        .filter(|p| p.is_file())
        .collect();
    if paths.is_empty() {
        return Ok(false);
    }
    #[cfg(windows)]
    crate::dragdrop_win::start_file_drag(app.inner(), paths);
    Ok(true)
}

/// `pause` | `resume` | `cancel` | `open` | `show` | `remove` | `retry`.
#[tauri::command]
pub async fn download_action(id: String, action: String, app: State<'_, Shared>) -> R<bool> {
    let item = app.downloads.get(&id).ok_or("Download not found")?;
    match action.as_str() {
        "pause" | "resume" | "cancel" => {
            #[cfg(windows)]
            {
                let (tx, rx) = tokio::sync::oneshot::channel();
                let (id2, action2) = (id.clone(), action.clone());
                app.handle
                    .run_on_main_thread(move || {
                        let _ = tx.send(crate::downloads::native::control(&id2, &action2));
                    })
                    .map_err(|e| e.to_string())?;
                let done = rx.await.unwrap_or(false);
                if !done && action == "cancel" {
                    // No live operation (e.g. it already failed): just mark it canceled.
                    if let Some(it) = app.downloads.set_state(&id, |i| {
                        if i.is_active() || i.can_resume {
                            i.state = crate::downloads::DownloadState::Canceled;
                            i.can_resume = false;
                        }
                    }) {
                        crate::downloads::emit(&app, &it);
                    }
                    return Ok(true);
                }
                Ok(done)
            }
            #[cfg(not(windows))]
            Ok(false)
        }
        "open" => {
            let path = std::path::Path::new(&item.path);
            if !path.exists() {
                return Err("The file was moved or deleted".into());
            }
            // PDFs open in a Serica tab; everything else in its own app.
            let is_pdf = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) || item.mime == "application/pdf";
            if let Some(url) = crate::files::file_url(path).filter(|_| is_pdf) {
                app.mutate(|s| s.create_tab(Some(url), None, true, None));
                return Ok(true);
            }
            open::that_detached(&item.path).map_err(|e| e.to_string())?;
            Ok(true)
        }
        "show" => crate::downloads::reveal(std::path::Path::new(&item.path)).map(|_| true),
        "remove" => {
            let removed = app.downloads.remove(&id);
            if removed {
                ui_emit(&app.handle, "serica:downloads-changed", app.downloads.list());
            }
            Ok(removed)
        }
        "retry" => {
            // WebView2 has no "download this URL" API: navigating a page to a
            // download URL starts the download without leaving the page.
            let live = {
                let s = app.store.lock();
                s.active_tab().filter(|t| t.wants_webview()).map(|t| t.id.clone())
            };
            match live.and_then(|tid| TabHost::webview(&app, &tid)) {
                Some(wv) => {
                    let url = url::Url::parse(&item.url).map_err(|e| e.to_string())?;
                    wv.navigate(url).map_err(|e| e.to_string())?;
                }
                None => {
                    let url = item.url.clone();
                    app.mutate(|s| s.create_tab(Some(url), None, true, None));
                }
            }
            app.downloads.remove(&id);
            ui_emit(&app.handle, "serica:downloads-changed", app.downloads.list());
            Ok(true)
        }
        _ => Err(format!("unknown action {action}")),
    }
}

#[tauri::command]
pub async fn clear_downloads(app: State<'_, Shared>) -> R<Vec<crate::downloads::DownloadItem>> {
    app.downloads.clear_finished();
    let list = app.downloads.list();
    ui_emit(&app.handle, "serica:downloads-changed", list.clone());
    Ok(list)
}

/// "Open file…" (Ctrl+O): picks local files and opens them in new tabs.
#[tauri::command]
pub async fn open_file(app: State<'_, Shared>) -> R<()> {
    crate::files::pick_and_open(&app);
    Ok(())
}

/// Text on the system clipboard, for Paste in the app's own context menu
/// (the UI page may not read the clipboard itself).
#[tauri::command]
pub fn read_clipboard_text() -> Option<String> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::HGLOBAL;
        use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
        use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
        use windows::Win32::System::Ole::CF_UNICODETEXT;
        OpenClipboard(None).ok()?;
        let text = GetClipboardData(CF_UNICODETEXT.0 as u32).ok().and_then(|h| {
            let g = HGLOBAL(h.0);
            let p = GlobalLock(g) as *const u16;
            if p.is_null() {
                return None;
            }
            let mut n = 0;
            while *p.add(n) != 0 {
                n += 1;
            }
            let s = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
            let _ = GlobalUnlock(g);
            Some(s)
        });
        let _ = CloseClipboard();
        text
    }
    #[cfg(not(windows))]
    None
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardOffer {
    pub text: String,
    pub age_ms: Option<u64>,
}

static CLIP_LAST_SEQ: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
static CLIP_CHANGED_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn epoch_ms_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Checks Windows clipboard sequence number without opening/reading clipboard contents.
pub fn note_clipboard_sequence() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
        let seq = GetClipboardSequenceNumber();
        let prev = CLIP_LAST_SEQ.swap(seq, std::sync::atomic::Ordering::Relaxed);
        if seq != 0 && prev != 0 && seq != prev {
            CLIP_CHANGED_MS.store(epoch_ms_now(), std::sync::atomic::Ordering::Relaxed);
        }
    }
}

#[tauri::command]
pub fn read_clipboard_offer() -> Option<ClipboardOffer> {
    note_clipboard_sequence();
    let text = read_clipboard_text()?;
    let changed = CLIP_CHANGED_MS.load(std::sync::atomic::Ordering::Relaxed);
    let age_ms = if changed > 0 { Some(epoch_ms_now().saturating_sub(changed)) } else { None };
    Some(ClipboardOffer { text, age_ms })
}

#[tauri::command]
pub async fn open_downloads_folder(app: State<'_, Shared>) -> R<()> {
    let dir = app
        .settings()
        .downloads_path
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_dir())
        .unwrap_or_else(crate::downloads::default_folder);
    open::that_detached(dir).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_default_downloads_folder() -> String {
    crate::downloads::default_folder().to_string_lossy().to_string()
}

#[tauri::command]
pub async fn pick_downloads_folder(app: State<'_, Shared>) -> R<Option<String>> {
    let initial = app
        .settings()
        .downloads_path
        .or_else(|| Some(get_default_downloads_folder()));
    #[cfg(windows)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.handle
            .run_on_main_thread(move || {
                let chosen = crate::downloads::native::pick_folder(initial.as_deref());
                let _ = tx.send(chosen);
            })
            .map_err(|e| e.to_string())?;
        Ok(rx.recv_timeout(std::time::Duration::from_secs(120)).ok().flatten())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, initial);
        Ok(None)
    }
}

#[tauri::command]
pub async fn relaunch_app(app: State<'_, Shared>) -> R<()> {
    app.save_now();
    app.handle.restart();
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessMetric {
    pub id: String,
    pub pid: u32,
    pub name: String,
    pub kind: String,
    pub memory_mb: f64,
    pub cpu_pct: f64,
    pub tab_id: Option<String>,
    pub tab_title: Option<String>,
    pub tab_url: Option<String>,
    pub is_sleeping: bool,
    pub can_sleep: bool,
    pub can_end: bool,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserMetrics {
    pub total_memory_mb: f64,
    pub total_cpu_pct: f64,
    pub logical_cores: usize,
    /// Processes sampled (rows fold page renderers into their tabs).
    pub process_count: usize,
    pub processes: Vec<ProcessMetric>,
}

/// One process of a WebView2 environment, for Settings > Performance.
pub struct EnvProcess {
    pub pid: u32,
    /// browser, gpu, renderer, utility, sandbox or plugin.
    pub kind: &'static str,
    /// Main frames (browser pid, frame id) of the pages it runs frames of:
    /// its own page, and pages whose iframes it hosts.
    pub serves: Vec<(u32, u32)>,
    /// Main frames it runs itself (the page's own renderer).
    pub runs_main: Vec<(u32, u32)>,
}

/// Which tabs each process serves (pid -> tab ids), and the process that
/// runs each tab's own page (tab id -> pid). `tab_frames` maps a main frame
/// (browser pid, frame id) to its tab.
fn tabs_of_processes(
    procs: &[EnvProcess],
    tab_frames: &HashMap<(u32, u32), String>,
) -> (HashMap<u32, Vec<String>>, HashMap<String, u32>) {
    let mut serves: HashMap<u32, Vec<String>> = HashMap::new();
    let mut runs: HashMap<String, u32> = HashMap::new();
    for p in procs {
        let mut tabs: Vec<String> = p.serves.iter().filter_map(|f| tab_frames.get(f).cloned()).collect();
        tabs.sort();
        tabs.dedup();
        if !tabs.is_empty() {
            serves.entry(p.pid).or_default().extend(tabs);
        }
        for f in &p.runs_main {
            if let Some(t) = tab_frames.get(f) {
                runs.insert(t.clone(), p.pid);
            }
        }
    }
    (serves, runs)
}

#[cfg(test)]
mod tabs_of_processes_tests {
    use super::*;

    #[test]
    fn renderers_are_split_between_the_tabs_they_serve() {
        let frames: HashMap<(u32, u32), String> =
            [((10, 1), "a".to_string()), ((10, 2), "b".to_string()), ((20, 1), "c".to_string())].into();
        let procs = vec![
            // a's renderer, also hosting an iframe of b.
            EnvProcess { pid: 100, kind: "renderer", serves: vec![(10, 1), (10, 2)], runs_main: vec![(10, 1)] },
            EnvProcess { pid: 101, kind: "renderer", serves: vec![(10, 2)], runs_main: vec![(10, 2)] },
            // Frame 1 of another profile's environment is a different tab.
            EnvProcess { pid: 200, kind: "renderer", serves: vec![(20, 1)], runs_main: vec![(20, 1)] },
            EnvProcess { pid: 300, kind: "gpu", serves: vec![], runs_main: vec![] },
            // A frame no tab has (a closed tab) claims nothing.
            EnvProcess { pid: 400, kind: "renderer", serves: vec![(10, 9)], runs_main: vec![(10, 9)] },
        ];
        let (serves, runs) = tabs_of_processes(&procs, &frames);
        assert_eq!(serves[&100], vec!["a", "b"]);
        assert_eq!(serves[&101], vec!["b"]);
        assert_eq!(serves[&200], vec!["c"]);
        assert!(!serves.contains_key(&300) && !serves.contains_key(&400));
        assert_eq!((runs["a"], runs["b"], runs["c"]), (100, 101, 200));
    }
}

static PROC_CPU_SAMPLES: once_cell::sync::Lazy<parking_lot::Mutex<HashMap<u32, (u64, std::time::Instant)>>> =
    once_cell::sync::Lazy::new(|| parking_lot::Mutex::new(HashMap::new()));

#[cfg(windows)]
fn sample_windows_process_tree() -> (Vec<(u32, String, f64, f64)>, usize) {
    use std::collections::{HashMap, HashSet};
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2};
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };

    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).max(1);
    let root_pid = std::process::id();
    let mut children: HashMap<u32, Vec<(u32, String)>> = HashMap::new();
    let mut names: HashMap<u32, String> = HashMap::new();

    unsafe {
        if let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            let mut pe = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snap, &mut pe).is_ok() {
                loop {
                    let end = pe.szExeFile.iter().position(|&c| c == 0).unwrap_or(pe.szExeFile.len());
                    let exe = String::from_utf16_lossy(&pe.szExeFile[..end]);
                    names.insert(pe.th32ProcessID, exe.clone());
                    children.entry(pe.th32ParentProcessID).or_default().push((pe.th32ProcessID, exe));
                    if Process32NextW(snap, &mut pe).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
    }

    // BFS downward from Serica's root PID to include all Serica + child WebView2 processes.
    let mut tree_pids = Vec::new();
    let mut visited = HashSet::new();
    let mut queue = std::collections::VecDeque::from([root_pid]);
    while let Some(pid) = queue.pop_front() {
        if !visited.insert(pid) {
            continue;
        }
        tree_pids.push(pid);
        if let Some(ch) = children.get(&pid) {
            for (cpid, _) in ch {
                queue.push_back(*cpid);
            }
        }
    }

    let ft_to_100ns = |ft: FILETIME| -> u64 { ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64) };
    let now = std::time::Instant::now();
    let mut prev_samples = PROC_CPU_SAMPLES.lock();
    let mut active_pids = HashSet::new();
    let mut out = Vec::new();

    unsafe {
        for pid in tree_pids {
            active_pids.insert(pid);
            let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, false, pid) else {
                continue;
            };
            // The private working set: memory in RAM that only this process
            // uses (Task Manager's Memory column). The full working set
            // counts shared pages once per process, so summing it over the
            // tree overstated memory about threefold (B7).
            let mut pmc = PROCESS_MEMORY_COUNTERS_EX2 {
                cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32,
                ..Default::default()
            };
            let mem_bytes = if GetProcessMemoryInfo(handle, &mut pmc as *mut _ as *mut _, pmc.cb).is_ok() {
                pmc.PrivateWorkingSetSize
            } else {
                0
            };
            let (mut ctime, mut etime, mut ktime, mut utime) = (
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
            );
            let mut cpu_pct = 0.0;
            if GetProcessTimes(handle, &mut ctime, &mut etime, &mut ktime, &mut utime).is_ok() {
                let total_100ns = ft_to_100ns(ktime) + ft_to_100ns(utime);
                if let Some((prev_cpu, prev_at)) = prev_samples.insert(pid, (total_100ns, now)) {
                    let dt_100ns = (now.duration_since(prev_at).as_secs_f64() * 10_000_000.0).max(1.0);
                    let delta = total_100ns.saturating_sub(prev_cpu) as f64;
                    cpu_pct = ((delta / (dt_100ns * cores as f64)) * 100.0).clamp(0.0, 100.0);
                }
            }
            let _ = CloseHandle(handle);
            let name = names.get(&pid).cloned().unwrap_or_else(|| "serica".into());
            let mem_mb = (mem_bytes as f64) / (1024.0 * 1024.0);
            out.push((pid, name, (mem_mb * 10.0).round() / 10.0, (cpu_pct * 10.0).round() / 10.0));
        }
    }
    prev_samples.retain(|pid, _| active_pids.contains(pid));
    (out, cores)
}

#[tauri::command]
pub async fn get_browser_metrics(app: State<'_, Shared>) -> R<BrowserMetrics> {
    let tabs_snapshot = app.store.lock().tabs.clone();
    #[cfg(windows)]
    let (procs, cores) = tauri::async_runtime::spawn_blocking(sample_windows_process_tree)
        .await
        .unwrap_or_else(|_| (Vec::new(), 1));
    #[cfg(not(windows))]
    let (procs, cores) = (Vec::<(u32, String, f64, f64)>::new(), 1usize);

    let root_pid = std::process::id();
    // What each WebView2 process is and which pages it serves: asked of the
    // interface's environment and of one page per profile (each profile is
    // its own environment).
    #[cfg(windows)]
    let env_procs: Vec<EnvProcess> = {
        let mut wvs: Vec<tauri::Webview> = app.handle.get_webview("main").into_iter().collect();
        {
            let host = app.host.lock();
            let mut seen = std::collections::HashSet::new();
            for v in host.views.values() {
                if seen.insert(v.profile.clone()) {
                    wvs.push(v.webview.clone());
                }
            }
        }
        let (tx, rx) = std::sync::mpsc::channel();
        let n = wvs.len();
        for wv in &wvs {
            let tx = tx.clone();
            crate::webview_win::env_processes(wv, move |list| {
                let _ = tx.send(list);
            });
        }
        tauri::async_runtime::spawn_blocking(move || {
            let mut all = Vec::new();
            for _ in 0..n {
                match rx.recv_timeout(std::time::Duration::from_millis(400)) {
                    Ok(list) => all.extend(list),
                    Err(_) => break,
                }
            }
            all
        })
        .await
        .unwrap_or_default()
    };
    #[cfg(not(windows))]
    let env_procs: Vec<EnvProcess> = Vec::new();
    #[cfg(windows)]
    let tab_frames = crate::webview_win::tab_main_frames();
    #[cfg(not(windows))]
    let tab_frames: HashMap<(u32, u32), String> = HashMap::new();

    let kind_of: HashMap<u32, &'static str> = env_procs.iter().map(|p| (p.pid, p.kind)).collect();
    let (serves, tab_pid) = tabs_of_processes(&env_procs, &tab_frames);

    // Per tab: memory and CPU summed over the processes that serve it (a
    // process serving several tabs is split evenly between them), and the
    // process running its own main frame (for End process).
    let mut tab_mem: HashMap<String, f64> = HashMap::new();
    let mut tab_cpu: HashMap<String, f64> = HashMap::new();

    let mut rows: Vec<ProcessMetric> = Vec::new();
    let mut total_mem = 0.0;
    let mut total_cpu = 0.0;
    let process_count = procs.len();
    for (pid, exe, mem_mb, cpu_pct) in procs {
        total_mem += mem_mb;
        total_cpu += cpu_pct;
        if let Some(tabs) = serves.get(&pid) {
            let n = tabs.len() as f64;
            for t in tabs {
                *tab_mem.entry(t.clone()).or_default() += mem_mb / n;
                *tab_cpu.entry(t.clone()).or_default() += cpu_pct / n;
            }
            continue;
        }
        let is_main = pid == root_pid;
        rows.push(ProcessMetric {
            id: format!("proc-{pid}"),
            pid,
            name: if is_main {
                "Browser core".to_string()
            } else {
                match kind_of.get(&pid).copied() {
                    Some("browser") => "Web engine".to_string(),
                    Some("gpu") => "Graphics (GPU)".to_string(),
                    Some("renderer") => "Page renderer".to_string(),
                    Some("utility") => "Utility (network, audio, storage)".to_string(),
                    Some("sandbox") => "Sandbox helper".to_string(),
                    Some(_) => "Plug-in".to_string(),
                    None => exe.clone(),
                }
            },
            kind: if is_main { "browser".into() } else { "helper".into() },
            memory_mb: mem_mb,
            cpu_pct,
            tab_id: None,
            tab_title: None,
            tab_url: None,
            is_sleeping: false,
            can_sleep: false,
            can_end: !is_main,
        });
    }

    // One row per web tab: awake tabs carry their processes' memory and CPU.
    for t in &tabs_snapshot {
        if is_internal_url(&t.url) || t.unloaded {
            continue;
        }
        let pid = tab_pid.get(&t.id).copied().unwrap_or(0);
        let round = |v: f64| (v * 10.0).round() / 10.0;
        rows.push(ProcessMetric {
            id: format!("tab-{}", t.id),
            pid,
            name: t.title.clone(),
            kind: "tab".into(),
            memory_mb: round(tab_mem.get(&t.id).copied().unwrap_or(0.0)),
            cpu_pct: round(tab_cpu.get(&t.id).copied().unwrap_or(0.0)),
            tab_id: Some(t.id.clone()),
            tab_title: Some(t.title.clone()),
            tab_url: Some(t.url.clone()),
            is_sleeping: t.is_sleeping,
            can_sleep: !t.is_sleeping,
            can_end: !t.is_sleeping && pid > 0 && pid != root_pid,
        });
    }

    Ok(BrowserMetrics {
        total_memory_mb: (total_mem * 10.0).round() / 10.0,
        total_cpu_pct: (total_cpu * 10.0).round() / 10.0,
        logical_cores: cores,
        process_count,
        processes: rows,
    })
}

#[tauri::command]
pub async fn end_tab_process(tab_id: Option<String>, pid: Option<u32>, app: State<'_, Shared>) -> R<bool> {
    if let Some(tid) = tab_id {
        let changed = app.mutate(|s| {
            if let Some(t) = s.tab_mut(&tid) {
                if !is_internal_url(&t.url) && !t.unloaded {
                    t.is_sleeping = true;
                    t.is_loading = false;
                    t.has_active_media = false;
                    return true;
                }
            }
            false
        });
        if changed {
            return Ok(true);
        }
    }
    #[cfg(windows)]
    if let Some(target_pid) = pid {
        let root_pid = std::process::id();
        if target_pid != 0 && target_pid != root_pid {
            let (tree, _) = tauri::async_runtime::spawn_blocking(sample_windows_process_tree)
                .await
                .unwrap_or_else(|_| (Vec::new(), 1));
            if tree.iter().any(|(p, ..)| *p == target_pid) {
                unsafe {
                    use windows::Win32::Foundation::CloseHandle;
                    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
                    if let Ok(h) = OpenProcess(PROCESS_TERMINATE, false, target_pid) {
                        let ok = TerminateProcess(h, 1).is_ok();
                        let _ = CloseHandle(h);
                        return Ok(ok);
                    }
                }
            }
        }
    }
    Ok(false)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemAccentPalette {
    pub light: String,
    pub light_hover: String,
    pub light_text: String,
    pub dark: String,
    pub dark_hover: String,
    pub dark_text: String,
    pub focus_ring_light: String,
    pub focus_ring_dark: String,
}

#[cfg(windows)]
fn read_windows_accent_rgb() -> Option<(u8, u8, u8)> {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let mut val: u32 = 0;
    let mut size = std::mem::size_of::<u32>() as u32;
    let err = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Windows\DWM"),
            w!("AccentColor"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut val as *mut u32 as *mut std::ffi::c_void),
            Some(&mut size),
        )
    };
    if err.is_err() || val == 0 {
        return None;
    }
    Some(((val & 0xff) as u8, ((val >> 8) & 0xff) as u8, ((val >> 16) & 0xff) as u8))
}

fn srgb_luminance(r: u8, g: u8, b: u8) -> f64 {
    let chan = |c: u8| {
        let s = c as f64 / 255.0;
        if s <= 0.03928 { s / 12.92 } else { ((s + 0.055) / 1.055).powf(2.4) }
    };
    0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
}

fn mix_rgb(rgb: (u8, u8, u8), target: (u8, u8, u8), t: f64) -> (u8, u8, u8) {
    let lerp = |a: u8, b: u8| -> u8 { (a as f64 + (b as f64 - a as f64) * t).round().clamp(0.0, 255.0) as u8 };
    (lerp(rgb.0, target.0), lerp(rgb.1, target.1), lerp(rgb.2, target.2))
}

#[tauri::command]
pub fn get_system_accent() -> Option<SystemAccentPalette> {
    #[cfg(windows)]
    {
        let base = read_windows_accent_rgb()?;
        let hex = |(r, g, b): (u8, u8, u8)| format!("#{r:02x}{g:02x}{b:02x}");
        let pick_text = |(r, g, b): (u8, u8, u8)| -> String {
            if srgb_luminance(r, g, b) > 0.36 { "#10141a".into() } else { "#ffffff".into() }
        };
        let light = if srgb_luminance(base.0, base.1, base.2) > 0.42 { mix_rgb(base, (15, 23, 42), 0.28) } else { base };
        let light_hover = mix_rgb(light, (0, 0, 0), 0.16);
        let dark = if srgb_luminance(base.0, base.1, base.2) < 0.22 { mix_rgb(base, (255, 255, 255), 0.26) } else { base };
        let dark_hover = mix_rgb(dark, (255, 255, 255), 0.16);
        return Some(SystemAccentPalette {
            light: hex(light),
            light_hover: hex(light_hover),
            light_text: pick_text(light),
            dark: hex(dark),
            dark_hover: hex(dark_hover),
            dark_text: pick_text(dark),
            focus_ring_light: format!("rgb({} {} {} / 0.4)", light.0, light.1, light.2),
            focus_ring_dark: format!("rgb({} {} {} / 0.45)", dark.0, dark.1, dark.2),
        });
    }
    #[cfg(not(windows))]
    None
}

// ── Updates ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_update_status(app: State<'_, Shared>) -> crate::updater::UpdateStatus {
    crate::updater::status(&app.handle)
}

#[tauri::command]
pub async fn check_for_update(app: State<'_, Shared>) -> R<crate::updater::UpdateStatus> {
    let handle = app.handle.clone();
    Ok(crate::updater::check(&handle).await)
}

#[tauri::command]
pub fn get_ui_patch_status() -> crate::ui_patch::UiPatchStatus {
    crate::ui_patch::status()
}

/// Called once the UI has rendered: the UI patch in use works.
#[tauri::command]
pub fn confirm_ui_patch() {
    crate::ui_patch::confirm()
}

/// Switches to the downloaded UI fix; the UI reloads right after.
#[tauri::command]
pub fn apply_ui_patch() -> R<()> {
    crate::ui_patch::apply()
}

#[tauri::command]
pub fn install_update(app: State<'_, Shared>) -> R<()> {
    crate::updater::install(&app.handle)
}
