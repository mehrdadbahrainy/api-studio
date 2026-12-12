use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Mutex;
use tempfile::NamedTempFile;

// Serialize workspace filesystem operations within the running application.
pub static WORKSPACE_IO: Mutex<()> = Mutex::new(());

pub(crate) fn stage(dir: &Path, bytes: &[u8]) -> Result<NamedTempFile, String> {
    let mut file = NamedTempFile::new_in(dir).map_err(|_| "Cannot stage workspace file.")?;
    file.write_all(bytes).map_err(|_| "Workspace write failed.")?;
    file.as_file().sync_all().map_err(|_| "Workspace sync failed.")?;
    Ok(file)
}

pub fn read_bounded(path: &Path, limit: usize) -> Result<Vec<u8>, String> {
    let file = File::open(path).map_err(|_| "Cannot read workspace file.")?;
    let meta = file.metadata().map_err(|_| "Cannot inspect workspace file.")?;
    if !meta.is_file() || meta.len() > limit as u64 {
        return Err("Workspace file is invalid or oversized.".into());
    }
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1).read_to_end(&mut bytes).map_err(|_| "Workspace read failed.")?;
    if bytes.len() > limit { return Err("Workspace file is oversized.".into()); }
    Ok(bytes)
}

/** The primary is never removed before replacement. A staged, synced backup
 * is published first, then the new primary is atomically replaced. Named
 * temporary files clean themselves up on failure. No plaintext is staged
 * by either vault caller. */
pub fn replace_with_backup(primary: &Path, backup: &Path, bytes: &[u8], limit: usize) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() > limit { return Err("Invalid workspace storage size.".into()); }
    let dir = primary.parent().ok_or("Missing workspace directory.")?;
    fs::create_dir_all(dir).map_err(|_| "Cannot create workspace directory.")?;
    let next = stage(dir, bytes)?;
    if primary.exists() {
        let old = read_bounded(primary, limit)?;
        stage(dir, &old)?.persist(backup).map_err(|_| "Workspace backup commit failed.")?;
    }
    next.persist(primary).map_err(|_| "Workspace commit failed.")?;
    Ok(())
}

pub fn replace_marker(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Missing workspace directory.")?;
    fs::create_dir_all(dir).map_err(|_| "Cannot create workspace directory.")?;
    stage(dir, bytes)?.persist(path).map_err(|_| "Cannot record passphrase preference.")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replaces_primary_and_preserves_previous_complete_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("primary");
        let b = dir.path().join("backup");
        replace_with_backup(&p,&b,b"first",100).unwrap();
        replace_with_backup(&p,&b,b"second",100).unwrap();
        assert_eq!(fs::read(&p).unwrap(),b"second");
        assert_eq!(fs::read(&b).unwrap(),b"first");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(),2);
    }
    #[test]
    fn failed_backup_publication_keeps_primary_and_cleans_stage() {
        let dir=tempfile::tempdir().unwrap();
        let p=dir.path().join("primary");
        let b=dir.path().join("backup");
        fs::write(&p,b"original").unwrap();fs::create_dir(&b).unwrap();
        assert!(replace_with_backup(&p,&b,b"next",100).is_err());
        assert_eq!(fs::read(&p).unwrap(),b"original");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(),2);
    }
    #[test]
    fn invalid_or_oversized_input_and_old_file_never_overwrite_primary() {
        let dir=tempfile::tempdir().unwrap();
        let p=dir.path().join("primary");let b=dir.path().join("backup");
        fs::write(&p,b"original").unwrap();
        assert!(replace_with_backup(&p,&b,b"",100).is_err());
        assert!(replace_with_backup(&p,&b,b"next",4).is_err());
        assert_eq!(fs::read(&p).unwrap(),b"original");assert!(!b.exists());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(),1);
    }
    #[test]
    fn absent_primary_retains_recovery_backup_and_marker_is_replaceable() {
        let dir=tempfile::tempdir().unwrap();
        let p=dir.path().join("primary");let b=dir.path().join("backup");
        fs::write(&b,b"recovery").unwrap();
        replace_with_backup(&p,&b,b"new",100).unwrap();
        assert_eq!(fs::read(&b).unwrap(),b"recovery");
        let marker=dir.path().join("marker");
        replace_marker(&marker,b"one").unwrap();replace_marker(&marker,b"two").unwrap();
        assert_eq!(fs::read(marker).unwrap(),b"two");
    }
}
