param(
    [Parameter(Mandatory = $true)]
    [string]$ReleaseDirectory,
    [switch]$RequireChecksum,
    [switch]$RequireSignature
)

$ErrorActionPreference = 'Stop'
$resolvedRelease = (Resolve-Path -LiteralPath $ReleaseDirectory).Path
$installers = @(Get-ChildItem -LiteralPath $resolvedRelease -Filter 'EduManager-Setup-*.exe' -File)
if ($installers.Count -eq 0) {
    throw "EduManager installer not found in $resolvedRelease."
}

$appUpdateYml = Join-Path $resolvedRelease 'win-unpacked\resources\app-update.yml'
if (Test-Path -LiteralPath $appUpdateYml) {
    $appUpdateRaw = Get-Content -LiteralPath $appUpdateYml -Raw
    if ($appUpdateRaw -match 'updates\.example\.com') {
        throw "win-unpacked app-update.yml contains placeholder host updates.example.com."
    }
}

function Get-Sha256([string]$Path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.IO.File]::ReadAllBytes($Path)
        return ([System.BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

foreach ($installer in $installers) {
    $hash = Get-Sha256 $installer.FullName
    $checksumPath = "$($installer.FullName).sha256"
    if (Test-Path -LiteralPath $checksumPath) {
        $expected = (Get-Content -LiteralPath $checksumPath -Raw).Trim().Split()[0].ToLowerInvariant()
        if ($expected -ne $hash) {
            throw "SHA-256 checksum mismatch: $($installer.Name)"
        }
    } else {
        if ($RequireChecksum) {
            throw "Missing required SHA-256 checksum file: $checksumPath"
        }
        Write-Warning "No checksum file beside $($installer.Name). Current hash: $hash"
    }

    $signatureCommand = Get-Command Get-AuthenticodeSignature -ErrorAction SilentlyContinue
    if ($signatureCommand) {
        $signature = Get-AuthenticodeSignature -LiteralPath $installer.FullName
        if ($signature.Status -ne 'Valid') {
            $msg = "Installer $($installer.Name) lacks a valid Authenticode signature (status: $($signature.Status))."
            if ($RequireSignature) {
                throw "Code signing required: $msg"
            }
            Write-Host "[BLOCKED] Code signing verification: $msg (no signing certificate configured on this host)" -ForegroundColor Yellow
        }
    } else {
        $msg = "Authenticode signature check is unavailable in this PowerShell environment."
        if ($RequireSignature) {
            throw $msg
        }
        Write-Host "[BLOCKED] $msg" -ForegroundColor Yellow
    }
}

$latest = @(Get-ChildItem -LiteralPath $resolvedRelease -Filter 'latest*.yml' -File)
if ($latest.Count -eq 0) {
    if ($RequireChecksum) {
        throw "Missing latest.yml/latest*.yml for electron-updater release validation."
    }
    Write-Warning 'No latest.yml/latest*.yml found for electron-updater release validation.'
}

Write-Host "Release validation passed: $($installers.Count) installer(s)." -ForegroundColor Green
