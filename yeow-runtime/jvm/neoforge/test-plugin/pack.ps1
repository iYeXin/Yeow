# NeoForge 开发预览 冒烟插件打包：main.js + yeow.json → versions/<mc>/run/yeow/*.yeow.zip
# 手写插件（不依赖 yeow-api），只用于验证运行时闭环。
param(
    [string]$Mc = '26.1',
    [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
if (-not $Out) {
    $Out = Join-Path $PSScriptRoot "..\versions\$Mc\run\yeow\neoforge-smoke-1.0.0.yeow.zip"
}
$stage = Join-Path $PSScriptRoot '.stage'
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path (Join-Path $stage '.yeow') -Force | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'main.js') (Join-Path $stage '.yeow\main.js') -Force
Copy-Item (Join-Path $PSScriptRoot 'yeow.json') (Join-Path $stage 'yeow.json') -Force

New-Item -ItemType Directory -Path (Split-Path $Out) -Force | Out-Null
Remove-Item $Out -Force -ErrorAction SilentlyContinue
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $Out -CompressionLevel Optimal
Remove-Item $stage -Recurse -Force
Write-Output "packed -> $Out"

