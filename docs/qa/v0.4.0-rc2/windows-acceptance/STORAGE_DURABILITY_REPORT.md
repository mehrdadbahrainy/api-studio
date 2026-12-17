# Storage durability

The existing profile has an API Studio native data directory at `%LOCALAPPDATA%/io.github.mehrdadbahrainy.apistudio`, with encrypted and protected workspace files plus WebView2 state. No workspace contents were read or modified. No desktop installation was authorized under the existing user profile; no reachable disposable VM or separate user was verified. The MSI payload provenance discrepancy additionally blocks use of this desktop build.

Normal save/restart, immediate close, process interruption, recovery, Vault persistence, v0.3.1 migration and protected import all remain blocked. The previous RC1 backup observation is preserved separately and was not counted as RC2 recovery evidence.
