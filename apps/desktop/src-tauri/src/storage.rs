use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Manager, State};

const STORES: [&str; 8] = [
    "system",
    "meta",
    "blocks",
    "placements",
    "connectors",
    "revisions",
    "assets",
    "assetData",
];
const MAX_BLOB: usize = 512 * 1024 * 1024 + 4096;

#[derive(Clone)]
pub struct LocalStore(Arc<Mutex<Connection>>);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    store: String,
    key: Option<String>,
    index: Option<String>,
    value: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Row {
    store: String,
    key: String,
    value: Value,
    blob: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
pub enum Mutation {
    Put { row: Row },
    Add { row: Row },
    Delete { store: String, key: String },
    Clear { store: String },
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: i64,
    rows: Vec<Row>,
}

fn valid_store(store: &str) -> Result<(), String> {
    if STORES.contains(&store) {
        Ok(())
    } else {
        Err("invalid store".into())
    }
}

impl LocalStore {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| "storage directory unavailable")?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700))
                    .map_err(|_| "storage permissions unavailable")?;
            }
        }
        let connection = Connection::open(path).map_err(|_| "database unavailable")?;
        connection
            .busy_timeout(Duration::from_secs(5))
            .map_err(|_| "database busy timeout failed")?;
        connection.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA trusted_schema=OFF;
            CREATE TABLE IF NOT EXISTS records (store TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, data BLOB, PRIMARY KEY(store,key));
            CREATE TABLE IF NOT EXISTS generation (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
            INSERT OR IGNORE INTO generation VALUES(1,0);
            CREATE INDEX IF NOT EXISTS asset_lookup ON records(store,json_extract(value,'$.lookup'));
            CREATE INDEX IF NOT EXISTS revision_block ON records(store,json_extract(value,'$.blockId'));").map_err(|_| "database schema unavailable")?;
        let check: String = connection
            .query_row("PRAGMA quick_check", [], |r| r.get(0))
            .map_err(|_| "database integrity check failed")?;
        if check != "ok" {
            return Err("database integrity check failed".into());
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
                .map_err(|_| "database permissions unavailable")?;
        }
        Ok(Self(Arc::new(Mutex::new(connection))))
    }

    fn read(&self, queries: Vec<Query>) -> Result<Snapshot, String> {
        let mut conn = self.0.lock().map_err(|_| "storage lock unavailable")?;
        let tx = conn.transaction().map_err(|_| "storage read failed")?;
        let revision = tx
            .query_row("SELECT value FROM generation WHERE id=1", [], |r| r.get(0))
            .map_err(|_| "storage read failed")?;
        let mut rows = Vec::new();
        for query in queries {
            valid_store(&query.store)?;
            let (sql, filter) = match query.index.as_deref() {
                Some("lookup") if query.store == "assets" => ("SELECT key,value,data FROM records WHERE store=?1 AND json_extract(value,'$.lookup')=?2 ORDER BY key", query.value),
                Some("blockId") if query.store == "revisions" => ("SELECT key,value,data FROM records WHERE store=?1 AND json_extract(value,'$.blockId')=?2 ORDER BY key", query.value),
                Some(_) => return Err("invalid storage index".into()),
                None => ("SELECT key,value,data FROM records WHERE store=?1 AND (?2 IS NULL OR key=?2) ORDER BY key", query.key),
            };
            let mut statement = tx.prepare(sql).map_err(|_| "storage read failed")?;
            let records = statement
                .query_map(params![query.store, filter], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<Vec<u8>>>(2)?,
                    ))
                })
                .map_err(|_| "storage read failed")?;
            for record in records {
                let (key, value, data) = record.map_err(|_| "storage read failed")?;
                rows.push(Row {
                    store: query.store.clone(),
                    key,
                    value: serde_json::from_str(&value).map_err(|_| "storage record corrupted")?,
                    blob: data.map(|b| STANDARD.encode(b)),
                });
            }
        }
        tx.commit().map_err(|_| "storage read failed")?;
        Ok(Snapshot { revision, rows })
    }

    fn commit(
        &self,
        operations: Vec<Mutation>,
        expected_revision: Option<i64>,
    ) -> Result<(), String> {
        let mut conn = self.0.lock().map_err(|_| "storage lock unavailable")?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "storage write failed")?;
        if let Some(expected) = expected_revision {
            let revision: i64 = tx
                .query_row("SELECT value FROM generation WHERE id=1", [], |r| r.get(0))
                .map_err(|_| "storage read failed")?;
            if expected != revision {
                return Err("storage changed; retry operation".into());
            }
        }
        let checkpoint = operations.iter().any(|op| matches!(op, Mutation::Put { row } if row.store == "system" && row.key == "keyring"));
        for op in operations {
            let add = matches!(op, Mutation::Add { .. });
            match op {
                Mutation::Put { row } | Mutation::Add { row } => {
                    valid_store(&row.store)?;
                    if row.key.is_empty() || row.key.len() > 512 {
                        return Err("invalid record key".into());
                    }
                    let data = row
                        .blob
                        .map(|b| {
                            if b.len() > MAX_BLOB * 4 / 3 + 4 {
                                return Err("attachment too large".to_string());
                            }
                            STANDARD
                                .decode(b)
                                .map_err(|_| "invalid attachment".to_string())
                        })
                        .transpose()?;
                    if data.is_some() && row.store != "assetData" {
                        return Err("invalid attachment store".into());
                    }
                    let value = serde_json::to_string(&row.value).map_err(|_| "invalid record")?;
                    // Add must reject collisions; put may replace an existing record.
                    let sql = if add {
                        "INSERT INTO records(store,key,value,data) VALUES(?1,?2,?3,?4)"
                    } else {
                        "INSERT INTO records(store,key,value,data) VALUES(?1,?2,?3,?4) ON CONFLICT(store,key) DO UPDATE SET value=excluded.value,data=excluded.data"
                    };
                    tx.execute(sql, params![row.store, row.key, value, data])
                        .map_err(|_| "storage write rejected")?;
                }
                Mutation::Delete { store, key } => {
                    valid_store(&store)?;
                    tx.execute(
                        "DELETE FROM records WHERE store=?1 AND key=?2",
                        params![store, key],
                    )
                    .map_err(|_| "storage delete failed")?;
                }
                Mutation::Clear { store } => {
                    valid_store(&store)?;
                    tx.execute("DELETE FROM records WHERE store=?1", params![store])
                        .map_err(|_| "storage clear failed")?;
                }
            }
        }
        tx.execute("UPDATE generation SET value=value+1 WHERE id=1", [])
            .map_err(|_| "storage generation failed")?;
        tx.commit()
            .map_err(|_| "storage commit failed".to_string())?;
        if checkpoint {
            // The committed keyring is authoritative even if checkpoint is temporarily busy.
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)");
        }
        Ok(())
    }
}

pub struct StorageRegistry {
    root: std::path::PathBuf,
    stores: Mutex<HashMap<String, LocalStore>>,
}

impl StorageRegistry {
    fn get(&self, namespace: &str) -> Result<LocalStore, String> {
        let valid_uuid = namespace.len() == 36
            && namespace.bytes().enumerate().all(|(i, b)| {
                if [8, 13, 18, 23].contains(&i) {
                    b == b'-'
                } else {
                    b.is_ascii_hexdigit()
                }
            });
        if namespace != "default" && namespace != "catalog" && !valid_uuid {
            return Err("invalid workspace".into());
        }
        let mut stores = self
            .stores
            .lock()
            .map_err(|_| "workspace lock unavailable")?;
        if let Some(store) = stores.get(namespace) {
            return Ok(store.clone());
        }
        if stores.len() >= 32 {
            let idle = stores
                .iter()
                .find(|(_, store)| Arc::strong_count(&store.0) == 1)
                .map(|(id, _)| id.clone());
            if let Some(id) = idle {
                stores.remove(&id);
            }
        }
        let path = match namespace {
            "default" => self.root.join("omnory.sqlite"),
            "catalog" => self.root.join("catalog.sqlite"),
            _ => self
                .root
                .join("spaces")
                .join(namespace)
                .join("omnory.sqlite"),
        };
        let store = LocalStore::open(&path)?;
        stores.insert(namespace.into(), store.clone());
        Ok(store)
    }
}

pub fn setup(app: &tauri::App) -> Result<(), String> {
    let root = if std::env::var_os("OMNORY_SMOKE").is_some() {
        std::env::var_os("OMNORY_SMOKE_DATA_DIR").map(std::path::PathBuf::from)
    } else {
        None
    };
    let root = match root {
        Some(root) => root,
        None => app
            .path()
            .app_data_dir()
            .map_err(|_| "app data directory unavailable")?,
    };
    app.manage(Arc::new(StorageRegistry {
        root: root.join("workspace"),
        stores: Mutex::new(HashMap::new()),
    }));
    Ok(())
}

#[tauri::command]
pub async fn storage_read(
    state: State<'_, Arc<StorageRegistry>>,
    queries: Vec<Query>,
    namespace: Option<String>,
) -> Result<Snapshot, String> {
    if queries.len() > 128 {
        return Err("too many read queries".into());
    }
    let storage = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        storage
            .get(namespace.as_deref().unwrap_or("default"))?
            .read(queries)
    })
    .await
    .map_err(|_| "storage task failed")?
}

#[tauri::command]
pub async fn storage_commit(
    state: State<'_, Arc<StorageRegistry>>,
    operations: Vec<Mutation>,
    expected_revision: Option<i64>,
    namespace: Option<String>,
) -> Result<(), String> {
    if operations.len() > 1_000_000 {
        return Err("too many mutations".into());
    }
    let storage = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        storage
            .get(namespace.as_deref().unwrap_or("default"))?
            .commit(operations, expected_revision)
    })
    .await
    .map_err(|_| "storage task failed")?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn put(store: &str, key: &str, value: Value) -> Mutation {
        Mutation::Put {
            row: Row {
                store: store.into(),
                key: key.into(),
                value,
                blob: None,
            },
        }
    }
    fn query(store: &str) -> Query {
        Query {
            store: store.into(),
            key: None,
            index: None,
            value: None,
        }
    }
    fn path() -> std::path::PathBuf {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        std::env::temp_dir()
            .join(format!(
                "omnory-sqlite-{}-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_nanos()
            ))
            .join("workspace.sqlite")
    }
    #[test]
    fn persists_files_and_content_after_reopening_without_a_browser() -> Result<(), String> {
        let path = path();
        let store = LocalStore::open(&path)?;
        store.commit(
            vec![
                put("blocks", "b1", serde_json::json!({"v":"offline"})),
                Mutation::Put {
                    row: Row {
                        store: "assetData".into(),
                        key: "a1".into(),
                        value: serde_json::json!({"sealed":true}),
                        blob: Some(STANDARD.encode([0, 1, 255])),
                    },
                },
            ],
            Some(0),
        )?;
        drop(store);
        let reopened = LocalStore::open(&path)?;
        let snapshot = reopened.read(vec![query("blocks"), query("assetData")])?;
        assert_eq!(snapshot.rows.len(), 2);
        assert_eq!(snapshot.rows[1].blob, Some(STANDARD.encode([0, 1, 255])));
        drop(reopened);
        std::fs::remove_dir_all(path.parent().ok_or("no parent")?).map_err(|e| e.to_string())?;
        Ok(())
    }
    #[test]
    fn rolls_back_every_mutation_on_collision_and_rejects_stale_writes() -> Result<(), String> {
        let path = path();
        let store = LocalStore::open(&path)?;
        store.commit(vec![put("blocks", "original", Value::Bool(true))], Some(0))?;
        let failed = store.commit(
            vec![
                Mutation::Clear {
                    store: "blocks".into(),
                },
                put("blocks", "new", Value::Null),
                Mutation::Add {
                    row: Row {
                        store: "blocks".into(),
                        key: "new".into(),
                        value: Value::Null,
                        blob: None,
                    },
                },
            ],
            Some(1),
        );
        assert!(failed.is_err());
        let snapshot = store.read(vec![query("blocks")])?;
        assert_eq!(snapshot.revision, 1);
        assert_eq!(snapshot.rows[0].key, "original");
        assert!(store
            .commit(vec![put("blocks", "stale", Value::Null)], Some(0))
            .is_err());
        assert!(store
            .commit(vec![put("../../outside", "x", Value::Null)], None)
            .is_err());
        drop(store);
        std::fs::remove_dir_all(path.parent().ok_or("no parent")?).map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod workspace_tests {
    use super::*;
    #[test]
    fn namespaces_are_isolated_and_paths_are_not_accepted() -> Result<(), String> {
        let root = std::env::temp_dir().join(format!(
            "omnory-namespaces-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let registry = StorageRegistry {
            root: root.clone(),
            stores: Mutex::new(HashMap::new()),
        };
        let a = registry.get("default")?;
        let b = registry.get("12345678-1234-4321-8765-123456789abc")?;
        a.commit(
            vec![Mutation::Put {
                row: Row {
                    store: "meta".into(),
                    key: "identity".into(),
                    value: Value::String("work".into()),
                    blob: None,
                },
            }],
            None,
        )?;
        assert_eq!(
            b.read(vec![Query {
                store: "meta".into(),
                key: None,
                index: None,
                value: None
            }])?
            .rows
            .len(),
            0
        );
        assert!(registry.get("../../escape").is_err());
        assert!(registry.get("/absolute").is_err());
        drop(a);
        drop(b);
        drop(registry);
        std::fs::remove_dir_all(root).map_err(|e| e.to_string())?;
        Ok(())
    }
}
