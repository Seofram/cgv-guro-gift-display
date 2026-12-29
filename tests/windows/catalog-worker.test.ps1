# Run the real worker in fresh runspaces against deterministic in-memory responses.
$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
[void][IO.Directory]::CreateDirectory($root)
$file = Join-Path $root "worker.ps1"
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "../../scripts/catalog-worker.ps1"))
$fixture = @'
function Read-Fixture($Url) {
  $mode = $State.Mode
  if ($mode -like "http-*") { throw $mode }
  if ($Url -match 'ListForPage\?coCd=A420&siteNo=([0-9]{4})&startRow=([0-9]+)&listCount=10$') {
    if ($Matches[1] -cne $Site.siteNo) { throw "wrong branch" }
    $offset = [int]$Matches[2]
    $count = $State.Total
    $list = @()
    for ($i = $offset; $i -lt [Math]::Min($count,$offset + 10); $i++) {
      $list += [ordered]@{coCd="A420";saprmEvntNo=[string]($i+1);evntOnlnExpoNm="[테스트] TTT";evntStartYmd="20261225";evntEndYmd="20270103"}
    }
    if ($mode -eq "bad-id") { $list[0].saprmEvntNo = "1&x=2" }
    if ($mode -eq "bad-date") { $list[0].evntEndYmd = "20260231" }
    $data = @{totalCount=$count;list=$list}
  } elseif ($Url -match 'ProdList\?coCd=A420&saprmEvntNo=([0-9]+)$') {
    $eventId = $Matches[1]
    $data = @(@{coCd="A420";spmtlNo=($eventId+"234567890123456");onlnExpoNm="[테스트] TTT"})
    if ($eventId -eq "2") { $data += @{coCd="A420";spmtlNo="99";onlnExpoNm="[테스트] SCREENX 포스터"} }
  } elseif ($Url -match 'TgtsiteList\?coCd=A420&saprmEvntNo=[0-9]+&spmtlNo=([0-9]+)$') {
    $num = $Matches[1]
    $guro = @{coCd="A420";siteNo="0010";expoSiteNm="CGV 구로";spmtlNo=$num;inventStatus="green"}
    $data = @($guro, @{coCd="A420";siteNo="0056";expoSiteNm="강남";spmtlNo=$num;inventStatus="gray"})
    if ($mode -eq "duplicate") { $data += $guro }
    elseif ($mode -eq "wrong-name") { $guro.expoSiteNm="강남" }
    elseif ($mode -eq "malformed") { return "{" }
    elseif ($mode -ne "bad-date") { $guro.inventStatus = $mode }
  } else { throw "unexpected request" }
  return ConvertTo-Json @{statusCode=0; data=$data} -Depth 8 -Compress
}
'@
$source = $source.Replace('function Read-CgvResponse', $fixture + [Environment]::NewLine + 'function Read-CgvResponse')
$source = $source.Replace('Read-CgvResponse $url', 'Read-Fixture $url').Replace('Start-Sleep -Milliseconds 1350','')
if (-not $source.Contains('$json = Read-Fixture $url')) { throw "No fixture" }
[IO.File]::WriteAllText($file,$source,[Text.Encoding]::UTF8)
$guro = @{siteNo="0010";name="구로"}
function Lookup($Mode, [int]$Total=1, $Cache=@{}, $Branch=$guro) {
  $state = [hashtable]::Synchronized(@{Mode=$Mode;Total=$Total;Lease=[Diagnostics.Stopwatch]::StartNew()})
  $shell = [PowerShell]::Create()
  try {
    [void]$shell.AddCommand($file).AddArgument($state).AddArgument($root).AddArgument($Branch).AddArgument($Cache)
    [void]$shell.Invoke()
    if ($shell.Streams.Error.Count) { throw ($shell.Streams.Error | Out-String) }
    $script:lastCache = $state.Products
    return ConvertFrom-Json $state.Message
  } finally { $shell.Dispose() }
}
function Check($Value, $Name) { if (-not $Value) { throw "Failed: $Name" } }
try {
  $a = Lookup green 11
  Check ($a.calls -eq 25 -and $a.rows.Length -eq 12 -and $a.rows[2].latest.format -ceq "SCREENX") "pages and multiple products"
  $first = $a.rows[0]
  Check ($first.key -ceq "0010:1:1234567890123456" -and $first.latest.movie -ceq "테스트" -and
    $first.latest.gift -ceq "TTT" -and $first.latest.status -ceq "available" -and $first.latest.startDate -ceq "2026-12-25") "mapping"
  $b = Lookup yellow 11 $lastCache
  Check ($b.calls -eq 14 -and $b.rows[0].latest.status -ceq "depleting") "fresh stock with cache"
  $lastCache["1"].Until = [datetime]::UtcNow.AddSeconds(-1)
  $c = Lookup red 1 $lastCache
  Check ($c.calls -eq 3 -and $c.rows[0].latest.status -ceq "low") "expired cache"
  $d = Lookup green 1 $lastCache @{siteNo="0056";name="강남"}
  Check ($d.calls -eq 3 -and $d.rows[0].key.StartsWith("0056:") -and $d.rows[0].latest.status -ceq "soldout") "branch isolation"
  Check ((Lookup green 0).reason -eq "empty") "empty"
  Check ((Lookup green 1 @{} @{siteNo="00";name="강남"}).reason -eq "schema") "invalid branch"
  foreach ($mode in "http-403","http-429","http-500") { Check ((Lookup $mode).reason -eq $mode) $mode }
  foreach ($mode in "bad-id","bad-date","malformed") { Check ((Lookup $mode).reason -eq "schema") $mode }
  foreach ($mode in "duplicate","wrong-name","unknown") {
    $failure = Lookup $mode
    Check ($failure.reason -eq "missing" -and $failure.stage -eq "TgtsiteList" -and -not $failure.rows) $mode
  }
  Check ((Get-Content (Join-Path $root "catalog-error.log") -Raw) -match "TgtsiteList missing") "diagnostic"
  Write-Host "Catalog worker checks passed."
} finally { [IO.Directory]::Delete($root,$true) }
