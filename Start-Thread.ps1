$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:DOTNET_CLI_HOME = "$PSScriptRoot/.local"
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = "false"
if (!$env:NUGET_PACKAGES) { $env:NUGET_PACKAGES = "$PSScriptRoot/.local/packages" }
if (!$env:npm_config_cache) { $env:npm_config_cache = "$PSScriptRoot/.local/npm" }
New-Item -ItemType Directory -Path .local -Force | Out-Null
if (!(Test-Path ui/node_modules/.bin/vite.cmd) -or !(Test-Path .local/installed.lock) -or
    (Get-FileHash ui/package-lock.json).Hash -ne (Get-Content .local/installed.lock)) {
    npm.cmd --prefix ui ci --prefer-offline --no-audit
    if ($LASTEXITCODE) { throw 'npm install failed' }
    (Get-FileHash ui/package-lock.json).Hash | Set-Content .local/installed.lock
}
npm.cmd --prefix ui run build
if ($LASTEXITCODE) { throw 'Frontend build failed' }
dotnet run --project api --urls https://localhost:5180
if ($LASTEXITCODE) { throw 'Server failed to start' }


