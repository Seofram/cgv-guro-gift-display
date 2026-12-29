$ErrorActionPreference = "Stop"
$installDirectory = Split-Path $PSScriptRoot -Parent
$serverScript = Join-Path $PSScriptRoot "local-server.ps1"
$healthUrl = "http://127.0.0.1:3210/health"
. (Join-Path $PSScriptRoot "server-process.ps1")

try {
  # Stop before contacting or replacing an existing server if this is a source ZIP.
  $webEntry = Join-Path $installDirectory "web/index.html"
  if (-not (Test-Path -LiteralPath $webEntry -PathType Leaf)) {
    if (Test-Path -LiteralPath (Join-Path $installDirectory "package.json") -PathType Leaf) {
      throw "개발용 소스 폴더입니다. Windows 실행용 ZIP을 새 폴더에 모두 풀고 그 안의 start-local.bat을 실행하세요."
    }
    throw "web 폴더에 index.html이 없습니다. Windows 실행용 ZIP을 새 폴더에 모두 풀고 다시 실행하세요."
  }
  $healthy = $false
  try {
    $result = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 1
    # A server left running by another version of the program (for example
    # after unpacking an update) is replaced, so the screens and the server
    # always come from the same package.
    $expectedVersion = ""
    if ((Get-Content -Raw -LiteralPath $serverScript) -match '\$script:Version = "([^"]+)"') {
      $expectedVersion = $Matches[1]
    }
    $healthy = (
      [bool]$result.ok -and
      $result.runtime -eq "powershell" -and
      $result.version -eq $expectedVersion
    )
    if ($result.ok -and -not $healthy) {
      Stop-CgvServer
      Start-Sleep -Milliseconds 700
    }
  } catch {
    $healthy = $false
  }

  if (-not $healthy) {
    $process = Start-Process -FilePath "powershell.exe" -ArgumentList @(
      "-NoLogo",
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      ('"' + $serverScript + '"'),
      "-Supervise"
    ) -WindowStyle Hidden -PassThru
    for ($attempt = 0; $attempt -lt 80; $attempt++) {
      Start-Sleep -Milliseconds 50
      if ($process.HasExited) {
        $logPath = Join-Path $env:LOCALAPPDATA "CGVGiftDisplay\server-error.log"
        $detail = if (Test-Path -LiteralPath $logPath) {
          [IO.File]::ReadAllText($logPath, [Text.Encoding]::UTF8)
        } else {
          "오류 로그가 생성되지 않았습니다."
        }
        throw "로컬 서버가 시작 중 종료되었습니다.$([Environment]::NewLine)$([Environment]::NewLine)$detail"
      }
      try {
        $result = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 1
        if ($result.ok) {
          $healthy = $true
          break
        }
      } catch {
        $healthy = $false
      }
    }
  }

  if (-not $healthy) {
    throw "로컬 서버가 4초 안에 준비되지 않았습니다."
  }

  & (Join-Path $PSScriptRoot "open-admin.ps1")
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [Windows.Forms.MessageBox]::Show(
    "CGV 경품 안내를 시작하지 못했습니다.`r`n`r`n$($_.Exception.Message)",
    "CGV 경품 안내 실행 오류",
    [Windows.Forms.MessageBoxButtons]::OK,
    [Windows.Forms.MessageBoxIcon]::Error
  ) | Out-Null
  exit 1
}
