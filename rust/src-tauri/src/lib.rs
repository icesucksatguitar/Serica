//! Serica browser backend (Rust + Tauri v2 + WebView2).

mod app;
mod backgrounds;
mod bookmarks;
mod browser_import;
mod default_browser;
mod commands;
mod detached;
mod downloads;
mod ext_popup;
mod extensions;
mod files;
mod history;
mod importer;
mod local_ai;
mod accent_window;
mod mcp;
mod mcp_http;
mod model;
mod onboarding;
mod perf;
mod previews;
mod settings;
mod shields;
mod store;
mod tabhost;
mod ui_layer;
mod ui_patch;
mod updater;
mod vpn;
mod widgets;
mod window_state;
#[cfg(windows)]
#[cfg(windows)]
mod edge_watch;
#[cfg(windows)]
mod webview_win;
#[cfg(windows)]
mod dragdrop_win;

use tauri::Manager;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

/// Serica was called Neutrino up to v0.4.1 (identifier `com.neutrino.browser`).
/// Moves an existing Neutrino profile (tabs, settings, logins, and the UI's
/// localStorage) to the Serica folders once, before any webview is created.
#[cfg(windows)]
fn migrate_legacy_data(base: &std::path::Path, identifier: &str) {
    // An isolated test copy must leave the installed browser's folders alone.
    if identifier != "com.serica.browser" {
        return;
    }
    let old = base.join("com.neutrino.browser");
    let new = base.join(identifier);
    if !old.is_dir() || new.exists() {
        return;
    }
    match std::fs::rename(&old, &new) {
        Ok(()) => tracing::info!("migrated {} to {}", old.display(), new.display()),
        Err(e) => tracing::warn!("could not migrate {}: {e}", old.display()),
    }
}

#[cfg(all(test, windows))]
#[test]
fn only_the_installed_browser_migrates_legacy_data() {
    let base = std::env::temp_dir().join(format!("serica-migration-{}", uuid::Uuid::new_v4()));
    let old = base.join("com.neutrino.browser");
    let new = base.join("com.serica.browser");
    std::fs::create_dir_all(&old).unwrap();
    migrate_legacy_data(&base, "com.serica.browser.test");
    assert!(old.is_dir() && !new.exists());
    migrate_legacy_data(&base, "com.serica.browser");
    assert!(new.is_dir() && !old.exists());
    std::fs::remove_dir(new).unwrap();
    std::fs::remove_dir(base).unwrap();
}

pub fn run() {
    let _ = tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with(tracing_subscriber::fmt::layer())
        .try_init();
    // A second launch (a link opened from another app while Serica is the
    // default browser) holds the foreground right the launching app gave it.
    // Windows only lets the running instance raise its window if this process
    // passes that right on before it hands over its arguments and exits.
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }

    // Serve a downloaded UI fix (see ui_patch.rs) instead of the built-in UI.
    let mut context = tauri::generate_context!();
    #[cfg(windows)]
    for var in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(var) {
            migrate_legacy_data(std::path::Path::new(&base), &context.config().identifier);
        }
    }
    ui_patch::install(&mut context);

    // Apply startup engine flags (hardware acceleration, smooth scrolling) before any WebView2 initializes.
    if let Some(appdata) = std::env::var_os("APPDATA") {
        let data_dir = std::path::PathBuf::from(appdata).join(&context.config().identifier);
        let (hw, smooth) = settings::read_startup_flags(&data_dir);
        let mut extra_flags: Vec<String> = Vec::new();
        if let Ok(existing) = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
            let trimmed = existing.trim();
            if !trimmed.is_empty() {
                extra_flags.push(trimmed.to_string());
            }
        }
        if !hw && !extra_flags.iter().any(|f| f.contains("--disable-gpu")) {
            extra_flags.push("--disable-gpu".into());
        }
        if !smooth && !extra_flags.iter().any(|f| f.contains("--disable-smooth-scrolling")) {
            extra_flags.push("--disable-smooth-scrolling".into());
        }
        if !extra_flags.is_empty() {
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", extra_flags.join(" "));
        }
    }

    let app = tauri::Builder::default()
        // Must be first: a second launch (e.g. double-clicking a PDF while
        // Serica is open) hands its arguments to this instance and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(shared) = app.try_state::<app::Shared>() {
                files::open_args(&shared, argv.into_iter().skip(1));
            }
            // During first-run setup the browser window isn't shown yet.
            let label = if onboarding::active() { onboarding::LABEL } else { "main" };
            if let Some(w) = app.get_webview_window(label) {
                let _ = w.show();
                let _ = w.unminimize();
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
            if let Some(window) = app.get_webview_window("main") {
                // Tabs in windows of their own close with the main window
                // (otherwise Serica would keep running for them).
                commands::note_clipboard_sequence();
                let h = app.handle().clone();
                window.on_window_event(move |e| match e {
                    tauri::WindowEvent::Focused(true) => commands::note_clipboard_sequence(),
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
            #[cfg(windows)]
            edge_watch::start(shared.clone());
            let scale = shared.settings().text_scale;
            if (scale - 1.0).abs() > 0.001 {
                commands::apply_ui_zoom(&shared, scale);
            }
            files::open_args(&shared, std::env::args().skip(1));
            // Files, links and text dropped on Serica's own interface.
            #[cfg(windows)]
            if let Some(main) = app.get_webview("main") {
                ui_layer::register_ui(&main);
                dragdrop_win::install(&shared, &main);
            }
            app.manage(shared);
            updater::start(app.handle().clone());
            ui_patch::start(app.handle().clone());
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
            commands::site_icon,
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
            commands::passwords_status,
            commands::passwords_list,
            commands::list_downloads,
            commands::download_action,
            commands::start_download_drag,
            commands::split_tabs,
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
            onboarding::onboarding_mode,
        ])
        .build(context)
        .expect("error while building serica browser");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(shared) = handle.try_state::<app::Shared>() {
                shared.notify(app::Notice::Quit);
                shared.save_now();
                tabhost::TabHost::close_all(&shared);
            }
            // Last: on Windows this starts the installer and exits.
            updater::install_on_exit();
        }
    });
}
