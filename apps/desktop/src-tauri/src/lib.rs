use tauri::Manager;

mod backup;
mod capture;
mod ipc;
mod media;
mod notify;
mod smoke;
mod storage;
mod updater;
mod vault_keys;

pub fn run() {
    let smoke_test = std::env::var_os("OMNORY_SMOKE").is_some();
    let mut context = tauri::generate_context!();
    if smoke_test {
        for window in &mut context.config_mut().app.windows {
            window.incognito = true;
        }
    }
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            storage::storage_read,
            storage::storage_commit,
            ipc::save_file,
            backup::backup_folder_get,
            backup::backup_folder_choose,
            backup::backup_folder_clear,
            backup::backup_write,
            ipc::open_external,
            capture::set_capture_shortcut,
            notify::notify,
            updater::set_ui_locale,
            vault_keys::vault_key_store,
            vault_keys::vault_key_load,
            vault_keys::vault_key_forget
        ])
        .setup(move |app| {
            storage::setup(app)?;
            updater::setup(app)?;
            if let Some(window) = app.get_webview_window("main") {
                media::enable_microphone(&window);
            }
            if smoke_test {
                smoke::spawn(app.handle().clone());
            }
            Ok(())
        })
        .run(context);
    if let Err(error) = result {
        eprintln!("omnory failed to start: {error}");
        std::process::exit(1);
    }
}
