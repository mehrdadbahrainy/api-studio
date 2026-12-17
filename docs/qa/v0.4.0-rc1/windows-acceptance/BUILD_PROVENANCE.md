# Build provenance

Installed v0.4.0 at %LOCALAPPDATA%\API Studio\api_studio.exe. Windows uninstall registration identifies an EXE-style installation. The originally executed installer was unavailable. The verified CI ZIP and its included installers are identified by hashes in [observations](OBSERVATIONS.log).

The manifest names attempt 1 of run 50055643753 and commit 79f0802ee6f965234d0750f8fc7c72f8ef61ce2f. Git identifies its parents as 72b51c802a45f545fb9441c47f0db979d6779c45 and 35ef77caf9e1acd9a63e00cbdfd3962045d4c766. The PR head and merge commit both have tree da22255bedaf218f0e910c0c5b8ea041b72d0b2a. Both manifest filenames exactly match the ZIP members and both hashes verified. The published release-asset-name check remains pending. [CI run](https://github.com/mehrdadbahrainy/api-studio/actions/runs/50055643753)

The MSI was inspected through the Windows Installer database stream API and expand.exe. Its payload differs in bytes from the installed EXE. Since the installation registration points to an EXE installer, the MSI comparison cannot determine whether the installed executable came from the verified CI setup EXE. The archive inspection tool could not open that setup EXE. Installed byte provenance remains blocked.
