mod files;

use files::store_startup_file;
use serde::Serialize;
use tauri::{Emitter, Manager, WindowEvent};

const RELEASES_URL: &str = "https://github.com/MichaelZhouZ-studio/spower/releases";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellCapabilities {
    desktop: bool,
    portable: bool,
    updater_enabled: bool,
    version: String,
    releases_url: String,
}

#[tauri::command]
fn spower_capabilities() -> ShellCapabilities {
    ShellCapabilities {
        desktop: true,
        portable: cfg!(feature = "portable"),
        updater_enabled: cfg!(all(not(feature = "portable"), feature = "updater-plugin")),
        version: env!("CARGO_PKG_VERSION").to_string(),
        releases_url: RELEASES_URL.to_string(),
    }
}

/// User chose "Save" or "Don't Save" in the three-way close dialog.
#[tauri::command]
fn spower_confirm_close(app: tauri::AppHandle) -> Result<(), String> {
    let win = app.get_webview_window("main").ok_or("main window missing")?;
    win.destroy().map_err(|e| e.to_string())
}

fn first_ppjs_arg<T: AsRef<str>>(args: impl IntoIterator<Item = T>) -> Option<String> {
    args.into_iter()
        .map(|s| s.as_ref().to_string())
        .find(|a| {
            !a.starts_with('-')
                && (a.to_ascii_lowercase().ends_with(".ppjs") || std::path::Path::new(a).is_file())
        })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Parsed once on cold start; consumed once by the frontend (take_startup_file).
    if let Some(path) = first_ppjs_arg(std::env::args().skip(1)) {
        store_startup_file(path);
    }

    #[cfg(not(feature = "portable"))]
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(feature = "portable")]
    let builder = tauri::Builder::default();

    builder
        // Single-instance plugin must be registered first.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = first_ppjs_arg(argv.iter()) {
                store_startup_file(path.clone());
                let _ = app.emit("spower://open-file", path);
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.emit("spower://close-request", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            spower_capabilities,
            spower_confirm_close,
            files::spower_take_startup_file,
            files::spower_list_fonts,
            files::spower_read_font_b64,
            files::spower_atomic_write,
            files::spower_read_file,
            files::spower_recent_list,
            files::spower_push_recent,
            files::spower_save_draft,
            files::spower_load_draft,
            files::spower_clear_draft,
            files::spower_snapshot_before_save,
            files::spower_list_embedded_fonts,
            files::spower_save_embedded_font,
        ])
        .run(tauri::generate_context!())
        .expect("error while running spower shell");
}

#[cfg(test)]
mod tests {
    use super::first_ppjs_arg;

    #[test]
    fn parses_double_click_argument() {
        assert_eq!(first_ppjs_arg(["C://演示 稿.ppjs".to_string()]), Some("C://演示 稿.ppjs".to_string()));
        assert_eq!(first_ppjs_arg(["--flag".to_string(), "D://a//b.PPJS".to_string()]), Some("D://a//b.PPJS".to_string()));
        assert_eq!(first_ppjs_arg(Vec::<String>::new()), None);
    }
}
