$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Nexus Telnyx Trial Check'
$report = Join-Path $PSScriptRoot 'telnyx-trial-readiness.txt'

function Write-Result([string]$Message) {
    Add-Content -LiteralPath $report -Value $Message -Encoding UTF8
    Write-Host $Message
}

function Get-TelnyxData([string]$Resource) {
    try {
        $response = Invoke-RestMethod -Uri ('https://api.telnyx.com/v2/' + $Resource) `
            -Headers $headers -Method Get -MaximumRedirection 0 -TimeoutSec 12
        return $response
    } catch {
        $status = 'unavailable'
        if ($_.Exception.Response) { $status = [string][int]$_.Exception.Response.StatusCode }
        Write-Result ("Could not read {0}. HTTP status {1}." -f $Resource, $status)
        return $null
    }
}

Write-Host 'Read-only Telnyx check. This does not add funds, order a number or place a call.'
$secret = Read-Host 'Paste your Telnyx API key here' -AsSecureString
$pointer = [IntPtr]::Zero
try {
    Set-Content -LiteralPath $report -Value 'Nexus Telnyx trial readiness' -Encoding UTF8
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
    if ($key.Length -lt 16 -or $key -match '\s') {
        Write-Result 'The key format is invalid. No request was sent.'
        return
    }

    $headers = @{ Authorization = 'Bearer ' + $key; Accept = 'application/json' }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $balance = Get-TelnyxData 'balance'
    if (!$balance) { return }
    Write-Result 'Telnyx accepted the API key.'
    [decimal]$available = 0
    if ([decimal]::TryParse([string]$balance.data.available_credit, [Globalization.NumberStyles]::Number,
        [Globalization.CultureInfo]::InvariantCulture, [ref]$available)) {
        if ($available -gt 0) { Write-Result 'Telnyx reports positive available credit. Confirm it is promotional credit in the portal.' }
        else { Write-Result 'Telnyx reports no available credit.' }
    } else {
        Write-Result 'Available credit was not reported.'
    }

    foreach ($check in @(
        @{ Resource = 'verified_numbers'; Label = 'Verified phone numbers' },
        @{ Resource = 'phone_numbers'; Label = 'Numbers on the account' },
        @{ Resource = 'call_control_applications'; Label = 'Programmable Voice applications' }
    )) {
        $details = Get-TelnyxData $check.Resource
        if ($null -ne $details) {
            $count = @($details.data | Where-Object { $null -ne $_ }).Count
            Write-Result ("{0} on the first page: {1}." -f $check.Label, $count)
        }
    }
    Write-Result 'Read-only check complete.'
} finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $secret.Dispose()
    Remove-Variable key,headers,balance,details -ErrorAction SilentlyContinue
}
