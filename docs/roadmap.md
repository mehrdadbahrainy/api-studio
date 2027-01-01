# API Studio roadmap | نقشه راه

Updated for the published stable v0.4.3 on 2027-01-01. Planned features are not commitments or available functionality.

| Version | Status | Scope |
| --- | --- | --- |
| v0.3.0 | Released (2026-11-30) | Script-free scenarios, extraction, assertions, run/cancel and redacted JSON |
| v0.3.1 | Released (2026-12-02) | Corrective documentation/update/provenance changes |
| v0.4.0 | Released (2026-12-19) | Portable Git-friendly projects, Windows standalone CLI, JSON/JUnit reporting and CI integration |
| v0.4.1 | [Released (2026-12-27)](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1) | Request-specific SSL/TLS verification with secure default/explicit warning, persisted request/scenario, portable/CLI scope |
| v0.4.2 | [Released (2026-12-30)](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.2); [exact main CI 8/8](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846) | Import cURL to request form and Copy as cURL; parse but never execute pasted commands, report unsupported options, handle quoting and sensitive values |
| v0.4.3 | [Released (2027-01-01)](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3); [exact main CI 8/8](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) · [guide](v0.4.3-file-uploads.md) | Typed text/file multipart rows and raw binary body for valid body-bearing requests; deliberate local-file permission and safe Scenario/CLI/import contracts |
| v0.5.0 | Planned, not implemented or released | MCP Server/Connector with explicit scope, authorization, reviewed inputs and scenario integration |

Previous released assets remain immutable. v0.4.3: [Exact-main CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) succeeded after a single MSI retry on the unchanged artifact (initial upload tests passed; the existing workspace timing assertion failed; [#44](https://github.com/mehrdadbahrainy/api-studio/issues/44) tracks the observation). [Verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53176478991) checks five public asset bytes. Personal-profile QA remains separate. v0.4.2 exact-source CI and publisher: [CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846), [verified Release publish](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621). The historical v0.4.1 release did not contain cURL. MCP, OAuth flows, broad GraphQL-specific support and additional platforms are not in the current release.

Outstanding acceptance: [Issue #33](https://github.com/mehrdadbahrainy/api-studio/issues/33) (personal Windows-profile QA, native folder-picker automation, exact mid-write interruption, historical published-CLI Ctrl+C PTY, broader workflow/security qualification). This does not invalidate the verified 0.4.1 or 0.4.2 CI results, nor mean these cases passed. Keep current features stable, preserve existing tests and require each future stable version to pass exact-source release gates.

## فارسی

نسخه فعلی **0.4.3** در ۱ ژانویه ۲۰۲۷ منتشر شد؛ [CI نهایی ۸/۸](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) و [انتشار تاییدشده](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53176478991)؛ تلاش مجدد MSI روی همان بسته موفق بود و خطای اولیه در [Issue #44](https://github.com/mehrdadbahrainy/api-studio/issues/44) ثبت شده است.

- 0.4.2 منتشر شد: [راهنما و محدودیت‌ها](v0.4.2-curl.md). [انتشار تاییدشده](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621).
- 0.4.3 منتشر شد: [ارسال فایل](https://github.com/mehrdadbahrainy/api-studio/issues/42) در multipart و Body باینری خام، انتخاب صریح فایل و Scenario/CLI/Import، بدون تبدیل ضمنی یا خواندن خودکار فایل. GET/HEAD بدون Body باقی می‌مانند. [راهنمای نسخه](v0.4.3-file-uploads.md#fa)؛ انتشار تایید شده است.
- 0.5.0 در برنامه توسعه است: MCP Server و Connector، با کنترل دسترسی و محدوده صریح. هیچ‌کدام در نسخه منتشرشده 0.4.3 وجود ندارند.
- توافق درباره نسخه هدف یا برنامه هفتگی تضمین تاریخ انتشار نیست. انتشار بعد از تایید معیارهای پذیرش، CI و تصمیم مالک انجام می‌شود.

[تاریخچه تغییرات](../CHANGELOG.md) | [فهرست مستندات](README.md) | [سند تصمیم‌ها و نقشه راه مالک (Google Drive، ممکن است نیازمند دسترسی باشد)](https://docs.google.com/document/d/1c_9gC-7vhMQzgogBgm7DevEEXRd6-hEq9JKLcoTYneg/edit)
