use serde::Serialize;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(not(feature = "portable"))]
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(feature = "portable")]
    let builder = tauri::Builder::default();

    builder
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![spower_capabilities])
        .run(tauri::generate_context!())
        .expect("error while running spower shell");
}
