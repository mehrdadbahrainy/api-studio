# Security and supported expectations

Current verified stable Windows x64 release: [v0.4.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1). Prefer the current official release; older binaries and tags remain historical and are not retroactively patched. No independent security audit or universal platform-compatibility claim is made.

## Report a concern

For a potential vulnerability, use the repository's [Security tab](https://github.com/mehrdadbahrainy/api-studio/security) and private vulnerability reporting if it is available. If not available, contact the repository maintainer through their GitHub profile; avoid publishing sensitive reproduction details until an appropriate private channel is agreed. For ordinary bugs use [Issues](https://github.com/mehrdadbahrainy/api-studio/issues). Include affected version, installer type and a minimal reproducible synthetic example. Do **not** attach real credentials, private API responses, workspace exports, DPAPI/vault files, or production records.

## Local data and network behavior

- A Windows native workspace uses CurrentUser DPAPI (or optional passphrase-protected encryption). Windows account-bound storage is not a transferable backup and it is not protection against a compromised Windows account/process. The browser preview uses unencrypted localStorage. Do not use real production secrets in the preview.
- A complete Workspace JSON export is unencrypted, can contain sensitive values, and intentionally retains saved settings. Export privately; review before sharing or restoring. Do not delete an unreadable vault to force a reset.
- No account, hosted workspace, or application telemetry is required. Requests are sent to the endpoints you select; update checks contact official GitHub Releases. Inspect URLs, including interpolated target hosts, before sending. API requests can change remote data and cancellation does not undo them.
- Native HTTPS verification is enabled by default. [v0.4.1 TLS opt-out](docs/v0.4.1-tls-verification.md) is per request, visible and intended only for controlled test endpoints. It disables server identity verification. Never disable global TLS, trust arbitrary self-signed certificates or use real credentials with an unverified endpoint.
- Postman import never executes imported scripts or sends requests automatically. Portable project parser rejects known literal credential fields and uses explicitly reviewed templates, but cannot prove arbitrary free-form text secret-free. Use external environment references and review before Git.
- Scenario runtime captures are temporary; exported scenario JSON/JUnit reports are deliberately redacted. Raw response Copy/Save and private backups are not redacted. History removes certain credential fields/values but is not a comprehensive data-loss-prevention filter.

## Downloads and release integrity

Use [GitHub Releases](https://github.com/mehrdadbahrainy/api-studio/releases) and verify the SHA256SUMS.txt digest before installing. Installers are unsigned. The exact passing main source is identified in BUILD-INFO.json; stable v0.4.1 release evidence is [CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079) and [publisher](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030). All eight automated gates, both real installed Windows TLS acceptance tests, and five public asset digest checks passed. These do not prove security in every target API, Windows configuration or personal workspace. Further QA is tracked in [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33).

[More user guidance](docs/user-guide.md#security-and-troubleshooting) · [راهنمای فارسی امنیت و رفع اشکال](docs/user-guide.fa.md)
