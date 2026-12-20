fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "storage_read",
            "storage_commit",
            "save_file",
            "open_external",
            "set_capture_shortcut",
            "notify",
            "set_ui_locale",
            "vault_key_store",
            "vault_key_load",
            "vault_key_forget",
        ]),
    ))
    .unwrap_or_else(|error| panic!("tauri build failed: {error}"));
}
