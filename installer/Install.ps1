param(
    [Parameter(Mandatory=$true)][string]$Checkout,
    [Parameter(Mandatory=$true)][string]$PluginFiles
)
$ErrorActionPreference = 'Stop'
$Checkout = (Resolve-Path -LiteralPath $Checkout).Path
$PluginFiles = (Resolve-Path -LiteralPath $PluginFiles).Path

function Read-Map([string]$File) {
    $map = Get-Content -LiteralPath $File -Raw | ConvertFrom-Json
    $sources = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    for ($i = 0; $i -lt $map.sources.Count; $i++) {
        $source = $map.sources[$i]
        if ($source -match '(src/userplugins/[^?]+)$' -and $Matches[1] -notlike 'src/userplugins/avatarScheduler/*') {
            $sources[$Matches[1]] = ([string]$map.sourcesContent[$i]).Replace("`r`n", "`n")
        }
    }
    return $sources
}

function Assert-DiscordClosed {
    if (Get-Process Discord,DiscordCanary,DiscordPTB,DiscordDevelopment -ErrorAction SilentlyContinue) {
        throw 'Quit Discord from its system tray menu, then run setup again.'
    }
}

$version = & git -C $Checkout rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $version -ne 'd07030c0968e31e41caa0c35fda0ef8ae63a079e') {
    throw 'Choose the Vencord source checkout at revision d07030c. See the project README for manual installation on other builds.'
}
$pnpm = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
if (!$pnpm) { $pnpm = Get-Command pnpm -ErrorAction SilentlyContinue }
if (!$pnpm -or !(Test-Path (Join-Path $Checkout 'node_modules'))) {
    throw 'Install pnpm and run pnpm install in the Vencord checkout first.'
}
$dist = Join-Path $env:APPDATA 'Vencord/dist'
$renderer = Join-Path $dist 'renderer.js'
if (!(Test-Path -LiteralPath $renderer) -or (Get-Content -LiteralPath $renderer -TotalCount 1) -ne '// Vencord d07030c') {
    throw 'This installer supports Discord Desktop Vencord revision d07030c only.'
}
$assets = @('renderer.js', 'renderer.js.map', 'renderer.css', 'renderer.css.map', 'renderer.js.LEGAL.txt')
$fingerprints = @{}
foreach ($file in $assets) { $fingerprints[$file] = (Get-FileHash -LiteralPath (Join-Path $dist $file)).Hash }
Assert-DiscordClosed

$userplugins = Join-Path $Checkout 'src/userplugins'
$destination = Join-Path $userplugins 'avatarScheduler'
$added = !(Test-Path -LiteralPath $destination)
$names = @('Calendar.tsx','index.tsx','queue.ts','style.css')
if (!$added) {
    foreach ($name in $names) {
        if ((Get-FileHash -LiteralPath (Join-Path $PluginFiles $name)).Hash -ne
            (Get-FileHash -LiteralPath (Join-Path $destination $name)).Hash) {
            throw 'An AvatarScheduler source folder already exists and differs. Back it up before running this installer.'
        }
    }
}
try {
    if ($added) {
        New-Item -ItemType Directory -Force -Path $destination | Out-Null
        foreach ($name in $names) { Copy-Item -LiteralPath (Join-Path $PluginFiles $name) -Destination $destination }
    }

    Push-Location -LiteralPath $Checkout
    try {
        & $pnpm.Source --config.verify-deps-before-run=false run build --dev
        if ($LASTEXITCODE -ne 0) { throw 'The Vencord build failed. See the setup log.' }
    } finally { Pop-Location }

    $built = Join-Path $Checkout 'dist'
    foreach ($map in 'renderer.js.map','renderer.css.map') {
        $current = Read-Map (Join-Path $dist $map)
        $next = Read-Map (Join-Path $built $map)
        if ($current.Count -ne $next.Count) { throw 'The checkout has a different custom plugin set.' }
        foreach ($name in $current.Keys) {
            if (!$next.ContainsKey($name) -or $next[$name] -cne $current[$name]) {
                throw "The existing custom plugin source differs: $name"
            }
        }
    }

    Assert-DiscordClosed
    foreach ($name in $assets) {
        if ((Get-FileHash -LiteralPath (Join-Path $dist $name)).Hash -ne $fingerprints[$name]) {
            throw 'The installed renderer changed during setup. No installed files were replaced.'
        }
    }
    $backup = Join-Path (Split-Path $dist) ('AvatarScheduler-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
    New-Item -ItemType Directory -Path $backup | Out-Null
    foreach ($name in $assets) { Copy-Item -LiteralPath (Join-Path $dist $name) -Destination $backup }
    try {
        foreach ($name in $assets) {
            $source = Join-Path $built $name
            $target = Join-Path $dist $name
            Copy-Item -LiteralPath $source -Destination $target -Force
            if ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $target).Hash) {
                throw "Installed file verification failed: $name"
            }
        }
    } catch {
        foreach ($name in $assets) { Copy-Item -LiteralPath (Join-Path $backup $name) -Destination $dist -Force }
        throw
    }
    Write-Host "Backup: $backup"
    Write-Host 'Setup complete. Launch Discord and enable AvatarScheduler under Vencord > Plugins.'
} catch {
    if ($added) {
        foreach ($name in $names) {
            $owned = Join-Path $destination $name
            if (Test-Path -LiteralPath $owned) { Remove-Item -LiteralPath $owned -Force }
        }
        if ((Test-Path -LiteralPath $destination) -and !(Get-ChildItem -LiteralPath $destination -Force)) {
            [IO.Directory]::Delete($destination)
        }
    }
    throw
}
