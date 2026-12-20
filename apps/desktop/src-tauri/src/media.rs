//! Linux WebKitGTK ships with media capture disabled. Voice notes need the
//! microphone only, so audio-only requests are allowed and everything else
//! keeps WebKit's default decision.

#[cfg(target_os = "linux")]
pub fn enable_microphone(window: &tauri::WebviewWindow) {
    use webkit2gtk::glib::object::Cast;
    use webkit2gtk::{
        PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
        UserMediaPermissionRequestExt, WebViewExt,
    };
    let _ = window.with_webview(|webview| {
        let view = webview.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
        }
        view.connect_permission_request(|_, request| {
            let Some(media) = request.downcast_ref::<UserMediaPermissionRequest>() else {
                return false;
            };
            if media.is_for_audio_device() && !media.is_for_video_device() {
                request.allow();
                return true;
            }
            false
        });
    });
}

#[cfg(not(target_os = "linux"))]
pub fn enable_microphone(_window: &tauri::WebviewWindow) {}
