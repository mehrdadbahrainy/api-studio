# API Studio

**A lightweight, local-first REST API client for Windows.** Build, send, organize and inspect HTTP requests without creating an account or running a cloud service.

[![CI](https://github.com/mehrdadbahrainy/api-studio/actions/workflows/validate.yml/badge.svg?branch=main)](https://github.com/mehrdadbahrainy/api-studio/actions/workflows/validate.yml) [![Release](https://img.shields.io/github/v/release/mehrdadbahrainy/api-studio?label=stable)](https://github.com/mehrdadbahrainy/api-studio/releases/latest) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**[Download latest Windows x64 release](https://github.com/mehrdadbahrainy/api-studio/releases/latest)** · **[راهنمای فارسی](QUICKSTART.fa.md)** · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/mehrdadbahrainy/api-studio/issues)

## Documentation

[Full documentation index](docs/README.md) · [Desktop user guide](docs/user-guide.md) · [راهنمای جامع فارسی](docs/user-guide.fa.md) · [Portable project contract and runnable example](docs/project-format.md) · [Windows CLI](docs/windows-cli.md) · [Security](SECURITY.md) · [Roadmap](docs/roadmap.md).

## What you can do

- **Send REST requests:** GET, POST, PUT, PATCH, DELETE, HEAD and OPTIONS; headers, query parameters, JSON, plain text, URL-encoded and multipart bodies. The v0.4.3 release adds explicit local file parts and raw binary bodies; see the scope below.
- **Organize work:** collections, saved requests, local request history and environments with `{{baseUrl}}` / `{{token}}` variables.
- **Convert cURL:** import one literal POSIX command into a new unsaved request, or preview and copy the current/last completed request. No command execution; intentional opt-in is required before revealing exact values.
- **Import from Postman:** Collection JSON v2.0/v2.1 and Environment JSON, added to the current workspace without overwriting existing collections. Review warnings for unsupported items.
- **Navigate comfortably:** expand/collapse individual collections or all at once; filter requests; drag the sidebar edge to resize it (228–480 px), or collapse it into a 68 px navigation rail. Layout preferences survive restart.
- **Read responses:** status, elapsed time, headers and JSON/plain-text response body; cancel requests and use keyboard shortcuts.
- **Work locally:** native desktop HTTP via Tauri, without browser CORS restrictions; no mandatory API Studio account, sync server or telemetry.
- **Protect saved data on Windows:** CurrentUser DPAPI automatically encrypts desktop workspace data; an additional application passphrase is optional.

API Studio is built with **Angular 21 + Tauri 2** and licensed under **MIT**. The verified public installers are **Windows x64 only**; the browser development preview has different storage and network restrictions.

## [v0.4.3](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3) — request file uploads (2027-01-01)

Typed Text/File multipart rows, repeated keys and raw Binary file bodies; selected files remain in memory for the session, not in saved data. Request/Scenario/Portable GUI and CLI use explicit file selections or bounded local bindings. HTTPS uploads require verification and never follow redirects; Postman/cURL imports create unbound slots and file cURL export is unavailable. [English / فارسی guide and limits](docs/v0.4.3-file-uploads.md) · [Issue #42](https://github.com/mehrdadbahrainy/api-studio/issues/42). [Exact-main CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) succeeded after a single MSI retry on the unchanged artifact (initial upload tests passed; the existing workspace timing assertion failed; [#44](https://github.com/mehrdadbahrainy/api-studio/issues/44) tracks the observation). [Verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53176478991) checks five public asset bytes. Personal-profile QA remains separate.

## [v0.4.2](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.2) — bidirectional cURL conversion (2026-12-30)

Import one literal cURL command into a new unsaved Request tab and preview/copy the current or last completed HTTP request as POSIX cURL. No command execution; all values are redacted until explicit disclosure, unsupported options block import and TLS verification remains secure by default. See the [current guide (English / فارسی)](docs/v0.4.2-curl.md). [Exact-source CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846) and [verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621) passed; five public assets are byte-verified. File uploads were not included in this release; see the [v0.4.3 guide](docs/v0.4.3-file-uploads.md) separately.

## [v0.4.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1) — request-specific SSL/TLS verification (2026-12-27)

In the desktop request editor, **Verify SSL certificate** is enabled by default. Uncheck only for a specific trusted test endpoint with an invalid certificate. This disables server identity verification and shows a persistent warning. Redirects are disabled for insecure HTTPS requests. Saved requests and desktop scenarios retain the explicit setting; new requests, duplicated requests, history replays and generated portable templates verify certificates. Browser preview cannot disable verification.

Portable projects may deliberately specify `"skipTlsVerification": true` on an individual request. CLI execution additionally requires `--allow-insecure-tls` for any selected scenario containing such a request. See [SSL/TLS acceptance and policy](docs/v0.4.1-tls-verification.md). [Download v0.4.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1). The exact released main commit passed all 8 CI jobs, including real MSI and NSIS installed TLS/Scenario acceptance: [CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079) · [verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030). All five public asset digests independently matched the verified main build; prior release assets remain unchanged.

## v0.4.0 — Git projects and headless automation

- Portable versioned projects for Git workflows; keep secrets out of Git and supply them through environment variables.
- Standalone Windows x64 CLI (Node.js 22 on PATH): extract `api-studio-cli-windows-x64.zip` from the [current v0.4.3 release](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3). From the extracted package, use:

```bash
node cli/api-studio.cjs validate project.json
node cli/api-studio.cjs run project.json --scenario SCENARIO_ID --env ENV_ID --json report.json --junit report.xml
```

Replace IDs with those in your project. Validation sends no HTTP; run sends real requests. Report destinations must not already exist. Exit codes: 0 success, 1 failed/skipped, 2 invalid input/configuration, 130 cancellation. Use the same commands in CI with secrets supplied securely.

[Exact-source CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50527362212) passed. The cumulative RC3 local inventory was later updated by installed native follow-up evidence to 43 passed, 28 blocked and zero not tested out of 71; its verdict remained BLOCKED. This historical RC3 inventory is not the final published-release verdict. Post-release CI verified both official installers and a real v0.3.1-to-v0.4.0 upgrade (2/2 jobs): [installer acceptance](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50534383530) · [upgrade](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540303139). The historical v0.4.0 focused GUI/CLI acceptance recorded a failing Help/About CLI-guide-link check (corrected by PR #37 and included in v0.4.1), blocked folder-picker automation checks, and untested mid-write interruption and official CLI Ctrl+C PTY: [evidence](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540155205). See [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33) for the live matrix. Windows installers are unsigned; verify SHA256SUMS and back up your workspace.

## v0.3.0 — Script-free Scenario Runner

- Chain up to 20 saved requests in a named scenario, extract temporary JSON/header/status values and assert status, JSON fields, headers or duration.
- Select an Environment, save a scenario, explicitly confirm Run, inspect per-step outcomes, or cancel remaining requests.
- **Export redacted report** downloads a JSON summary of counts, ordinal steps, timing and assertion outcomes, excluding names, IDs, URLs, credentials, response values and expected literals.
- Scenario definitions stay in the protected workspace; runtime captures and results are not persisted.
- Use only a test environment you control. Cancellation cannot undo requests already sent. CLI and JUnit are available in v0.4.0; MCP remains future scope.

[Scenario Runner guide](docs/v0.3.0-scenario-runner.md). Scenario Runner shipped in the [v0.3.0 Windows release](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.3.0).

## v0.2.2 — Corrective release for local Windows QA

This new patch packages the **source fixes found by local testing of v0.2.1**. The previously published v0.2.1 installer does not contain these fixes.

- **No silent field truncation (P1):** oversized request bodies, URLs, credentials or table rows are rejected *before* Save/Import/Restore. A failed save preserves the previous stored workspace and the current unsaved edits.
- **Dialog keyboard isolation (P2):** opening Help/About or other modals blocks Ctrl+Enter and other background request shortcuts. Focus is kept within the active dialog and restored on close.
- **Windows storage validation:** the same size/shape constraints apply before DPAPI or optional passphrase-encrypted persistence. A corrupt or over-limit original is preserved, not rewritten.
- Unit, browser real HTTP and installed Windows MSI regression tests verify these cases. See [local QA finding](docs/qa/v0.2.1-field-integrity.md) and [Issue #20](https://github.com/mehrdadbahrainy/api-studio/issues/20).

**Upgrade precautions:** export a private workspace backup first. Old data already truncated by earlier releases cannot be reconstructed automatically. Actual native OS file picker, legacy v0.1.2 vault migration and personal-profile destructive cases remain unverified. Do not regard CI success as a guarantee for all Windows configurations.

## v0.2.1 — Windows QA stability patch

**Historical v0.2.1 patch (now superseded by v0.2.2):** v0.2.1 replaced v0.2.0 before later local QA revealed the two additional issues described above. Four verified Windows/local HTTP QA defects were fixed in source after v0.2.0 was already published, so its previously published installer was not retroactively patched:

- Workspace backup validation now rejects excessive Collections/environments and duplicate saved request IDs **without truncating data**.
- Request duration includes streamed response-body download.
- Oversized responses explain the 5 MB transport limit instead of offering an unavailable binary download.
- Request History captures the request actually sent rather than subsequent edits to its open tab.

These changes are a backwards-compatible corrective release, not a change to the workspace format. The previous v0.2.0 binaries and tags are intentionally immutable. Read [the patch changelog](CHANGELOG.md) and [Windows QA evidence](docs/qa/windows-v0.2.0.md) for test scope and untested native OS cases. Export a **private** backup before upgrading. Native Windows DPAPI data belongs to the original Windows account. Windows installers remain unsigned.

## New in v0.2.0

- **Multiple request tabs:** keep several requests open, with independent drafts and response views, unsaved change indicators, Save/Discard/Cancel on close and recovery of saved tabs after restart.
- **Collection folders:** create nested folders, move Collections without changing their requests, and move a saved request to another Collection using **Save to / Move**. Imported Postman folders are represented as navigable folders without changing the original JSON backup version.
- **Response inspection:** choose Formatted or Raw for JSON, XML, HTML or text, with inert text-only markup, a large-response preview limit, Copy and Save Response. Raw downloads are plaintext and may contain secrets.
- **Help & About:** in-app quickstart, links to GitHub source, README, Windows CLI guide, Persian guide, changelog, issues and MIT license.
- **Update notifications:** checks GitHub Releases on desktop startup and on demand, shows the installed and latest stable version, and opens the official release in your browser. **No automatic installer download or silent update.**

## Install and get started

1. Download the **EXE** or **MSI** from [the latest stable release](https://github.com/mehrdadbahrainy/api-studio/releases/latest). Verify the installer hash against `SHA256SUMS.txt` before installing; [installation and troubleshooting details](docs/user-guide.md#install-update-and-uninstall).
2. Open API Studio. A new installation on Windows starts without a separate app password.
3. Open the **Getting started** collection and send the sample request, or choose a method and URL of your own.
4. Save a request to a collection. Use the chevron on the collection heading to collapse/expand; drag the splitter at the sidebar edge to resize, or use the panel toggle to compact it.
5. From **Workspace actions**, import a Postman Collection/Environment JSON or export a private API Studio backup.

Shortcuts: `Ctrl+Enter` to send, `Ctrl+S` to save, `Ctrl+N` for a new request, and `Ctrl+W` to close a tab. The sidebar splitter also supports Arrow, Home and End keys.

**Older installations:** upgrading from the encrypted v0.1.2 workspace requires the previous passphrase once for migration. Keep a private backup before upgrades. The v0.1.1 Stronghold preview is not automatically migrated.

## Privacy and limitations

- **Windows DPAPI is tied to your Windows account/profile**, not a portable backup. Export a private backup before moving to another PC, resetting Windows credentials or reinstalling Windows.
- **JSON workspace exports are not encrypted** and can include access tokens or API keys. Keep them private. Browser-only development preview uses unencrypted localStorage.
- Postman scripts/tests and advanced authentication are not executed automatically; the v0.4.3 imports file slots without paths or contents, requiring explicit selection. Use the import warnings to check what needs manual setup.
- Windows installers are currently unsigned; Windows SmartScreen may show an unverified publisher warning.
- XML and HTML structured mode formats **text for inspection**, it does not execute HTML, JavaScript, scripts or network content. Response bodies above 5 MB are not retained by the current HTTP transport.
- Native MSI import through the Windows file picker and migration using a vault created by an actual v0.1.2 binary are tracked as additional QA coverage in [issue #9](https://github.com/mehrdadbahrainy/api-studio/issues/9).

## Development

Requirements: Node.js 22.12+ (22.22+ recommended), Rust stable, and [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm ci --no-audit --no-fund
npm run desktop:dev      # Native desktop development
npm start                # Browser preview (CORS + localStorage limitations)
npm run test:core
npm run test:cli
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:memory      # Run after npm run build
npm run desktop:build    # Build target-platform installers
```

Source modules include `src/app/core/import-json.ts` (Postman conversion), `src/app/core/sidebar-state.ts` (UI-only layout preferences), `src/app/core/system-workspace.ts` (Windows protected storage), and Tauri commands in `src-tauri/src/`.

## Verification and releases

[Windows v0.2.0 QA coverage and known limitations](docs/qa/windows-v0.2.0.md)
distinguishes installed Windows observations, real localhost HTTP tests, browser
storage simulations and outstanding native acceptance. Unreleased source fixes
do not change the existing v0.2.0 installer. Requests currently run one at a time;
finish or cancel an active request before switching tabs.

The v0.4.1–v0.4.3 release gates have eight jobs: fresh locked dependencies/core/CLI/typecheck/Angular build, real Chromium HTTP E2E, Chromium memory, portable Rust storage Linux and macOS, Windows installer build, and both actual MSI and NSIS install/WebView2/storage/restart/uninstall acceptance. The version-specific publisher reuses **the exact passing main commit's installers and CLI**, verifies BUILD-INFO.json and SHA256SUMS.txt, stages a draft, byte-compares uploaded assets, then publishes only verified public assets. Existing releases/tags are never overwritten. [v0.4.2 CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846), [publisher](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621); [historical v0.4.1 CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079), [publisher](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030). [v0.1.4 release evidence](https://github.com/mehrdadbahrainy/api-studio/actions/runs/44063915754) is retained as history. Automated tests cannot prove compatibility on every Windows machine.

## What's next?

The v0.3.0 Scenario Runner provides the shared execution engine. Git-friendly projects, the standalone Windows x64 CLI, and JSON/JUnit reports shipped in v0.4.0; CI workflows can invoke the CLI. Bidirectional cURL conversion shipped in v0.4.2. Request file uploads (multipart and raw binary) shipped in [v0.4.3](https://github.com/mehrdadbahrainy/api-studio/issues/42); MCP Server and Connector remain planned for v0.5.0. MCP remains outside v0.4.3.

See the [repository roadmap](docs/roadmap.md), [owner planning document](https://docs.google.com/document/d/1c_9gC-7vhMQzgogBgm7DevEEXRd6-hEq9JKLcoTYneg/edit), [CHANGELOG](CHANGELOG.md), and [CONTRIBUTING](CONTRIBUTING.md). Suggestions and bug reports are welcome via [GitHub Issues](https://github.com/mehrdadbahrainy/api-studio/issues).

## License

[MIT](LICENSE).


### v0.4.0 post-release acceptance

The published v0.4.0 MSI and NSIS installers both passed the official native install acceptance workflow, and the real v0.3.1-to-v0.4.0 in-place upgrade passed for both installer types with protected synthetic request data preserved across restart ([upgrade evidence](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540303139)). Focused GUI/CLI acceptance produced identical results for both installers: 11 PASS, 1 FAIL, 2 BLOCKED, 1 PARTIAL and 2 NOT TESTED per report. The historical failure was the missing dedicated CLI-guide link in native Help/About, corrected by PR #37 and included in v0.4.1; the original check stopped before verifying Copy CLI Command. Folder-picker automation cases were blocked because the button was not exposed to the adapter, not because picker failure was demonstrated. Persian response works, but full RTL UI, exact mid-write interruption and official-release CLI Ctrl+C PTY remain unverified. See [issue #33](https://github.com/mehrdadbahrainy/api-studio/issues/33) and the [focused run](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540155205).
