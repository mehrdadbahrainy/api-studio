use std::fs::{self, File, OpenOptions};
use std::path::Path;
use tauri::Manager;

pub struct Ownership(pub Result<WorkspaceLease,String>);
pub fn require(app:&tauri::AppHandle)->Result<(),String>{
    let state=app.try_state::<Ownership>().ok_or("Workspace ownership unavailable.")?;
    state.0.as_ref().map(|_|()).map_err(|message|message.clone())
}

/// Exclusive lifetime lease, not a PID file. Never unlink the lock path:
/// another process could otherwise lock a different inode at the same path.
/// The OS releases the handle even on forced process termination.
pub struct WorkspaceLease {
    _file: File,
}
impl WorkspaceLease {
    pub fn acquire(dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(dir).map_err(|_| "Cannot locate workspace storage.")?;
        let file = OpenOptions::new().read(true).write(true).create(true).truncate(false)
            .open(dir.join("workspace.instance.lock"))
            .map_err(|_| "Cannot open workspace ownership lock.")?;
        file.try_lock().map_err(|_| "Workspace is already open or ownership is unavailable.")?;
        Ok(Self { _file: file })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{process::{Command, Stdio}, thread, time::{Duration, Instant}};
    #[test]
    fn exclusive_lease_releases_without_deleting_lock_file() {
        let dir=tempfile::tempdir().unwrap();
        let lease=WorkspaceLease::acquire(dir.path()).unwrap();
        assert!(WorkspaceLease::acquire(dir.path()).is_err());
        drop(lease);
        assert!(dir.path().join("workspace.instance.lock").is_file());
        assert!(WorkspaceLease::acquire(dir.path()).is_ok());
    }
    // Real child process acquires the same file lock and stages a replacement.
    // Parent terminates it without running Rust destructors.
    #[test]
    fn child_process_fixture() {
        let Some(dir)=std::env::var_os("API_STUDIO_LOCK_TEST_DIR") else{return;};
        let dir=std::path::PathBuf::from(dir);
        let _lease=WorkspaceLease::acquire(&dir).unwrap();
        let _staged=crate::workspace_file::stage(&dir,b"uncommitted").unwrap();
        fs::write(dir.join("child-ready"),b"ready").unwrap();
        loop {thread::sleep(Duration::from_secs(1));}
    }
    #[test]
    fn forced_process_stop_releases_lease_and_preserves_committed_workspace() {
        let dir=tempfile::tempdir().unwrap();
        let p=dir.path().join("primary");
        let b=dir.path().join("backup");
        crate::workspace_file::replace_with_backup(&p,&b,b"first",100).unwrap();
        crate::workspace_file::replace_with_backup(&p,&b,b"committed",100).unwrap();
        let mut child=Command::new(std::env::current_exe().unwrap())
            .args(["--exact","workspace_lease::tests::child_process_fixture","--nocapture"])
            .env("API_STUDIO_LOCK_TEST_DIR",dir.path())
            .stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
        let deadline=Instant::now()+Duration::from_secs(15);
        while !dir.path().join("child-ready").exists() && Instant::now()<deadline {
            if child.try_wait().unwrap().is_some(){break;}
            thread::sleep(Duration::from_millis(25));
        }
        let ready=dir.path().join("child-ready").exists();
        let excluded=WorkspaceLease::acquire(dir.path()).is_err();
        let _=child.kill();let _=child.wait();
        assert!(ready,"child did not acquire lease");
        assert!(excluded,"second process acquired active workspace");
        let _lease=WorkspaceLease::acquire(dir.path()).unwrap();
        assert_eq!(fs::read(&p).unwrap(),b"committed");
        assert_eq!(fs::read(&b).unwrap(),b"first");
        crate::workspace_file::replace_with_backup(&p,&b,b"recovered",100).unwrap();
        assert_eq!(fs::read(p).unwrap(),b"recovered");
        assert_eq!(fs::read(b).unwrap(),b"committed");
    }
}
