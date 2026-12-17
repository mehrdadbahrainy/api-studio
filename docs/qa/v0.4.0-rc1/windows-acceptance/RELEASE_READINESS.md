# Release readiness

**FAIL** for local v0.4.0 RC1 Windows acceptance. The Windows distribution inspected offered no discoverable runnable CLI, which prevents the required installed-distribution and parity acceptance. 26 cases, 8 PASS, 1 FAIL, 17 BLOCKED, 0 NOT TESTED, 0 NOT APPLICABLE. Pass rate across the inventory 30.8%; pass rate among executed PASS/FAIL cases 88.9%.

Run the remaining tests in a disposable Windows user or VM using the independently verified installer and a published supported CLI entry point. Establish installed EXE byte lineage and record portable project round trips, transport, security, durability, and four-step parity. Release gating still requires verified exact-main CI and final release artifact provenance.
