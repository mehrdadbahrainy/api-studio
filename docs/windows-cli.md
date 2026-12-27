# Windows CLI distribution

The Windows installer artifact includes `api-studio-cli-windows-x64.zip` separately from the desktop installers. Verify its SHA256 against SHA256SUMS.txt before extracting. Requires Node.js 22.22 or a compatible supported Node 22 release on PATH; no npm install or source checkout is required. Extract the entire ZIP into a new directory. Run `api-studio.cmd --help` from that directory, or invoke its absolute path. Use `api-studio.cmd validate PROJECT` and `api-studio.cmd run PROJECT --scenario ID --env ID --json REPORT.json --junit REPORT.xml`. Exit codes: 0 success, 1 scenario failure, 2 configuration/input error, 130 cancellation. Windows Ctrl+C acceptance remains pending. Never use real credentials for QA.

## v0.4.1: request-specific SSL certificate verification

Requests verify HTTPS certificates by default. To intentionally use a trusted test endpoint whose certificate is invalid, set `"skipTlsVerification": true` in that individual request in a reviewed project file, and run:

```powershell
api-studio.cmd run PROJECT --scenario ID --env ID --allow-insecure-tls
```

A warning is printed. The CLI exits 2 without sending a request if a selected scenario has an insecure request and the flag is absent. The flag alone never disables verification. The CLI uses an isolated connection pool for each opted-out request, and redirects remain disallowed. The full ZIP includes the required undici runtime and its license, so do not extract only the command file. Avoid real credentials in this mode. Download the verified CLI ZIP from [v0.4.1](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.1); see [exact-release CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079) and [publication checks](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030).

For native desktop acceptance use a disposable Windows VM or separate Windows user with no existing API Studio data. Do not redirect or modify the protected storage implementation. For BUILD-INFO.json schemaVersion 2, select `payloads.msi` or `payloads.nsis` according to the actual installer, verify its `installer` filename against SHA256SUMS.txt, then compare the installed `api_studio.exe` SHA256, size and version to that entry. `buildTreeExecutableSha256` is only the build-tree executable identity, not an installed-file checksum. The build job obtains payload hashes from the actual shipped packages before upload; separate clean Windows install jobs must verify the installed executable before native acceptance. Older schema manifests without independent payload hashes do not establish installed executable identity. Investigate discrepancies rather than assuming equivalence. Keep existing user data untouched. The CLI ZIP is a separate supported distribution, not an installed desktop command.

## فارسی
فایل ZIP مربوط به CLI را جداگانه استخراج کنید و پس از بررسی SHA256 و نصب Node.js 22، دستور api-studio.cmd --help را اجرا کنید. برای تست دسکتاپ از ماشین مجازی یا حساب کاربری مجزای ویندوز استفاده کنید؛ اطلاعات واقعی را تغییر ندهید. در نسخه جدید manifest با schemaVersion 2، هش فایل نصب‌شده را با payloads.msi یا payloads.nsis بر اساس نوع نصب مقایسه کنید؛ هش buildTreeExecutableSha256 تنها مربوط به فایل اجرایی پوشه ساخت است. تست لغو با Ctrl+C هنوز نیازمند پذیرش عملی است.
