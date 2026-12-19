# RC3 build provenance

Downloaded 2026-12-19 Asia/Tehran. Run 50297620943 attempt 1; GitHub artifact 17226953277, api-studio-windows-installers, 9,241,174 bytes, expires 2026-12-25 12:50:14 UTC. Original outer archive SHA-256 matched GitHub: `b7c49c42ac01c3e7d33abafb9c829ee919d202e46d8e47b0094889420946a41f`. [GitHub artifact](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50297620943/artifacts/17226953277)

| File | Expected and observed SHA-256 | Authenticode |
| --- | --- | --- |
| API.Studio_0.4.0_x64_en-US.msi | a384e7df165b1b5f4786788b8f1e95a52fc51075ad0641ca17b229738d5604bd | NotSigned |
| API.Studio_0.4.0_x64-setup.exe | 877d530f6185e38b2df087e78868f71aac20ba636f8868d29d1d0328bc23bc12 | NotSigned |
| api-studio-cli-windows-x64.zip | f8f0355933b9c50c63935f76986735f6051164c44c475deb8440492ddd5877f4 | Archive digest verified |

Schema 2 BUILD-INFO, version 0.4.0, identifies merge `a162dbbffbec861fc6f9613d6a8bc5dae08263e6`. Its parents are `72b51c802a45f545fb9441c47f0db979d6779c45` and `7085ccc3fcfa78217947effa0a65b89dc730662d`. Both merge and expected head trees are `37dc59c7c3af249657ddeed5e268701ed53ac0ea`; branch head had not advanced at fetch.

| Executable identity | Expected and observed SHA-256 | Size and versions |
| --- | --- | --- |
| Verified MSI payload | 9c3b2510f42c9fadb2ffdb0a318310f6661c18ff561c2141115865068e095968 | 15,712,256; 0.4.0 product/file; NotSigned |
| Verified NSIS payload | e9a499d5cd91c5999cc2793b2fd4d1a8b1019939f942787e8e290d8d0541a7a0 | 15,712,256; 0.4.0 product/file; NotSigned |
| Already installed api_studio.exe | e9a499d5cd91c5999cc2793b2fd4d1a8b1019939f942787e8e290d8d0541a7a0 | 15,712,256; 0.4.0 product/file |
| Build tree (manifest only) | 184745cb2b03ea0c79ea3652fcd2141da474afd825d1a58a80a34e822626681d | Build-tree reference |

MSI read-only database stream extraction used Windows expand.exe; NSIS was unpacked using 7-Zip 26.00, extracted without installation from a GitHub-publisher MSI after matching its API asset digest. Reproduction helper: [MSI cabinet reader](cli/unpack-cab.ps1). Both payloads match their corresponding manifest. The distinct hashes are established; the cause of the byte differences remains outside this result. Existing installation at `%LOCALAPPDATA%/API Studio/api_studio.exe` matches NSIS bytes. Local installer lifecycle was blocked; eight GitHub CI jobs succeeded, including separate clean installed MSI and NSIS gates. [CI run](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50297620943)
