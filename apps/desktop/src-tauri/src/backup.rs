//! Scheduled-backup destination. The user picks the folder once through the native dialog; the
//! path is stored here, in the app data directory, and never handed back to the WebView for
//! writing. The UI can only ask to write a file named `omnory-auto-<timestamp>.omnory` into the
//! chosen folder and to prune older scheduled copies there.

use omnory_file_jobs::{is_auto_backup_name, prune_auto_backups, write_atomic, MAX_WRITE_BYTES};
use percent_encoding::percent_decode_str;
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const CONFIG: &str = "backup-folder.txt";
const MAX_KEEP: usize = 1000;

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "app data directory unavailable".to_string())?;
    Ok(dir.join(CONFIG))
}

fn saved_folder(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    let Ok(raw) = std::fs::read_to_string(config_path(app)?) else {
        return Ok(None);
    };
    let path = PathBuf::from(raw.trim());
    Ok((!raw.trim().is_empty() && path.is_absolute()).then_some(path))
}

#[tauri::command]
pub fn backup_folder_get(app: AppHandle) -> Result<Option<String>, String> {
    Ok(saved_folder(&app)?.map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn backup_folder_choose(app: AppHandle) -> Result<Option<String>, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    app.dialog().file().pick_folder(move |path| {
        let _ = sender.send(path);
    });
    let chosen = tauri::async_runtime::spawn_blocking(move || receiver.recv().ok().flatten())
        .await
        .map_err(|_| "dialog failed".to_string())?;
    let Some(path) = chosen else {
        return Ok(None);
    };
    let path = path
        .into_path()
        .map_err(|_| "unsupported destination".to_string())?;
    if !path.is_dir() {
        return Err("not a folder".into());
    }
    let config = config_path(&app)?;
    if let Some(parent) = config.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = path.to_string_lossy().into_owned();
    write_atomic(&config, text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(Some(text))
}

#[tauri::command]
pub fn backup_folder_clear(app: AppHandle) -> Result<(), String> {
    match std::fs::remove_file(config_path(&app)?) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn header(request: &Request<'_>, name: &str) -> String {
    request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn backup_write(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected binary payload".into());
    };
    if bytes.len() > MAX_WRITE_BYTES {
        return Err("payload too large".into());
    }
    let name = header(&request, "x-omnory-name");
    if !is_auto_backup_name(&name) {
        return Err("invalid backup name".into());
    }
    let keep = header(&request, "x-omnory-keep")
        .parse::<usize>()
        .unwrap_or(14)
        .clamp(1, MAX_KEEP);
    let Some(folder) = saved_folder(&app)? else {
        return Err("no backup folder chosen".into());
    };
    let payload = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !folder.is_dir() {
            return Err("backup folder is not available".to_string());
        }
        write_atomic(&folder.join(name), &payload).map_err(|e| e.to_string())?;
        // Pruning is best effort: a failure here must not make a good backup look failed.
        let _ = prune_auto_backups(&folder, keep);
        Ok(())
    })
    .await
    .map_err(|_| "write task failed".to_string())?
}
