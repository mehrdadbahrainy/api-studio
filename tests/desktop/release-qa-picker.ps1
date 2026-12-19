# Windows folder-picker adapter: target only disposable test application's own dialog.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:API_STUDIO_DISPOSABLE_RUNNER -ne '1') { throw 'Disposable CI only' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class QaWin {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
'@
$pidToTest = [int]$env:QA_APP_PID
$folder = [IO.Path]::GetFullPath($env:QA_FOLDER)
if (-not (Test-Path -LiteralPath $folder -PathType Container)) { throw 'QA folder is missing' }
$root = [System.Windows.Automation.AutomationElement]::RootElement
$processCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$pidToTest)
$dialog = $null
$start = Get-Date
while ((Get-Date) -lt $start.AddSeconds(12)) {
 foreach ($candidate in $root.FindAll([System.Windows.Automation.TreeScope]::Children,$processCond)) {
  if ($candidate.Current.ClassName -eq '#32770' -and $candidate.Current.Name -match '(?i)select folder|choose folder|browse for folder') {
   $dialog = $candidate;break
  }
 }
 if ($dialog) { break }
 Start-Sleep -Milliseconds 250
}
if (-not $dialog) { Write-Output 'No application-owned Windows folder picker was accessible.'; exit 88 }
$handle = [IntPtr]$dialog.Current.NativeWindowHandle
[void][QaWin]::SetForegroundWindow($handle)
Start-Sleep -Milliseconds 300
$foreground = [QaWin]::GetForegroundWindow()
if ($foreground -ne $handle) { Write-Output 'Could not verify dialog foreground focus; no keystrokes dispatched.'; exit 88 }
[System.Windows.Forms.Clipboard]::SetText($folder)
[System.Windows.Forms.SendKeys]::SendWait('%d')
[System.Windows.Forms.SendKeys]::SendWait('^v')
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
Start-Sleep -Milliseconds 600
$buttonCond = New-Object System.Windows.Automation.AndCondition(
 (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button)),
 (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'Select Folder')))
$button = $dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$buttonCond)
if ($null -eq $button) { Write-Output 'Select Folder button not exposed by UI Automation.'; exit 88 }
$invoke = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
Write-Output 'Verified application-owned folder dialog activated via UI Automation.'
