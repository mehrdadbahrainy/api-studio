# Changelog

Installer files and SHA-256 checksums remain on [GitHub Releases](https://github.com/mehrdadbahrainy/api-studio/releases). Source/documentation changes never modify previously published installers. [Documentation index](docs/README.md) · [Roadmap](docs/roadmap.md).

## [v0.4.3](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3) — request file uploads — 2027-01-01

- Multipart now has typed text/file rows, repeated keys, explicit local selection and bounded raw binary request bodies; no GET/HEAD body or implicit conversion.
- Session-only attachments, explicit per-run Portable GUI selections and CLI project-relative fixture bindings; missing/invalid files fail closed and selected contents/paths never enter saved data, cURL output or redacted reports. Upload redirects are disabled and HTTPS verification is required.
- Postman and supported literal cURL imports create unbound slots; no shell or file reads on import. File-upload cURL export is refused explicitly. [Guide and limitations](docs/v0.4.3-file-uploads.md). Exact released source `4cafbd138f218f97e573e5a4c395564cf1d819cb`. [Exact-main CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) succeeded after a single MSI retry on the unchanged artifact (initial upload tests passed; the existing workspace timing assertion failed; [#44](https://github.com/mehrdadbahrainy/api-studio/issues/44) tracks the observation). [Verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53176478991) checks five public asset bytes. Personal-profile QA remains separate.

## [v0.4.2](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.2) — bidirectional cURL conversion — 2026-12-30

- Import literal cURL into a new, unsaved Request; non-executing POSIX parser, canonical query rows, supported header/body/authentication, clear atomic rejection for unsupported or malformed input.
- Preview a current or most recently completed HTTP request as POSIX cURL; redacted, non-executable template until explicit all-value disclosure, reviewed clipboard copy and bounded volatile snapshot lifecycle.
- Refuse TLS-insecure imports, retain secure defaults and explicitly warn on export of a deliberately insecure HTTPS request. No CLI, workspace schema, MCP, or previous published artifact changes.
- Add synthetic wire equivalence, browser and installed WebView2 acceptance, repeated production-renderer lifecycle diagnostics. See [release limitations and acceptance](docs/v0.4.2-curl.md). Exact released main `ba0d9ed96a358ad0c712b546f62cdacf8338ddea`: [8/8 CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846) and [verified publisher](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621), all five release assets re-downloaded and byte-checked. Unsigned Windows x64 installers; separate personal-profile QA remains open. No real file uploads or MCP in this release.

## [v0.4.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1) — request-specific SSL/TLS verification — 2026-12-27

- Request-specific SSL certificate verification, enabled by default, with a clear warning when disabled. Saved requests and scenarios retain an explicit opt-out; duplicates, history replays and generated portable templates do not inherit it.
- Native HTTPS opt-out uses request-local client settings and blocks redirects. CLI requires explicit `--allow-insecure-tls` consent and a per-request isolated connection pool. Browser preview remains secure-only.
- Add synthetic HTTPS regression coverage for isolation, trusted/untrusted certificates, consent, parsing/persistence and native installed application. See [acceptance details](docs/v0.4.1-tls-verification.md).
- Includes the post-v0.4.0 native Help/About CLI guide fix from PR #37. No earlier release assets were changed.
- Stable release from exact main source `880b37626fc1daf905a613e0b001f25b7080bd35`. [CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079) passed all 8 jobs; real MSI and NSIS TLS acceptance and [verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030) succeeded. All five public release asset digests match the independently verified main build.

## [v0.4.0](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.0) — Git projects and headless automation

- Portable versioned projects for Git workflows; supply secrets through environment variables rather than committing them.
- Standalone Windows x64 CLI with Node.js 22, project validation and scenario execution, JSON and JUnit reports, and CI integration.
- Performance and stability improvements; see the [exact-source CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50527362212).
- The cumulative local RC3 inventory was later updated by installed native follow-up evidence to 43 passed, 28 blocked and zero not tested out of 71; the verdict remained BLOCKED. Further GUI, durability, security and end-to-end Git/CLI/Actions acceptance remains tracked in [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33).
- Post-release CI acceptance passed for both official installers; a real v0.3.1-to-v0.4.0 upgrade passed 2/2 jobs: [installer acceptance](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50534383530) · [upgrade evidence](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540303139).
- Focused GUI/CLI acceptance remains incomplete: the dedicated CLI-guide link check in Help/About failed, UI-automation folder-picker checks were blocked, and exact mid-write interruption and official CLI Ctrl+C PTY remain untested. See [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33) and [focused run](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540155205).
- Windows installers remain unsigned; verify checksums and back up your workspace.

## v0.3.1 — previous development changes

- Clarify that the update check compares stable version numbers (#30).
- Include the source commit and SHA-256 checksums with Windows CI installers (#30).
- Update Scenario Runner documentation to reflect the published v0.3.0 release (#29).

## [v0.3.0](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.3.0) — Scenario Runner — 2026-11-30

- Script-free Scenario Builder and shared runner, up to 20 saved requests, temporary captures and typed assertions.
- Safe optional scenario definitions in Workspace v1, with no persisted runtime captures.
- Redacted JSON report, stop-on-failure and cancellation, and browser/native acceptance coverage.
- Windows x64 only; unsigned installers; personal-profile QA and authentic legacy vault/file-picker acceptance remain separate.

## [v0.2.2](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.2.2) — 2026-11-20

- Reject oversized saved/imported fields and row lists before persistence instead of silently truncating them during reload. Preserve the previous saved workspace and unsaved edits when validation fails.
- Validate browser, DPAPI and passphrase-encrypted writes, malformed request lists and environment identities; add boundary, browser and installed-MSI regressions for [P1 issue #22](https://github.com/mehrdadbahrainy/api-studio/issues/22).
- Keep unreadable browser data protected until explicitly confirmed backup restore; contain dialog focus and block background request shortcuts while modals are active ([issue #24](https://github.com/mehrdadbahrainy/api-studio/issues/24)).
- See [the local QA finding and compatibility limits](docs/qa/v0.2.1-field-integrity.md). The previously published v0.2.1 tag and assets remain unchanged. This correction ships in a new v0.2.2 installer only after all CI release gates pass.

## [v0.2.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.2.1) — 2026-11-20

Patch release of the local Windows QA corrections. The previously published v0.2.0 installer remains unchanged.

- **Workspace integrity:** reject over-capacity and duplicate-ID backups rather than silently discarding Collections/environments or allowing ambiguous request identities. Keep saved-request capacity separate from History.
- **HTTP timing:** elapsed duration now includes response-body download, not just response headers.
- **Large response diagnostics:** clearly explain the 5 MB transport limit rather than suggesting an unavailable binary download.
- **Accurate History:** record the original sent request snapshot even if URL or headers are edited while a request is running.
- **Regression quality:** extended local HTTP, Postman, editor, backup-restore and Windows installed MSI/WebView2 acceptance; details and known gaps are recorded in [QA #20](https://github.com/mehrdadbahrainy/api-studio/issues/20) and [the Windows QA matrix](docs/qa/windows-v0.2.0.md).
- **Compatibility:** no new data schema, cloud account, or external telemetry. Keep private JSON backups before updating and do not share them publicly.
- Actual native OS file pickers, migration from a vault generated by the v0.1.2 binary, and exhaustive DPI/accessibility audit remain separately tracked; green CI is not a guarantee for every Windows configuration.

## [v0.2.0](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.2.0) — 2026-11-19

- Multi-request tabs with per-tab draft/response state, save-discard-cancel on close and saved-tab restoration after restart.
- Nested Collection folders, moving Collections and moving saved requests between Collections without deleting existing requests.
- Raw/Formatted response inspection for JSON, XML and HTML, safe text-only markup, bounded preview, Copy and Save Response.
- Help/About with links to source, README, Persian guide, changelog, issue tracker and license.
- Safe desktop startup/manual GitHub stable-release checks and an update-available notice with the official download link, no silent installation.
- Native browser opening for allowlisted official project URLs.
- Preserve Postman JSON import and DPAPI encrypted Windows storage, with updated unit, browser and installed Windows MSI acceptance.

## [v0.1.4](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.1.4) — 2026-11-17

- Expand and collapse individual Collections or all at once, including imported Collections; preserve their layout preferences after restart.
- Resize the sidebar with the splitter (228–480 px) or keyboard; collapse to a compact 68 px rail and reopen it.
- Improve Lucide icon alignment, action-button geometry, navigation spacing and responsive behavior.
- Keep Postman import, secure desktop storage and existing request workflows unchanged.
- Verified [full Windows/Chromium CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/44063915754) and [successful publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/44065235512).

## [v0.1.3](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.1.3) — 2026-11-17

- Add Postman Collection v2.0/v2.1 and Environment JSON import without removing existing workspace collections.
- Start fresh Windows desktop installs without mandatory app passphrase, using Windows CurrentUser DPAPI.
- Offer an optional application passphrase and migration path for existing v0.1.2 password-protected vaults.
- Add parser, browser and Windows installed MSI regression tests.

## [v0.1.2](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.1.2) — 2026-11-16

- Resolve the v0.1.1 Windows startup regression for the stable installer.
- Replace problematic Stronghold startup dependency with WebCrypto AES-256-GCM/PBKDF2 encrypted workspace persistence.
- Improve data migration, save verification and installed-Windows acceptance tests.

## [v0.1.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.1.1) — 2026-11-16 (Preview)

- Early security/reliability work. **Known native startup crash on some Windows environments. Not recommended for new installations.**

## [v0.1.0](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.1.0) — 2026-11-13 (Preview)

- Initial Angular + Tauri desktop REST client with request editing, Collections, Environments, History and browser E2E coverage.

## Roadmap (not released)

[v0.4.3](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3) is released with actual multipart file attachments and raw binary request bodies; v0.5.0 plans the MCP Server and Connector. See the [product roadmap](https://docs.google.com/document/d/1c_9gC-7vhMQzgogBgm7DevEEXRd6-hEq9JKLcoTYneg/edit).


### Post-release acceptance evidence (2026-12-19)

- Official native install acceptance passed for both MSI and NSIS installers.
- Actual in-place upgrades from published v0.3.1 MSI/NSIS to v0.4.0 succeeded 2/2; protected synthetic request identity, name and URL survived upgrade and restart ([run](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540303139)).
- Focused GUI/CLI reports were identical per installer: 11 PASS, 1 FAIL, 2 BLOCKED, 1 PARTIAL, 2 NOT TESTED. The failure was the absent dedicated CLI-guide link in native Help/About; Copy CLI Command was not reached. Folder-picker cases were blocked by UI Automation not exposing the Select Folder button, not by a demonstrated product failure. Persian response worked; full RTL UI, exact mid-write interruption and official-release CLI Ctrl+C PTY remain unverified ([run and evidence](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50540155205)).
- These focused subtest counts are separate from the historical 71-case RC3 inventory above. Issue [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33) remains open; do not describe full acceptance as complete.
