# API Studio documentation | فهرست مستندات

Current stable release: [v0.4.3](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3), Windows x64, published 2027-01-01. Release source `4cafbd138f218f97e573e5a4c395564cf1d819cb`. [Exact-main CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) succeeded after a single MSI retry on the unchanged artifact (initial upload tests passed; the existing workspace timing assertion failed; [#44](https://github.com/mehrdadbahrainy/api-studio/issues/44) tracks the observation). [Verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53176478991) checks five public asset bytes. Personal-profile QA remains separate.

نسخه پایدار فعلی 0.4.3 است. راهنماهای کاربردی زیر برای امکانات منتشرشده نوشته شده‌اند. گزارش‌های تاریخی فقط شواهد همان نسخه یا آزمایش را بیان می‌کنند، نه وضعیت فعلی همه قابلیت‌ها.

## User and integration guides | راهنماهای کاربردی

| Subject | English | فارسی |
| --- | --- | --- |
| Overview and first steps | [README](../README.md) | [راهنمای سریع](../QUICKSTART.fa.md) |
| Installation, GUI, security, troubleshooting | [User guide](user-guide.md) | [راهنمای کاربر](user-guide.fa.md) |
| Script-free scenarios | [Scenario Runner guide](v0.3.0-scenario-runner.md) and [current user guide](user-guide.md#scenarios) | [سناریوها](user-guide.fa.md) |
| Portable projects / schema / Git / CI example | [Portable project contract and example](project-format.md) | [راهنمای پروژه قابل انتقال](project-format.md#fa) |
| Standalone Windows CLI | [Windows CLI guide](windows-cli.md) | [دستورات CLI](windows-cli.md#fa) |
| File uploads (v0.4.3) | [Multipart / binary / attachments](v0.4.3-file-uploads.md) | [راهنمای فارسی](v0.4.3-file-uploads.md#fa) |
| cURL conversion | [v0.4.2 guide](v0.4.2-curl.md) | [راهنمای فارسی](v0.4.2-curl.md#فارسی) |
| Per-request SSL/TLS policy and evidence | [v0.4.1 TLS guide](v0.4.1-tls-verification.md) | [توضیح فارسی TLS](user-guide.fa.md) |
| Security and responsible reporting | [Security policy](../SECURITY.md) | [امنیت](user-guide.fa.md) |
| Current status and roadmap | [Roadmap](roadmap.md) | [نقشه راه](roadmap.md) |
| Documentation verification | [Audit record](documentation-audit.md) | [گزارش بررسی](documentation-audit.md) |
| Change history | [Changelog](../CHANGELOG.md) | [راهنمای سریع و تغییرات](../QUICKSTART.fa.md) |
| Contributing and release process | [Contributor guide](../CONTRIBUTING.md) | [مستندات توسعه و انتشار](../CONTRIBUTING.md) |

## Historical engineering records | سوابق مهندسی

These are archival design, incident, performance and test records. Their pending or failed states refer to the named checkpoint, not the current release. For release-specific results use the changelog, current release and exact-source CI. No historical test outcome is overwritten.

- [v0.4.0 project design draft](v0.4.0-project-design.md)
- [v0.4.0 business acceptance record](v0.4.0-business-acceptance.md)
- [v0.2.1 persisted-field integrity finding](qa/v0.2.1-field-integrity.md)
- [v0.2.0 Windows QA](qa/windows-v0.2.0.md)
- [Dependency lockfile recovery](npm-dependency-recovery.md)
- [Phase 12: performance baseline](phase-12-performance-baseline.md)
- [Phase 12: collector recovery](phase-12-collector-recovery.md)
- [Phase 12: native ancestry recovery](phase-12-native-ancestry-recovery.md)
- [Phase 12: sidebar rendering controls](phase-12-sidebar-render-controls.md)
- [Phase 12: offscreen geometry](phase-12-offscreen-geometry.md)
- [Phase 12: sidebar scroll restoration](phase-12-sidebar-scroll-restoration.md)
- [Phase 12: production offscreen candidate](phase-12-production-offscreen.md)
- [Phase 12: matched intrinsic builds](phase-12-matched-intrinsic-builds.md)
- [Phase 12: ABBA CSSOM correction](phase-12-abba-cssom-correction.md)

Historical results are not a guarantee for every Windows profile, endpoint or production workload. Known limits and further acceptance: [#33](https://github.com/mehrdadbahrainy/api-studio/issues/33).
