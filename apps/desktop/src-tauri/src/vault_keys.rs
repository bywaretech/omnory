use base64::{engine::general_purpose::STANDARD, Engine};
use keyring::{Entry, Error};

const SERVICE: &str = "app.omnory.desktop.vault";

fn valid_workspace(id: &str) -> bool {
    id == "default"
        || (id.len() == 36
            && id.chars().enumerate().all(|(i, c)| {
                if [8, 13, 18, 23].contains(&i) {
                    c == '-'
                } else {
                    c.is_ascii_hexdigit()
                }
            }))
}

fn entry(workspace: &str) -> Result<Entry, String> {
    if !valid_workspace(workspace) {
        return Err("invalid workspace".into());
    }
    Entry::new(SERVICE, workspace).map_err(|error| error.to_string())
}

fn valid_key(key: &str) -> bool {
    key.len() <= 64
        && STANDARD
            .decode(key)
            .map(|bytes| bytes.len() == 32)
            .unwrap_or(false)
}

#[tauri::command]
pub fn vault_key_store(workspace: String, key: String) -> Result<(), String> {
    if !valid_key(&key) {
        return Err("invalid key".into());
    }
    entry(&workspace)?
        .set_password(&key)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn vault_key_load(workspace: String) -> Result<Option<String>, String> {
    match entry(&workspace)?.get_password() {
        Ok(key) if valid_key(&key) => Ok(Some(key)),
        Ok(_) | Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn vault_key_forget(workspace: String) -> Result<(), String> {
    match entry(&workspace)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_workspace_ids_and_32_byte_keys() {
        assert!(valid_workspace("default"));
        assert!(valid_workspace("12345678-1234-4321-8765-123456789abc"));
        assert!(!valid_workspace("../default"));
        assert!(!valid_workspace("12345678-1234-4321-8765-123456789abcd"));
        assert!(!valid_workspace("1234567801234-4321-8765-123456789abc"));
        assert!(valid_key(&STANDARD.encode([7u8; 32])));
        assert!(!valid_key(&STANDARD.encode([7u8; 16])));
        assert!(!valid_key("not base64!"));
    }
}
