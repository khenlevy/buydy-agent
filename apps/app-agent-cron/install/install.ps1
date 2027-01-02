# Buydy agent one-line installer for Windows (x64), in PowerShell:
#   irm https://raw.githubusercontent.com/khenlevy/buydy-agent/main/install.ps1 | iex
# Single job: put the system tools in place (Node 24, Ollama) with winget, download the
# release file for this PC, check its checksum, and hand over to installAgent.js. Run it again at
# any time; every step skips what is already there.
#
# `irm | iex` runs in the person's own window, so this script never calls `exit`: that would close
# the window and the reason with it. Every stop is a `throw`, caught at the end and printed.
$ErrorActionPreference = 'Stop'
$RepoRaw = 'https://raw.githubusercontent.com/khenlevy/buydy-agent/main'
$Platform = 'win32-x64'
$MinNodeMajor = 24

function Say($text) { Write-Host "`n==> $text" }
function Fail($text) { throw [System.Exception]::new($text) }

function Update-SessionPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Get-NodeMajor {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return 0 }
  $version = (& $cmd.Source -p 'process.versions.node' 2>$null)
  if (-not $version) { return 0 }
  return [int]($version.Split('.')[0])
}

# Windows PowerShell 5.1 draws its progress bar so slowly that a large download takes many times
# longer; the installer prints its own lines instead.
$SavedProgress = $ProgressPreference
$ProgressPreference = 'SilentlyContinue'
$Work = $null
try {
  if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { Fail 'the agent needs a 64-bit Intel or AMD PC.' }
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    Fail 'winget is missing. Install "App Installer" from the Microsoft Store, then run this again.'
  }
  $Drive = Get-PSDrive -Name ($env:LOCALAPPDATA.Substring(0, 1))
  $FreeGb = [math]::Floor($Drive.Free / 1GB)

  Say 'Installing Node.js and Ollama (Windows may ask you to allow each one)'
  # Only what this installer adds is recorded, so Uninstall removes it and leaves the rest alone.
  $Added = @()
  foreach ($id in 'OpenJS.NodeJS.LTS', 'Ollama.Ollama') {
    winget list --id $id -e --accept-source-agreements *> $null
    if ($LASTEXITCODE -ne 0) {
      winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements
      if ($LASTEXITCODE -ne 0) { Fail "winget could not install $id. Read the lines above, then run this again." }
      $Added += $id
    }
  }
  Update-SessionPath
  # An older Node.js (installed earlier, or first on PATH) cannot run the agent.
  if ((Get-NodeMajor) -lt $MinNodeMajor) {
    Say "Updating Node.js to version $MinNodeMajor or newer"
    winget upgrade --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
    Update-SessionPath
  }
  $NodeMajor = Get-NodeMajor
  if ($NodeMajor -lt $MinNodeMajor) {
    $Found = (Get-Command node -ErrorAction SilentlyContinue).Source
    Fail "the agent needs Node.js $MinNodeMajor or newer, and this PC runs version $NodeMajor from $Found. Remove that Node.js in Settings > Apps, then run this again."
  }
  $Node = (Get-Command node).Source
  if (-not (Get-Process ollama -ErrorAction SilentlyContinue)) { Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden }

  Say 'Downloading the Buydy agent'
  $Work = Join-Path $env:TEMP ("buydy-agent-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $Work | Out-Null
  $Manifest = Invoke-RestMethod "$RepoRaw/release.json"
  $Asset = $Manifest.assets.$Platform
  if (-not $Asset) { Fail "this release has no build for $Platform." }
  # The model is about 8 GB the first time; the agent and its tools add a few more.
  $Model = if ($Manifest.model) { [string]$Manifest.model } else { 'qwen3.5:9b' }
  $ModelName, $ModelTag = $Model.Split(':')
  $ModelFile = Join-Path $env:USERPROFILE ".ollama\models\manifests\registry.ollama.ai\library\$ModelName\$ModelTag"
  $NeedGb = if (Test-Path $ModelFile) { 3 } else { 15 }
  if ($FreeGb -lt $NeedGb) {
    Fail "this PC has $FreeGb GB free and the install needs about $NeedGb GB. Free some space, then run this again."
  }
  $Archive = Join-Path $Work 'release.tar.gz'
  Invoke-WebRequest $Asset.url -OutFile $Archive -UseBasicParsing
  if ((Get-FileHash $Archive -Algorithm SHA256).Hash.ToLower() -ne $Asset.sha256) {
    Fail 'the download does not match its checksum. Nothing was installed.'
  }
  $Release = Join-Path $Work 'release'
  New-Item -ItemType Directory -Path $Release | Out-Null
  tar -xzf $Archive -C $Release
  if ($LASTEXITCODE -ne 0) { Fail 'the release file could not be unpacked.' }

  Say 'Installing the agent and the local model (the model is a few GB the first time)'
  & $Node (Join-Path $Release 'packages\server\se-agent-update\bin\linkWorkspaces.js') $Release
  if ($LASTEXITCODE -ne 0) { Fail 'the release file could not be prepared.' }
  $env:BUYDY_ADDED_TOOLS = 'winget:' + ($Added -join ' ')
  & $Node (Join-Path $Release 'apps\app-agent-cron\src\install\installAgent.js')
  if ($LASTEXITCODE -ne 0) { Fail 'see the message above, then run this again.' }
} catch {
  Write-Host "`nBuydy agent install stopped: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'Run the same line again at any time; it keeps what is already installed.'
} finally {
  $ProgressPreference = $SavedProgress
  if ($Work) { Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue }
}
