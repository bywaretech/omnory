//! Native smoke test: `OMNORY_SMOKE=1 omnory-desktop` exits 0 once the bundled UI
//! has booted inside the system WebView, or 1 after a timeout.

use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const PROBE: &str = r#"
if (document.querySelector('.workspace[data-storage="sqlite"]') && !window.__omnorySmokeRunning) {
  window.__omnorySmokeRunning = true;
  (async () => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    await invoke('storage_commit', { operations: [{ op: 'put', row: { store: 'meta', key: 'native-smoke', value: {id:'native-smoke',v:'roundtrip'} } }], expectedRevision: null });
    const snapshot = await invoke('storage_read', { queries: [{ store: 'meta', key: 'native-smoke' }] });
    if (snapshot.rows[0]?.value?.v !== 'roundtrip') throw new Error('native storage roundtrip failed');
    await invoke('storage_commit', { operations: [{ op: 'delete', store: 'meta', key: 'native-smoke' }], expectedRevision: null });
    const namespace = '12345678-1234-4321-8765-123456789abc';
    await invoke('storage_commit', { namespace, operations: [{ op: 'put', row: { store: 'meta', key: 'space-smoke', value: {id:'space-smoke',v:'isolated'} } }], expectedRevision: null });
    const scoped = await invoke('storage_read', { namespace, queries: [{ store: 'meta', key: 'space-smoke' }] });
    const original = await invoke('storage_read', { queries: [{ store: 'meta', key: 'space-smoke' }] });
    if (scoped.rows[0]?.value?.v !== 'isolated' || original.rows.length !== 0) throw new Error('workspace storage isolation failed');
    await invoke('storage_commit', { namespace, operations: [{ op: 'delete', store: 'meta', key: 'space-smoke' }], expectedRevision: null });
    const report = {};
    try {
      const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(1), { name: 'Ed25519' }, false, ['verify']);
      report.ed25519 = Boolean(key);
    } catch { report.ed25519 = false; }
    report.notification = typeof Notification !== 'undefined';
    report.mediaRecorder = typeof MediaRecorder !== 'undefined';
    report.getUserMedia = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    report.containerQueries = CSS.supports('container-type', 'inline-size');
    report.colorMix = CSS.supports('color', 'color-mix(in srgb, red 50%, blue)');
    report.dialog = typeof HTMLDialogElement !== 'undefined';
    report.compressionStream = typeof CompressionStream !== 'undefined';
    report.offscreenCanvas = typeof OffscreenCanvas !== 'undefined';
    report.worker = typeof Worker !== 'undefined';
    report.indexedDb160mb = await (async () => { try { const db = await new Promise((ok, no) => { const r = indexedDB.open('omnory-smoke', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); const put = new Promise((ok, no) => { const t = db.transaction('f', 'readwrite'); t.objectStore('f').put({ bytes: new Uint8Array(160 * 1024 * 1024).buffer }, 'k'); t.oncomplete = ok; t.onerror = () => no(t.error); }); await put; const size = await new Promise((ok, no) => { const r = db.transaction('f').objectStore('f').get('k'); r.onsuccess = () => ok(r.result.bytes.byteLength); r.onerror = () => no(r.error); }); db.close(); indexedDB.deleteDatabase('omnory-smoke'); return size === 160 * 1024 * 1024; } catch { return false; } })();
    report.cacheApi = await (async () => { try { const c = await caches.open('omnory-smoke'); await c.put('/smoke', new Response('ok')); const hit = await c.match('/smoke'); await caches.delete('omnory-smoke'); return (await hit.text()) === 'ok'; } catch { return false; } })();
    report.wasm = typeof WebAssembly !== 'undefined';
    report.localStorage = (() => { try { localStorage.setItem('omnory-smoke', '1'); localStorage.removeItem('omnory-smoke'); return true; } catch { return false; } })();
    report.secure = window.isSecureContext;
    report.dataTransfer = typeof DataTransfer !== 'undefined';
    report.nativeNotify = await invoke('notify', { title: ' ', body: '' }).then(() => 'unexpected', (e) => String(e).includes('empty title') ? 'wired' : String(e).slice(0, 60));
    report.legalBundled = (await fetch('/legal/termos.html')).ok;
    const waitFor = async (read) => {
      for (let i = 0; i < 100; i++) {
        const value = read();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      throw new Error('native UI assertion timed out');
    };
    const button = label => [...document.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === label);
    const closeDialog = async () => {
      const dialog = document.querySelector('dialog[open]');
      if (!dialog) throw new Error('dialog missing');
      dialog.dispatchEvent(new Event('cancel', { bubbles: false, cancelable: true }));
      await waitFor(() => !document.querySelector('dialog[open]'));
    };
    for (const [locale, settings, apps, heading] of [
      ['en-US', 'Settings', 'Miniapps', 'What shall we create?'],
      ['pt-BR', 'Configurações', 'Miniaplicativos', 'O que vamos criar?']
    ]) {
      const openSettings = button('Settings') || button('Configurações');
      if (!openSettings) throw new Error('settings unavailable in native app');
      openSettings.click();
      const select = await waitFor(() => document.querySelector('#panel-general select'));
      select.value = locale;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await waitFor(() => document.documentElement.lang === locale && document.querySelector('dialog[open]')?.textContent.includes(settings));
      await closeDialog();
      await waitFor(() => button(apps));
      button(apps).click();
      await waitFor(() => [...document.querySelectorAll('h2')].some(el => el.textContent === heading));
      if (document.querySelectorAll('.miniapp-tile').length !== 12) throw new Error('native app library incomplete');
      await closeDialog();
    }
    if ('__SMOKE_ACCOUNT__' === 'true') {
      button('Configurações').click();
      const accountTab = await waitFor(() => document.querySelector('#tab-account'));
      accountTab.click();
      const tabs = await waitFor(() => document.querySelectorAll('.account-auth-tabs [role="tab"]').length === 2 && document.querySelectorAll('.account-auth-tabs [role="tab"]'));
      tabs[1].click();
      await waitFor(() => document.querySelector('input[autocomplete="name"]') && document.querySelector('.profile-photo-row input[type="file"]'));
      tabs[0].click();
      await waitFor(() => !document.querySelector('input[autocomplete="name"]') && document.querySelector('input[type="email"]'));
      report.accountUi = true;
      const health = await fetch('http://127.0.0.1:8787/v1/health');
      if (!health.ok) throw new Error('native API health failed');
      report.apiReachable = true;
      Object.defineProperty(navigator, 'webdriver', { configurable: true, value: true });
      tabs[1].click();
      const name = await waitFor(() => document.querySelector('input[autocomplete="name"]'));
      const setInput = (input, value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      setInput(name, 'Native Audit');
      const email = 'native-audit-' + Date.now() + '@example.com';
      setInput(document.querySelector('input[type="email"]'), email);
      document.querySelector('.account-auth-form button[type="submit"]').click();
      const code = await waitFor(() => document.querySelector('.account-code'));
      const mailbox = await fetch('http://127.0.0.1:8787/v1/dev/mailbox?email=' + encodeURIComponent(email)).then(res => res.json());
      if (!mailbox.code) throw new Error('native verification email missing');
      setInput(code, mailbox.code);
      document.querySelector('.account-auth-form button[type="submit"]').click();
      await waitFor(() => document.querySelector('#panel-account')?.textContent.includes(email) && !document.querySelector('.account-auth-form'));
      report.accountSignup = true;
      await closeDialog();
    }
    report.uiLocaleRoundtrip = true;
    await invoke('set_ui_locale', { locale: 'en-US' });
    const badLocale = await invoke('set_ui_locale', { locale: 'invalid' }).then(() => false, () => true);
    if (!badLocale) throw new Error('native locale boundary accepted invalid value');
    report.nativeLocale = true;
    report.ua = navigator.userAgent.slice(0, 120);
    location.hash = 'omnory-ready:' + encodeURIComponent(JSON.stringify(report));
  })().catch(error => { location.hash = 'omnory-smoke-failed:' + encodeURIComponent(String(error)); });
}
"#;

pub fn spawn(app: AppHandle) {
    let probe = PROBE.replace(
        "__SMOKE_ACCOUNT__",
        if std::env::var_os("OMNORY_SMOKE_ACCOUNT").is_some() {
            "true"
        } else {
            "false"
        },
    );
    std::thread::spawn(move || {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(45) {
            std::thread::sleep(Duration::from_millis(500));
            let Some(window) = app.get_webview_window("main") else {
                continue;
            };
            let _ = window.eval(&probe);
            let fragment = window
                .url()
                .ok()
                .and_then(|url| url.fragment().map(str::to_owned))
                .unwrap_or_default();
            if let Some(error) = fragment.strip_prefix("omnory-smoke-failed:") {
                eprintln!(
                    "SMOKE FAIL: {}",
                    percent_encoding::percent_decode_str(error).decode_utf8_lossy()
                );
                app.exit(1);
                return;
            }
            if let Some(report) = fragment.strip_prefix("omnory-ready") {
                println!(
                    "SMOKE OK: UI ready after {} ms",
                    started.elapsed().as_millis()
                );
                if let Some(encoded) = report.strip_prefix(':') {
                    let decoded = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
                    println!("SMOKE CAPABILITIES: {decoded}");
                }
                app.exit(0);
                return;
            }
        }
        eprintln!("SMOKE FAIL: UI did not become ready");
        app.exit(1);
    });
}
