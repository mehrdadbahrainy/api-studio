# Windows CLI distribution

The Windows installer artifact includes `api-studio-cli-windows-x64.zip` separately from the desktop installers. Verify its SHA256 against SHA256SUMS.txt before extracting. Requires Node.js 22.22 or a compatible supported Node 22 release on PATH; no npm install or source checkout is required. Extract the entire ZIP into a new directory. Run `api-studio.cmd --help` from that directory, or invoke its absolute path. Use `api-studio.cmd validate PROJECT` and `api-studio.cmd run PROJECT --scenario ID --env ID --json REPORT.json --junit REPORT.xml`. Exit codes: 0 success, 1 scenario failure, 2 configuration/input error, 130 cancellation. Windows Ctrl+C acceptance remains pending. Never use real credentials for QA.

For native desktop acceptance use a disposable Windows VM or separate Windows user with no existing API Studio data. Do not redirect or modify the protected storage implementation. Verify the installed executable SHA256 against BUILD-INFO.json executableSha256; investigate mismatches rather than assuming equivalence. Keep existing user data untouched. The CLI ZIP is a separate supported distribution, not an installed desktop command.

## فارسی
فایل ZIP مربوط به CLI را جداگانه استخراج کنید و پس از بررسی SHA256 و نصب Node.js 22، دستور api-studio.cmd --help را اجرا کنید. برای تست دسکتاپ از ماشین مجازی یا حساب کاربری مجزای ویندوز استفاده کنید؛ اطلاعات واقعی را تغییر ندهید. تست لغو با Ctrl+C هنوز نیازمند پذیرش عملی است.
