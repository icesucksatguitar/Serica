//! Serica browser backend for macOS (Rust + Tauri v2 + WebKit).

mod app;
mod app_location;
mod backgrounds;
mod bookmarks;
mod browser_import;
mod default_browser;
mod commands;
mod detached;
mod downloads;
mod extensions;
mod files;
mod history;
mod importer;
mod local_ai;
mod accent_window;
mod mcp;
mod mcp_http;
mod media_redirect;
mod model;
mod onboarding;
mod perf;
mod previews;
mod settings;
mod shields;
mod store;
mod tabhost;
mod ui_patch;
mod updater;
mod vpn;
mod widgets;
mod window_state;
// macOS: WebKit pages, AppKit chrome.
mod clip_mac;
mod content_rules;
mod dragdrop_mac;
mod edge_watch_mac;
mod mac_keys;
mod mac_scripts;
mod mac_tabview;
mod mac_util;
mod menu_mac;
mod passwords;
mod webview_mac;
#[cfg(feature = "automation")]
mod automation;

use tauri::Manager;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

/// Serica was called Neutrino up to v0.4.1 (identifier `com.neutrino.browser`).
/// Moves an existing Neutrino profile (tabs, settings, logins, and the UI's
/// storage) to the Serica folders once, before any webview is created.
fn migrate_legacy_data() {
    let Some(home) = std::env::var_os("HOME").map(std::path::PathBuf::from) else { return };
    let lib = home.join("Library");
    for base in [lib.join("Application Support"), lib.join("Caches"), lib.join("WebKit"), lib.join("HTTPStorages")] {
        let old = base.join("com.neutrino.browser");
        let new = base.join("com.serica.browser");
        if !old.is_dir() || new.exists() {
            continue;
        }
        match std::fs::rename(&old, &new) {
            Ok(()) => tracing::info!("migrated {} to {}", old.display(), new.display()),
            Err(e) => tracing::warn!("could not migrate {}: {e}", old.display()),
        }
    }
}

/// Set once quitting has saved and cleaned up (see `RunEvent::ExitRequested`).
static EXIT_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn run() {
    let _ = tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with(tracing_subscriber::fmt::layer())
        .try_init();
    migrate_legacy_data();

    // Serve a downloaded UI fix (see ui_patch.rs) instead of the built-in UI.
    let mut context = tauri::generate_context!();
    ui_patch::install(&mut context);

    let app = tauri::Builder::default()
        // Serica builds its own menu bar (menu_mac.rs).
        .enable_macos_default_menu(false)
        // Must be first: a second launch from the command line hands its
        // arguments to this instance and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(shared) = app.try_state::<app::Shared>() {
                files::open_args(&shared, argv.into_iter().skip(1));
            }
            // During first-run setup the browser window isn't shown yet.
            let label = if onboarding::active() { onboarding::LABEL } else { "main" };
            if let Some(w) = app.get_webview_window(label) {
                let mtm = objc2::MainThreadMarker::new().expect("main thread");
                objc2_app_kit::NSApplication::sharedApplication(mtm).activate();
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        // No click script: it is injected into every webview, tabs included,
        // and swallows left-clicks on target=_blank links (the page may not
        // call the opener), so they did nothing. Tabs handle those links in
        // `on_new_window`.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Pictures chosen for the new-tab background.
        .register_uri_scheme_protocol("sericabg", |ctx, request| backgrounds::serve(ctx.app_handle(), &request))
        // Page captures: only the app's own UI may read them, never a web page.
        .register_uri_scheme_protocol("sericacap", |ctx, request| match ctx.app_handle().try_state::<app::Shared>() {
            Some(app) if ctx.webview_label() == "main" => app.previews.serve(&request),
            _ => tauri::http::Response::builder().status(404).body(Vec::new()).unwrap_or_default(),
        })
        .setup(|app| {
            perf::start(app.handle().clone());
            // Detected once, at startup.
            let _ = app::perf_tier();
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("com.serica.browser"));
            menu_mac::install();
            if let Some(window) = app.get_webview_window("main") {
                // Tabs in windows of their own close with the main window
                // (otherwise Serica would keep running for them).
                let h = app.handle().clone();
                window.on_window_event(move |e| match e {
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed => {
                        if let Some(shared) = h.try_state::<app::Shared>() {
                            detached::close_all(&shared);
                        }
                    }
                    _ => {}
                });
            }
            let shared = app::App::new(app.handle().clone(), data_dir.clone());
            // First run: setup opens in a window of its own and the browser
            // window waits, hidden, until it is finished.
            let window_file = data_dir.join("window.json");
            let setup = onboarding::needed(&shared) && onboarding::open(app.handle(), window_file.clone()).map_err(|e| tracing::warn!("setup window: {e}")).is_ok();
            if !setup {
                if let Some(window) = app.get_webview_window("main") {
                    window_state::attach(&window, window_file);
                }
                onboarding::mark_attached();
            }
            app::set_global(shared.clone());
            shared.host.lock().clipper.start(app.handle().clone());
            content_rules::start(&shared);
            extensions::webkit::start(&shared);
            // Where the window is, for the edge watcher and `ui_cursor`
            // (read on window events, so neither waits on the main thread).
            if let Some(window) = app.get_window("main") {
                edge_watch_mac::refresh(&window);
                let w = window.clone();
                window.on_window_event(move |e| match e {
                    tauri::WindowEvent::Focused(f) => {
                        edge_watch_mac::set_focused(*f);
                        edge_watch_mac::refresh(&w);
                    }
                    tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. } => {
                        edge_watch_mac::refresh(&w);
                        app::ui_emit_window_state(&w);
                    }
                    _ => {}
                });
                app::ui_emit_window_state(&window);
            }
            edge_watch_mac::start(shared.clone());
            #[cfg(feature = "automation")]
            automation::start(&shared);
            let scale = shared.settings().text_scale;
            if (scale - 1.0).abs() > 0.001 {
                commands::apply_ui_zoom(&shared, scale);
            }
            files::open_args(&shared, std::env::args().skip(1));
            // Files, links and text dropped on Serica's own interface.
            if let Some(main) = app.get_webview("main") {
                dragdrop_mac::install(&shared, &main);
            }
            app.manage(shared);
            updater::start(app.handle().clone());
            ui_patch::start(app.handle().clone());
            // Keep the browser window hidden while first-run setup runs.
            if !setup {
                if let Some(window) = app.get_webview_window("main") {
                    let mtm = objc2::MainThreadMarker::new().expect("main thread");
                    objc2_app_kit::NSApplication::sharedApplication(mtm).activate();
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_browser_state,
            commands::get_ui_patch_status,
            commands::confirm_ui_patch,
            commands::apply_ui_patch,
            commands::page_menu_select,
            commands::widget_github,
            commands::widget_geocode,
            commands::widget_weather,
            commands::get_pdf_dark_tab,
            commands::set_pdf_dark_tab,
            commands::create_tab,
            commands::create_private_tab,
            commands::close_tab,
            commands::select_tab,
            commands::reopen_closed_tab,
            commands::reopen_closed_entry,
            commands::dismiss_closed_entry,
            commands::reopen_all_closed,
            commands::cycle_tab,
            commands::update_tab,
            commands::toggle_pin_tab,
            commands::pin_tab,
            commands::unpin_tab,
            commands::add_pinned_sites,
            commands::toggle_sleep_tab,
            commands::reorder_tabs,
            commands::duplicate_tab,
            commands::move_tab,
            commands::add_favorite,
            commands::remove_favorite,
            commands::create_folder,
            commands::update_folder,
            commands::delete_folder,
            commands::move_tab_to_folder,
            commands::group_tabs,
            commands::move_folder,
            commands::navigate,
            commands::site_action,
            commands::open_external_url,
            commands::answer_page_dialog,
            commands::answer_permission,
            commands::open_dropped_paths,
            commands::set_viewport,
            commands::viewport_capture,
            commands::ui_cursor,
            commands::viewport_freeze,
            commands::viewport_thaw,
            commands::finish_tab_switch,
            commands::ui_hole,
            commands::find_in_page,
            commands::set_zoom_factor,
            commands::capture_tab_preview,
            commands::get_tab_preview,
            commands::open_devtools,
            commands::get_media_state,
            commands::media_control,
            commands::select_space,
            commands::focus_page,
            commands::create_space,
            commands::delete_space,
            commands::update_space,
            commands::reorder_space,
            commands::list_profiles,
            commands::create_profile,
            commands::rename_profile,
            commands::delete_profile,
            commands::list_archive,
            commands::restore_archived_tab,
            commands::get_settings,
            commands::update_settings,
            commands::set_theme_mode,
            commands::get_performance_status,
            commands::toggle_shields,
            commands::toggle_site_whitelist,
            commands::get_shield_stats,
            commands::reset_shield_stats,
            commands::get_shields_info,
            commands::update_filter_lists,
            commands::zen_optimize,
            commands::window_control,
            commands::get_history,
            commands::open_file,
            commands::read_clipboard_text,
            commands::read_clipboard_offer,
            commands::cookie_sites,
            commands::delete_cookies,
            commands::history_suggest,
            commands::delete_history_entry,
            commands::clear_history,
            commands::get_vpn_status,
            commands::connect_vpn,
            commands::disconnect_vpn,
            commands::update_vpn_config,
            commands::check_vpn_ip,
            commands::mcp_call,
            commands::get_mcp_logs,
            commands::mcp_server_status,
            commands::mcp_regenerate_token,
            commands::assistant_prewarm,
            commands::assistant_open,
            commands::assistant_bounds,
            commands::assistant_close,
            commands::assistant_insert_text,
            commands::read_page_text,
            commands::list_downloads,
            commands::download_action,
            commands::start_download_drag,
            commands::split_tabs,
            commands::move_to_applications,
            commands::detach_tab,
            commands::reattach_tab,
            commands::tab_action,
            commands::unsplit_tab,
            commands::set_split_ratio,
            commands::clear_downloads,
            commands::open_downloads_folder,
            commands::get_default_downloads_folder,
            commands::pick_downloads_folder,
            commands::relaunch_app,
            commands::get_browser_metrics,
            commands::end_tab_process,
            commands::get_system_accent,
            commands::list_extensions,
            commands::install_extension,
            commands::set_extension_enabled,
            commands::remove_extension,
            commands::open_extension_page,
            commands::open_extension_popup,
            commands::close_extension_popup,
            commands::get_update_status,
            commands::check_for_update,
            commands::install_update,
            commands::get_window_state,
            commands::set_traffic_lights,
            passwords::passwords_status,
            passwords::passwords_list,
            passwords::respond_to_password_prompt,
            passwords::delete_password,
            local_ai::local_ai_scan,
            local_ai::local_ai_start,
            accent_window::open_accent_window,
            accent_window::accent_window_ready,
            accent_window::close_accent_window,
            local_ai::local_ai_chat,
            local_ai::local_ai_stop,
            backgrounds::pick_background_image,
            backgrounds::save_theme_file,
            backgrounds::open_theme_file,
            default_browser::default_browser_status,
            default_browser::make_default_browser,
            browser_import::import_sources,
            browser_import::import_from_browser,
            browser_import::import_passwords_file,
            onboarding::onboarding_open,
            onboarding::onboarding_ready,
            onboarding::onboarding_browser_ready,
            onboarding::onboarding_active,
            onboarding::onboarding_finish,
            onboarding::onboarding_window,
            commands::site_icon,
            onboarding::onboarding_mode,
        ])
        .build(context)
        .expect("error while building serica browser");

    app.run(|handle, event| match event {
        // Links and files from other apps, Finder or Spotlight (Serica as the
        // default browser, "Open With", a file dropped on the Dock icon).
        tauri::RunEvent::Opened { urls } => {
            if let Some(shared) = handle.try_state::<app::Shared>() {
                files::open_urls(&shared, urls.into_iter().map(|u| u.to_string()));
            }
            if let Some(w) = handle.get_webview_window("main") {
                let mtm = objc2::MainThreadMarker::new().expect("main thread");
                objc2_app_kit::NSApplication::sharedApplication(mtm).activate();
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
        // The Dock icon clicked while the window is hidden or minimized.
        tauri::RunEvent::Reopen { .. } => {
            let label = if onboarding::active() { onboarding::LABEL } else { "main" };
            if let Some(w) = handle.get_webview_window(label) {
                let mtm = objc2::MainThreadMarker::new().expect("main thread");
                objc2_app_kit::NSApplication::sharedApplication(mtm).activate();
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
        // Quitting (Command-Q, the last window closed): save, and clear
        // cookies first if the user asked for it, then quit for real.
        tauri::RunEvent::ExitRequested { api, code, .. } => {
            if EXIT_READY.load(std::sync::atomic::Ordering::Acquire) {
                return;
            }
            let Some(shared) = handle.try_state::<app::Shared>().map(|s| s.inner().clone()) else { return };
            api.prevent_exit();
            let handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                shared.save_now();
                commands::clear_cookies_for_exit(&shared).await;
                EXIT_READY.store(true, std::sync::atomic::Ordering::Release);
                handle.exit(code.unwrap_or(0));
            });
        }
        tauri::RunEvent::Exit => {
            if let Some(shared) = handle.try_state::<app::Shared>() {
                shared.notify(app::Notice::Quit);
                shared.save_now();
                webview_mac::fail_all_pending();
                tabhost::TabHost::close_all(&shared);
            }
            // Last: a downloaded update replaces the app bundle now.
            updater::install_on_exit();
        }
        _ => {}
    });
}
