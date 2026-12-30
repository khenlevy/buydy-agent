# Buydy agent one-line installer for Windows (x64), in PowerShell:
#   irm https://raw.githubusercontent.com/khenlevy/buydy-agent/main/install.ps1 | iex
# Single job: put the system tools in place (Node 24, Ollama) with winget, download the
# release file for this PC, check its checksum, and hand over to installAgent.js. Run it again at
# any time; every step skips what is already there.
$ErrorActionPreference = 'Stop'
$RepoRaw = 'https://raw.githubusercontent.com/khenlevy/buydy-agent/main'
$Platform = 'win32-x64'

function Say($text) { Write-Host "`n==> $text" }
function Fail($text) { Write-Host "`nBuydy agent install stopped: $text" -ForegroundColor Red; exit 1 }

if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { Fail 'the agent needs a 64-bit Intel or AMD PC.' }
if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
  Fail 'winget is missing. Install "App Installer" from the Microsoft Store, then run this again.'
}

Say 'Installing Node.js and Ollama'
# Only what this installer adds is recorded, so Uninstall removes it and leaves the rest alone.
$Added = @()
foreach ($id in 'OpenJS.NodeJS.LTS', 'Ollama.Ollama') {
  winget list --id $id -e --accept-source-agreements *> $null
  if ($LASTEXITCODE -ne 0) {
    winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) { Fail "winget could not install $id." }
    $Added += $id
  }
}
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$Node = (Get-Command node).Source
if (-not (Get-Process ollama -ErrorAction SilentlyContinue)) { Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden }

Say 'Downloading the Buydy agent'
$Work = Join-Path $env:TEMP ("buydy-agent-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $Work | Out-Null
try {
  $Manifest = Invoke-RestMethod "$RepoRaw/release.json"
  $Asset = $Manifest.assets.$Platform
  if (-not $Asset) { Fail "this release has no build for $Platform." }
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
  if ($LASTEXITCODE -ne 0) { Fail 'see the message above.' }
} finally {
  Remove-Item -Recurse -Force $Work -ErrorAction SilentlyContinue
}
