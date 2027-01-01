# Portable projects, CLI and Git workflows

[Documentation index](README.md) · [Windows CLI guide](windows-cli.md) · [فارسی](#fa)

Released in v0.4.0. The published v0.4.2 parser retains schema version 1 and supports optional request-local TLS policy. The v0.4.3 development candidate extends version 1 with file slots (described below); older versions need not understand new slots. This document describes the implemented contract, not the [historical design proposal](v0.4.0-project-design.md). The source of truth is [project-format.ts](../src/app/core/project-format.ts), [scenario-storage.ts](../src/app/core/scenario-storage.ts) and [scenario-runner.ts](../src/app/core/scenario-runner.ts).

## Workspace vs project

A Workspace is private local storage or a complete unencrypted backup. A portable project is a reviewed, versioned JSON template for team sharing, never a complete workspace backup. Opening a project does not modify your private workspace or execute requests.

Using the desktop GUI:
1. Save a scenario with its referenced requests. Open **Workspace actions → Portable projects (CLI / Git)** and **Create scenario template**, or open an existing project JSON.
2. Generated templates contain only referenced saved requests, scenario and selected environment variable definitions, not values, responses, history or captured runtime data. Values become external references such as API_STUDIO_VAR_1. TLS bypass is omitted: project templates verify certificates by default. Check URLs, bodies, headers, names and assertions for sensitive text.
3. Edit the project JSON as needed. Review checkbox approval is tied to exact text and resets after changes. **Validate project** does not send HTTP. Download the reviewed JSON or create a new `api-studio.project.json` in a selected desktop folder if none exists. Existing files are not overwritten; download a new copy for edits.
4. To run, select **Prepare project run**, choose scenario/environment, enter required external values, choose **Run portable scenario** and confirm. JSON/JUnit report exports are redacted. The runtime values are cleared after the run. Use Git only for reviewed templates and non-sensitive examples.

## Version 1 JSON contract

The strict parser rejects unknown/missing required fields, unsupported types and format versions, invalid references or IDs, duplicate IDs/variable names, cycles and size violations. Use UTF-8 JSON up to 10 MiB. IDs are stable ASCII letters/digits/underscore/hyphen, 1–128 chars, excluding reserved prototype names. Arrays retain their order.

| Object | Required keys | Optional keys / rules |
| --- | --- | --- |
| Project | format, version, collections, folders, environments, scenarios | format = api-studio-project; version = 1 |
| Collection | id, name, requests | folderId (null or existing folder) |
| Folder | id, name, parentId | parentId null or existing folder; maximum 150 folders, no cycles, depth bounded |
| Request | id, name, method, url, params, headers, bodyMode, body, formData, authMode, bearerToken, basicUsername, basicPassword | collectionId must match collection; skipTlsVerification optional boolean, absent/false = verified |
| Key/value row | id, enabled, key, value | enabled boolean, row IDs unique; v0.4.3 candidate permits file: true only in formData, value empty, row id not binary |
| Environment | id, name, variables | max 80 environments; variable keys unique |
| Variable | id, enabled, key, source | source public requires value (no env), source env requires env (no value). Keys/names are ASCII identifier, max 64 chars |
| Scenario | id, name, stopOnFailure, steps | 1–20 ordered saved-request references, max 100 scenarios |
| Step | id, requestId, assertions, extractions | max 12 assertions, 8 extractions |

HTTP methods: GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS. Body modes: none/json/text/urlencoded/formdata in v0.4.2 (text-only multipart). The v0.4.3 candidate adds binary (empty body string) and typed formData file rows; GET/HEAD cannot carry active file slots. Auth modes: none/bearer/basic. URL must be absolute HTTP/HTTPS after interpolation, without userinfo. Known credential fields and headers require variable references rather than literal secrets; arbitrary free-form text must still be reviewed. Current caps are 150 collections, 2,000 total saved requests, 200 rows per list. Name/key/value/body sizes are validated.

### File slots (v0.4.3 development candidate)

Portable files store only the descriptor, e.g. `{"id":"photo","enabled":true,"key":"image","value":"","file":true}` in formData. Raw upload uses bodyMode binary and empty body, with CLI slot id binary. Neither paths nor bytes are serialized. In GUI review the exact project, prepare the chosen run and manually choose each slot; selections clear if project/scenario/environment changes or after run. CLI uses `--attachments-root fixtures --attachment REQUEST_ID:ROW_ID=relative/file` (repeat per required slot; raw ROW_ID=binary). Validate does not read files or send HTTP. [Complete limits, selection and CLI contract](v0.4.3-file-uploads.md). Uploads require verified HTTPS when using HTTPS, no redirects; do not use sensitive data over HTTP.

Assertion objects:
- `{"kind":"status-equals","expected":200}`
- `{"kind":"json-equals","path":"$.state","expected":"ok"}` (expected primitive)
- `{"kind":"json-exists","path":"$.id"}`
- `{"kind":"header-contains","name":"content-type","expected":"application/json"}`
- `{"kind":"duration-below","milliseconds":30000}`

Extraction objects:
- `{"source":"json","path":"$.token","variable":"token","secret":true}`
- `{"source":"header","name":"x-request-id","variable":"requestId"}`
- `{"source":"status","variable":"status"}`

JSON path is a restricted non-executable expression such as $.order.id or $.orders[0].id. Runtime captures override selected environment values for later steps, never the saved project. A failed step does not publish partial extractions. An explicit expected-status assertion replaces default 2xx/3xx status success handling. Portable/headless redirects are always rejected; no ambient browser credentials are used for the portable browser adapter.

External value example (use a reference such as {{token}} in the bearer field):
```json
{"id":"token","enabled":true,"key":"token","source":"env","env":"API_STUDIO_TEST_TOKEN"}
```
The CLI reads enabled required external variables only from the selected environment, supplied by your shell/CI secret store. Missing or empty required values fail before requests are sent. Do not commit the secret itself. Generated templates may require unused enabled external variables as well; remove unnecessary definitions deliberately after review.

For TLS opt-out, `"skipTlsVerification": true` belongs only to the individual deliberately configured request. CLI invocation additionally requires `--allow-insecure-tls` if the selected scenario includes any such request. It never changes other requests. Browser preview does not allow the bypass. [TLS policy](v0.4.1-tls-verification.md).

## Reproducible local demonstration

The checked-in [synthetic project](examples/api-studio.project.json) uses only a loopback mock server, four requests and an in-memory fake token. No external account or real data. The example uses the existing repository test fixture; never reuse this fixture as a production API.

Terminal A from repository root (Node.js 22 installed):
```bash
node tests/e2e/mock-api.mjs
```
Wait for port 4311 readiness. In Terminal B, using the official v0.4.2 CLI ZIP extracted in a separate directory, run (replace path to your source checkout):
```powershell
.\api-studio.cmd validate C:\path\to\api-studio\docs\examples\api-studio.project.json
.\api-studio.cmd run C:\path\to\api-studio\docs\examples\api-studio.project.json --scenario flow --env local --json report.json --junit report.xml
$LASTEXITCODE
```
Expected on the running fixture: 4 Passed, 0 Failed, 0 Skipped, 0 Cancelled, exit 0; JSON/JUnit contain redacted step counts/timings, not captured values. Report paths must be new each time. Test on your own controlled server by adapting reviewed URLs/assertions, not by blindly replacing host values.

Source checkout alternative, Terminal B:
```bash
npm ci --no-audit --no-fund
npm run build:cli
node cli/api-studio.cjs validate docs/examples/api-studio.project.json
node cli/api-studio.cjs run docs/examples/api-studio.project.json --scenario flow --env local --json report.json --junit report.xml
```

## GitHub Actions example (source checkout)

This is an example for a project that has the API Studio source checkout, example file and existing test fixture. Copy into an intentionally configured CI workflow, not an automatically executed request from an imported file. For a separate project using only the official standalone ZIP, use [the Windows CLI distribution guide](windows-cli.md) instead of the source-build step. Use a test endpoint under your control and secret store for real integrations.

```yaml
name: Verify synthetic API scenario
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  scenario:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22.22.0'
      - run: npm ci --no-audit --no-fund
      - run: npm run build:cli
      - name: Run reviewed localhost scenario
        shell: bash
        run: |
          set -euo pipefail
          node tests/e2e/mock-api.mjs &
          fixture=$!
          trap 'kill "$fixture" 2>/dev/null || true' EXIT
          for i in {1..20}; do
            if curl -fsS http://127.0.0.1:4311/health >/dev/null; then break; fi
            sleep 1
          done
          curl -fsS http://127.0.0.1:4311/health >/dev/null
          node cli/api-studio.cjs validate docs/examples/api-studio.project.json
          node cli/api-studio.cjs run docs/examples/api-studio.project.json --scenario flow --env local --json report.json --junit report.xml
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: api-studio-redacted-reports
          path: |
            report.json
            report.xml
          if-no-files-found: ignore
```

A nonzero CLI exit fails the run step. Exit codes / timeout / troubleshooting: [Windows CLI guide](windows-cli.md). Do not upload private workspace backups or raw credentials alongside reports. The example above is documentation, not an activated repository workflow.

<a id="fa"></a>

## فارسی

پروژه قابل انتقال برای نسخه‌بندی با Git، اجرای مستقل CLI و اجرای سناریو در CI است و با پشتیبان کامل Workspace فرق دارد. فرمت فعلی JSON UTF-8 با format برابر api-studio-project و version برابر 1 است. سقف فایل 10 MiB است و شناسه‌ها، ترتیب مراحل، متغیرها و ارجاعات باید معتبر باشند.

در GUI از **Workspace actions → Portable projects (CLI / Git)** سناریوی ذخیره‌شده را انتخاب و قالب را بسازید. فایل خروجی فقط درخواست‌های مرتبط و تعریف سناریو و متغیرها را شامل می‌شود. مقادیر محیط، پاسخ‌ها، History و تنظیم TLS ناامن به صورت خودکار منتقل نمی‌شوند. متن آزاد آدرس، بدنه، Header، نام و Assert را قبل از Review از اطلاعات واقعی پاک کنید. فایل را Validate و Download کنید. بازکردن یا Validate کردن هیچ درخواست HTTP ارسال نمی‌کند.

متغیر public فقط برای مقادیر عمومی است. مقدار محرمانه را با source برابر env و نام متغیر محیطی خارجی تعریف کنید و در درخواست با {{token}} مصرف کنید. متغیر اجباری فقط در محیط انتخاب‌شده از سیستم گرفته می‌شود. نبود مقدار پیش از ارسال خطا می‌دهد. مقدار استخراج‌شده فقط موقت است و در فایل یا گزارش نوشته نمی‌شود.

[فایل نمونه چهارمرحله‌ای](examples/api-studio.project.json) آزمایشی است و تنها سرور Mock روی 127.0.0.1:4311 را صدا می‌زند. از مسیر مخزن `node tests/e2e/mock-api.mjs` را اجرا کنید. سپس از پوشه ZIP CLI رسمی، دستور validate و run را با مسیر نمونه، --scenario flow، --env local و مسیرهای جدید report.json و report.xml اجرا کنید. انتظار 4 Passed و کد خروج 0 است. مقادیر مصنوعی نمونه واقعی نیستند. برای CI می‌توانید از نمونه YAML بالا با محیط مورد اعتماد استفاده کنید؛ فایل را خودکار اجرا نکنید. [راهنمای CLI](windows-cli.md#fa)

در نامزد 0.4.3، نوع file: true در formData با value خالی و بدنه binary با body خالی تعریف می‌شوند. مسیر و محتوا در پروژه ثبت نمی‌شوند. در GUI فایل لازم برای اجرای مشخص انتخاب می‌شود؛ در CLI از root نسبی و اتصال صریح هر شناسه با --attachments-root و --attachment استفاده کنید. [راهنمای فارسی و مثال دقیق](v0.4.3-file-uploads.md#fa).

برای endpoint آزمایشی با گواهی نامعتبر فقط در Request مورد نظر skipTlsVerification را true قرار دهید. CLI علاوه بر آن --allow-insecure-tls می‌خواهد. Redirect در Portable/CLI مسدود است. پروژه v1 با فایل Backup Workspace متفاوت است و Report را کنار داده محرمانه آپلود نکنید.
