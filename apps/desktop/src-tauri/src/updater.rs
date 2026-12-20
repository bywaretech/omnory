use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{App, AppHandle, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

static PORTUGUESE: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn set_ui_locale(locale: String) -> Result<(), String> {
    match locale.as_str() {
        "pt-BR" => PORTUGUESE.store(true, Ordering::Relaxed),
        "en-US" => PORTUGUESE.store(false, Ordering::Relaxed),
        _ => return Err("unsupported locale".into()),
    }
    Ok(())
}

fn update_text(
    portuguese: bool,
    version: &str,
) -> (String, &'static str, &'static str, &'static str) {
    if portuguese {
        (format!("A versão {version} do Omnory foi baixada e verificada. Reinicie para concluir a atualização."), "Atualização pronta", "Reiniciar agora", "Depois")
    } else {
        (
            format!(
                "Omnory {version} has been downloaded and verified. Restart to finish updating."
            ),
            "Update ready",
            "Restart now",
            "Later",
        )
    }
}

pub fn setup<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let configured = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|value| value.get("pubkey"))
        .and_then(|value| value.as_str())
        .is_some_and(|key| !key.trim().is_empty());
    if !configured || cfg!(debug_assertions) {
        return Ok(());
    }
    app.handle()
        .plugin(tauri_plugin_updater::Builder::new().build())?;
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = check(handle).await {
            eprintln!("omnory update check failed: {error}");
        }
    });
    Ok(())
}

async fn check<R: Runtime>(app: AppHandle<R>) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let version = update.version.clone();
    update.download_and_install(|_, _| {}, || {}).await?;
    let handle = app.clone();
    let (message, title, restart, later) =
        update_text(PORTUGUESE.load(Ordering::Relaxed), &version);
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(
            restart.to_string(),
            later.to_string(),
        ))
        .show(move |restart| {
            if restart {
                handle.restart();
            }
        });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{set_ui_locale, update_text};

    #[test]
    fn native_update_dialog_supports_both_locales() {
        let pt = update_text(true, "2.0");
        let en = update_text(false, "2.0");
        assert!(pt.0.contains("2.0"));
        assert!(en.0.contains("2.0"));
        assert_eq!(pt.1, "Atualização pronta");
        assert_eq!(en.1, "Update ready");
        assert!(set_ui_locale("fr-FR".into()).is_err());
    }
}
