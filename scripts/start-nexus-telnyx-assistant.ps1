param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Nexus Telnyx Voice Bridge'
$root = Split-Path -Parent $PSScriptRoot
$connector = Join-Path $root '.gulf-wing\phone-trial-tools\cloudflared.exe'
$digest = 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba'
if (!(Test-Path -LiteralPath $connector -PathType Leaf) -or
    (Get-FileHash -LiteralPath $connector -Algorithm SHA256).Hash.ToLowerInvariant() -ne $digest) {
    throw 'The verified Windows Cloudflare connector is missing.'
}
$null = Get-Command node.exe -ErrorAction Stop
$models = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 6
$model = $models.models | Where-Object {
    $_.name -match '^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,119}$' -and $_.name -notmatch 'embed|minilm|nomic|bge-'
} | Sort-Object size | Select-Object -First 1
if (!$model) { throw 'No local Ollama chat model is ready.' }
if ($CheckOnly) { Write-Host 'Verified the connector and the local chat model.'; return }

function Convert-VerifiedCell([string]$Value) {
    $number = $Value.Trim() -replace '^tel:', '' -replace '[\s().\p{Pd}]', ''
    if ($number -match '^[2-9][0-9]{9}$') { $number = '+1' + $number }
    elseif ($number -match '^1[2-9][0-9]{9}$') { $number = '+' + $number }
    if ($number -match '^\+[1-9][0-9]{7,14}$') { return $number }
}

do {
    $cell = Convert-VerifiedCell (Read-Host 'Enter your verified Telnyx cell (US: 10 digits work)')
    if (!$cell) { Write-Host 'Type the full cell number. For a US number, 10 digits are enough.' }
} until ($cell)
$env:NEXUS_ASSISTANT_VERIFIED_CELL = $cell
$env:NEXUS_ASSISTANT_LOCAL_MODEL = $model.name
try {
    & node.exe (Join-Path $PSScriptRoot 'start-nexus-telnyx-assistant.mjs') $connector
    if ($LASTEXITCODE) { throw 'The private Nexus connection did not start. See the message above.' }
} finally {
    Remove-Item Env:NEXUS_ASSISTANT_VERIFIED_CELL,Env:NEXUS_ASSISTANT_LOCAL_MODEL -ErrorAction SilentlyContinue
}
