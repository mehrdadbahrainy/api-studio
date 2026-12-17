# GUI, Git and CLI parity

A QA-authored version-1 project was committed to a synthetic Git repository, cloned to a directory with spaces and run using the packaged CLI. A decoy environment targeted a closed local port. Selection of the local environment produced four ordered requests.

| Step | CLI result | Native GUI |
| --- | --- | --- |
| POST /login | 200; extracted synthetic token | Blocked |
| POST /orders | 201; fixture accepted extracted Bearer token and returned ID | Blocked |
| GET /orders/42 | 200; JSON state assertion passed | Blocked |
| PATCH /orders/42 | 200; same extracted ID and token accepted | Blocked |

CLI success, failed assertion, missing secret and timeout were exercised. Native GUI comparisons and interactive Windows cancellation remain blocked. The fixture did not originate from the GUI, so the four-step acceptance criterion remains open. A QA-only Actions run using the GUI-created project was blocked by the same prerequisite. The pinned validate workflow runs checkout-based tests and verifies packaged help and invalid input; the observed seven successful jobs do not establish parity for this local fixture.

[Sanitized project](cli/synthetic-project.json) records the loopback ports used in the test. The [harness](cli/run-qa.cjs) allocates fresh ports; run it beside an extracted verified `packaged cli` directory with Node 22.22.0 on PATH. The TLS case additionally expects a disposable loopback certificate and key named `localhost certificate.pem` and `localhost key.pem`.
