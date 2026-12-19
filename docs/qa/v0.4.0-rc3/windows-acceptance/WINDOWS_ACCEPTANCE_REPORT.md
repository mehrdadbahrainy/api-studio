# API Studio v0.4.0 RC3 Windows acceptance

**BLOCKED.** The CLI, native cmd.exe Ctrl+C and both installer payload identities passed. Isolated native desktop lifecycle, durability, security and GUI parity remain essential open gates. 71 cases, 33 PASS, 0 FAIL, 37 BLOCKED, 1 NOT TESTED and 0 NOT APPLICABLE. Overall pass rate 46.5%; executed cases 100.0% passed.

Windows Pro 26H2 x64 26300.10251; PowerShell 7.7.0; WebView2 159.0.4402.72; machine Node 24.15.0; process-local verified Node 22.22.0. The pre-existing desktop executable matched the verified NSIS payload. The current profile contains existing protected app data, so it was not used for desktop testing. No screenshots were captured.

| ID | Status | Check |
| --- | --- | --- |
| C01 | PASS | Help from unpacked CLI directory |
| C06 | PASS | Offline validation from absolute path with spaces |
| C10 | PASS | Explicit selection and Git-cloned four-step scenario |
| C11 | PASS | Failed assertion and stop on failure |
| S01 | PASS | Missing injected secret |
| C08 | PASS | Invalid scenario ID |
| C09 | PASS | Invalid environment ID |
| C07 | PASS | Omitted explicit selection |
| H09 | PASS | Streamed body timeout |
| H01 | PASS | HTTP methods, statuses, headers, query, JSON and text |
| H10 | PASS | Safe controlled failure bad |
| H08 | PASS | Safe controlled failure refused |
| S03 | PASS | Untrusted HTTPS certificate |
| C12 | PASS | malformed project |
| C13 | PASS | unsupported project |
| C14 | PASS | dangling project |
| C15 | PASS | oversized project |
| S05 | PASS | Refuse report overwrite of the project |
| C18 | PASS | Refuse overwriting an existing report |
| S02 | PASS | Synthetic canary scan |
| P01 | PASS | GitHub artifact identity and outer digest |
| P02 | PASS | Inner hashes, schema 2 and source lineage |
| P03 | PASS | Installer and payload signature inspection |
| P04 | PASS | Independent MSI payload identity |
| P05 | PASS | Independent NSIS payload identity |
| P06 | PASS | Pre-existing local application identity |
| ENV | PASS | Local environment and workspace preflight |
| P07 | BLOCKED | Clean isolated installer lifecycle |
| C02 | PASS | Packaged launcher and dependency discoverability |
| C03 | PASS | Absolute invocation and paths with spaces |
| C04 | PASS | Bilingual CLI documentation and version discovery |
| C05 | BLOCKED | Native Help/About CLI discoverability and copy action |
| C16 | PASS | PowerShell XML parse of CLI reports |
| C17 | NOT TESTED | Dedicated XML special-character exercise |
| C19 | PASS | Actual interactive native Ctrl+C, cmd.exe |
| C20 | PASS | Cancellation safety and cleanup |
| C21 | BLOCKED | PowerShell host Ctrl+C exit parity |
| G01 | BLOCKED | Launch and graceful shutdown |
| G02 | BLOCKED | Restart and crash/visible errors |
| G03 | BLOCKED | Navigation and responsiveness |
| G04 | BLOCKED | English/Persian, RTL and labels |
| G05 | BLOCKED | About version |
| G06 | BLOCKED | Collections and nested folders |
| G07 | BLOCKED | Requests and environments |
| G08 | BLOCKED | Request auth, headers, query and bodies |
| G09 | BLOCKED | History and response rendering |
| G10 | BLOCKED | Native import/export and OS picker |
| G11 | BLOCKED | GUI project re-save/deterministic diff and reopen |
| G12 | BLOCKED | Sanitized desktop screenshots |
| E01 | BLOCKED | Create four-step GUI scenario |
| E02 | BLOCKED | Commit GUI-authored project |
| E03 | BLOCKED | Clone and run same GUI-authored project in CLI |
| E04 | BLOCKED | GUI/CLI success and extraction parity |
| E05 | BLOCKED | GUI/CLI failure parity |
| E06 | BLOCKED | GUI/CLI missing-secret parity |
| E07 | BLOCKED | GUI/CLI timeout and cancellation parity |
| E08 | BLOCKED | QA-only Actions parity and failed assertion job |
| D01 | BLOCKED | Normal save and restart |
| D02 | BLOCKED | Immediate close after save |
| D03 | BLOCKED | Interruption after completed save |
| D04 | BLOCKED | Interrupted write before completion |
| D05 | BLOCKED | Recovery of prior data |
| D06 | BLOCKED | Vault restart persistence |
| D07 | BLOCKED | Vault after interruption |
| D08 | BLOCKED | Protected import and overwrite |
| D09 | BLOCKED | v0.3.1 fixture migration and recovery |
| H11 | BLOCKED | GUI transport response parity |
| H12 | BLOCKED | GUI Cancel comparison |
| S06 | BLOCKED | Native project path and containment security |
| S07 | BLOCKED | Native exports exclude captures and history |
| S08 | BLOCKED | Native protected overwrite/migration safety |

[Structured results](TEST_RESULTS.json) · [Issue #33 acceptance matrix](ISSUE_33_ACCEPTANCE_MATRIX.md)
