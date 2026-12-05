//! The holidays: from 1 December to 6 January the windows, the taskbar and
//! Serica's own Start menu and desktop shortcuts show the mark wearing a
//! Santa hat (icons/festive.*, drawn by tools/festive/make_icon.py). After the
//! season, or with Settings › Appearance › Festive off, everything goes back.

use chrono::Datelike;
use tauri::{AppHandle, Manager};

use crate::app::Shared;

const PNG: &[u8] = include_bytes!("../icons/festive.png");
const ICO: &[u8] = include_bytes!("../icons/festive.ico");

/// 1 December to 6 January (Epiphany), local time.
pub fn in_season() -> bool {
    let d = chrono::Local::now().date_naive();
    (d.month() == 12) || (d.month() == 1 && d.day() <= 6)
}

/// Whether the festive look is on: in season, unless turned off.
pub fn active(app: &Shared) -> bool {
    in_season() && app.settings().extra.get("festive").and_then(|v| v.as_bool()).unwrap_or(true)
}

/// Puts the hat on (or takes it off) every open window and the shortcuts.
pub fn apply(handle: &AppHandle) {
    let Some(shared) = handle.try_state::<Shared>() else { return };
    let on = active(&shared);
    let icon = if on { tauri::image::Image::from_bytes(PNG).ok() } else { handle.default_window_icon().cloned() };
    if let Some(icon) = icon {
        for w in handle.webview_windows().values() {
            let _ = w.set_icon(icon.clone());
        }
    }
    #[cfg(windows)]
    {
        let data = handle.path().app_data_dir().ok();
        std::thread::spawn(move || shortcuts(on, data));
    }
}

/// Points Serica's shortcuts (on the desktop and in the Start menu, only the
/// ones that open this very program) at the festive icon, or back at the
/// program's own.
#[cfg(windows)]
fn shortcuts(on: bool, data: Option<std::path::PathBuf>) {
    use std::os::windows::process::CommandExt;
    let Ok(exe) = std::env::current_exe() else { return };
    let icon = match (on, data) {
        (true, Some(dir)) => {
            let path = dir.join("festive.ico");
            if std::fs::create_dir_all(&dir).is_err() || std::fs::write(&path, ICO).is_err() {
                return;
            }
            format!("{},0", path.display())
        }
        (true, None) => return,
        (false, _) => format!("{},0", exe.display()),
    };
    let exe = exe.display().to_string().replace('\'', "''");
    let icon = icon.replace('\'', "''");
    // Only shortcuts whose target is this program and whose icon is not
    // already the wanted one; the icon cache is refreshed if any changed.
    let script = format!(
        "$s=New-Object -ComObject WScript.Shell;$n=0;\
         foreach($d in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('CommonDesktopDirectory'),[Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('CommonPrograms'))){{\
         if(-not $d){{continue}};Get-ChildItem -LiteralPath $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue|ForEach-Object{{\
         try{{$l=$s.CreateShortcut($_.FullName);if($l.TargetPath -ieq '{exe}' -and $l.IconLocation -ne '{icon}'){{$l.IconLocation='{icon}';$l.Save();$n++}}}}catch{{}}}}}};\
         if($n){{Start-Process ie4uinit.exe -ArgumentList '-show' -WindowStyle Hidden}}"
    );
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

/// Whether the interface should dress up (snow, the hat, the sounds).
#[tauri::command]
pub fn festive_state(app: AppHandle) -> bool {
    app.try_state::<Shared>().map(|s| active(&s)).unwrap_or(false)
}

/// The Festive setting changed: re-apply the icons.
#[tauri::command]
pub fn festive_apply(app: AppHandle) {
    apply(&app);
}
