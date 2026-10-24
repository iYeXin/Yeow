# NeoForge 开发预览 冒烟：启动指定 MC 行的开发服务器 → 等插件自检 → （可选）假客户端登录 → 停服并输出结果。
# 用法：pwsh -File test-plugin/smoke.ps1 -Mc 26.1 [-Client] [-TimeoutSec 180]
param(
    [string]$Mc = '26.1',
    [switch]$Client,
    [int]$TimeoutSec = 180
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$runDir = Join-Path $root "versions\$Mc\run"
$log = Join-Path $runDir 'server-smoke.log'
New-Item -ItemType Directory -Path $runDir -Force | Out-Null
if (-not (Test-Path (Join-Path $runDir 'eula.txt'))) {
    Set-Content -Path (Join-Path $runDir 'eula.txt') -Value 'eula=true' -Encoding ASCII
}

& (Join-Path $PSScriptRoot 'pack.ps1') -Mc $Mc | Out-Null
Remove-Item $log -ErrorAction SilentlyContinue

$env:HTTPS_PROXY = $env:HTTPS_PROXY ?? 'http://127.0.0.1:7897'
$env:HTTP_PROXY = $env:HTTP_PROXY ?? 'http://127.0.0.1:7897'
$before = (Get-Process java -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$p = Start-Process -FilePath 'gradle' `
    -ArgumentList '-p', "$root", ":versions:${Mc}:runServer", '--no-daemon', '--console=plain' `
    -RedirectStandardOutput $log -RedirectStandardError (Join-Path $runDir 'server-smoke.err.log') `
    -PassThru -WindowStyle Hidden

$deadline = (Get-Date).AddSeconds($TimeoutSec)
$found = $false
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 3
    if (Test-Path $log) {
        $t = Get-Content $log -Raw -ErrorAction SilentlyContinue
        if ($t -match 'SMOKE-RESULT|SMOKE-ERROR') { $found = $true; break }
    }
    if ($p.HasExited) { break }
}
"[$Mc] smoke-found=$found"

if ($found -and $Client) {
    $env:PORT = '25599'
    Write-Output "[$Mc] client:"
    node (Join-Path $PSScriptRoot 'client.mjs') 2>&1 | ForEach-Object { "  $_" }
    Start-Sleep -Seconds 3
}

$after = (Get-Process java -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
foreach ($id in ($after | Where-Object { $before -notcontains $_ })) {
    try { Stop-Process -Id $id -Force -ErrorAction Stop } catch { }
}
if (-not $p.HasExited) { try { Stop-Process -Id $p.Id -Force } catch { } }
Start-Sleep -Seconds 2

Write-Output "[$Mc] result:"
Select-String -Path $log -Pattern 'SMOKE-RESULT|SMOKE-ERROR|command previewcmd|playerJoin:|playerQuit:|hasPermission\(' |
    Select-Object -Last 10 | ForEach-Object { "  " + $_.Line }
if (-not $found) { exit 1 }


