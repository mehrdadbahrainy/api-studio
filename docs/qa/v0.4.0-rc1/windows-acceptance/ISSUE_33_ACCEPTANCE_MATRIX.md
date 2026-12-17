# Issue #33 acceptance matrix

| Criterion | Status | Evidence and remaining work |
| --- | --- | --- |
| Deterministic versioned project format, strict validation and integrity, open/save, secret references and exclusions | BLOCKED | PROJECT-01/02, SEC-02/03, STORE-03. No isolated GUI project round trip. |
| Shared scenario engine and native/CLI transport semantics | BLOCKED | CLI-01/02 and PARITY-01. Exact-head source has a Node CLI entry point. End-to-end semantics were unverified locally. |
| Offline validation, explicit selection, documented exits, sanitized JSON/JUnit | FAIL | CLI-01 discoverability failed for the Windows distribution inspected. CLI-02 behavior was blocked. |
| Four-step GUI-created Git-cloned scenario and GUI/CLI/Actions parity | BLOCKED | PARITY-01. Successful CI jobs are supporting evidence only. |
| Asset naming, native regressions, provenance and delivered/deferred scope | BLOCKED | CI names and hashes pass PROV-03. Uploaded release assets and installed EXE provenance remain unverified. See dependencies below. |
| English/Persian docs, example workflow, automated gates and genuine installed Windows acceptance | BLOCKED | Both language documentation files exist in source. Seven run jobs passed including installed MSI acceptance on CI. Local full GUI coverage and example workflow acceptance remain open. |

- #9 remains open for OS picker, corrupt import and historical encrypted migration. Local native evidence did not close these gaps.
- #20 remains open. Prior release CI cannot establish RC1 personal Windows acceptance. Local picker, DPI/accessibility, injected write failures and concurrency remain unverified.
- #26 delivered scenario functionality is a prerequisite. No local runner or report-export acceptance was achieved here. cURL/multipart remain outside this acceptance scope.
- #30 remains open. The MSI comparison and separate EXE provenance gap are recorded in BUILD_PROVENANCE.md.
- #32 is addressed by internally consistent CI ZIP names and hashes for this run. Verification against eventual uploaded asset names remains pending.
