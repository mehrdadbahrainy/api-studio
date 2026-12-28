# API Studio roadmap | نقشه راه

Updated for the published stable v0.4.1 on 2026-12-27. Planned features are not commitments or available functionality.

| Version | Status | Scope |
| --- | --- | --- |
| v0.3.0 | Released (2026-11-30) | Script-free scenarios, extraction, assertions, run/cancel and redacted JSON |
| v0.3.1 | Released (2026-12-02) | Corrective documentation/update/provenance changes |
| v0.4.0 | Released (2026-12-19) | Portable Git-friendly projects, Windows standalone CLI, JSON/JUnit reporting and CI integration |
| v0.4.1 | [Released (2026-12-27)](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1) | Request-specific SSL/TLS verification with secure default/explicit warning, persisted request/scenario, portable/CLI scope |
| v0.4.2 | Candidate source implemented; [exact hosted qualification 8/8 passed](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52241876623); owner decision/release pending | Import cURL to request form and Copy as cURL; parse but never execute pasted commands, report unsupported options, handle quoting and sensitive values |
| v0.5.0 | Planned, not implemented or released | MCP Server/Connector with explicit scope, authorization, reviewed inputs and scenario integration |

Previous released assets remain immutable. v0.4.1 exact-source CI and publisher: [CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079), [verified Release publish](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030). cURL and MCP do not exist in v0.4.1. Real multipart file upload, OAuth flows, broad GraphQL-specific support and additional platforms are not confirmed for the current release.

Outstanding acceptance: [Issue #33](https://github.com/mehrdadbahrainy/api-studio/issues/33) (personal Windows-profile QA, native folder-picker automation, exact mid-write interruption, historical published-CLI Ctrl+C PTY, broader workflow/security qualification). This does not invalidate the verified 0.4.1 CI results, nor mean these cases passed. Keep current features stable, preserve existing tests and require each future stable version to pass exact-source release gates.

## فارسی

نسخه فعلی **0.4.1** در ۲۷ دسامبر ۲۰۲۶ منتشر شد. کنترل گواهی SSL/TLS در سطح Request با پیش‌فرض امن، هشدار هنگام غیرفعال‌سازی، پشتیبانی Scenario و CLI و حفظ استقلال درخواست‌ها تایید شده است.

- 0.4.2 در شاخهٔ نامزد پیاده‌سازی شده ولی منتشر نشده است: تبدیل دوطرفه cURL و فرم Request، بدون اجرای دستور، با پیش‌نمایش مخفی و تأیید آگاهانه مقادیر حساس. [راهنما و محدودیت‌های نامزد](v0.4.2-curl.md). [CI دقیق نامزد ۸/۸ موفق](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52241876623)؛ هنوز تصمیم مالک، Merge، آزمون دقیق main و انتشار باقی است.
- 0.5.0 در برنامه توسعه است: MCP Server و Connector، با کنترل دسترسی و محدوده صریح. هیچ‌کدام در نسخه منتشرشده 0.4.1 وجود ندارند.
- توافق درباره نسخه هدف یا برنامه هفتگی تضمین تاریخ انتشار نیست. انتشار بعد از تایید معیارهای پذیرش، CI و تصمیم مالک انجام می‌شود.

[تاریخچه تغییرات](../CHANGELOG.md) | [فهرست مستندات](README.md) | [سند تصمیم‌ها و نقشه راه مالک (Google Drive، ممکن است نیازمند دسترسی باشد)](https://docs.google.com/document/d/1c_9gC-7vhMQzgogBgm7DevEEXRd6-hEq9JKLcoTYneg/edit)
