# RC3 native GUI follow-up

**BLOCKED.** The installed application was tested in the current Windows profile using read-only Windows UI Automation. Its executable SHA-256 is e9a499d5cd91c5999cc2793b2fd4d1a8b1019939f942787e8e290d8d0541a7a0, matching the NSIS payload of run 50297620943 artifact 17226953277, pinned source 7085ccc3fcfa78217947effa0a65b89dc730662d. No installation was performed.

- G03 PASS. Collections, Scenarios and History responded to native navigation. Scenarios exposed New scenario and History rendered Recent Requests. Returned to Collections.
- G05 PASS. Opened the native Help & About dialog; Installed version displayed v0.4.0.
- C05 remains BLOCKED. Help & About exposes a Persian quickstart link. The dialog exposed no dedicated CLI guide. Scenario-editor Copy CLI Command and localized UI remain unverified.

Protected workspace data is present in the current user profile. The window was already open; no real request was sent, no workspace item was edited, and no screenshots were captured. Restart, storage, import/export, GUI-authored project parity and security remain open.

Prior 71 cases: 33 passed, 0 failed, 37 blocked, 1 not tested. Follow-up targeted 36: 2 passed, 0 failed, 34 blocked. Consolidated 71: 35 passed, 0 failed, 35 blocked, 1 not tested. Separate CLI C17 and C21 retain their prior statuses.
