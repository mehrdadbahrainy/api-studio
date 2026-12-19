# RC3 installed GUI and CLI follow-up

**BLOCKED** for full native acceptance. Existing Windows installation version 0.4.0 matches the RC3 NSIS payload. Source 7085ccc3fcfa78217947effa0a65b89dc730662d, run 50297620943, artifact 17226953277.

| ID | Status | Native observation |
| --- | --- | --- |
| G01 | PASS | Native title bar Close removed the desktop window. Reopening API Studio rendered WebView content. |
| G02 | PASS | One normal restart returned a responsive window with Collections, Scenarios and History. No visible dialog or matching Application Error/WER event in the one-hour query. |
| C17 | PASS | The packaged CLI ran the four-step fixture with XML special characters in synthetic scenario/request names. JUnit parsed and the user-supplied label was excluded. |
| C21 | PASS | Native interactive PowerShell PTY received Ctrl+C after GET /slow. The cmd wrapper prompt was answered N and PowerShell LASTEXITCODE was 130. One cancelled and one skipped, no subsequent request and zero matching CLI orphans. |
| E02 | PASS | Imported no personal workspace data. Entered synthetic JSON in the separate portable editor, validated it, and saved using the native Select Folder picker into a new Git repository. Committed the saved file. |
| E03 | PASS | Cloned the native-GUI-saved file to a path containing spaces, verified identical bytes and ran the packaged CLI with explicit flow/local IDs. Exit 0 and four passes. |
| E04 | PASS | The same portable project ran in the installed GUI and CLI. Both reported four passes and the endpoint validated extraction-dependent tokens and IDs. |
| H11 | PASS | Actual GUI and CLI request sequence and authentication categories matched in the attached synthetic loopback request log. |

The JSON scenario was prepared from a synthetic fixture and entered in the native portable editor. E01 (creating the scenario step-by-step in the GUI builder) remains open. GUI project reopen and deterministic re-save, GUI failure/missing-secret/timeout/cancel parity, storage durability, migration, path containment, clean reinstall and QA-only Actions remain open. No personal workspace export is included. This follow-up did not run destructive fault injection, overwrite or uninstall the current installation.

Eight transitions to PASS. Consolidated 71: 43 PASS, 0 FAIL, 28 BLOCKED, 0 NOT TESTED. Prior reports remain as historical snapshots.

Additional synthetic overwrite probe: a second Create project in folder action against the same QA path returned 'Existing files are protected'; the project remained byte-identical with a clean Git worktree. This observation does not complete migration or protected workspace import.
