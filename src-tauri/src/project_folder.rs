//! User-selected project directories only. No caller-supplied filesystem paths.
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
use tauri_plugin_dialog::DialogExt;

const NAME: &str = "api-studio.project.json";
const MAX_BYTES: usize = 10 * 1024 * 1024;

fn read_project(dir: &Path) -> Result<String, String> {
    let path = dir.join(NAME);
    let meta = fs::symlink_metadata(&path).map_err(|_| "Project file does not exist or cannot be read.")?;
    if !meta.file_type().is_file() || meta.len() > MAX_BYTES as u64 {
        return Err("Project must be a regular file of at most 10 MiB.".into());
    }
    let file = File::open(&path).map_err(|_| "Unable to open project file.")?;
    let mut bytes = Vec::new();
    file.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes).map_err(|_| "Unable to read project file.")?;
    if bytes.len() > MAX_BYTES { return Err("Project file is too large.".into()); }
    String::from_utf8(bytes).map_err(|_| "Project file is not valid UTF-8.".into())
}

fn create_project(dir: &Path, payload: &str) -> Result<(), String> {
    if payload.is_empty() || payload.len() > MAX_BYTES { return Err("Invalid project size.".into()); }
    let json: serde_json::Value = serde_json::from_str(payload).map_err(|_| "Invalid project JSON.")?;
    if json.get("format").and_then(|v| v.as_str()) != Some("api-studio-project") ||
       json.get("version").and_then(|v| v.as_u64()) != Some(1) ||
       ["collections", "folders", "environments", "scenarios"].iter().any(|k| !json.get(*k).is_some_and(|v| v.is_array())) ||
       json.as_object().is_none_or(|o| o.len() != 6) {
        return Err("Invalid project envelope.".into());
    }
    // Stage a complete file in the same directory, then publish by hard-link.
    // hard_link fails if destination exists (including symlinks); no overwrite.
    // Filesystems without hard-link support fail safely; JSON download remains available.
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "Unable to stage project file.")?;
    temp.write_all(payload.as_bytes()).map_err(|_| "Unable to write project file.")?;
    temp.as_file().sync_all().map_err(|_| "Unable to flush project file.")?;
    fs::hard_link(temp.path(), dir.join(NAME)).map_err(|_| "Project file already exists or this folder does not support safe creation.")?;
    Ok(())
}

#[tauri::command]
pub async fn open_project_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let Some(folder) = app.dialog().file().blocking_pick_folder() else { return Ok(None); };
    let dir = folder.into_path().map_err(|_| "Select a local project folder.")?;
    read_project(&dir).map(Some)
}

#[tauri::command]
pub async fn create_project_in_folder(app: tauri::AppHandle, payload: String) -> Result<bool, String> {
    if payload.len() > MAX_BYTES { return Err("Project file is too large.".into()); }
    let Some(folder) = app.dialog().file().blocking_pick_folder() else { return Ok(false); };
    let dir = folder.into_path().map_err(|_| "Select a local project folder.")?;
    create_project(&dir, &payload)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    const PROJECT: &str = r#"{"format":"api-studio-project","version":1,"collections":[],"folders":[],"environments":[],"scenarios":[]}"#;
    #[test]
    fn creates_and_reopens_exact_utf8_bytes() {
        let d = tempfile::tempdir().unwrap();
        create_project(d.path(), PROJECT).unwrap();
        assert_eq!(read_project(d.path()).unwrap(), PROJECT);
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    }
    #[test]
    fn existing_file_is_never_replaced() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(NAME), "existing").unwrap();
        assert!(create_project(d.path(), PROJECT).is_err());
        assert_eq!(fs::read_to_string(d.path().join(NAME)).unwrap(), "existing");
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 1);
    }
    #[test]
    fn rejects_invalid_payload_and_missing_or_oversized_file() {
        let d = tempfile::tempdir().unwrap();
        assert!(read_project(d.path()).is_err());
        assert!(create_project(d.path(), "{}").is_err());
        assert!(create_project(d.path(), &"x".repeat(MAX_BYTES+1)).is_err());
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 0);
        fs::write(d.path().join(NAME), vec![0; MAX_BYTES+1]).unwrap();
        assert!(read_project(d.path()).is_err());
    }
    #[test]
    fn rejects_invalid_utf8_and_directory() {
        let d = tempfile::tempdir().unwrap();
        fs::write(d.path().join(NAME), [0xff]).unwrap();
        assert!(read_project(d.path()).is_err());
        fs::remove_file(d.path().join(NAME)).unwrap();
        fs::create_dir(d.path().join(NAME)).unwrap();
        assert!(read_project(d.path()).is_err());
        assert!(create_project(d.path(), PROJECT).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn rejects_symlink_and_preserves_target() {
        let d = tempfile::tempdir().unwrap();
        let target = d.path().join("target");
        fs::write(&target, "private").unwrap();
        std::os::unix::fs::symlink(&target, d.path().join(NAME)).unwrap();
        assert!(read_project(d.path()).is_err());
        assert!(create_project(d.path(), PROJECT).is_err());
        assert_eq!(fs::read_to_string(target).unwrap(), "private");
    }
}
