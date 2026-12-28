# Runs on a dedicated STA thread, never on the local HTTP listener.
param($State, [string]$Root, [string]$Runtime, [string]$InputJson)
$ErrorActionPreference = "Stop"
$clock = [Diagnostics.Stopwatch]::StartNew()
$controller = $null
$form = $null
function Wait-CgvWebTask($Task) {
  $deadline = $clock.Elapsed.TotalSeconds + 20
  while (-not $Task.IsCompleted) {
    [Windows.Forms.Application]::DoEvents()
    if ($clock.Elapsed.TotalSeconds -gt $deadline) { throw "timeout" }
    Start-Sleep -Milliseconds 15
  }
  $Task.GetAwaiter().GetResult()
}
function Wait-CgvWebEvents {
  for ($tick = 0; $tick -lt 8; $tick++) {
    [Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 25
  }
}

try {
  Add-Type -AssemblyName System.Windows.Forms
  $lib = Join-Path $Root "webview2"
  if (-not ("Microsoft.Web.WebView2.Core.CoreWebView2Environment" -as [type])) {
    Add-Type -Path (Join-Path $lib "Microsoft.Web.WebView2.Core.dll")
    [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($lib)
  }
  $form = New-Object Windows.Forms.Form
  $options = [Microsoft.Web.WebView2.Core.CoreWebView2EnvironmentOptions]::new($null, $null, $null, $false)
  $options.AreBrowserExtensionsEnabled = $true
  $profile = Join-Path $Runtime "catalog-webview2"
  $environment = Wait-CgvWebTask ([Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync($null, $profile, $options))
  $controller = Wait-CgvWebTask ($environment.CreateCoreWebView2ControllerAsync($form.Handle))
  $web = $controller.CoreWebView2
  $web.Settings.AreHostObjectsAllowed = $false
  $extension = Wait-CgvWebTask ($web.Profile.AddBrowserExtensionAsync((Join-Path $Root "extension")))
  if (-not $extension.IsEnabled) { throw "webview" }
  $url = "chrome-extension://$($extension.Id)/lookup.html"
  $web.Navigate($url)
  $started = $false
  $readyBy = $clock.Elapsed.TotalSeconds + 12
  while ($true) {
    Wait-CgvWebEvents
    if ($clock.Elapsed.TotalSeconds -gt 360 -or $State.Lease.Elapsed.TotalSeconds -gt 90) { throw "timeout" }
    if (-not $started -and $clock.Elapsed.TotalSeconds -gt $readyBy) { throw "webview" }
    if ($web.Source -cne $url) { continue }
    $json = Wait-CgvWebTask ($web.ExecuteScriptAsync("window.lookupState"))
    if (-not $json -or $json -eq "null") { continue }
    $message = ConvertFrom-Json $json
    if ($message.kind -eq "ready" -and -not $started) {
      $web.PostWebMessageAsJson($InputJson)
      $started = $true
      continue
    }
    if ($message.kind -eq "progress") { $State.Message = $json; continue }
    if ($message.kind -in @("result","error")) {
      if ($message.kind -eq "result") {
        $State.Products = Wait-CgvWebTask ($web.ExecuteScriptAsync("window.productCache"))
      }
      $State.Message = $json
      break
    }
  }
} catch {
  $reason = if ($_.Exception.Message -eq "timeout") { "timeout" } else { "webview" }
  $State.Message = ConvertTo-Json @{ kind = "error"; reason = $reason } -Compress
  $State.Diagnostic = $_.Exception.Message
} finally {
  if ($controller) { $controller.Close() }
  if ($form) { $form.Dispose() }
}
