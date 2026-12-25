param(
    [string]$ReleaseDirectory = "$PSScriptRoot\..\..\desktop\release",
    [string]$Version
)

$ErrorActionPreference = 'Stop'
$resolvedRelease = (Resolve-Path -LiteralPath $ReleaseDirectory).Path
$packagePath = Join-Path $PSScriptRoot '..\..\desktop\package.json'
$package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
if (-not $Version) { $Version = [string]$package.version }
if ($Version -notmatch '^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$') {
    throw "Version không hợp lệ: $Version"
}

$installers = @(Get-ChildItem -LiteralPath $resolvedRelease -Filter "EduManager-Setup-$Version-*.exe" -File)
if ($installers.Count -eq 0) {
    $installers = @(Get-ChildItem -LiteralPath $resolvedRelease -Filter "EduManager-Setup-$Version.exe" -File)
}
if ($installers.Count -eq 0) { throw "Không tìm thấy installer EduManager-Setup-$Version*.exe trong $resolvedRelease." }

function Get-Base64Sha512([string]$Path) {
    $sha = [System.Security.Cryptography.SHA512]::Create()
    try {
        $bytes = [System.IO.File]::ReadAllBytes($Path)
        return [Convert]::ToBase64String($sha.ComputeHash($bytes))
    } finally {
        $sha.Dispose()
    }
}

$yamlFiles = @()
foreach ($installer in $installers) {
    $sha256 = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$($installer.FullName).sha256" -Value "$sha256  $($installer.Name)" -Encoding ascii
    $sha512 = Get-Base64Sha512 $installer.FullName
    $yamlFiles += @(
        "  - url: $($installer.Name)",
        "    sha512: $sha512",
        "    size: $($installer.Length)"
    )
}

$releaseDate = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$primary = $installers | Sort-Object Name | Select-Object -First 1
$primarySha512 = Get-Base64Sha512 $primary.FullName
$manifest = @(
    "version: $Version",
    'files:',
    $yamlFiles,
    "path: $($primary.Name)",
    "sha512: $primarySha512",
    "releaseDate: $releaseDate"
) -join "`n"
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText((Join-Path $resolvedRelease 'latest.yml'), $manifest + "`n", $utf8NoBom)
Write-Host "Đã tạo checksum và latest.yml cho $($installers.Count) installer(s) trong $resolvedRelease." -ForegroundColor Green
