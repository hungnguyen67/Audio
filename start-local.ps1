<#
.SYNOPSIS
Runs Audio Story Studio from a fresh clone.

.DESCRIPTION
Configuration is read from a `.env` file in the repository root (or in `backend\`), then from the
environment. Everything machine specific is discovered at run time: cargo, the MinGW toolchain,
FFmpeg and the MySQL client. On first run the database and its tables are created, frontend
dependencies are installed, and anything stale is built before the servers start.

.PARAMETER CheckOnly
Report what is missing or stale and exit without starting or changing anything.

.PARAMETER NoConsole
Start both servers hidden; logs go to %TEMP%\AudioStoryReader.

.PARAMETER RestartBackend
Stop the backend this script owns, then start a fresh one.

.PARAMETER BackendPort
Port for the API. Default 50001.

.PARAMETER FrontendPort
Port for the Vite dev server. Default 50000.
#>
param(
    [switch]$CheckOnly,
    [switch]$NoConsole,
    [switch]$RestartBackend,
    [int]$BackendPort = 50001,
    [int]$FrontendPort = 50000
)

$ErrorActionPreference = 'Stop'
$utf8Encoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8Encoding
$OutputEncoding = $utf8Encoding

$root = $PSScriptRoot
$backendPath = Join-Path $root 'backend'
$frontendPath = Join-Path $root 'frontend'
$backendManifest = Join-Path $backendPath 'Cargo.toml'
$frontendPackage = Join-Path $frontendPath 'package.json'
$viteEntryPoint = Join-Path $frontendPath 'node_modules\vite\bin\vite.js'
$distDirectory = Join-Path $frontendPath 'dist'
$migration = Join-Path $backendPath 'migrations\001_init.sql'
$backendName = 'audio-story-backend.exe'
$script:backendExecutable = $null

function Import-DotEnv {
    # First file wins: a value exported by the caller is never overwritten.
    foreach ($file in @((Join-Path $root '.env'), (Join-Path $backendPath '.env'))) {
        if (-not (Test-Path -LiteralPath $file)) { continue }
        Write-Host "Configuration: $file"
        foreach ($line in (Get-Content -LiteralPath $file -Encoding UTF8)) {
            $entry = $line.Trim()
            if (-not $entry -or $entry.StartsWith('#')) { continue }
            $separator = $entry.IndexOf('=')
            if ($separator -lt 1) { continue }
            $key = $entry.Substring(0, $separator).Trim()
            $value = $entry.Substring($separator + 1).Trim()
            if ($value.Length -ge 2 -and ($value[0] -eq '"' -or $value[0] -eq "'") -and $value[$value.Length - 1] -eq $value[0]) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            if ($null -eq (Get-Item -Path "Env:$key" -ErrorAction SilentlyContinue)) {
                Set-Item -Path "Env:$key" -Value $value
            }
        }
    }
}

function Resolve-Mingw {
    # A MinGW-w64 tree is optional: with one, rustc reuses its import libraries; without
    # one, the GNU target links against the `gcc` that is already on PATH.
    foreach ($candidate in @($env:MINGW_DIR, (Join-Path $env:USERPROFILE 'mingw\w64devkit'))) {
        if ($candidate -and (Test-Path -LiteralPath (Join-Path $candidate 'bin'))) { return $candidate }
    }
    return $null
}

function Add-BuildTools {
    $mingw = Resolve-Mingw
    $directories = @((Join-Path $env:USERPROFILE '.cargo\bin'))
    if ($mingw) { $directories += (Join-Path $mingw 'bin') }
    foreach ($directory in $directories) {
        if ((Test-Path -LiteralPath $directory) -and ($env:PATH -notlike "*$directory*")) {
            $env:PATH = "$directory;$env:PATH"
        }
    }
    if ($mingw) {
        $lib = Join-Path $mingw 'lib'
        if ((Test-Path -LiteralPath $lib) -and ($env:RUSTFLAGS -notlike "*$lib*")) {
            $flags = '-C target-feature=+crt-static -L "' + $lib + '"'
            if ($env:RUSTFLAGS) { $flags = "$flags $env:RUSTFLAGS" }
            $env:RUSTFLAGS = $flags
        }
    }
}

function Resolve-Cargo {
    $command = Get-Command cargo -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    $candidate = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe'
    if (Test-Path -LiteralPath $candidate) { return $candidate }
    return $null
}

function Resolve-Ffmpeg {
    # The backend shells out to ffmpeg to trim and join TTS chunks. A restart launched from a
    # stripped-down shell (no PATH entry, no profile) would lose it, so resolve the binary here and
    # pass it down as FFMPEG_PATH.
    if ($env:FFMPEG_PATH -and (Test-Path -LiteralPath $env:FFMPEG_PATH)) { return $env:FFMPEG_PATH }
    $onPath = Get-Command ffmpeg -ErrorAction SilentlyContinue
    if ($onPath) { return $onPath.Source }
    $patterns = @(
        (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\*ffmpeg*\*\bin\ffmpeg.exe'),
        (Join-Path $env:ProgramData 'chocolatey\bin\ffmpeg.exe'),
        (Join-Path $env:USERPROFILE 'scoop\shims\ffmpeg.exe'),
        'C:\ffmpeg\bin\ffmpeg.exe'
    )
    foreach ($pattern in $patterns) {
        $found = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue -Force | Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    return $null
}

function Resolve-Mysql {
    $onPath = Get-Command mysql -ErrorAction SilentlyContinue
    $candidates = @($env:MYSQL_BIN)
    if ($onPath) { $candidates += $onPath.Source }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
    }
    foreach ($base in @((Join-Path $env:ProgramFiles 'MySQL'), (Join-Path ${env:ProgramFiles(x86)} 'MySQL'))) {
        if (-not $base -or -not (Test-Path -LiteralPath $base)) { continue }
        $found = Get-ChildItem -LiteralPath $base -Directory -ErrorAction SilentlyContinue |
            ForEach-Object { Join-Path $_.FullName 'bin\mysql.exe' } |
            Where-Object { Test-Path -LiteralPath $_ } |
            Select-Object -First 1
        if ($found) { return $found }
    }
    return $null
}

function Resolve-BackendExecutable {
    $target = Join-Path $backendPath 'target'
    if (Test-Path -LiteralPath $target) {
        $found = Get-ChildItem -LiteralPath $target -Filter $backendName -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Directory.Name -eq 'release' } |
            Sort-Object LastWriteTimeUtc -Descending |
            Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    return Join-Path $backendPath "target\x86_64-pc-windows-gnu\release\$backendName"
}

function Test-BackendBinaryStale {
    $executable = Resolve-BackendExecutable
    if (-not (Test-Path -LiteralPath $executable)) { return $true }
    $builtAt = (Get-Item -LiteralPath $executable).LastWriteTimeUtc
    $sources = @(Get-Item -LiteralPath $backendManifest) +
        @(Get-ChildItem -LiteralPath (Join-Path $backendPath 'src') -Filter *.rs -File)
    return @($sources | Where-Object { $_.LastWriteTimeUtc -gt $builtAt }).Count -gt 0
}

function Test-PortInUse {
    param([int]$Port)

    # Get-NetTCPConnection costs ~0.8 s per call; a loopback bind probe answers in microseconds.
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
    try {
        $listener.Start()
        return $false
    } catch [System.Net.Sockets.SocketException] {
        return $true
    } finally {
        try { $listener.Stop() } catch { }
    }
}

function Test-ProjectBackendProcess {
    param($Process)

    return $Process -and
        $Process.Path -and
        [System.IO.Path]::GetFullPath($Process.Path) -ieq [System.IO.Path]::GetFullPath($backendExecutable)
}

function Find-ProjectBackends {
    # Looked up by process name and executable path: no listener table scan, no WMI.
    $backendProcessName = [System.IO.Path]::GetFileNameWithoutExtension($backendName)
    return @(Get-Process -Name $backendProcessName -ErrorAction SilentlyContinue |
        Where-Object { Test-ProjectBackendProcess $_ } |
        ForEach-Object { [pscustomobject]@{ ProcessId = $_.Id } })
}

function Test-Endpoint {
    param(
        [string]$Url,
        [string]$Name
    )

    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
        if ($response.StatusCode -lt 200 -or $response.StatusCode -ge 400) {
            throw "$Name returned HTTP $($response.StatusCode)."
        }
    } catch {
        throw "$Name is already using its port but is not responding successfully at $Url. $($_.Exception.Message)"
    }
}

function Test-DatabasePassword {
    if ([string]::IsNullOrEmpty($env:DB_PASSWORD)) {
        throw "DB_PASSWORD is empty. Copy .env.example to .env, put your MySQL password on the DB_PASSWORD line, then run this script again."
    }
}

function Assert-DatabaseServer([string]$HostName, [string]$Port) {
    $client = [System.Net.Sockets.TcpClient]::new()
    $reachable = $false
    try {
        try { $reachable = $client.ConnectAsync($HostName, [int]$Port).Wait(2000) } catch { $reachable = $false }
    } finally {
        $client.Dispose()
    }
    if (-not $reachable) {
        throw "MySQL is not listening on ${HostName}:${port}. Start the MySQL service first (elevated PowerShell: 'net start MySQL94', or services.msc), then run this script again."
    }
}

function Initialize-Database {
    Test-DatabasePassword
    $mysql = Resolve-Mysql
    if (-not $mysql) {
        Write-Host 'MySQL client not found; assuming the database and its tables already exist. Set MYSQL_BIN, or apply backend\migrations\001_init.sql by hand to create them.'
        return
    }
    $hostName = if ($env:DB_HOST) { $env:DB_HOST } else { '127.0.0.1' }
    $port = if ($env:DB_PORT) { $env:DB_PORT } else { '3306' }
    $user = if ($env:DB_USER) { $env:DB_USER } else { 'root' }
    $database = if ($env:DB_NAME) { $env:DB_NAME } else { 'audio_story' }
    $connection = @("--host=$hostName", "--port=$port", "--user=$user", '--protocol=TCP')
    Assert-DatabaseServer -HostName $hostName -Port $port
    $previousPassword = $env:MYSQL_PWD
    $env:MYSQL_PWD = $env:DB_PASSWORD
    try {
        & $mysql @connection -e "CREATE DATABASE IF NOT EXISTS ``$database`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
        if ($LASTEXITCODE -ne 0) {
            throw "Could not create the database '$database'. Check DB_HOST / DB_PORT / DB_USER / DB_PASSWORD in .env."
        }
        Get-Content -LiteralPath $migration -Raw | & $mysql @connection "--database=$database"
        if ($LASTEXITCODE -ne 0) { throw 'Could not apply backend\migrations\001_init.sql.' }
    } finally {
        if ($null -eq $previousPassword) {
            Remove-Item Env:MYSQL_PWD -ErrorAction SilentlyContinue
        } else {
            $env:MYSQL_PWD = $previousPassword
        }
    }
    Write-Host "Database '$database' is ready."
}

function Install-FrontendDependencies {
    if (Test-Path -LiteralPath (Join-Path $frontendPath 'node_modules')) { return }
    Write-Host 'Installing frontend dependencies (npm ci)...'
    Push-Location $frontendPath
    try {
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed in $frontendPath." }
    } finally {
        Pop-Location
    }
}

function Build-Frontend {
    # The binary serves frontend\dist, so a clone that was never built still answers on the
    # API port. The Vite dev server on the frontend port is what reflects source edits.
    if (Test-Path -LiteralPath $distDirectory) { return }
    Write-Host 'Building the frontend (npm run build)...'
    Push-Location $frontendPath
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw 'The frontend failed to build. See the Vite output above.' }
    } finally {
        Pop-Location
    }
}

function Stop-BackendsForBuild {
    # Windows keeps a running exe locked, so cargo cannot replace it. Stop the one
    # instance this script owns and start a fresh one once the build is done; with
    # several instances running, leave them alone and report it instead.
    $running = @(Find-ProjectBackends)
    if ($running.Count -gt 1) {
        $backendDetails = ($running | ForEach-Object { "PID $($_.ProcessId)" }) -join '; '
        throw "Detected multiple Audio backends ($backendDetails). Wait for active audio jobs to finish, stop the extra backend(s), then restart. No processes were stopped."
    }
    foreach ($backend in $running) {
        Write-Host "Stopping the running backend (PID $($backend.ProcessId)) so the rebuild can replace its executable..."
        Stop-Process -Id $backend.ProcessId -ErrorAction Stop
        for ($attempt = 0; $attempt -lt 60 -and @(Find-ProjectBackends).Count -gt 0; $attempt++) {
            Start-Sleep -Milliseconds 100
        }
    }
}

function Build-Backend {
    $cargo = Resolve-Cargo
    if (-not $cargo) {
        throw 'Cargo not found. Install the Rust toolchain from https://rustup.rs and reopen PowerShell.'
    }
    Push-Location $backendPath
    try {
        & $cargo build --release
        if ($LASTEXITCODE -ne 0) {
            throw 'The backend failed to compile. See the cargo output above; backend\README.md describes the toolchain the GNU target needs.'
        }
    } finally {
        Pop-Location
    }
    $script:backendExecutable = Resolve-BackendExecutable
    if (-not (Test-Path -LiteralPath $script:backendExecutable)) {
        throw "Backend build produced no executable at '$script:backendExecutable'."
    }
}

Import-DotEnv
Add-BuildTools
$script:backendExecutable = Resolve-BackendExecutable

if (-not (Test-Path -LiteralPath $backendManifest)) {
    throw "Backend crate not found: $backendManifest"
}
if (-not (Test-Path -LiteralPath $frontendPackage)) {
    throw "Frontend package manifest not found: $frontendPackage"
}
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'Node.js and npm are required. Install Node.js 20.19+ (or 22.12+), then reopen PowerShell.'
}
$nodeExecutable = (Get-Command node).Source
$ffmpeg = Resolve-Ffmpeg
$mingw = Resolve-Mingw

if ($CheckOnly) {
    Write-Host "Repository: $root"
    Write-Host $(if (Test-Path -LiteralPath (Join-Path $root '.env')) { 'Configuration file: .env' } else { 'Configuration file: .env missing (copy .env.example)' })
    Write-Host $(if ([string]::IsNullOrEmpty($env:DB_PASSWORD)) { 'DB_PASSWORD: missing' } else { 'DB_PASSWORD: set' })
    Write-Host $(if (Resolve-Cargo) { 'Cargo: ' + (Resolve-Cargo) } else { 'Cargo: not found' })
    Write-Host $(if ($mingw) { 'MinGW: ' + $mingw } else { 'MinGW: not found (fine when a gcc linker is already on PATH)' })
    if (Test-BackendBinaryStale) {
        Write-Host 'Backend: missing or older than its sources; it will be rebuilt on start.'
    } else {
        Write-Host "Backend: up to date ($backendExecutable)"
    }
    Write-Host $(if (Test-Path -LiteralPath (Join-Path $frontendPath 'node_modules')) { 'Frontend dependencies: installed' } else { 'Frontend dependencies: missing (npm ci runs on start)' })
    Write-Host $(if (Test-Path -LiteralPath $distDirectory) { 'Frontend build: present' } else { 'Frontend build: missing (npm run build runs on start)' })
    Write-Host $(if ($ffmpeg) { "FFmpeg: $ffmpeg" } else { 'FFmpeg: not found; chapter audio cannot be joined until it is installed or FFMPEG_PATH is set' })
    Write-Host $(if (Resolve-Mysql) { 'MySQL client: found; the database and its tables are created on start' } else { 'MySQL client: not found; the database must already exist' })
    return
}

Test-DatabasePassword
Initialize-Database
Install-FrontendDependencies
Build-Frontend

if (Test-BackendBinaryStale) {
    Stop-BackendsForBuild
    Write-Host 'Compiling the backend...'
    Build-Backend
} else {
    Write-Host "Using the existing backend binary: $backendExecutable"
}

if ($ffmpeg) {
    if (-not $env:FFMPEG_PATH) { $env:FFMPEG_PATH = $ffmpeg }
    Write-Host "FFmpeg: $ffmpeg"
} else {
    Write-Host 'FFmpeg not found; chapter audio cannot be joined until FFmpeg is installed or FFMPEG_PATH is set.'
}

$existingProjectBackends = @(Find-ProjectBackends)
if ($existingProjectBackends.Count -gt 1) {
    $backendDetails = ($existingProjectBackends | ForEach-Object { "PID $($_.ProcessId)" }) -join '; '
    throw "Detected multiple Audio backends ($backendDetails). Wait for active audio jobs to finish, stop the extra backend(s), then restart. No processes were stopped."
}

$existingBackend = if ($existingProjectBackends.Count -eq 1) { $existingProjectBackends[0] } else { $null }
if ($existingBackend -and -not (Test-PortInUse $BackendPort)) {
    if (-not $RestartBackend) {
        throw "The Audio backend is already running (PID $($existingBackend.ProcessId)) on another port. Restart with -RestartBackend to move it to port $BackendPort. No process was stopped."
    }

    Write-Host "Moving the existing Audio backend (PID $($existingBackend.ProcessId)) to port $BackendPort..."
    Stop-Process -Id $existingBackend.ProcessId -ErrorAction Stop
    for ($attempt = 0; $attempt -lt 60 -and (Test-PortInUse $BackendPort); $attempt++) {
        Start-Sleep -Milliseconds 100
    }
}

$backendUrl = "http://127.0.0.1:$BackendPort/api/stories"
$frontendUrl = "http://127.0.0.1:$FrontendPort/"
$serverJobs = @()
$backendLogJobs = @()
$hiddenProcesses = @()
$startupComplete = $false
$logDirectory = Join-Path $env:TEMP 'AudioStoryReader'
$backendStdoutLog = Join-Path $logDirectory 'backend.stdout.log'
$backendStderrLog = Join-Path $logDirectory 'backend.stderr.log'
$frontendStdoutLog = Join-Path $logDirectory 'frontend.stdout.log'
$frontendStderrLog = Join-Path $logDirectory 'frontend.stderr.log'
$backendAlreadyRunning = $false

try {
    if (Test-PortInUse $BackendPort) {
        Test-Endpoint -Url $backendUrl -Name 'Backend'
        $runtimeInfo = Invoke-RestMethod -Uri "http://127.0.0.1:$BackendPort/api/runtime-info" -TimeoutSec 3
        if (-not $runtimeInfo.version) {
            throw "Port $BackendPort is occupied by an unrecognized process; it was not stopped."
        }

        if ($RestartBackend) {
            if (-not $existingBackend) {
                throw "Port $BackendPort is held by a backend this script cannot identify; stop it manually and try again."
            }
            Write-Host "Restarting the existing Audio backend (PID $($existingBackend.ProcessId)) as requested..."
            Stop-Process -Id $existingBackend.ProcessId -ErrorAction Stop
            for ($attempt = 0; $attempt -lt 100 -and (Test-PortInUse $BackendPort); $attempt++) {
                Start-Sleep -Milliseconds 100
            }
            if (Test-PortInUse $BackendPort) {
                throw "The existing backend did not release port $BackendPort after stopping."
            }
        } else {
            Write-Host "Reusing the existing Audio backend (PID $($existingBackend.ProcessId)). Use -RestartBackend to restart it."
            $backendAlreadyRunning = $true
        }
    }

    if ($backendAlreadyRunning) {
        $backendReady = $true
        if (-not $NoConsole) {
            foreach ($log in @(
                @{ Name = 'BackendStdout'; Path = $backendStdoutLog; Prefix = '[backend]' },
                @{ Name = 'BackendStderr'; Path = $backendStderrLog; Prefix = '[backend error]' }
            )) {
                if (Test-Path -LiteralPath $log.Path) {
                    $backendLogJobs += Start-Job -Name $log.Name -ArgumentList $log.Path, $log.Prefix -ScriptBlock {
                        param($Path, $Prefix)
                        Get-Content -LiteralPath $Path -Encoding UTF8 -Tail 10 -Wait | ForEach-Object {
                            "$Prefix $_"
                        }
                    }
                }
            }
            if ($backendLogJobs.Count -gt 0) {
                Write-Host 'Backend is already running in the background. Following its logs here; Ctrl+C stops log display only.'
            }
        }
    } elseif ($NoConsole) {
        New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
        $previousPort = $env:PORT
        $env:PORT = "$BackendPort"
        try {
            $backendProcess = Start-Process -FilePath $backendExecutable `
                -WorkingDirectory $backendPath `
                -WindowStyle Hidden `
                -RedirectStandardOutput $backendStdoutLog `
                -RedirectStandardError $backendStderrLog `
                -PassThru
        } finally {
            if ($null -eq $previousPort) {
                Remove-Item Env:PORT -ErrorAction SilentlyContinue
            } else {
                $env:PORT = $previousPort
            }
        }
        $hiddenProcesses += $backendProcess.Id
        Write-Host "Backend started in the background (PID $($backendProcess.Id))."
    } else {
        $backendJob = Start-Job -Name 'AudioBackend' -ArgumentList $backendExecutable, $backendPath, $BackendPort -ScriptBlock {
            param($Executable, $Path, $Port)
            Set-Location -LiteralPath $Path
            $utf8Encoding = New-Object System.Text.UTF8Encoding $false
            [Console]::OutputEncoding = $utf8Encoding
            $OutputEncoding = $utf8Encoding
            $env:PORT = "$Port"
            & $Executable
            if ($LASTEXITCODE -ne 0) {
                throw "Backend exited with code $LASTEXITCODE."
            }
        }
        $serverJobs += $backendJob
        Write-Host 'Backend started in this PowerShell window.'
    }

    if (-not $backendAlreadyRunning) {
        $backendReady = $false
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            if (-not $NoConsole) {
                $jobOutput = Receive-Job -Job $backendJob -ErrorAction SilentlyContinue
                foreach ($line in $jobOutput) {
                    Write-Host $line
                }
                if ($backendJob.State -ne 'Running') {
                    throw "Backend stopped before becoming ready. Check the output above for errors."
                }
            } elseif ($backendProcess.HasExited) {
                $backendError = if (Test-Path -LiteralPath $backendStderrLog) {
                    (Get-Content -LiteralPath $backendStderrLog -Tail 20) -join [Environment]::NewLine
                } else {
                    'No backend error output was captured.'
                }
                throw "Backend stopped before becoming ready. See '$backendStderrLog'. $backendError"
            }
            try {
                $response = Invoke-WebRequest -Uri $backendUrl -UseBasicParsing -TimeoutSec 2
                if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
                    $backendReady = $true
                    break
                }
            } catch {
                Start-Sleep -Milliseconds 250
            }
        }
        if (-not $backendReady) {
            $backendLogHint = if ($NoConsole) { " See '$backendStdoutLog' and '$backendStderrLog'." } else { ' Check the output above for errors.' }
            throw "Backend did not become ready at http://127.0.0.1:$BackendPort.$backendLogHint"
        }
    }

    $frontendInUse = Test-PortInUse $FrontendPort
    if ($frontendInUse) {
        Test-Endpoint -Url $frontendUrl -Name 'Frontend'
        Write-Host "Frontend is already running at $frontendUrl."
    } else {
        if ($NoConsole) {
            $previousFrontendPort = $env:AUDIO_FRONTEND_PORT
            $previousBackendPort = $env:AUDIO_BACKEND_PORT
            $env:AUDIO_FRONTEND_PORT = "$FrontendPort"
            $env:AUDIO_BACKEND_PORT = "$BackendPort"
            try {
                $frontendProcess = Start-Process -FilePath $nodeExecutable `
                    -ArgumentList @("`"$viteEntryPoint`"", '--host', '127.0.0.1', '--port', "$FrontendPort", '--strictPort') `
                    -WorkingDirectory $frontendPath `
                    -WindowStyle Hidden `
                    -RedirectStandardOutput $frontendStdoutLog `
                    -RedirectStandardError $frontendStderrLog `
                    -PassThru
            } finally {
                if ($null -eq $previousFrontendPort) {
                    Remove-Item Env:AUDIO_FRONTEND_PORT -ErrorAction SilentlyContinue
                } else {
                    $env:AUDIO_FRONTEND_PORT = $previousFrontendPort
                }
                if ($null -eq $previousBackendPort) {
                    Remove-Item Env:AUDIO_BACKEND_PORT -ErrorAction SilentlyContinue
                } else {
                    $env:AUDIO_BACKEND_PORT = $previousBackendPort
                }
            }
            $hiddenProcesses += $frontendProcess.Id
            Write-Host "Frontend started in the background (PID $($frontendProcess.Id))."
        } else {
            $frontendJob = Start-Job -Name 'AudioFrontend' -ArgumentList $frontendPath, $FrontendPort, $BackendPort -ScriptBlock {
                param($Path, $FrontendPort, $BackendPort)
                Set-Location -LiteralPath $Path
                $env:AUDIO_FRONTEND_PORT = "$FrontendPort"
                $env:AUDIO_BACKEND_PORT = "$BackendPort"
                npm run dev -- --port $FrontendPort --strictPort
                if ($LASTEXITCODE -ne 0) {
                    throw "Frontend exited with code $LASTEXITCODE."
                }
            }
            $serverJobs += $frontendJob
            Write-Host 'Frontend started in this PowerShell window.'
        }

        $frontendReady = $false
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            if (-not $NoConsole) {
                $jobOutput = Receive-Job -Job $frontendJob -ErrorAction SilentlyContinue
                foreach ($line in $jobOutput) {
                    Write-Host $line
                }
                if ($frontendJob.State -ne 'Running') {
                    throw "Frontend stopped before becoming ready. Check the output above for errors."
                }
            } elseif ($frontendProcess.HasExited) {
                $frontendError = if (Test-Path -LiteralPath $frontendStderrLog) {
                    (Get-Content -LiteralPath $frontendStderrLog -Tail 20) -join [Environment]::NewLine
                } else {
                    'No frontend error output was captured.'
                }
                throw "Frontend stopped before becoming ready. See '$frontendStderrLog'. $frontendError"
            }
            try {
                $response = Invoke-WebRequest -Uri $frontendUrl -UseBasicParsing -TimeoutSec 2
                if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
                    $frontendReady = $true
                    break
                }
            } catch {
                Start-Sleep -Milliseconds 500
            }
        }
        if (-not $frontendReady) {
            $frontendLogHint = if ($NoConsole) { " See '$frontendStdoutLog' and '$frontendStderrLog'." } else { ' Check the output above for errors.' }
            throw "Frontend did not become ready at $frontendUrl.$frontendLogHint"
        }
    }

    Write-Host ''
    Write-Host "Audio Story Reader is ready: $frontendUrl"
    Write-Host "API and built front end: http://127.0.0.1:$BackendPort"
    if ($NoConsole) {
        Write-Host 'All servers are running in the background; this PowerShell window can be closed.'
        Write-Host "Backend logs: $backendStdoutLog ; $backendStderrLog"
        Write-Host "Frontend logs: $frontendStdoutLog ; $frontendStderrLog"
    } elseif ($serverJobs.Count -gt 0 -or $backendLogJobs.Count -gt 0) {
        if ($backendLogJobs.Count -gt 0) {
            Write-Host 'Following backend logs. Press Ctrl+C to stop displaying logs; the existing backend will keep running.'
        } else {
            Write-Host 'All servers are running in this window. Press Ctrl+C to stop them.'
            Write-Host 'Backend audio logs show the chapter number and title as each chapter starts, completes, or fails.'
        }
        while ($true) {
            $runningServerJobs = @($serverJobs | Where-Object { $_.State -eq 'Running' })
            $backendIsListening = Test-PortInUse $BackendPort
            if ($backendLogJobs.Count -gt 0 -and -not $backendIsListening) {
                Write-Error 'The existing backend stopped. Check the backend logs above.'
                break
            }
            if ($runningServerJobs.Count -eq 0 -and $backendLogJobs.Count -eq 0) {
                break
            }

            foreach ($job in $serverJobs) {
                $jobOutput = Receive-Job -Job $job -ErrorAction SilentlyContinue
                foreach ($line in $jobOutput) {
                    Write-Host $line
                }
            }

            $stoppedJob = $serverJobs | Where-Object { $_.State -ne 'Running' } | Select-Object -First 1
            if ($stoppedJob) {
                $jobOutput = Receive-Job -Job $stoppedJob -ErrorAction SilentlyContinue
                foreach ($line in $jobOutput) {
                    Write-Host $line
                }
                throw "$($stoppedJob.Name) stopped unexpectedly."
            }

            foreach ($job in $backendLogJobs) {
                $jobOutput = Receive-Job -Job $job -ErrorAction SilentlyContinue
                foreach ($line in $jobOutput) {
                    Write-Host $line
                }
                if ($job.State -ne 'Running') {
                    Write-Error "$($job.Name) log reader stopped unexpectedly."
                }
            }
            Start-Sleep -Seconds 1
        }
    }
    $startupComplete = $true
} finally {
    if ($serverJobs.Count -gt 0) {
        Stop-Job -Job $serverJobs -ErrorAction SilentlyContinue
        Remove-Job -Job $serverJobs -Force -ErrorAction SilentlyContinue
    }
    if ($backendLogJobs.Count -gt 0) {
        Stop-Job -Job $backendLogJobs -ErrorAction SilentlyContinue
        Remove-Job -Job $backendLogJobs -Force -ErrorAction SilentlyContinue
    }
    if (-not $startupComplete) {
        foreach ($processId in $hiddenProcesses) {
            Stop-Process -Id $processId -ErrorAction SilentlyContinue
        }
    }
}
