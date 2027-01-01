# Windows CLI distribution — v0.4.3

[Documentation index](README.md) · [Project schema and reproducible example](project-format.md) · [فارسی](#fa)

Download [api-studio-cli-windows-x64.zip](https://github.com/mehrdadbahrainy/api-studio/releases/download/v0.4.3/api-studio-cli-windows-x64.zip) and [SHA256SUMS.txt](https://github.com/mehrdadbahrainy/api-studio/releases/download/v0.4.3/SHA256SUMS.txt) from the official [v0.4.3 release](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3). Verify the archive hash, then extract the entire ZIP (including .cli-dist, cli, node_modules/undici and license). Requires Node.js 22.22 or a compatible supported Node 22 release on PATH; no npm install, desktop installation or source checkout is required. The official package targets Windows x64; CLI source/integration is also tested on Linux CI.

```powershell
node --version
Get-FileHash .\api-studio-cli-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
Expand-Archive .\api-studio-cli-windows-x64.zip -DestinationPath .\api-studio-cli
cd .\api-studio-cli
.\api-studio.cmd --help
```

## Commands

```text
api-studio.cmd validate PROJECT
api-studio.cmd run PROJECT --scenario ID --env ID [--timeout MS] [--allow-insecure-tls] [--json FILE] [--junit FILE]
```

PowerShell uses .\api-studio.cmd; CMD can use api-studio.cmd. If invoking from another directory, use the quoted full path to the command. Project must be a version-1 portable JSON file, not a private Workspace backup. IDs are the project ID fields, not display names. Validate is offline, checks structure/references and does not require external secrets or send HTTP. Run selects one scenario/environment, resolves enabled required external values in memory then executes actual requests; cancellation cannot undo completed server work.

| Option | Meaning |
| --- | --- |
| --scenario ID | Required saved scenario ID |
| --env ID | Required environment ID |
| --timeout MS | Per-request timeout, integer 1–600000 ms (default 30000) |
| --json FILE | Optional redacted JSON report at a new path |
| --junit FILE | Optional redacted JUnit XML report at a new path |
| --allow-insecure-tls | Explicit permission for requests marked individually with skipTlsVerification true in the selected scenario; does nothing to unmarked requests |

Report paths must not already exist, including symlinks, and must be writable. A partially created report may remain if configuration/report creation fails; inspect it and use fresh paths for a retry. CLI exits on failed/skipped/cancelled scenarios even if a results report is written.

```powershell
.\api-studio.cmd validate C:\test\api-studio.project.json
.\api-studio.cmd run C:\test\api-studio.project.json --scenario flow --env local --timeout 30000 --json report.json --junit report.xml
$LASTEXITCODE
```

| Exit | Meaning |
| --- | --- |
| 0 | All scenario steps pass / validation succeeds |
| 1 | Scenario failure or skipped steps |
| 2 | Invalid arguments, input, missing external secrets or report destination |
| 130 | Cancellation |

SIGINT/SIGTERM and real CLI integration are covered in v0.4.1 and v0.4.2 CI (including Windows). Full personal terminal/official-release Ctrl+C PTY smoke is independently tracked. Avoid real credentials in QA.

## External values and TLS

Set required process environment variables through a protected local shell or CI secret store and review the project before running. Do not commit secrets. The [project schema](project-format.md) shows external references. Missing values fail before HTTP. Portable CLI does not follow redirects. Reports intentionally exclude credentials, raw requests/responses, expected literals and captured values.

For a trusted **test** endpoint with invalid HTTPS certificates, explicitly set `"skipTlsVerification": true` on that one portable request and run with `--allow-insecure-tls`. No flag or missing request policy means verification stays enabled (a selected scenario containing an insecure request without the flag is rejected before sending, exit 2). A warning is printed. The isolated per-request client does not reuse insecure connections for verified requests. Do not use production credentials. [TLS policy](v0.4.1-tls-verification.md).

## Explicit attachments (v0.4.3)

v0.4.3 supports repeatable `--attachment REQUEST_ID:ROW_ID=RELATIVE_FILE` only with `--attachments-root PROJECT_RELATIVE_DIR`. For raw body ROW_ID is binary. For multipart use the saved row ID (not the field key). Bind every required slot in the selected scenario exactly once; root is relative to the project JSON directory and file paths relative to root with forward slashes on every OS. No absolute/traversal, symbolic/hard links or non-regular files; max 8 MiB/file, 16 files/16 MiB per request, 64 slots/32 MiB per run. CLI validates and snapshots vetted fixtures before sending; missing/invalid configuration exits 2 and does not send. The portable JSON itself never resolves paths. Uploads require verified HTTPS (HTTP is limited to appropriate test use); --allow-insecure-tls is not an upload permission. See [upload guide](v0.4.3-file-uploads.md) for a complete example. None of these flags exist in the released v0.4.2 CLI.

## Evidence and package identity

[Exact-main CI (8/8)](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) succeeded after a single MSI retry on the unchanged artifact (initial upload tests passed; the existing workspace timing assertion failed; [#44](https://github.com/mehrdadbahrainy/api-studio/issues/44) tracks the observation). [Verified publication](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53176478991) checks five public asset bytes. Personal-profile QA remains separate.

The released archive includes undici 7.30.1 with its license. [Exact released CI](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52025703079) passed CLI 10/10 on Linux/Windows, including real trusted/untrusted TLS, negative consent and isolation cases. [Publisher](https://github.com/mehrdadbahrainy/api-studio/actions/runs/52030447030) checked the exact source manifest and uploaded package hashes. For native application acceptance use a disposable Windows VM or separate user with no existing API Studio data. For BUILD-INFO schemaVersion 2 select payloads.msi or payloads.nsis by installer type; buildTreeExecutableSha256 describes build-tree executable only, not the installed payload. Compare installed executable SHA256, size and file/product version to the relevant payload. Do not redirect or modify protected storage for these tests.

<a id="fa"></a>

## فارسی

[فایل ZIP رسمی CLI نسخه 0.4.3](https://github.com/mehrdadbahrainy/api-studio/releases/download/v0.4.3/api-studio-cli-windows-x64.zip) را بعد از بررسی SHA256 کامل استخراج کنید. Node.js 22.22 یا نسخه سازگار Node 22 روی PATH لازم است؛ نصب برنامه دسکتاپ یا npm install نیاز نیست. فایل CMD به همراه پوشه‌های cli، .cli-dist و node_modules/undici استخراج شود.

در PowerShell از پوشه استخراج:

```powershell
.\api-studio.cmd --help
.\api-studio.cmd validate C:\test\api-studio.project.json
.\api-studio.cmd run C:\test\api-studio.project.json --scenario flow --env local --timeout 30000 --json report.json --junit report.xml
$LASTEXITCODE
```

Validate هیچ درخواست HTTP ارسال نمی‌کند. Run سناریو و محیط را طبق ID واقعی داخل فایل اجرا و مقادیر خارجی اجباری را از محیط فرایند می‌گیرد. اطلاعات محرمانه را در پروژه یا Git ذخیره نکنید. خروجی گزارش نباید از قبل وجود داشته باشد و کد خروج 0 موفق، 1 شکست/مرحله ردشده، 2 پیکربندی/ورودی نامعتبر و 130 لغو است. Timeout از 1 تا 600000 میلی‌ثانیه و پیش‌فرض 30000 است. Redirect در CLI/Portable دنبال نمی‌شود. برای Request خاص آزمایشی دارای skipTlsVerification برابر true، --allow-insecure-tls نیز ضروری است. سایر درخواست‌ها همچنان اعتبارسنجی می‌شوند.

در نسخه 0.4.3، برای هر جایگاه فایل از --attachments-root fixtures و --attachment REQUEST_ID:ROW_ID=relative/file استفاده کنید. شناسه فیلد از JSON و برای بدنه خام binary است. مسیرها نسبی و با / هستند؛ فایل نامعتبر، لینک، مسیر خارج root و بیشتر از سقف قبل از ارسال رد می‌شود. Validate فایل را نمی‌خواند و HTTP نمی‌فرستد. [مثال و محدودیت‌ها](v0.4.3-file-uploads.md#fa).

CI نسخه 0.4.1 شامل تست واقعی TLS و 10/10 تست CLI روی Windows و Linux بود؛ [CI نسخه 0.4.3](https://github.com/mehrdadbahrainy/api-studio/actions/runs/53166438647) شامل آزمون‌های ارسال فایل نیز است. پذیرش کامل Ctrl+C در ترمینال شخصی/PTY بسته رسمی جدا از آزمون خودکار است. [فرمت پروژه، نمونه و CI](project-format.md#fa) | [دانلود رسمی](https://github.com/mehrdadbahrainy/api-studio/releases/tag/v0.4.3)
