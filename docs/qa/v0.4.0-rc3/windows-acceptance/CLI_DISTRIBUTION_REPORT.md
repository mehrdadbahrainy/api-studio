# Packaged Windows CLI

**#35 regression passed.** The verified ZIP contained api-studio.cmd, cli, .cli-dist, LICENSE and windows-cli.md. The packaged wrapper ran in native Windows with portable Node 22.22.0 and zero npm installation, including relative help and absolute paths with spaces. Help lists validate, run, scenario/env selection, timeout and JSON/JUnit reports. It does not expose a standalone version flag; app version is taken from the verified manifest.

Tested exits 0/1/2 and native cmd.exe gave 130. The Windows PTY received Ctrl+C after the synthetic fixture saw GET /slow. Answering N to the batch prompt restored cmd.exe, which immediately reported 130. No subsequent request or matching Node CLI orphan remained. The PowerShell-hosted attempt produced cancelled/skipped outputs but did not expose a PowerShell exit value. [Transcript](cli/CANCEL_TRANSCRIPT.txt)

English/Persian external documentation and documented exits were inspected. Native Help/About, menus, scenario editor and CLI command copy remain unverified. No matching in-app copy action was established from the pinned source scan. This is a UX gap, separate from the issue #33 release gates. [Pinned CLI docs](https://github.com/mehrdadbahrainy/api-studio/blob/7085ccc3fcfa78217947effa0a65b89dc730662d/docs/windows-cli.md)
