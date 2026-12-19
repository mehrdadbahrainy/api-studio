# GUI, Git and CLI parity

The QA-authored synthetic project was committed in a local repository, cloned to a path containing spaces and run via the deployed CLI with explicitly selected IDs. A decoy environment targeted a closed local port. Actual ordered requests were POST /login, POST /orders, GET /orders/42 and PATCH /orders/42. The first request used an injected secret; subsequent ones used the extracted token. ID extraction drove the last two requests. All four steps passed. Intentional assertion failure, missing secrets, timeout and CLI cancellation were separately recorded.

GUI authorship, deterministic GUI re-save, native request/outcome comparison and a QA Actions run using the GUI-created fixture remain blocked. Pinned CI builds and tests the source, tests packaged help/configuration and runs separate clean-host desktop jobs. Those existing jobs and the hosted cancellation test do not supply user-machine GUI-to-Git parity. [Fixture and outputs](cli)
