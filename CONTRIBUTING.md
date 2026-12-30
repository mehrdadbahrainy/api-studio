# Contributing to API Studio

API Studio is a local-first Angular + Tauri REST client. Focus on usability, predictable behavior, secure local persistence and reliable Windows desktop installs.

## Project references

- [Documentation index](docs/README.md) · [Current roadmap](docs/roadmap.md) · [Security policy](SECURITY.md)
- [Latest release](https://github.com/mehrdadbahrainy/api-studio/releases/latest) · [Changelog](CHANGELOG.md) · [Persian quickstart](QUICKSTART.fa.md)
- [Issues](https://github.com/mehrdadbahrainy/api-studio/issues) for reproducible bugs and approved work; [Pull Requests](https://github.com/mehrdadbahrainy/api-studio/pulls) for review and evidence.
- [Product roadmap](https://docs.google.com/document/d/1c_9gC-7vhMQzgogBgm7DevEEXRd6-hEq9JKLcoTYneg/edit) for product decisions and acceptance criteria. Product-direction changes require the owner's approval.

## Pull request checklist

1. Reference an issue and describe the user journey, acceptance criteria and known limitations.
2. Keep changes scoped; add unit tests for parsers/storage/request behavior and Playwright E2E for visible workflows.
3. Run `npm ci --no-audit --no-fund`, `npm run test:core`, `npm run test:cli`, `npm run typecheck`, `npm run build`, and `npm run test:e2e` (after `npx playwright install chromium`); run `npm run test:memory` after the production build when relevant.
4. Require the full CI gate on the exact PR candidate for release work, including both installed Windows MSI and NSIS WebView2 acceptance. Desktop build alone is not a native test.
5. Summarize risks to existing workspaces. Verify saved data and migrations; never treat an MSI build alone as proof of usability.
6. Keep the English/Persian guides, user help, docs index, changelog, roadmap, version strings and release notes consistent. Document limitations honestly, mark historical records as historical, and do not rewrite prior test outcomes. Identify candidate installers with the exact source commit and run in BUILD-INFO.json. Use official Releases and checksums when diagnosing a local build.

## Security and compatibility

- Never execute imported Postman scripts or API requests automatically. Postman imports must preserve existing Workspace data and clearly warn on unsupported formats.
- Never log access tokens, passwords, sensitive headers or raw request bodies. JSON exports are unencrypted; DPAPI protection is bound to a Windows user, not portable.
- Never delete previous vaults before verified migration. Keep fallback behavior testable, including wrong password, disk failure and interrupted writes.
- Do not add telemetry, mandatory accounts, cloud dependencies or runtime CDN assets without product/security review.
- For additional native Postman File Picker and real v0.1.2-vault upgrade testing, see [QA issue #9](https://github.com/mehrdadbahrainy/api-studio/issues/9).

## Release policy

Stable releases must use the **exact main source SHA** after an approved, green PR. The eight current gates are locked fresh dependencies/core/CLI/typecheck/production Angular, real Chromium E2E, Chromium memory, Linux and macOS portable Rust storage, Windows build, and separate real installed MSI/NSIS WebView2 migration/restart/uninstall acceptance. Attach Windows x64 EXE and MSI, standalone CLI ZIP, BUILD-INFO.json, SHA256SUMS.txt and clear security/upgrade notes. Keep past release binaries/tags immutable.

For stable releases, download the Windows installer artifact from the successful CI run for the release commit on main. Verify BUILD-INFO.json identifies that commit and version, and validate installers against SHA256SUMS.txt. Use the matching changelog entry for release notes and document the standalone Windows x64 CLI package and Node.js 22 requirement. The version-specific publisher verifies the approved PR merge, latest success of all eight jobs on the exact main run, Windows build attempt and installed acceptance, manifest and checksums, then stages and independently byte-verifies all uploaded assets before public publication. Never overwrite a prior release. After publication verify the public tag, five digest identities, current Release status, and update documentation with actual CI evidence. [v0.4.2 main CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846) · [publisher](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621).

[v0.1.4 full CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/44063915754) and [release workflow](https://github.com/mehrdadbahrainy/api-studio/actions/runs/44065235512) both succeeded. Additional releases must repeat the gates. CI does not guarantee compatibility with every Windows machine.

Scenario Runner shipped in v0.3.0; Git-friendly projects, CLI and JSON/JUnit reporting shipped in v0.4.0. Test CLI validation and execution separately, keep secrets out of Git and reports, and track outstanding acceptance in issue #33. Request-specific TLS verification shipped in v0.4.1, secure by default. cURL shipped in v0.4.2; [file uploads](https://github.com/mehrdadbahrainy/api-studio/issues/42) are planned only for v0.4.3, and MCP remains planned for v0.5.0. Keep Help/About URLs restricted to official project destinations; do not execute remote release artifacts or Postman scripts automatically.
