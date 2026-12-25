param(
    [switch]$RequireArtifacts
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir '..\..')).Path
$DesktopDir = Join-Path $RepoRoot 'desktop'
$FrontendIndex = Join-Path $RepoRoot 'frontend\dist\index.html'
$BackendExe = Join-Path $RepoRoot 'backend\dist\EduManagerBackend\EduManagerBackend.exe'

Set-Location $RepoRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js was not found.'
}

Write-Host 'Checking Electron entry points...' -ForegroundColor Cyan
foreach ($jsFile in @(
    'src\main.cjs',
    'src\preload.cjs',
    'src\error-preload.cjs',
    'src\security.cjs',
    'src\log-rotation.cjs',
    'src\startup-error.js'
)) {
    $fullPath = Join-Path $DesktopDir $jsFile
    if (-not (Test-Path $fullPath)) { throw "Missing desktop script: $fullPath" }
    node --check $fullPath
    if ($LASTEXITCODE -ne 0) { throw "node --check failed on desktop/$jsFile" }
}

$iconPath = Join-Path $DesktopDir 'assets\icon.ico'
if (-not (Test-Path $iconPath)) { throw "Missing Windows app icon: $iconPath" }

$specPath = Join-Path $RepoRoot 'backend\EduManagerBackend.spec'
if (-not (Test-Path $specPath)) { throw "Missing PyInstaller spec file: $specPath" }

Write-Host 'Checking desktop package metadata...' -ForegroundColor Cyan
$packagePath = Join-Path $DesktopDir 'package.json'
$packageRaw = Get-Content $packagePath -Raw
if ($packageRaw -match 'updates\.example\.com') {
    throw 'desktop/package.json must not reference placeholder updates.example.com.'
}
$package = $packageRaw | ConvertFrom-Json
if (-not $package.main) { throw 'desktop/package.json is missing main.' }
if (-not $package.build.extraResources) { throw 'desktop/package.json is missing extraResources.' }

$updateExample = Join-Path $DesktopDir 'update-config.example.json'
if (Test-Path $updateExample) {
    $updateRaw = Get-Content $updateExample -Raw
    if ($updateRaw -match 'updates\.example\.com') {
        throw 'desktop/update-config.example.json must not contain placeholder updates.example.com.'
    }
    $updateConfig = $updateRaw | ConvertFrom-Json
    if ($updateConfig.url) {
        $uri = $null
        if (-not [Uri]::TryCreate([string]$updateConfig.url, [UriKind]::Absolute, [ref]$uri)) {
            throw 'update-config.example.json must contain an absolute HTTPS URL when set.'
        }
        if ($uri.Scheme -ne 'https') {
            throw 'The update feed must use HTTPS.'
        }
    }
}

$DesktopTests = @(Get-ChildItem -LiteralPath (Join-Path $DesktopDir 'tests') -Filter '*.test.cjs' -ErrorAction SilentlyContinue)
if ($DesktopTests.Count -gt 0) {
    Write-Host "Running $($DesktopTests.Count) desktop unit test file(s)..." -ForegroundColor Cyan
    Push-Location $DesktopDir
    try {
        node --test ($DesktopTests | ForEach-Object { $_.FullName })
        if ($LASTEXITCODE -ne 0) { throw 'Desktop unit tests failed.' }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path $FrontendIndex)) {
    if ($RequireArtifacts) {
        throw "Frontend build artifact missing: $FrontendIndex"
    }
    Write-Warning 'Frontend dist/index.html is missing. Run the frontend build before dist:win.'
} else {
    Write-Host 'Frontend build found.' -ForegroundColor Green
}

if (-not (Test-Path $BackendExe)) {
    if ($RequireArtifacts) {
        throw "Backend Windows executable missing: $BackendExe"
    }
    Write-Warning 'Backend Windows executable is missing. Run Build-EduManager-Backend.ps1 before dist:win.'
} else {
    Write-Host 'Backend Windows build found.' -ForegroundColor Green
}

Write-Host 'Desktop package validation passed.' -ForegroundColor Green
