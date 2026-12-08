param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Nexus Sinch Trial Setup - Secure Sign-in'
$root = Split-Path -Parent $PSScriptRoot
$connector = Join-Path $root '.gulf-wing\phone-trial-tools\cloudflared.exe'
$hash = 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba'
if (!(Test-Path -LiteralPath $connector -PathType Leaf) -or
    (Get-FileHash -LiteralPath $connector -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash) {
    throw 'The verified Windows Cloudflare connector is missing.'
}
$null = Get-Command node.exe -ErrorAction Stop
$models = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 6
$model = $models.models | Where-Object {
    $_.name -match '^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,119}$' -and $_.name -notmatch 'embed|minilm|nomic|bge-'
} | Sort-Object size | Select-Object -First 1
if (!$model) { throw 'No local Ollama chat model is ready.' }
if ($CheckOnly) { Write-Host 'Verified the connector and local chat model.'; return }

function Read-Value([string]$Label, [string]$Pattern, [switch]$Hidden) {
    do {
        if ($Hidden) {
            $inputValue = Read-Host $Label -AsSecureString
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($inputValue)
            try { $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim() }
            finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
                $inputValue.Dispose()
            }
        } else { $value = (Read-Host $Label).Trim() }
        if ($value -match $Pattern) { return $value }
        Write-Host 'That value has an unexpected format. Paste it again from Sinch.'
    } while ($true)
}

function Read-Phone([string]$Label, [string]$Other) {
    do {
        $phone = (Read-Host $Label).Trim() -replace '^tel:', '' -replace '[\s().\p{Pd}]', ''
        if ($phone -match '^[2-9][0-9]{9}$') { $phone = '+1' + $phone }
        elseif ($phone -match '^1[2-9][0-9]{9}$') { $phone = '+' + $phone }
        if ($phone -match '^\+[1-9][0-9]{7,14}$' -and $phone -ne $Other) { return $phone }
        Write-Host 'Enter the full phone number. A US number can be entered as 10 digits.'
    } while ($true)
}

function Get-SinchAccessToken([string]$KeyId, [string]$KeySecret) {
    $pair = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($KeyId + ':' + $KeySecret))
    try {
        $login = Invoke-RestMethod -Uri 'https://auth.sinch.com/oauth2/token' -Method Post `
            -Headers @{ Authorization = 'Basic ' + $pair } -ContentType 'application/x-www-form-urlencoded' `
            -Body 'grant_type=client_credentials' -MaximumRedirection 0 -TimeoutSec 12
    } catch {
        $status = 'unavailable'
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        if ($status -in @(400, 401)) {
            Write-Host 'Sinch rejected the project key pair. Paste the Key ID and Key Secret from the same key.'
            return
        }
        throw ('Sinch could not authenticate the project keys. HTTP status ' + $status + '.')
    }
    if ($login.token_type -ne 'Bearer' -or $login.access_token -notmatch '^[A-Za-z0-9._~+/=-]{16,8192}$') {
        throw 'Sinch did not return a usable access token.'
    }
    return $login.access_token
}

function Get-VoiceServiceSecret([string]$Project, [string]$Service, [string]$Token) {
    $uri = 'https://voice.api.sinch.com/v2/projects/' + $Project + '/services/' + $Service
    try {
        $record = Invoke-RestMethod -Uri $uri -Method Get -Headers @{ Authorization = 'Bearer ' + $Token } `
            -MaximumRedirection 0 -TimeoutSec 12
    } catch {
        $status = 'unavailable'
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        throw ('The project key was accepted, but the Voice service lookup returned HTTP ' + $status + '. Check that the service and access key belong to this project.')
    }
    if ($record.serviceId -ne $Service -or $record.projectId -ne $Project -or
        $record.serviceSecret -notmatch '^[A-Za-z0-9+/]{22,128}={0,2}$') {
        throw 'Sinch did not return the expected Voice service signing settings.'
    }
    return $record.serviceSecret
}

Write-Host 'Start only after the Sinch free test number is active. Setup does not order a number, add funds or place a call.'
try {
    $env:NEXUS_SINCH_OWNER = Read-Phone 'Your verified cell' ''
    $env:NEXUS_SINCH_NUMBER = Read-Phone 'Your free Sinch test number' $env:NEXUS_SINCH_OWNER
    $env:SINCH_SERVICE_KEY = Read-Value 'Voice service ID or key from Configure call behaviour' '^[\w-]{8,100}$'
    $env:SINCH_PROJECT_ID = Read-Value 'Project ID from Project settings' '^[a-fA-F0-9-]{36}$'
    do {
        $keyId = Read-Value 'Project access key ID' '^[\w-]{8,128}$'
        $keySecret = Read-Value 'Project access key secret' '^[\x21-\x7E]{1,512}$' -Hidden
        try { $env:SINCH_ACCESS_TOKEN = Get-SinchAccessToken $keyId $keySecret }
        finally { Remove-Variable keySecret,keyId -ErrorAction SilentlyContinue }
    } until ($env:SINCH_ACCESS_TOKEN)
    $env:SINCH_SERVICE_SECRET = Get-VoiceServiceSecret $env:SINCH_PROJECT_ID $env:SINCH_SERVICE_KEY $env:SINCH_ACCESS_TOKEN
    Write-Host 'Verified the selected Voice service and retrieved its signing secret privately.'
    $env:NEXUS_SINCH_MODEL = $model.name
    & node.exe (Join-Path $PSScriptRoot 'start-nexus-sinch-trial.mjs') $connector
    if ($LASTEXITCODE) { throw 'The Sinch trial setup did not start. See the message above.' }
} finally {
    foreach ($key in @('NEXUS_SINCH_OWNER','NEXUS_SINCH_NUMBER','SINCH_SERVICE_KEY','SINCH_SERVICE_SECRET',
        'SINCH_PROJECT_ID','SINCH_ACCESS_TOKEN','NEXUS_SINCH_MODEL')) {
        Remove-Item -LiteralPath ('Env:' + $key) -ErrorAction SilentlyContinue
    }
}
