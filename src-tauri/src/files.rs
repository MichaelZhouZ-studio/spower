// File lifecycle + font capabilities for the Tauri shell.
// Behaviour-only port from the documented TypDoc contract; no TypDoc code,
// no Rust toolchain/typst dependency. The TS kernel remains Tauri-free.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Parsed from argv[1] on cold start or single-instance second launch.
pub static STARTUP_FILE: Mutex<Option<String>> = Mutex::new(None);

pub fn store_startup_file(path: String) {
    if let Ok(mut slot) = STARTUP_FILE.lock() {
        *slot = Some(path);
    }
}

/// Take-once semantics so a .ppjs double-click is never replayed on later opens.
#[tauri::command]
pub fn spower_take_startup_file() -> Option<String> {
    STARTUP_FILE.lock().ok().and_then(|mut slot| slot.take())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontInfo {
    family: String,
    file: String,
    bytes_len: u64,
}

fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(windir) = std::env::var("WINDIR") {
        dirs.push(PathBuf::from(windir).join("Fonts"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        dirs.push(PathBuf::from(local).join("Microsoft").join("Windows").join("Fonts"));
    }
    if let Ok(home) = std::env::var("HOME") {
        dirs.push(PathBuf::from(home).join(".local/share/fonts"));
    }
    dirs
}

/// Minimal sfnt `name` table reader for nameID 1 (family name), zero dependencies.
fn read_font_family(bytes: &[u8], fallback: &str) -> String {
    if bytes.len() < 12 {
        return fallback.to_string();
    }
    let num_tables = u16::from_be_bytes([bytes[4], bytes[5]]) as usize;
    let mut name_off = None;
    let mut name_len = 0usize;
    for i in 0..num_tables {
        let off = 12 + i * 16;
        if off + 16 > bytes.len() {
            break;
        }
        if &bytes[off..off + 4] == b"name" {
            name_off = Some(u32::from_be_bytes(bytes[off + 8..off + 12].try_into().unwrap()) as usize);
            name_len = u32::from_be_bytes(bytes[off + 12..off + 16].try_into().unwrap()) as usize;
            break;
        }
    }
    let Some(off) = name_off else { return fallback.to_string() };
    if off + 6 > bytes.len() {
        return fallback.to_string();
    }
    let count = u16::from_be_bytes([bytes[off + 2], bytes[off + 3]]) as usize;
    let string_off = u16::from_be_bytes([bytes[off + 4], bytes[off + 5]]) as usize;
    let end = (off + name_len).min(bytes.len());
    for i in 0..count {
        let rec = off + 6 + i * 12;
        if rec + 12 > end {
            break;
        }
        let platform = u16::from_be_bytes([bytes[rec], bytes[rec + 1]]);
        let name_id = u16::from_be_bytes([bytes[rec + 6], bytes[rec + 7]]);
        if name_id != 1 || (platform != 3 && platform != 1) {
            continue;
        }
        let length = u16::from_be_bytes([bytes[rec + 8], bytes[rec + 9]]) as usize;
        let offset = u16::from_be_bytes([bytes[rec + 10], bytes[rec + 11]]) as usize;
        let start = off + string_off + offset;
        let stop = start.saturating_add(length).min(end);
        if start >= stop || stop > bytes.len() {
            continue;
        }
        let raw = &bytes[start..stop];
        let text = if platform == 3 {
            let units: Vec<u16> = raw
                .chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .collect();
            String::from_utf16_lossy(&units)
        } else {
            raw.iter().map(|&b| b as char).collect::<String>()
        };
        let family = text.trim().to_string();
        if !family.is_empty() && family.chars().all(|c| !c.is_control()) {
            return family;
        }
    }
    fallback.to_string()
}

/// Enumerates only real installed font files; the inspector dropdown is built from this.
#[tauri::command]
pub fn spower_list_fonts() -> Vec<FontInfo> {
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for dir in font_dirs() {
        let Ok(entries) = fs::read_dir(dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(ext) = path.extension().and_then(|e| e.to_str()) else { continue };
            if !matches!(ext.to_ascii_lowercase().as_str(), "ttf" | "otf" | "ttc") {
                continue;
            }
            let Ok(meta) = fs::metadata(&path) else { continue };
            let fallback = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Unknown").to_string();
            // Read only the first 256 KiB: sfnt name table lives near the front.
            let head = fs::File::open(&path)
                .ok()
                .map(|mut f| {
                    use std::io::Read;
                    let mut buf = vec![0u8; (meta.len() as usize).min(256 * 1024)];
                    let n = f.read(&mut buf).unwrap_or(0);
                    buf.truncate(n);
                    buf
                })
                .unwrap_or_default();
            let family = read_font_family(&head, &fallback);
            let file = path.to_string_lossy().to_string();
            if seen.insert(family.clone()) {
                out.push(FontInfo { family, file, bytes_len: meta.len() });
            }
        }
    }
    out.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()));
    out
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64[((n >> 18) & 63) as usize] as char);
        out.push(B64[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 { B64[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { B64[(n & 63) as usize] as char } else { '=' });
    }
    out
}

/// Explicit font import: returns base64 bytes so the user can opt in to embedding.
#[tauri::command]
pub fn spower_read_font_b64(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err(format!("font file not found: {path}"));
    }
    let bytes = fs::read(p).map_err(|e| e.to_string())?;
    if bytes.len() > 32 * 1024 * 1024 {
        return Err("font exceeds 32 MiB embed limit".to_string());
    }
    Ok(base64_encode(&bytes))
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn MoveFileExW(lp_existing_file_name: *const u16, lp_new_file_name: *const u16, dw_flags: u32) -> i32;
}

#[cfg(windows)]
fn atomic_replace(tmp: &Path, dst: &Path) -> Result<(), String> {
    let wide = |p: &Path| -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        p.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
    };
    let src_w = wide(tmp);
    let dst_w = wide(dst);
    // MOVEFILE_REPLACE_EXISTING (0x1) | MOVEFILE_WRITE_THROUGH (0x8)
    let ok = unsafe { MoveFileExW(src_w.as_ptr(), dst_w.as_ptr(), 0x1 | 0x8) };
    if ok == 0 {
        return Err(format!("atomic replace failed: {}", std::io::Error::last_os_error()));
    }
    Ok(())
}

#[cfg(not(windows))]
fn atomic_replace(tmp: &Path, dst: &Path) -> Result<(), String> {
    fs::rename(tmp, dst).map_err(|e| e.to_string())
}

/// Three-stage save chain, stage 3: temp file -> write-then-read-back -> atomic replace.
#[tauri::command]
pub fn spower_atomic_write(path: String, content: String) -> Result<serde_json::Value, String> {
    let dst = PathBuf::from(&path);
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = dst.with_extension(format!(
        "tmp-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos()
    ));
    fs::write(&tmp, content.as_bytes()).map_err(|e| e.to_string())?;
    let read_back = fs::read_to_string(&tmp).map_err(|e| e.to_string())?;
    if read_back != content {
        let _ = fs::remove_file(&tmp);
        return Err("write-then-read-back comparison failed; aborting save".to_string());
    }
    atomic_replace(&tmp, &dst)?;
    Ok(serde_json::json!({ "bytes": content.len(), "readBackEqual": true, "path": path }))
}

#[tauri::command]
pub fn spower_read_file(path: String) -> Result<String, String> {
    fs::read_to_string(PathBuf::from(path)).map_err(|e| e.to_string())
}

fn app_dir(app: &AppHandle, sub: &str) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(sub);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[derive(Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RecentEntry {
    path: String,
    title: String,
    saved_at: u64,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(serde::Deserialize, serde::Serialize, Clone)]
struct RecentStore {
    items: Vec<RecentEntry>,
}

#[tauri::command]
pub fn spower_recent_list(app: AppHandle) -> Vec<RecentEntry> {
    let file = app_dir(&app, "").map(|d| d.join("recent.json"));
    let Ok(file) = file else { return Vec::new() };
    let Ok(text) = fs::read_to_string(file) else { return Vec::new() };
    serde_json::from_str::<RecentStore>(&text).map(|s| s.items).unwrap_or_default()
}

#[tauri::command]
pub fn spower_push_recent(app: AppHandle, path: String, title: String) -> Result<(), String> {
    let file = app_dir(&app, "")?.join("recent.json");
    let mut store = fs::read_to_string(&file)
        .ok()
        .and_then(|t| serde_json::from_str::<RecentStore>(&t).ok())
        .unwrap_or(RecentStore { items: Vec::new() });
    store.items.retain(|e| e.path != path);
    store.items.insert(0, RecentEntry { path, title, saved_at: now_ms() });
    store.items.truncate(20);
    fs::write(file, serde_json::to_string_pretty(&store).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn spower_save_draft(app: AppHandle, content: String) -> Result<(), String> {
    let file = app_dir(&app, "drafts")?.join("current.ppjs");
    fs::write(file, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn spower_load_draft(app: AppHandle) -> Option<String> {
    let file = app_dir(&app, "drafts").ok()?.join("current.ppjs");
    fs::read_to_string(file).ok()
}

#[tauri::command]
pub fn spower_clear_draft(app: AppHandle) -> Result<(), String> {
    let file = app_dir(&app, "drafts")?.join("current.ppjs");
    if file.exists() {
        fs::remove_file(file).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Version snapshot of the previous file content before overwrite (keep latest 10).
#[tauri::command]
pub fn spower_snapshot_before_save(app: AppHandle, path: String, old_content: String) -> Result<Option<String>, String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Ok(None);
    }
    let dir = app_dir(&app, "snapshots")?;
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("doc");
    let name = format!("{stem}-{}.ppjs", now_ms());
    let snap = dir.join(&name);
    fs::write(&snap, old_content).map_err(|e| e.to_string())?;
    let mut entries: Vec<_> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("ppjs"))
        .collect();
    entries.sort_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
    while entries.len() > 10 {
        if let Some(old) = entries.first() {
            let _ = fs::remove_file(old.path());
            entries.remove(0);
        } else {
            break;
        }
    }
    Ok(Some(snap.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn spower_save_embedded_font(app: AppHandle, family: String, b64: String) -> Result<EmbeddedFont, String> {
    let safe: String = family.chars().filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-').collect();
    if safe.is_empty() {
        return Err("invalid font family".to_string());
    }
    let dir = app_dir(&app, "fonts")?;
    fs::write(dir.join(format!("{safe}.b64")), &b64).map_err(|e| e.to_string())?;
    let mime = if b64.starts_with("AAAA") { "font/ttf" } else { "font/otf" };
    Ok(EmbeddedFont {
        family,
        mime: mime.to_string(),
        data_uri: format!("data:{mime};base64,{b64}"),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddedFont {
    family: String,
    mime: String,
    data_uri: String,
}

#[tauri::command]
pub fn spower_list_embedded_fonts(app: AppHandle) -> Vec<EmbeddedFont> {
    let dir = match app_dir(&app, "fonts") {
        Ok(d) => d,
        Err(_) => return Vec::new(),
    };
    let mut out = Vec::new();
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("b64") {
            continue;
        }
        let Some(family) = path.file_stem().and_then(|s| s.to_str()) else { continue };
        let Ok(b64) = fs::read_to_string(&path) else { continue };
        let mime = if b64.starts_with("AAAA") { "font/ttf" } else { "font/otf" };
        out.push(EmbeddedFont {
            family: family.to_string(),
            mime: mime.to_string(),
            data_uri: format!("data:{mime};base64,{b64}"),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_standard_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn atomic_write_replaces_existing_and_reads_back() {
        let dir = std::env::temp_dir().join(format!("spower-atomic-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("doc.ppjs");
        let a = "{\"title\":\"first\"}".to_string();
        let b = "{\"title\":\"second\"}".to_string();
        spower_atomic_write(path.to_string_lossy().to_string(), a.clone()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), a);
        spower_atomic_write(path.to_string_lossy().to_string(), b.clone()).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), b);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn font_family_parser_reads_name_table() {
        // Minimal sfnt: 1 table ("name") with one Windows Unicode nameID=1 record "TestFont".
        let mut b = vec![0u8; 12 + 16];
        b[0..4].copy_from_slice(&[0x00, 0x01, 0x00, 0x00]);
        b[4..6].copy_from_slice(&[0, 1]); // numTables = 1
        b[12..16].copy_from_slice(b"name");
        let name_off = 12 + 16;
        b[20..24].copy_from_slice(&(name_off as u32).to_be_bytes());
        b[24..28].copy_from_slice(&(18u32 + 16).to_be_bytes());
        b.extend_from_slice(&[0, 0, 0, 1]); // format=0, count=1
        b.extend_from_slice(&[0, 18]); // stringOffset = 18
        b.extend_from_slice(&[0, 3, 0, 1, 0x04, 0x09, 0, 1, 0, 16, 0, 0]);
        // platform 3, encoding 1, lang 0x0409, nameID 1, length 16, offset 0
        for u in "TestFont".encode_utf16() {
            b.extend_from_slice(&u.to_be_bytes());
        }
        assert_eq!(read_font_family(&b, "fallback"), "TestFont");
        assert_eq!(read_font_family(b"short", "fallback"), "fallback");
    }
}
