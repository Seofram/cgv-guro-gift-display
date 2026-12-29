# Runs in a dedicated runspace so network waits never block writes or heartbeats.
param($State, [string]$Runtime, $Site, $Products)
$ErrorActionPreference = "Stop"
$clock = [Diagnostics.Stopwatch]::StartNew()
$script:calls = 0
$script:stage = "startup"
$client = $null
$script:networkCause = $null

function Assert-Valid($Condition) {
  if (-not $Condition) { throw "schema" }
}
function Assert-Id($Value) {
  Assert-Valid ($Value -is [string] -and $Value -cmatch '^[0-9]{1,32}\z')
}
function Get-SiteName($Value) {
  if ($Value -isnot [string]) { return "" }
  return ($Value.Normalize() -replace '\s+', '' -replace '^CGV', '').ToUpperInvariant()
}
function Get-IsoDate($Value) {
  Assert-Valid ($Value -is [string] -and $Value -cmatch '^20[0-9]{6}\z')
  try {
    return [datetime]::ParseExact($Value, 'yyyyMMdd', [cultureinfo]::InvariantCulture).ToString('yyyy-MM-dd', [cultureinfo]::InvariantCulture)
  } catch { throw "schema" }
}

function Read-CgvResponse([string]$Url) {
  $response = $null
  try {
    $response = $client.GetAsync($Url).GetAwaiter().GetResult()
    if (-not $response.IsSuccessStatusCode) { throw ("http-" + [int]$response.StatusCode) }
    Assert-Valid ($response.Content.Headers.ContentType.MediaType -eq 'application/json')
    $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    return [Text.Encoding]::UTF8.GetString($bytes)
  } catch {
    if ($_.Exception.Message -match '^(schema|http-[0-9]{3})$') { throw }
    $cause = $_.Exception.GetBaseException()
    $script:networkCause = $cause
    if ($cause -is [OperationCanceledException] -or $cause -is [TimeoutException]) { throw "timeout" }
    if ($cause -is [System.Security.Authentication.AuthenticationException] -or
        ($cause -is [Net.WebException] -and $cause.Status -in @("TrustFailure","SecureChannelFailure"))) { throw "tls" }
    throw "network"
  } finally {
    if ($response) { $response.Dispose() }
  }
}

function Get-CgvData($Route, $Query) {
  $script:stage = $Route
  $script:calls++
  if ($script:calls -gt 150) { throw "limit" }
  if ($script:calls -gt 1) { Start-Sleep -Milliseconds 1350 }
  if ($clock.Elapsed.TotalSeconds -gt 360 -or $State.Lease.Elapsed.TotalSeconds -gt 90) { throw "timeout" }
  $url = "https://cgv.co.kr/api/v1/content/event/saprm/saprm/searchSaprmEvt" + $Route + "?coCd=A420&" + $Query
  $json = Read-CgvResponse $url
  try { $body = ConvertFrom-Json -InputObject $json } catch { throw "schema" }
  Assert-Valid ($body.statusCode -is [int] -or $body.statusCode -is [long])
  Assert-Valid ($body.statusCode -eq 0 -and $null -ne $body.data)
  # Preserve single-element and empty arrays on Windows PowerShell.
  return ,$body.data
}

function Get-Fields($EventData, $Product, $Status) {
  $title = $EventData.evntOnlnExpoNm
  if (-not $title) { $title = $EventData.saprmEvntNm }
  $name = $Product.onlnExpoNm
  if (-not $name) { $name = $Product.spmtlProdNm }
  if (-not $name) { $name = $title }
  foreach ($text in @($title, $name)) {
    Assert-Valid ($text -is [string] -and $text.Trim() -and $text.Length -le 2000)
  }
  $split = '^\[([^\]]+)\]\s*(.*)$'
  $movie = if ($title -match $split) { $Matches[1].Trim() } else { $title.Trim() }
  $gift = if ($name -match $split -and $Matches[2]) { $Matches[2].Trim() } else { $name.Trim() }
  $format = "전체"
  if ($gift -match '(?<![A-Za-z0-9_])(SCREENX|IMAX|4DX|ULTRA 4DX|2D|3D)(?![A-Za-z0-9_])') {
    $format = $Matches[1].ToUpperInvariant()
  }
  $start = Get-IsoDate $EventData.evntStartYmd
  $end = Get-IsoDate $EventData.evntEndYmd
  Assert-Valid ($movie -and $gift -and $start -le $end)
  return @{ movie=$movie; gift=$gift; format=$format; status=$Status; startDate=$start; endDate=$end }
}

try {
  $siteNo = $Site.siteNo
  $siteName = Get-SiteName $Site.name
  Assert-Valid ($siteNo -is [string] -and $siteNo -cmatch '^(?!0000)[0-9]{4}\z' -and
    $siteName -and $Site.name.Length -le 80 -and $Site.name -notmatch '[\x00-\x1f]' -and
    (($siteNo -ceq "0010") -eq ($siteName -ceq "구로")))
  Add-Type -AssemblyName System.Net.Http
  # Older Windows PowerShell hosts can default to TLS 1.0. Leave OS defaults intact.
  if ($PSVersionTable.PSEdition -eq "Desktop" -and [Net.ServicePointManager]::SecurityProtocol -ne 0 -and
      -not ([Net.ServicePointManager]::SecurityProtocol -band [Net.SecurityProtocolType]::Tls12)) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  }
  $handler = [Net.Http.HttpClientHandler]::new()
  $handler.AllowAutoRedirect = $false
  $handler.UseCookies = $false
  $handler.UseDefaultCredentials = $false
  $client = [Net.Http.HttpClient]::new($handler)
  $client.Timeout = [TimeSpan]::FromSeconds(12)
  $client.MaxResponseContentBufferSize = 4MB
  $client.DefaultRequestHeaders.Accept.ParseAdd("application/json")
  $events = [ordered]@{}
  $total = $null
  for ($offset = 0; ; $offset += 10) {
    $page = Get-CgvData "ListForPage" "siteNo=$siteNo&startRow=$offset&listCount=10"
    Assert-Valid ($page.totalCount -is [int] -or $page.totalCount -is [long])
    if ($null -eq $total) { $total = $page.totalCount }
    if ($total -eq 0) { throw "empty" }
    Assert-Valid ($total -gt 0 -and $total -le 60 -and $total -eq $page.totalCount -and
      $page.list -is [array] -and $page.list.Length -eq [Math]::Min([int]$total - $offset, 10))
    foreach ($entry in $page.list) {
      $id = $entry.saprmEvntNo
      Assert-Id $id
      Assert-Valid ($entry.coCd -is [string] -and $entry.coCd -ceq "A420" -and -not $events.Contains($id))
      $events[$id] = $entry
    }
    if ($events.Count -eq $total) { break }
  }
  $statuses = @{ green="available"; yellow="depleting"; red="low"; gray="soldout" }
  $nextCache = @{}
  $rows = [Collections.Generic.List[object]]::new()
  $done = 0
  $skipped = 0
  foreach ($id in $events.Keys) {
    $State.Message = ConvertTo-Json @{kind="progress"; done=$done; total=$total} -Compress
    $entry = $events[$id]
    $signature = ConvertTo-Json @($siteNo, $entry) -Depth 10 -Compress
    $cached = $Products[$id]
    if (-not $cached -or $cached.Signature -cne $signature -or $cached.Until -le [datetime]::UtcNow) {
      $items = Get-CgvData "ProdList" "saprmEvntNo=$id"
      Assert-Valid ($items -is [array] -and $items.Length -gt 0 -and $items.Length -le 150)
      $cached = @{
        Signature=$signature; Until=[datetime]::UtcNow.AddHours(1)
        Items=@($items | Select-Object coCd,spmtlNo,onlnExpoNm,spmtlProdNm)
      }
    }
    $nextCache[$id] = $cached
    $seen = @{}
    foreach ($item in $cached.Items) {
      $no = $item.spmtlNo
      Assert-Id $no
      Assert-Valid ($item.coCd -is [string] -and $item.coCd -ceq "A420" -and -not $seen.ContainsKey($no))
      $seen[$no] = $true
      $sites = Get-CgvData "TgtsiteList" "saprmEvntNo=$id&spmtlNo=$no"
      Assert-Valid ($sites -is [array])
      $found = @($sites | Where-Object {
        $_.coCd -is [string] -and $_.coCd -ceq "A420" -and $_.siteNo -is [string] -and $_.siteNo -ceq $siteNo -and
        $_.spmtlNo -is [string] -and $_.spmtlNo -ceq $no
      })
      if ($found.Length -ne 1 -or (Get-SiteName $found[0].expoSiteNm) -cne $siteName -or
          $found[0].inventStatus -isnot [string] -or $found[0].inventStatus -cnotin $statuses.Keys) {
        $skipped++
        $nextCache.Remove($id)
        continue
      }
      $fields = Get-Fields $entry $item $statuses[$found[0].inventStatus]
      $rows.Add(@{key="$siteNo`:$id`:$no"; latest=$fields})
    }
    $done++
  }
  if (-not $rows.Count) { throw "missing" }
  $result = ConvertTo-Json @{kind="result"; rows=$rows.ToArray(); skipped=$skipped; calls=$script:calls} -Depth 6 -Compress
  $State.Products = $nextCache
  $State.Message = $result
} catch {
  $reason = $_.Exception.Message
  if ($reason -notmatch '^(schema|limit|empty|missing|timeout|network|tls|http-[0-9]{3})$') { $reason = "worker" }
  $State.Message = ConvertTo-Json @{kind="error"; reason=$reason; stage=$script:stage} -Compress
  try {
    $log = Join-Path $Runtime "catalog-error.log"
    # Keep only the last failure. No URLs, response bodies, paths or inventory data.
    $failure = if ($script:networkCause) { $script:networkCause } else { $_.Exception }
    $detail = "{0:o} {1} {2} line={3} type={4} hresult={5}" -f [datetime]::UtcNow, $script:stage, $reason,
      $_.InvocationInfo.ScriptLineNumber, $failure.GetType().Name, $failure.HResult
    [IO.File]::WriteAllText($log, $detail)
  } catch {}
} finally {
  if ($client) { $client.Dispose() }
}
