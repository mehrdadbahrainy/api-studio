mod system_vault;
mod protection_mode;
mod workspace_file;
mod workspace_lease;
mod project_folder;
use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

const ENCRYPTED_FILE: &str = "workspace.encrypted.json";
const LEGACY_STRONGHOLD: &str = "workspace.stronghold";
const MAX_VAULT_BYTES: usize = 20 * 1024 * 1024;

fn workspace_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    workspace_lease::require(app)?;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok((dir.join(ENCRYPTED_FILE), dir.join("workspace.encrypted.bak")))
}

#[tauri::command]
fn legacy_stronghold_exists(app: tauri::AppHandle) -> Result<bool, String> {
    workspace_lease::require(&app)?;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(LEGACY_STRONGHOLD).exists())
}

#[tauri::command]
fn read_encrypted_workspace(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let _guard = workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    let (primary, backup) = workspace_paths(&app)?;
    // Recover from an interrupted write by reading the preserved backup.
    for file in [&primary, &backup] {
        if file.exists() {
            let bytes=workspace_file::read_bounded(file,MAX_VAULT_BYTES)?;
            return String::from_utf8(bytes).map(Some).map_err(|_| "Invalid encrypted workspace encoding.".into());
        }
    }
    Ok(None)
}

#[tauri::command]
fn write_encrypted_workspace(app: tauri::AppHandle, payload: String) -> Result<(), String> {
    if payload.len() > MAX_VAULT_BYTES || payload.len() < 80 ||
        !payload.contains("api-studio-encrypted-workspace") {
        return Err("Invalid or oversized encrypted workspace payload.".into());
    }
    let _guard=workspace_file::WORKSPACE_IO.lock().map_err(|_| "Workspace storage unavailable.")?;
    let (primary, backup)=workspace_paths(&app)?;
    workspace_file::replace_with_backup(&primary,&backup,payload.as_bytes(),MAX_VAULT_BYTES)
}

fn is_allowed_project_link(url: &str) -> bool {
    const BASE: &str = "https://github.com/mehrdadbahrainy/api-studio";
    let fixed = [
        BASE.to_string(),
        format!("{BASE}/blob/main/README.md"),
        format!("{BASE}/blob/main/docs/windows-cli.md"),
        format!("{BASE}/blob/main/QUICKSTART.fa.md"),
        format!("{BASE}/blob/main/CHANGELOG.md"),
        format!("{BASE}/blob/main/LICENSE"),
        format!("{BASE}/issues"),
        format!("{BASE}/releases"),
    ];
    let release = url.strip_prefix(&format!("{BASE}/releases/tag/v"))
        .is_some_and(|tag| {
            tag.len() <= 24
                && tag.split('.').count() == 3
                && tag.split('.').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit()))
        });
    fixed.iter().any(|known| known == url) || release
}

/** Only approved GitHub project resources may open in the user's default browser. */
#[tauri::command]
fn open_project_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !is_allowed_project_link(&url) {
        return Err("Unsupported external URL. Only official API Studio project links are allowed.".into());
    }
    app.opener().open_url(url, None::<&str>)
        .map_err(|_| "Could not open the link in the default browser.".to_string())
}

#[cfg(test)]
mod project_link_tests {
    use super::is_allowed_project_link;

    #[test]
    fn allows_exact_cli_guide_without_other_external_destinations() {
        let guide = "https://github.com/mehrdadbahrainy/api-studio/blob/main/docs/windows-cli.md";
        assert!(is_allowed_project_link(guide));
        assert!(!is_allowed_project_link(&format!("{guide}?redirect=unsafe")));
        assert!(!is_allowed_project_link("https://example.com/docs/windows-cli.md"));
        assert!(!is_allowed_project_link("https://github.com/mehrdadbahrainy/api-studio/blob/main/docs/unknown.md"));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir=app.path().app_local_data_dir()?;
            app.manage(workspace_lease::Ownership(workspace_lease::WorkspaceLease::acquire(&dir)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_project_link,
            project_folder::open_project_folder,
            project_folder::create_project_in_folder,
            read_encrypted_workspace,
            write_encrypted_workspace,
            legacy_stronghold_exists,
            system_vault::is_system_vault_supported,
            system_vault::protected_workspace_exists,
            system_vault::read_protected_workspace,
            system_vault::write_protected_workspace,
            system_vault::commit_protected_workspace,
            system_vault::recover_protected_commit,
            system_vault::remove_protected_workspace,
            system_vault::password_mode_enabled,
            system_vault::set_password_mode
        ])
        .run(tauri::generate_context!())
        .expect("error running API Studio");
}
