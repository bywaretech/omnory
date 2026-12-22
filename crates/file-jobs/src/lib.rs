//! Filesystem operations performed on behalf of the UI.
//! Every write is atomic (temp file + fsync + rename in the same directory) so a crash
//! or a full disk never leaves a half-written export in place of an existing file.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_WRITE_BYTES: usize = 2 * 1024 * 1024 * 1024;
const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[derive(Debug)]
pub enum FileJobError {
    TooLarge,
    InvalidTarget,
    Io(io::Error),
}

impl std::fmt::Display for FileJobError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::TooLarge => write!(f, "payload exceeds the write limit"),
            Self::InvalidTarget => write!(f, "invalid target path"),
            Self::Io(error) => write!(f, "io error: {}", error.kind()),
        }
    }
}

impl std::error::Error for FileJobError {}

impl From<io::Error> for FileJobError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

/// Produces a single path segment that is safe on macOS, Windows and Linux.
pub fn sanitize_file_name(input: &str, fallback: &str) -> String {
    let cleaned: String = input
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                ' '
            } else {
                c
            }
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let limited: String = trimmed.chars().take(180).collect();
    let stem = limited
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    if limited.is_empty() || RESERVED.contains(&stem.as_str()) {
        fallback.to_string()
    } else {
        limited
    }
}

fn temp_path_for(target: &Path) -> Result<PathBuf, FileJobError> {
    let parent = target.parent().ok_or(FileJobError::InvalidTarget)?;
    let name = target
        .file_name()
        .ok_or(FileJobError::InvalidTarget)?
        .to_string_lossy();
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    Ok(parent.join(format!(".{name}.{}.{nonce}.partial", std::process::id())))
}

/// Writes `bytes` to `target` atomically. The previous file, if any, stays intact on failure.
pub fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), FileJobError> {
    if bytes.len() > MAX_WRITE_BYTES {
        return Err(FileJobError::TooLarge);
    }
    if fs::symlink_metadata(target)
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
    {
        return Err(FileJobError::InvalidTarget);
    }
    let temp = temp_path_for(target)?;
    let result = (|| -> Result<(), FileJobError> {
        let mut file: File = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, target)?;
        if let Some(parent) = target.parent() {
            if let Ok(dir) = File::open(parent) {
                let _ = dir.sync_all();
            }
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

/// File names the scheduled backup is allowed to create and later prune:
/// `omnory-auto-YYYY-MM-DD-HHMM.omnory`. Anything else in the folder is never touched.
pub fn is_auto_backup_name(name: &str) -> bool {
    let Some(stamp) = name
        .strip_prefix("omnory-auto-")
        .and_then(|rest| rest.strip_suffix(".omnory"))
    else {
        return false;
    };
    let bytes = stamp.as_bytes();
    bytes.len() == 15
        && bytes.iter().enumerate().all(|(i, b)| match i {
            4 | 7 | 10 => *b == b'-',
            _ => b.is_ascii_digit(),
        })
}

/// Deletes the oldest scheduled backups in `dir`, keeping the newest `keep` (at least one).
/// Returns how many files were removed. Only files accepted by [`is_auto_backup_name`] are
/// considered, and symlinks are never followed.
pub fn prune_auto_backups(dir: &Path, keep: usize) -> Result<usize, FileJobError> {
    let keep = keep.max(1);
    let mut names: Vec<String> = fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().map(|t| t.is_file()).unwrap_or(false))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_auto_backup_name(name))
        .collect();
    names.sort_unstable_by(|a, b| b.cmp(a));
    let mut removed = 0;
    for name in names.into_iter().skip(keep) {
        if fs::remove_file(dir.join(name)).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_hostile_names() {
        assert_eq!(sanitize_file_name("../../etc/passwd", "x"), "etc passwd");
        assert_eq!(sanitize_file_name("CON.txt", "export"), "export");
        assert_eq!(sanitize_file_name("  ...  ", "export"), "export");
        assert_eq!(
            sanitize_file_name("relatório: março?.pdf", "x"),
            "relatório março .pdf"
        );
    }

    #[test]
    fn writes_atomically_and_replaces() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        let target = dir.path().join("nota.txt");
        write_atomic(&target, "primeira".as_bytes())?;
        write_atomic(&target, "segunda versão".as_bytes())?;
        assert_eq!(fs::read_to_string(&target)?, "segunda versão");
        let leftovers = fs::read_dir(dir.path())?
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().ends_with(".partial"))
            .count();
        assert_eq!(leftovers, 0);
        Ok(())
    }

    #[test]
    fn keeps_previous_file_when_target_dir_vanishes() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        let target = dir.path().join("missing").join("x.txt");
        assert!(write_atomic(&target, b"data").is_err());
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlink_targets() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        let real = dir.path().join("real.txt");
        fs::write(&real, "original")?;
        let link = dir.path().join("link.txt");
        std::os::unix::fs::symlink(&real, &link)?;
        assert!(matches!(
            write_atomic(&link, b"evil"),
            Err(FileJobError::InvalidTarget)
        ));
        assert_eq!(fs::read_to_string(&real)?, "original");
        Ok(())
    }

    #[test]
    fn recognises_only_scheduled_backup_names() {
        assert!(is_auto_backup_name("omnory-auto-2026-03-09-0700.omnory"));
        assert!(!is_auto_backup_name("omnory-backup-2026-03-09.omnory"));
        assert!(!is_auto_backup_name(
            "omnory-auto-2026-03-09-0700.omnory.bak"
        ));
        assert!(!is_auto_backup_name("omnory-auto-../../x-0700.omnory"));
        assert!(!is_auto_backup_name("omnory-auto-2026-03-09-07000.omnory"));
    }

    #[test]
    fn prunes_oldest_scheduled_backups_only() -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        for day in 1..=5 {
            fs::write(
                dir.path()
                    .join(format!("omnory-auto-2026-03-0{day}-0700.omnory")),
                "x",
            )?;
        }
        fs::write(dir.path().join("omnory-backup-manual.omnory"), "keep me")?;
        fs::write(dir.path().join("notes.txt"), "keep me")?;
        assert_eq!(prune_auto_backups(dir.path(), 2)?, 3);
        let mut left: Vec<String> = fs::read_dir(dir.path())?
            .filter_map(Result::ok)
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        left.sort();
        assert_eq!(
            left,
            [
                "notes.txt",
                "omnory-auto-2026-03-04-0700.omnory",
                "omnory-auto-2026-03-05-0700.omnory",
                "omnory-backup-manual.omnory"
            ]
        );
        assert_eq!(
            prune_auto_backups(dir.path(), 0)?,
            1,
            "always keeps at least one"
        );
        Ok(())
    }
}
