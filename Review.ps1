$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!(Test-Path api/wwwroot/index.html)) { throw "Run Start-Thread.ps1 first" }
$env:THREAD_TEST = '1'
$env:THREAD_FAKE = '1'
$env:TEMP = "$PWD/.local"
$env:TMP = $env:TEMP
$server = Start-Process -FilePath "$PWD/api/bin/Debug/net8.0/ThreadApi.exe" -WorkingDirectory "$PWD/api" -ArgumentList '--urls','https://localhost:5188' -WindowStyle Hidden -PassThru
try {
    Start-Sleep -Seconds 3
    if ($server.HasExited) { throw "Review server failed" }
    node ui/review.mjs
    if ($LASTEXITCODE) { throw "Browser review failed" }
    node ui/sessions.mjs
    if ($LASTEXITCODE) { throw "Session review failed" }
} finally {
    if (!$server.HasExited) { Stop-Process -Id $server.Id }
    Remove-Item Env:THREAD_TEST,Env:THREAD_FAKE
}
