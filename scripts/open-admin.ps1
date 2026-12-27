param([switch]$TestProcess)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "browser.ps1")

$browser = Get-CgvBrowser
$extension = Join-Path (Split-Path $PSScriptRoot -Parent) "extension"
$adminArgs = @(
  "--app=http://127.0.0.1:3210/",
  # Windows PowerShell 5.1 does not quote arguments; a profile path with a
  # space (C:\Users\First Last) must be quoted explicitly.
  ('--user-data-dir="' + $browser.AdminProfileDirectory + '"'),
  "--no-first-run",
  "--disable-session-crashed-bubble"
)
if ($browser.Name -eq "edge" -and (Test-Path -LiteralPath (Join-Path $extension "manifest.json"))) {
  $adminArgs += ('--load-extension="' + $extension + '"')
}
if ($TestProcess) {
  Start-Process -FilePath $browser.Path -ArgumentList $adminArgs -WindowStyle Hidden -PassThru
} else {
  Start-Process -FilePath $browser.Path -ArgumentList $adminArgs
}
# Window identity is independent of extension loading.
try { & (Join-Path $PSScriptRoot "app-icon.ps1") } catch { Write-Verbose $_ }
