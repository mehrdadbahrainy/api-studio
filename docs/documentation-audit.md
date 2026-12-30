# Documentation audit — v0.4.1 (historical)

This maintenance review covers the repository’s user-facing and historical Markdown documentation. It does not change the published binaries, tag or test results, or implement future roadmap features.

## Scope and corrections

- English and Persian overview, installation, GUI usage, request and scenario design, backup and portable project formats, CLI setup and commands, CI usage, troubleshooting, security and roadmap.
- Release status, version labels, checksums, source commit and CI evidence are reconciled with the [published v0.4.1 release](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1), [exact release-source CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079) and [publisher run](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030).
- Historical QA, dependency recovery, design and performance records are explicitly labeled archival. Original observations remain intact and are not represented as current release results.
- The [documentation index](README.md) separates current guides from historical records. The roadmap distinguishes released work from proposed cURL conversion and MCP tooling.

## Verification

- Reviewed application labels and constraints against source and documented the current portable project schema and CLI flags.
- Executed the four-step [synthetic portable project](examples/api-studio.project.json) against the local repository HTTP fixture with the official released standalone CLI: validation succeeded, all four steps passed, zero failed/skipped/cancelled, and redacted JSON/JUnit reports were generated. The local verification used Node 24; the release pipeline separately verifies the supported Node 22 environment.
- Checked local documentation link paths and Markdown anchors; no missing targets found. Verified GitHub release, asset, run and issue links using repository metadata. Private security reporting is conditional on repository settings. External historical npm version pages were not reachable via the browser check, not established as invalid; archived references are retained.
- Encoding and whitespace validation passed. No source code or executable CI workflow changes are required for this maintenance review.

## Limits that remain explicit

- Windows x64 is the current installer distribution; cross-platform source tests are not evidence of packaged Linux/macOS releases.
- [Issue #33](https://github.com/mehrdadbahrainy/api-studio/issues/33) tracks additional real-environment acceptance. Simulated installer tests are not equivalent to every user’s actual Windows profile, legacy data, native folder selection or workload.
- The v0.4.1 release did not include cURL import/export or MCP tooling. cURL shipped later in v0.4.2; MCP remains planned. See the [current documentation index](README.md). Browser preview cannot use insecure TLS; the request-local desktop/CLI opt-out is restricted to trusted testing, and no independent security audit is claimed.

## خلاصه فارسی

راهنماهای فارسی و انگلیسی نصب، کار با برنامه، سناریو، پروژه قابل انتقال، CLI و CI، امنیت، رفع خطا و نقشه راه بررسی و تکمیل شدند. نمونه چهارمرحله‌ای با CLI منتشرشده و سرور آزمایشی محلی اجرا شد و هر چهار مرحله موفق بود. ارجاعات داخلی و لینک‌های اصلی GitHub بررسی شدند. گزارش‌های قدیمی به عنوان سابقه همان آزمایش نگهداری می‌شوند و وضعیت انتشار جدید جای نتیجه تاریخی را نمی‌گیرد. این به‌روزرسانی مستندات، فایل‌های منتشرشده نسخه 0.4.1 را تغییر نمی‌دهد.
