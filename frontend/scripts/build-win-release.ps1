param(
  [switch]$OpenFolder
)

$ErrorActionPreference = 'Stop'
$frontendDir = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $frontendDir

Write-Host "`n=== 《哀鸿 · 雪落无声》PC Windows 客户端一键构建 ===" -ForegroundColor Cyan

if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
  throw '未检测到 Node.js / npm，请先安装 Node.js 22+。'
}

if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
  Write-Host '[1/5] 安装前端依赖...' -ForegroundColor Yellow
  npm.cmd install
}

$logoSrc = Join-Path $frontendDir 'electron\logo-source.jpg'
$iconIco = Join-Path $frontendDir 'electron\icon.ico'
if ((Test-Path $logoSrc) -and ((-not (Test-Path $iconIco)) -or ((Get-Item $logoSrc).LastWriteTime -gt (Get-Item $iconIco).LastWriteTime))) {
  if (Get-Command python -ErrorAction SilentlyContinue) {
    Write-Host '[2/5] 检测到 logo 更新，重新生成多分辨率图标...' -ForegroundColor Yellow
    python .\scripts\build-icon-from-logo.py
  }
}

Write-Host '[3/5] 执行类型检查与公开边界扫描...' -ForegroundColor Yellow
npm.cmd run typecheck
npm.cmd run check:public-boundary

Write-Host '[4/5] 构建前端界面、本地引擎包与可选内置配置...' -ForegroundColor Yellow
npm.cmd run build
npm.cmd run build:engine
node .\scripts\stage-builtin-model.mjs

Write-Host '[5/5] 使用 electron-builder 打包独立 Windows .exe...' -ForegroundColor Yellow
npx.cmd electron-builder --config electron-builder.json --win

$releaseDir = Join-Path $frontendDir 'release'
Write-Host "`n构建完成！产物目录：$releaseDir" -ForegroundColor Green
Get-ChildItem $releaseDir -Filter '*.exe' | ForEach-Object {
  Write-Host ("  - 绿色便携版: {0} ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB)) -ForegroundColor Green
}
$unpackedExe = Join-Path $releaseDir 'win-unpacked\雪落无声.exe'
if (Test-Path $unpackedExe) {
  Write-Host ("  - 免解压直启版: {0}" -f $unpackedExe) -ForegroundColor Green
}

if ($OpenFolder) {
  Start-Process explorer.exe $releaseDir
}
