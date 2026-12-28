# Build time only. Runtime machines never download or install an SDK.
param([Parameter(Mandatory=$true)][string]$PackageDirectory, [string]$Archive)
$ErrorActionPreference = "Stop"
$version = "1.0.3650.58"
$hash = "911A472128C82AC8BAA0C486C23342CC9DD6E7DC50D754E676726642CA065C60"
if (-not $Archive) {
  $Archive = Join-Path ([IO.Path]::GetTempPath()) ("cgv-" + [Guid]::NewGuid().ToString("N") + ".zip")
  $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $Archive
}
if ((Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash -ne $hash) { throw "WebView2 SDK checksum mismatch" }
$target = Join-Path $PackageDirectory "webview2"
New-Item -ItemType Directory -Path $target -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($Archive)
try {
  foreach ($entry in @("lib/net462/Microsoft.Web.WebView2.Core.dll", "runtimes/win-x64/native/WebView2Loader.dll", "LICENSE.txt", "NOTICE.txt")) {
    $path = Join-Path $target ([IO.Path]::GetFileName($entry))
    [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($entry), $path, $true)
  }
} finally { $zip.Dispose() }
