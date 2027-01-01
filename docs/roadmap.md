# API Studio roadmap | نقشه راه

Updated for the published stable v0.4.2 and active v0.4.3 development on 2027-01-01. Development and planned features are not available in released binaries until verified publication.

| Version | Status | Scope |
| --- | --- | --- |
| v0.3.0 | Released (2026-11-30) | Script-free scenarios, extraction, assertions, run/cancel and redacted JSON |
| v0.3.1 | Released (2026-12-02) | Corrective documentation/update/provenance changes |
| v0.4.0 | Released (2026-12-19) | Portable Git-friendly projects, Windows standalone CLI, JSON/JUnit reporting and CI integration |
| v0.4.1 | [Released (2026-12-27)](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1) | Request-specific SSL/TLS verification with secure default/explicit warning, persisted request/scenario, portable/CLI scope |
| v0.4.2 | [Released (2026-12-30)](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.2); [exact main CI 8/8](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846) | Import cURL to request form and Copy as cURL; parse but never execute pasted commands, report unsupported options, handle quoting and sensitive values |
| v0.4.3 | [Development candidate, qualification pending](https://github.com/mehrdadbahrainy/api-studio/issues/42) · [guide](v0.4.3-file-uploads.md) | Typed text/file multipart rows and raw binary body for valid body-bearing requests; deliberate local-file permission and safe Scenario/CLI/import contracts |
| v0.5.0 | Planned, not implemented or released | MCP Server/Connector with explicit scope, authorization, reviewed inputs and scenario integration |

Previous released assets remain immutable. v0.4.2 exact-source CI and publisher: [CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846), [verified Release publish](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621). The historical v0.4.1 release did not contain cURL. Real multipart file upload, raw binary upload, MCP, OAuth flows, broad GraphQL-specific support and additional platforms are not in the current release.

Outstanding acceptance: [Issue #33](https://github.com/mehrdadbahrainy/api-studio/issues/33) (personal Windows-profile QA, native folder-picker automation, exact mid-write interruption, historical published-CLI Ctrl+C PTY, broader workflow/security qualification). This does not invalidate the verified 0.4.1 or 0.4.2 CI results, nor mean these cases passed. Keep current features stable, preserve existing tests and require each future stable version to pass exact-source release gates.

## فارسی

نسخه فعلی **0.4.2** در ۳۰ دسامبر ۲۰۲۶ منتشر شد. تبدیل دوطرفه cURL همراه با پیش‌نمایش مخفی و تأیید آگاهانه، با حفظ پیش‌فرض امن SSL/TLS و قابلیت‌های قبلی، [تأیید شد](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52762429846).

- 0.4.2 منتشر شد: [راهنما و محدودیت‌ها](v0.4.2-curl.md). [انتشار تاییدشده](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52771165621).
- 0.4.3 در حال توسعه است: [ارسال فایل](https://github.com/mehrdadbahrainy/api-studio/issues/42) در multipart و Body باینری خام، انتخاب صریح فایل و Scenario/CLI/Import، بدون تبدیل ضمنی یا خواندن خودکار فایل. GET/HEAD بدون Body باقی می‌مانند. [راهنمای نامزد نسخه](v0.4.3-file-uploads.md#fa)؛ انتشار و تأیید نهایی هنوز انجام نشده است.
- 0.5.0 در برنامه توسعه است: MCP Server و Connector، با کنترل دسترسی و محدوده صریح. هیچ‌کدام در نسخه منتشرشده 0.4.2 وجود ندارند.
- توافق درباره نسخه هدف یا برنامه هفتگی تضمین تاریخ انتشار نیست. انتشار بعد از تایید معیارهای پذیرش، CI و تصمیم مالک انجام می‌شود.

[تاریخچه تغییرات](../CHANGELOG.md) | [فهرست مستندات](README.md) | [سند تصمیم‌ها و نقشه راه مالک (Google Drive، ممکن است نیازمند دسترسی باشد)](https://docs.google.com/document/d/1c_9gC-7vhMQzgogBgm7DevEEXRd6-hEq9JKLcoTYneg/edit)
