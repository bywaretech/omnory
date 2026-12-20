use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

const MAX_TITLE: usize = 120;
const MAX_BODY: usize = 400;

fn clean(value: &str, max: usize) -> String {
    value
        .chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .take(max)
        .collect()
}

#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let title = clean(&title, MAX_TITLE);
    if title.trim().is_empty() {
        return Err("empty title".into());
    }
    app.notification()
        .builder()
        .title(title)
        .body(clean(&body, MAX_BODY))
        .show()
        .map_err(|_| "notification unavailable".to_string())
}
