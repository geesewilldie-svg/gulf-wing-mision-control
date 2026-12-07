param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $repo '.gulf-wing\phone-trial-tools\cloudflared.exe'
$digest = 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba'
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'Use this trial setup on x64 Windows.' }
$null = Get-Command node.exe -ErrorAction Stop
if (!(Test-Path -LiteralPath (Join-Path $repo 'node_modules\ws\package.json'))) {
    throw 'Install the Windows trial checkout dependencies before running this setup.'
}
if (!(Test-Path -LiteralPath $exe -PathType Leaf) -or
    (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant() -ne $digest) {
    throw 'The pinned Cloudflare trial connector must be staged and checksummed first.'
}
$installed = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 8
$model = $installed.models |
    Where-Object { $_.name -match '^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,119}$' -and
        $_.name -notmatch 'embed|minilm|nomic|bge-' } |
    Sort-Object size |
    Select-Object -First 1
if (!$model) { throw 'Start Ollama with a local chat model before running the phone trial.' }
if ($CheckOnly) {
    Write-Host 'Trial stage ready. Gateway files, connector checksum, and local chat model verified.'
    return
}

function Read-Hidden([string]$Label) {
    $secret = Read-Host -Prompt $Label -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        $secret.Dispose()
    }
}

$Host.UI.RawUI.WindowTitle = 'Nexus Phone Trial Setup'
Write-Host 'Nexus phone trial. This setup checks your Twilio Trial account and opens a temporary callback for your Console test.'
try {
    if (!$env:TWILIO_ACCOUNT_SID) { $env:TWILIO_ACCOUNT_SID = Read-Hidden 'Twilio Account SID' }
    $env:TWILIO_AUTH_TOKEN = Read-Hidden 'Paste your Twilio Auth Token here'
    $discovered = & node.exe (Join-Path $PSScriptRoot 'twilio-trial-numbers.mjs')
    if ($LASTEXITCODE) { throw 'Twilio Trial account verification failed. Check the message above.' }
    $numbers = $discovered | ConvertFrom-Json
    $env:NEXUS_PHONE_NUMBER = $numbers.number
    $env:NEXUS_PHONE_OWNER_NUMBER = $numbers.owner
    if (!$env:NEXUS_PHONE_NUMBER) { $env:NEXUS_PHONE_NUMBER = Read-Hidden 'Twilio trial number in international format' }
    if (!$env:NEXUS_PHONE_OWNER_NUMBER) { $env:NEXUS_PHONE_OWNER_NUMBER = Read-Hidden 'Your verified cell number in international format' }
    $env:NEXUS_PHONE_TRIAL_PIN = & node.exe -e "process.stdout.write(String(require('node:crypto').randomInt(100000000)).padStart(8, '0'))"
    if ($LASTEXITCODE -or $env:NEXUS_PHONE_TRIAL_PIN -notmatch '^\d{8}$') { throw 'Unable to generate the private call PIN.' }
    Write-Host ('Your private call PIN is ' + $env:NEXUS_PHONE_TRIAL_PIN + '. Keep it in this window.')
    $env:NEXUS_PHONE_LOCAL_MODEL = $model.name
    & node.exe (Join-Path $PSScriptRoot 'start-nexus-twilio-trial.mjs') $exe
    if ($LASTEXITCODE) { throw 'The Nexus phone trial did not start. Check the message above.' }
} finally {
    foreach ($key in @(
        'TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','NEXUS_PHONE_NUMBER',
        'NEXUS_PHONE_OWNER_NUMBER','NEXUS_PHONE_TRIAL_PIN','NEXUS_PHONE_LOCAL_MODEL'
    )) {
        Remove-Item -LiteralPath ('Env:' + $key) -ErrorAction SilentlyContinue
    }
}
