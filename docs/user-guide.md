# API Studio user guide — stable v0.4.2, v0.4.3 candidate additions

> **v0.4.2:** import literal cURL and preview/copy configured or last completed requests. [Current guide and supported options](v0.4.2-curl.md). In the published v0.4.2, files and stdin references are not accepted. The v0.4.3 development candidate adds [explicit file upload](v0.4.3-file-uploads.md); qualification/publication is pending.

[Documentation index](README.md) · [Persian guide](user-guide.fa.md) · [Download](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.2)

API Studio is a local-first Windows x64 REST API client. No account, cloud workspace or subscription is required. The desktop runs native HTTP requests from your machine; traffic reaches the endpoints you choose. The browser development preview is not the installed application: it uses browser networking/CORS and unencrypted localStorage.

## Install, update and uninstall

1. Download either `API.Studio_0.4.2_x64_en-US.msi` or `API.Studio_0.4.2_x64-setup.exe` from the [official stable release](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.2). Choose one installation type; the CLI ZIP is separate.
2. Download `SHA256SUMS.txt` and compare the selected installer's hash. For example, in PowerShell from the download directory:

   ```powershell
   Get-FileHash .\API.Studio_0.4.2_x64_en-US.msi -Algorithm SHA256
   Get-Content .\SHA256SUMS.txt
   ```

   The installer is unsigned; if Windows displays an unverified publisher warning, check the exact official source and checksum before choosing whether to install. Do not disable platform security or run unverified files.
3. Install and open the application. Windows WebView2 runtime is required by the desktop app. [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/) describes WebView2 and supported development prerequisites. CI verifies installed WebView2 startup, not every Windows hardware/profile configuration.
4. In **Help & About**, inspect Installed version. **Check for updates** reads GitHub Releases; only stable version tags are compared, no automatic installer download or silent installation. Back up the private workspace before updating and download the official package.
5. To remove the program, use Windows Apps/Installed apps or the relevant installer uninstall path. Export private data first; do not manually delete protected workspace data while troubleshooting. An installer is not a portable workspace backup.

A new Windows installation normally uses account-bound DPAPI without an app password. A legacy encrypted workspace may request its existing passphrase. The old v0.1.1 Stronghold preview is not automatically migrated. Exact migration of a real v0.1.2-produced vault and user-specific Windows profiles remain separate QA cases.

## Requests and response inspection

1. Open **Getting started**, or use the **New request** button / new tab. Give the request a name.
2. Choose GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS and an absolute HTTP/HTTPS URL. For learning, use an API you control; the sample request may contact an external public demonstration API only when you send it.
3. **Params** adds enabled query keys and values. **Headers** supplies enabled custom headers. **Body** offers None, JSON, Text, URL encoded or text form data. GET and HEAD do not send a body; invalid JSON fails before sending. OAuth remains outside scope. In v0.4.2 multipart is text-only; v0.4.3 candidate adds **File** rows in Form data and **Binary file** bodies. [Selection, security, limits and CLI instructions](v0.4.3-file-uploads.md).
4. **Authorization** supports No Auth, Bearer Token and Basic Auth. API keys can be added as headers or query fields. Do not put username/password in the URL. Basic authorization only encodes credentials; use verified HTTPS.
5. **Verify SSL certificate** is checked by default. Only uncheck it for a specific trusted test endpoint with invalid TLS, and read the persistent warning. It disables certificate/hostname identity checks (not encryption) for this HTTPS request and suppresses redirects; it does not change other requests. Never use real production secrets in this mode. Browser preview cannot turn off verification. [TLS details](v0.4.1-tls-verification.md).
6. Select **Send**. The status, elapsed time including body download, size, headers and Body appear. **Formatted** or **Raw** selects text representation. XML/HTML are inert text; scripts are not executed. Copy and Save response can expose private response data; binary or oversized bodies cannot be saved through this viewer.
7. **Cancel** interrupts the current request; it does not undo server-side work already performed. Single requests are serialized through the GUI, and background keyboard shortcuts are blocked by active dialogs.

Keyboard: Ctrl+Enter Send, Ctrl+S Save, Ctrl+N New request, Ctrl+W Close tab. The resize separator also responds to Arrow/Home/End.

## Workspace, collections, tabs and environments

- Use **Save to / Move** to choose a collection and **Save request** to commit a request. Rename, Duplicate and Delete are explicit operations. Duplicates start with verification enabled. Closing an unsaved tab offers Keep editing, Discard changes, or Save and close. Saved tab identities restore after restart; unsaved changes and response contents are not a durable backup.
- Collections can be organized in nested folders, moved, filtered, expanded/collapsed, or accessed through a compact sidebar. Sidebar width is 228–480 px, compact rail 68 px; these UI preferences persist separately from sensitive data.
- Open **Edit environments** in the toolbar, add an environment, set variables, and choose the active environment. For example, add `baseUrl` = `http://127.0.0.1:4311`, then use `{{baseUrl}}/health` in the request. Enabled variables substitute before send. Missing variables fail before network activity. Saved values can contain secrets and are protected in desktop storage.
- History keeps a bounded record of the sent request, status and timing. Replay does not inherit an insecure TLS opt-out or the redacted credentials/body/query values; the request may need reconfiguration. History is not a complete audit trail and arbitrary path/name text may still be sensitive.

### Practical limits

| Limit | Current implementation |
| --- | --- |
| Saved workspace | 150 collections, 2,000 saved requests, 80 environments, 150 folders, 80 recent history records |
| Open request tabs | 12 |
| Parameter/header/form rows and environment values | 200 rows per list |
| Scenario | 100 definitions, 1–20 steps per scenario, 12 assertions and 8 extractions per step |
| v0.4.3 candidate attachments | 8 MiB/file, 16 MiB and 16 files/request, 32 MiB and 64 selections/session; no persisted files or paths |
| Manual request timeout | 30 seconds |
| Response retention | 5 MiB decoded transport body limit, 500,000 character text preview, estimated 32 MiB retained response budget across open tabs |
| Import/export | Workspace import rejects files above 8,000,000 bytes; portable project limit is 10 MiB UTF-8 |

Response budget is not a process memory cap. A request may execute even if its response is too large to retain. Clear responses or close unneeded tabs rather than retrying a state-changing request blindly.

## Postman import and backups

Use **Workspace actions → Import JSON (API Studio / Postman)**. Postman Collection JSON v2.0/v2.1 and Environment JSON are additive; nested folders and supported variables/imported headers are preserved. Review the confirmation and warning summary. Postman test/pre-request scripts are never executed, unsupported OAuth/authentication and body modes require manual configuration. In v0.4.3 supported Postman file fields become unbound slots; no file is read until explicit selection and Send/Run. A native API Studio workspace JSON import is a **replacement** of the workspace, not additive. Make a private backup first; confirm only after inspecting the file. Opening/importing never sends requests automatically.

Use **Export workspace as JSON** for a private unencrypted backup including saved credentials and settings. Keep it offline/secure, not in Git, public support tickets or shared reports. It retains intentional saved TLS opt-outs and warns on export/restore. A portable project is a reviewed shareable template, not a complete backup.

## Scenarios

1. Save requests in a collection; choose the active environment. Open the **Scenarios** sidebar tab, click **Create scenario**, choose saved requests in order, set a name and **Stop on first failure**.
2. Add status-equals, JSON field equals/exists, header-contains or duration-below assertions. A typed JSON expected value can be number, boolean, null or string. Default status check allows 2xx/3xx when no explicit status assertion is present.
3. Add JSON path (e.g. `$.token` or `$.orders[0].id`), Header or Status extractions. Name values like `token` or `orderId`; next steps can reference `{{token}}` and `{{orderId}}`. Runtime captures override matching environment variables temporarily and are not persisted.
4. Save, select **Run scenario**, and confirm real network execution. Requests can mutate the target; a failed step does not publish partial captures.
5. Inspect the Passed/Failed/Skipped/Cancelled counts and step checks. Cancel run stops subsequent requests. Export redacted report provides a JSON summary without raw requests/responses/captured values. Use the portable project path for JUnit output.
6. A saved insecure TLS request retains its setting in GUI scenarios; the run confirmation warns if present. Only test controlled endpoints.

The [portable project guide](project-format.md) includes a reproducible, synthetic localhost four-step flow, validation and CLI/CI usage. The [Scenario Runner design and workflow guide](v0.3.0-scenario-runner.md) explains the original feature and current compatibility.

## Portable projects and CLI

**Workspace actions → Portable projects (CLI / Git)** opens a separate editor. Choose a saved scenario and **Create scenario template**; or open an existing project JSON, or on desktop select a project folder. Review all URLs, headers, bodies, names, variables and assertions before checking **I reviewed this template and removed private values**. Validate without network traffic. Download a reviewed JSON or create a new `api-studio.project.json` in a selected folder. Existing files are not overwritten. To run in the GUI, prepare project run, select scenario/environment, provide required external values for that run, then explicitly confirm. In v0.4.3, select each required file for that reviewed run; ordinary saved-request scenarios instead use session selections. Reports can be exported in redacted JSON and JUnit XML. [Portable schema and example](project-format.md) · [Windows CLI](windows-cli.md).

## Security and troubleshooting

| Symptom | What to do |
| --- | --- |
| Invalid TLS / secure connection | Verify certificate validity, hostname and trust chain; fix the test server or use the deliberate request-local opt-out only for trusted disposable test endpoints. Do not change global TLS settings. |
| DNS, connection refused, timeout | Check the selected environment, exact URL, DNS, port, server readiness and firewall. Manual requests time out after 30 seconds; CLI has a bounded timeout option. |
| Browser CORS failure | Browser preview obeys browser CORS. Use the verified installed desktop app for native HTTP. |
| Missing variable / invalid JSON | Check active environment and enabled names, then body syntax. Invalid input is rejected before any request. |
| HTTP response 4xx/5xx | Inspect status/headers/body safely, confirm authentication and target environment; error status is not automatically a transport error. For scenarios, use an explicit expected-status assertion when appropriate. |
| Truncated/binary/oversized response | Preview and retention are bounded; for large/binary data use a client designed for it. Clear current/all responses if the tab memory budget is reached. |
| Cannot save, import or read protected workspace | Preserve the original files; stop destructive experimentation. Read the on-screen storage recovery notice, export any accessible data privately, and retry only after resolving storage/account access. Do not delete the vault to force a reset. |
| CLI still red or report path exists | Check scenario/environment IDs, required external secrets and exit code; use a fresh report path and inspect the redacted report. |
| Update check unavailable | GitHub network access may fail; open the official Releases page manually and verify the checksum. |
| Help/CLI action missing in an old local build | Verify installed version and checksum with the official release; the dedicated CLI guide link was fixed in PR #37 and is in 0.4.1. |

**Security settings:** DPAPI protects data for the current Windows account, not against processes already running with that account or in export files. Users may enable an optional passphrase (at least 12 characters) for the next start or return to Windows account protection through Security settings. Follow recovery warnings and preserve a private backup before changing protection mode. See [Security policy](../SECURITY.md).

**Getting help:** report a reproducible issue with product version, OS/build, installer type, steps, expected/actual result, and redacted errors. Never attach real tokens, cookies, workspace exports, private API payloads or raw response logs. Historical unresolved file-picker, original v0.1.2 vault, exact interruption, RTL/accessibility and personal-profile QA remain tracked in [#9](https://github.com/mehrdadbahrainy/api-studio/issues/9) and [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33). [Release evidence](v0.4.2-curl.md) is CI-specific, not a universal certification.
