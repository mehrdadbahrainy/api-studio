# Release readiness

**FAIL.** The verified MSI payload and BUILD-INFO executableSha256 disagree. Supply a corrected candidate whose manifest explicitly identifies installed payloads, and compare the installed binary to the matching manifest entry on a disposable Windows user or VM. Both reviewed installers report NotSigned. The packaged CLI passed its runnable-distribution regression before the provenance discrepancy was found.

41 cases — 25 PASS, 1 FAIL, 14 BLOCKED, 1 NOT TESTED, 0 NOT APPLICABLE. Pass rate 61.0% overall and 96.2% among PASS/FAIL cases.

Repeat native desktop acceptance, storage durability and recovery, GUI/Git/CLI parity and interactive Windows Ctrl+C. Final approval still requires exact-main CI and final release asset provenance.
