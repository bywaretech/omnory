//! Narrow, typed bridge between the WebView and the OS. The UI never receives
//! filesystem paths and cannot choose where data is written: the user does,
//! through the native save dialog.

use omnory_file_jobs::{sanitize_file_name, write_atomic, MAX_WRITE_BYTES};
use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const ALLOWED_SCHEMES: [&str; 3] = ["http", "https", "mailto"];

#[tauri::command]
pub async fn save_file(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected binary payload".into());
    };
    if bytes.len() > MAX_WRITE_BYTES {
        return Err("payload too large".into());
    }
    let raw_name = request
        .headers()
        .get("x-omnory-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
        .unwrap_or_default();
    let name = sanitize_file_name(&raw_name, "omnory-export");

    let (sender, receiver) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .set_file_name(&name)
        .save_file(move |path| {
            let _ = sender.send(path);
        });
    let chosen = tauri::async_runtime::spawn_blocking(move || receiver.recv().ok().flatten())
        .await
        .map_err(|_| "dialog failed".to_string())?;
    let Some(path) = chosen else {
        return Ok(false);
    };
    let path = path
        .into_path()
        .map_err(|_| "unsupported destination".to_string())?;
    let payload = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || write_atomic(&path, &payload))
        .await
        .map_err(|_| "write task failed".to_string())?
        .map_err(|error| error.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = safe_external_url(&url)?;
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|_| "could not open url".to_string())
}

fn safe_external_url(input: &str) -> Result<url::Url, String> {
    if input.chars().any(char::is_control) {
        return Err("control characters not allowed".into());
    }
    let parsed = url::Url::parse(input).map_err(|_| "invalid url".to_string())?;
    if !ALLOWED_SCHEMES.contains(&parsed.scheme())
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("url not allowed".into());
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::safe_external_url;

    #[test]
    fn only_safe_schemes_are_allowed() {
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "smb://host/share",
            "https://trusted.example@evil.example/",
            "https://user:secret@example.com/",
            "https://exam\nple.com/",
            "https://example.com/\u{007f}",
        ] {
            assert!(safe_external_url(bad).is_err());
        }
    }
    #[test]
    fn permits_normal_web_and_email_links() {
        for good in [
            "https://example.com/a?q=1#section",
            "http://localhost:3000",
            "mailto:hello@example.com",
        ] {
            assert!(safe_external_url(good).is_ok());
        }
    }
}
