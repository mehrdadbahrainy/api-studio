use std::{fs,io::ErrorKind,path::Path};
use crate::workspace_file;

const ENABLED: &[u8]=b"password-mode-v1";

/// Absence is the legacy system-mode representation. Unexpected file types,
/// unreadable files and malformed contents are errors, never system mode.
pub fn read_mode(path:&Path)->Result<bool,String>{
    match fs::symlink_metadata(path){
        Ok(meta) if meta.is_file() && !meta.file_type().is_symlink()=>{
            let bytes=workspace_file::read_bounded(path,ENABLED.len())?;
            if bytes==ENABLED {Ok(true)}else{Err("Invalid protection mode marker.".into())}
        }
        Ok(_)=>Err("Invalid protection mode marker.".into()),
        Err(error) if error.kind()==ErrorKind::NotFound=>Ok(false),
        Err(_)=>Err("Cannot inspect protection mode marker.".into()),
    }
}
pub fn write_mode(path:&Path,enabled:bool)->Result<(),String>{
    let previous=read_mode(path)?;
    if enabled==previous{return Ok(());}
    if enabled {workspace_file::replace_marker(path,ENABLED)}
    else {fs::remove_file(path).map_err(|_|"Cannot disable passphrase preference.".into())}
}

/// Delete only regular files, never directories or symlinks. Missing files
/// are safe on retry; inspection failures must not be mistaken for absence.
pub fn remove_copy(path:&Path)->Result<(),String>{
    match fs::symlink_metadata(path){
        Ok(meta) if meta.is_file()&&!meta.file_type().is_symlink()=>{
            fs::remove_file(path).map_err(|_|"Could not clear previous passwordless workspace.".into())
        }
        Ok(_)=>Err("Invalid passwordless workspace file.".into()),
        Err(error) if error.kind()==ErrorKind::NotFound=>Ok(()),
        Err(_)=>Err("Cannot inspect previous passwordless workspace.".into()),
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn legacy_absence_enable_disable_and_retry(){
        let dir=tempfile::tempdir().unwrap();let p=dir.path().join("marker");
        assert!(!read_mode(&p).unwrap());write_mode(&p,true).unwrap();assert!(read_mode(&p).unwrap());
        write_mode(&p,true).unwrap();write_mode(&p,false).unwrap();write_mode(&p,false).unwrap();
        assert!(!read_mode(&p).unwrap());
    }
    #[test]
    fn malformed_marker_never_changes_mode_or_overwrites_bytes(){
        let dir=tempfile::tempdir().unwrap();let p=dir.path().join("marker");
        fs::write(&p,b"bad").unwrap();
        assert!(read_mode(&p).is_err());assert!(write_mode(&p,true).is_err());assert!(write_mode(&p,false).is_err());
        assert_eq!(fs::read(&p).unwrap(),b"bad");
    }
    #[test]
    fn directory_obstruction_never_becomes_a_mode_or_is_removed(){
        let dir=tempfile::tempdir().unwrap();let p=dir.path().join("marker");
        fs::create_dir(&p).unwrap();fs::write(p.join("sentinel"),b"keep").unwrap();
        assert!(read_mode(&p).is_err());assert!(write_mode(&p,true).is_err());assert!(write_mode(&p,false).is_err());
        assert!(remove_copy(&p).is_err());assert_eq!(fs::read(p.join("sentinel")).unwrap(),b"keep");
    }
    #[test]
    fn cleanup_retry_preserves_other_files(){
        let dir=tempfile::tempdir().unwrap();let p=dir.path().join("old");let active=dir.path().join("active");
        fs::write(&p,b"old").unwrap();fs::write(&active,b"active").unwrap();
        remove_copy(&p).unwrap();remove_copy(&p).unwrap();assert!(!p.exists());assert_eq!(fs::read(active).unwrap(),b"active");
    }
}
