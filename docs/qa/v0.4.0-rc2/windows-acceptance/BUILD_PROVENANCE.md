# Build provenance

Candidate v0.4.0-rc.2 contains app version 0.4.0. GitHub lists artifact 17135908339 for run 50096356351, attempt 1, expiring 2026-12-24 16:15:08 UTC. Downloaded 2026-12-18 Asia/Tehran. SHA-256 of the original downloaded ZIP matched GitHub: `4e406c00ff6ece9b8f6969c8695ba0b3ef92c08175c8fd8be3acda35c050b705`. [GitHub artifact](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50096356351/artifacts/17135908339)

| Filename | Expected and observed SHA-256 | Authenticode |
| --- | --- | --- |
| API.Studio_0.4.0_x64_en-US.msi | af01378433f22d548e7adeda8dcc8309dcf20aeb1db0470d6913848575820898 | NotSigned |
| API.Studio_0.4.0_x64-setup.exe | 782a533bfa15771fbebb7e4f104234f84dc9fabd577113ce8e0663b88dc11e4b | NotSigned |
| api-studio-cli-windows-x64.zip | 1c85aa3f65890dc10f0611f033972c62a0a49ea4f6046a9fd4fa93e28780de54 | ZIP checksum verified |

BUILD-INFO identifies PR merge `dfb99efdc0910e8dcd2f17cb5eff81be27a96b73`. Its parents are `72b51c802a45f545fb9441c47f0db979d6779c45` and expected head `570cb6fb9315b3f20a02980e20395b0fa35bcdf1`. Both merge and head trees equal `3c4b8c93d4d3ea9a5ed6b6e53580a74c7d6370c3`. The branch still pointed at the expected head when fetched. All seven documented jobs in this run succeeded, including installed MSI acceptance on GitHub Actions. Those are CI observations.

| Executable identity | SHA-256 |
| --- | --- |
| BUILD-INFO executableSha256 | b0d693e873d8b1983439a78a18b75e3660c426adae9af91f79a7daaecb0ff32e |
| Executable inside verified MSI | 227c7794858150bb5f1c5dec0036ecf6925aa012267f28c58f7485f916119cd3 |
| Existing v0.4.0 installation | f0f2905861dbab4717e766652fbe95dff9b8c2d725e8307ddebe143ce494843a |

Windows Installer database was opened read-only. The sole File table entry is `api_studio.exe` (0.4.0.0, 15,710,208 bytes). Windows Installer stream APIs read its embedded MS Cabinet; Windows expand.exe produced one PE (15,710,208 bytes, ProductVersion 0.4.0). Get-FileHash of that PE failed the manifest identity check. No installation or code execution was involved in that probe. The workflow hashes the build-tree executable after bundling and its clean-runner MSI check validates the MSI checksum, but does not compare the installed PE against executableSha256. Whether the tooling legitimately transforms the packaged bytes requires maintainer investigation; the published manifest cannot validate this MSI payload.

The existing desktop is located at `%LOCALAPPDATA%/API Studio/api_studio.exe`. Its independent hash does not establish lineage to this candidate. No Authenticode prompt was bypassed, and neither installer was run locally.
