# API Studio v0.4.0 RC2 Windows acceptance

**FAIL.** The extracted MSI application payload failed the executable byte identity check. 41 cases — 25 PASS, 1 FAIL, 14 BLOCKED, 1 NOT TESTED, 0 NOT APPLICABLE. Pass rate 61.0% overall and 96.2% among PASS/FAIL cases.

Windows Pro 26H2 x64 build 26300.10251; PowerShell 7.7.0; WebView2 159.0.4402.55. Process-local Node 22.22.0 ran the verified packaged CLI from Windows cmd.exe. Verified package tests were completed before the MSI payload discrepancy was discovered. Desktop installation and further candidate execution were stopped when the discrepancy was found.

RC2 resolves the discoverability and runnable-wrapper symptom tracked in #35 for this separately distributed CLI. Essential GUI, storage, parity and Ctrl+C checks remain open. No native desktop screenshot was captured. Existing workspace contents were never opened or changed during RC2 testing.

| ID | Status | Check |
| --- | --- | --- |
| CLI-01 | PASS | Help from unpacked CLI directory |
| CLI-02 | PASS | Offline validation from absolute path with spaces |
| CLI-03 | PASS | Explicit selection and Git-cloned four-step scenario |
| CLI-04 | PASS | Failed assertion and stop on failure |
| CLI-05 | PASS | Missing injected secret |
| CLI-06 | PASS | Invalid scenario ID |
| CLI-07 | PASS | Invalid environment ID |
| CLI-08 | PASS | Omitted explicit selection |
| CLI-09 | PASS | Streamed body timeout |
| HTTP-01 | PASS | HTTP methods, statuses, headers, query, JSON and text |
| HTTP-02 | PASS | Safe controlled failure bad |
| HTTP-03 | PASS | Safe controlled failure refused |
| SEC-01 | PASS | Untrusted HTTPS certificate |
| INPUT-malformed | PASS | malformed project |
| INPUT-unsupported | PASS | unsupported project |
| INPUT-dangling | PASS | dangling project |
| INPUT-oversized | PASS | oversized project |
| SEC-02 | PASS | Refuse report overwrite of the project |
| SEC-03 | PASS | Refuse overwriting an existing report |
| SEC-04 | PASS | Synthetic canary scan |
| ENV-01 | PASS | Windows and runtime identification |
| PROV-01 | PASS | Artifact, individual package checksums and manifest names |
| PROV-02 | PASS | Exact source lineage |
| PROV-03 | PASS | Installer signing |
| PROV-04 | FAIL | MSI executable matches the build manifest |
| PROV-05 | BLOCKED | Existing executable attributable to RC2 |
| CLI-10 | PASS | Paired report parsing |
| CLI-11 | NOT TESTED | Hostile text in emitted XML attributes |
| WIN-01 | BLOCKED | Isolated installation and uninstall/update |
| GUI-01 | BLOCKED | Native GUI and About |
| GUI-02 | BLOCKED | Native request editor, data and transport |
| UX-01 | BLOCKED | In-app CLI discoverability and command copy |
| PROJECT-01 | BLOCKED | Native project round trip, Git diff and exclusions |
| PARITY-01 | BLOCKED | GUI/Git/CLI parity |
| CI-01 | BLOCKED | QA-only Actions parity and assertion failure |
| CANCEL-01 | BLOCKED | Interactive Windows Ctrl+C |
| STORE-01 | BLOCKED | Normal, immediate-close and restart durability |
| STORE-02 | BLOCKED | Interrupted write and recovery |
| STORE-03 | BLOCKED | Migration and overwrite protection |
| SEC-05 | BLOCKED | Desktop path containment and protected overwrite |
| GUI-03 | BLOCKED | Sanitized desktop screenshots |

See [structured results](TEST_RESULTS.json), [build provenance](BUILD_PROVENANCE.md), and the [acceptance matrix](ISSUE_33_ACCEPTANCE_MATRIX.md).
