# Issue #33 acceptance audit

| Current #33 acceptance criterion | Status | Local Windows evidence | CI-only / gaps |
| --- | --- | --- | --- |
| Versioned deterministic Git projects; validation; explicit secret references; GUI open/save and safe storage | BLOCKED | CLI validation rejected malformed, unsupported, dangling and oversized files. Local clone and canary scan succeeded. | GUI serialization, export exclusions, overwrite and migration remain blocked. |
| Shared headless scenario/HTTP; timeout, assertions, extraction, cancellation, stop on failure | BLOCKED | Four-step packaged flow and failed assertions, extraction, stop and streamed timeout passed. | Interactive Windows Ctrl+C and equivalent GUI runs remain unverified. |
| Offline validate, explicit selection, documented pass/failure/config/cancellation codes, safe JSON/JUnit | BLOCKED | CLI exits 0/1/2, no fixture calls for validate/invalid input and parsed redacted reports. | Code 130 and dedicated special-character XML test remain pending. |
| GUI-created four-step Git-cloned scenario in CLI/Actions, with failure, secrets and cancellation parity | BLOCKED | Git clone of QA-authored fixture ran through the real CLI, including an intentional exit 1. | GUI-authored fixture and isolated QA Actions run were unavailable. |
| #32 asset names; review native #9/#20 and provenance #30; reconcile #26 and deferred scope | FAIL | Exact ZIP names/hash entries match. MSI payload differs from documented executable SHA-256. | Release upload names await final release assets. #9 historical vault/picker, #20 local interactive native scope and #30 lineage concerns remain. #26 scenario runner limited requalification through CLI; cURL/multipart and MCP remain deferred/out of scope. |
| English/Persian docs, example workflow, automated gates and installed Windows/WebView2; exact-main publication | BLOCKED | Bilingual Windows CLI document and genuine packaged Windows CLI verified. | Seven successful PR CI jobs include clean MSI install/WebView2. Local clean desktop acceptance, parity example workflow and exact-main release gate remain open. |

#35 packaged CLI discoverability and execution passed for this ZIP. Issue closure remains with its maintainer. RC1 native tests that were previously blocked remain blocked for RC2 when they require the desktop application or isolation.
