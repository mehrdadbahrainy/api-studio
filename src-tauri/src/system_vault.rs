use std::fs;
use crate::workspace_file;
use std::path::PathBuf;
use tauri::Manager;

const PRIMARY: &str = "workspace.protected.dat";
const BACKUP: &str = "workspace.protected.bak";
const PASSWORD_MODE: &str = "workspace.password-mode";
const MAX_BYTES: usize = 20 * 1024 * 1024;

fn paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    crate::workspace_lease::require(app)?;
    let dir = app.path().app_local_data_dir().map_err(|_| "Cannot locate workspace storage.")?;
    Ok((dir.join(PRIMARY), dir.join(BACKUP)))
}

#[cfg(windows)]
mod dpapi {
    use std::ffi::c_void;
    use std::ptr;
    use std::slice;

    #[repr(C)]
    struct Blob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "Crypt32")]
    unsafe extern "system" {
        fn CryptProtectData(
            source: *const Blob, description: *const u16, entropy: *const Blob,
            reserved: *mut c_void, prompt: *const c_void, flags: u32, output: *mut Blob
        ) -> i32;
        fn CryptUnprotectData(
            source: *const Blob, description: *mut *mut u16, entropy: *const Blob,
            reserved: *mut c_void, prompt: *const c_void, flags: u32, output: *mut Blob
        ) -> i32;
    }
    #[link(name = "Kernel32")]
    unsafe extern "system" {
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    fn transform(data: &[u8], protect: bool) -> Result<Vec<u8>, String> {
        if data.is_empty() || data.len() > super::MAX_BYTES {
            return Err("Invalid workspace storage size.".into());
        }
        let input = Blob { cb_data: data.len() as u32, pb_data: data.as_ptr() as *mut u8 };
        let mut output = Blob { cb_data: 0, pb_data: ptr::null_mut() };
        let success = unsafe {
            if protect {
                CryptProtectData(&input, ptr::null(), ptr::null(), ptr::null_mut(),
                    ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            } else {
                CryptUnprotectData(&input, ptr::null_mut(), ptr::null(), ptr::null_mut(),
                    ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
            }
        };
        if success == 0 {
            // No OS file paths or Windows diagnostic text are sent to the UI.
            return Err("Windows user data protection failed.".into());
        }
        if output.pb_data.is_null() || output.cb_data == 0 || output.cb_data as usize > super::MAX_BYTES {
            if !output.pb_data.is_null() {
                unsafe { LocalFree(output.pb_data.cast()); }
            }
            return Err("Protected workspace content is invalid.".into());
        }
        let bytes = unsafe { slice::from_raw_parts(output.pb_data, output.cb_data as usize).to_vec() };
        unsafe { LocalFree(output.pb_data.cast()); }
        Ok(bytes)
    }

    pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, String> { transform(bytes, true) }
    pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, String> { transform(bytes, false) }
}

#[cfg(not(windows))]
mod dpapi {
    pub fn protect(_: &[u8]) -> Result<Vec<u8>, String> {
        Err("Passwordless protected workspace is currently available only on Windows.".into())
    }
    pub fn unprotect(_: &[u8]) -> Result<Vec<u8>, String> {
        Err("Passwordless protected workspace is currently available only on Windows.".into())
    }
}

#[tauri::command]
pub fn is_system_vault_supported() -> bool {
    cfg!(windows)
}

#[tauri::command]
pub fn protected_workspace_exists(app: tauri::AppHandle) -> Result<bool, String> {
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    let (primary, backup) = paths(&app)?;
    Ok(primary.exists() || backup.exists())
}

#[tauri::command]
pub fn read_protected_workspace(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    read_protected_unlocked(&app)
}

fn read_protected_unlocked(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    let (primary, backup) = paths(app)?;
    let file = if primary.exists() { primary } else if backup.exists() { backup } else { return Ok(None); };
    let ciphertext=workspace_file::read_bounded(&file,MAX_BYTES)?;
    let plaintext = dpapi::unprotect(&ciphertext)?;
    let json = String::from_utf8(plaintext).map_err(|_| "Protected workspace encoding is invalid.")?;
    Ok(Some(json))
}

#[tauri::command]
pub fn write_protected_workspace(app: tauri::AppHandle, payload: String) -> Result<(), String> {
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    write_protected_unlocked(&app,&payload)
}

fn write_protected_unlocked(app:&tauri::AppHandle,payload:&str)->Result<(),String>{
    if payload.len() > MAX_BYTES || payload.len() < 30 {
        return Err("Invalid protected workspace payload size.".into());
    }
    // Never write plaintext to disk. Windows DPAPI encrypts for CURRENT_USER only.
    let ciphertext = dpapi::protect(payload.as_bytes())?;
    let (primary, backup)=paths(app)?;
    workspace_file::replace_with_backup(&primary,&backup,&ciphertext,MAX_BYTES)
}

// The caller must hold WORKSPACE_IO for the complete read/write/read sequence.
// A failed write is never repeated; a failed prior read prevents any write.
fn verify_commit<R,W>(payload:&str,mut read:R,mut write:W)->Result<&'static str,String>
where R:FnMut()->Result<Option<String>,String>,W:FnMut()->Result<(),String>{
    let previous=read()?;
    let failed=write().is_err();
    for _ in 0..2 {
        if let Ok(actual)=read(){
            if actual.as_deref()==Some(payload){return Ok("committed");}
            if failed && actual==previous{return Ok("not-committed");}
        }
    }
    Ok("uncertain")
}

pub(crate) fn commit_protected_payload(app:&tauri::AppHandle,payload:&str)->Result<&'static str,String>{
    if payload.len()<30||payload.len()>MAX_BYTES{return Err("Invalid protected workspace payload size.".into());}
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_|"Workspace storage unavailable.")?;
    verify_commit(payload,||read_protected_unlocked(app),||write_protected_unlocked(app,payload))
}

#[cfg(test)]
mod verified_commit_tests {
    use super::*;
    use std::{cell::Cell,collections::VecDeque};
    fn state(s:&str)->Result<Option<String>,String>{Ok(Some(s.into()))}
    fn check(reads:Vec<Result<Option<String>,String>>,fail:bool,expected:&str){
        let mut reads=VecDeque::from(reads);let writes=Cell::new(0);
        let result=verify_commit("new",||reads.pop_front().unwrap(),||{writes.set(writes.get()+1);if fail{Err("write".into())}else{Ok(())}});
        assert_eq!(result.unwrap(),expected);assert_eq!(writes.get(),1);
    }
    #[test] fn success(){check(vec![state("old"),state("new")],false,"committed");}
    #[test] fn unchanged_after_failure(){check(vec![state("old"),state("old")],true,"not-committed");}
    #[test] fn failed_ack_after_commit(){check(vec![state("old"),state("new")],true,"committed");}
    #[test] fn read_retry(){check(vec![state("old"),Err("read".into()),state("new")],false,"committed");}
    #[test] fn uncertain(){check(vec![state("old"),Err("read".into()),Err("read".into())],false,"uncertain");}
    #[test] fn mismatch(){check(vec![state("old"),state("other"),state("other")],true,"uncertain");}
    #[test] fn prior_read_failure(){let writes=Cell::new(0);assert!(verify_commit("new",||Err("read".into()),||{writes.set(writes.get()+1);Ok(())}).is_err());assert_eq!(writes.get(),0);}
    #[test] fn absent_prior(){check(vec![Ok(None),state("new")],false,"committed");}
}

// A bounded, process-local receipt ties recovery to the actual completed
// operation, rather than a coincidentally identical older disk snapshot.
static LAST_COMMIT: std::sync::Mutex<Option<(String, &'static str)>>=std::sync::Mutex::new(None);

fn decode_commit_body(body:&[u8])->Result<(String,String),String>{
    use std::io::Read;
    // 32 lowercase hex characters identify the operation; the rest is gzip.
    if body.len()<=32||body.len()>MAX_BYTES+32{return Err("Invalid compressed workspace size.".into());}
    let id=std::str::from_utf8(&body[..32]).map_err(|_|"Invalid commit identifier.")?;
    if !id.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){return Err("Invalid commit identifier.".into());}
    let mut decoder=flate2::bufread::GzDecoder::new(&body[32..]);
    let mut output=Vec::new();
    (&mut decoder).take((MAX_BYTES+1) as u64).read_to_end(&mut output).map_err(|_|"Invalid compressed workspace.")?;
    if output.len()<30||output.len()>MAX_BYTES||!decoder.get_ref().is_empty(){return Err("Invalid decoded workspace size or trailing data.".into());}
    let text=String::from_utf8(output).map_err(|_|"Invalid workspace encoding.")?;
    let value:serde_json::Value=serde_json::from_str(&text).map_err(|_|"Invalid workspace JSON.")?;
    if value.get("version").and_then(|v|v.as_u64())!=Some(1)||!value.get("collections").is_some_and(|v|v.is_array())||!value.get("history").is_some_and(|v|v.is_array())||!value.get("environments").is_some_and(|v|v.is_array()){return Err("Invalid workspace structure.".into());}
    Ok((id.into(),text))
}

#[tauri::command]
pub fn commit_protected_workspace(app:tauri::AppHandle,request:tauri::ipc::Request<'_>)->Result<&'static str,String>{
    let (id,payload)=match request.body(){tauri::ipc::InvokeBody::Raw(bytes)=>decode_commit_body(bytes)?,_=>return Err("Expected compressed workspace.".into())};
    let mut receipt=LAST_COMMIT.lock().map_err(|_|"Workspace commit receipt unavailable.")?;
    // A duplicate invocation is not a second write.
    if receipt.as_ref().is_some_and(|(previous,_)|previous==&id){return Err("Duplicate workspace commit.".into());}
    let outcome=commit_protected_payload(&app,&payload)?;
    *receipt=Some((id,outcome));
    Ok(outcome)
}

#[tauri::command]
pub fn recover_protected_commit(app:tauri::AppHandle,operation_id:String,digest:String)->Result<&'static str,String>{
    use sha2::{Digest,Sha256};
    let receipt=LAST_COMMIT.lock().map_err(|_|"Workspace commit receipt unavailable.")?;
    let Some((id,outcome))=receipt.as_ref() else{return Ok("uncertain");};
    if id!=&operation_id{return Ok("uncertain");}
    if *outcome!="committed"{return Ok(*outcome);}
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_|"Workspace storage unavailable.")?;
    let actual=read_protected_unlocked(&app)?;
    if actual.as_ref().is_some_and(|s|format!("{:x}",Sha256::digest(s.as_bytes()))==digest){Ok("committed")}else{Ok("uncertain")}
}

#[cfg(test)]
mod compressed_commit_tests{
    use super::*;
    use std::io::Write;
    fn body(text:&[u8])->Vec<u8>{
        let mut encoder=flate2::write::GzEncoder::new(Vec::new(),flate2::Compression::fast());
        encoder.write_all(text).unwrap();
        let mut bytes=b"0123456789abcdef0123456789abcdef".to_vec();bytes.extend(encoder.finish().unwrap());bytes
    }
    #[test] fn unicode_roundtrip(){
        let text=r#"{"version":1,"collections":[],"history":[],"environments":[],"name":"فارسی 日本語 🚀"}"#;
        assert_eq!(decode_commit_body(&body(text.as_bytes())).unwrap().1,text);
    }
    #[test] fn malformed_and_truncated(){
        let mut bytes=body(b"not json");assert!(decode_commit_body(&bytes).is_err());
        bytes=body(br#"{"version":1,"collections":[],"history":[],"environments":[]}"#);
        bytes.truncate(bytes.len()-5);assert!(decode_commit_body(&bytes).is_err());
        assert!(decode_commit_body(b"invalid").is_err());
    }
    #[test] fn oversized_decoded(){assert!(decode_commit_body(&body(&vec![b'x';MAX_BYTES+1])).is_err());}
    #[test] fn trailing_data(){
        let mut bytes=body(br#"{"version":1,"collections":[],"history":[],"environments":[]}"#);
        bytes.push(0);assert!(decode_commit_body(&bytes).is_err());
    }
}

#[tauri::command]
pub fn remove_protected_workspace(app: tauri::AppHandle) -> Result<(), String> {
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    let (primary, backup) = paths(&app)?;
    // Delete the stale backup first. If clearing the current file then fails,
    // the current protected workspace is still available on the next launch.
    for file in [backup, primary] {crate::protection_mode::remove_copy(&file)?;}
    Ok(())
}

fn password_mode_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    crate::workspace_lease::require(app)?;
    let dir = app.path().app_local_data_dir().map_err(|_| "Cannot locate workspace storage.")?;
    Ok(dir.join(PASSWORD_MODE))
}

#[tauri::command]
pub fn password_mode_enabled(app: tauri::AppHandle) -> Result<bool, String> {
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    let marker = password_mode_path(&app)?;
    crate::protection_mode::read_mode(&marker)
}

#[tauri::command]
pub fn set_password_mode(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    let marker = password_mode_path(&app)?;
    crate::protection_mode::write_mode(&marker,enabled)
}
