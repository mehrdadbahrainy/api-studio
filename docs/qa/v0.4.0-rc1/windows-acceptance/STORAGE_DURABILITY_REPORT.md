# Storage durability

The Windows profile has native data at %LOCALAPPDATA%\io.github.mehrdadbahrainy.apistudio, with protected and encrypted workspace files and backups. Four persistent files were copied privately and individually hash verified (STORE-01). The runtime lock was excluded. The app uses Tauri's native local data directory. Changing the WebView2 profile did not establish native storage isolation.

Normal exit and process restart worked twice. Save durability, interrupted writes, crash recovery, Vault persistence, v0.3.1 migration and overwrite protection remain blocked (STORE-02/03). No test authorized against the existing protected data was performed beyond making the backup.
