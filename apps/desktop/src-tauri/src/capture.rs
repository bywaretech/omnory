//! Opt-in global shortcut that brings the window forward and starts a new note.
//! Only one accelerator is ever registered; registering replaces the previous one.

use std::str::FromStr;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const MAX_ACCELERATOR_LEN: usize = 64;

#[tauri::command]
pub fn set_capture_shortcut(app: AppHandle, accelerator: Option<String>) -> Result<(), String> {
    let shortcuts = app.global_shortcut();
    shortcuts
        .unregister_all()
        .map_err(|_| "could not reset shortcuts".to_string())?;
    let Some(accelerator) = accelerator else {
        return Ok(());
    };
    if accelerator.is_empty() || accelerator.len() > MAX_ACCELERATOR_LEN {
        return Err("invalid shortcut".into());
    }
    let shortcut = Shortcut::from_str(&accelerator).map_err(|_| "invalid shortcut".to_string())?;
    shortcuts
        .on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                quick_capture(app);
            }
        })
        .map_err(|_| "shortcut already in use".to_string())
}

fn quick_capture(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.eval("window.dispatchEvent(new CustomEvent('omnory:quick-capture'))");
    }
}
