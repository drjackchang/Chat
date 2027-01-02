<#
  建立上架 Google Play 用的上傳金鑰（只做一次）。
  會問你一組密碼，然後在 mobile/android 建立 lian-upload.jks 和 keystore.properties（都不會進 git）。
  用法：powershell -ExecutionPolicy Bypass -File .\scripts\new-upload-key.ps1
  加 -Random：不問密碼，隨機產生一組，只寫進 keystore.properties，不顯示在畫面上。
#>
param([switch]$Random)
$ErrorActionPreference = 'Stop'
$dir = Join-Path (Split-Path -Parent $PSScriptRoot) 'mobile\android'
$jks = Join-Path $dir 'lian-upload.jks'
$props = Join-Path $dir 'keystore.properties'
if ((Test-Path $jks) -or (Test-Path $props)) { Write-Host '已經有金鑰了，為了安全不會覆蓋。' -ForegroundColor Yellow; exit 1 }
$jdk = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { (Get-ChildItem 'C:\Program Files\Microsoft\jdk-21*' -Directory | Select-Object -Last 1).FullName }
$keytool = Join-Path $jdk 'bin\keytool.exe'
if (-not (Test-Path $keytool)) { Write-Host '找不到 keytool，請先安裝 JDK 21。' -ForegroundColor Red; exit 1 }

function Read-Plain($msg) { [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host $msg -AsSecureString))) }
if ($Random) {
  $bytes = New-Object byte[] 24
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes); $rng.Dispose()
  $p = -join ($bytes | ForEach-Object { $_.ToString('x2') })
}
while (-not $Random) {
  $p = Read-Plain '設定金鑰密碼（8 個以上的英文或數字，畫面不會顯示）'
  if ($p -cnotmatch '^[A-Za-z0-9]{8,}$') { Write-Host '請用 8 個以上的英文或數字。' -ForegroundColor Yellow; continue }
  if ($p -cne (Read-Plain '再輸入一次')) { Write-Host '兩次不一樣，請重來。' -ForegroundColor Yellow; continue }
  break
}
# 密碼用環境變數交給 keytool，不會出現在指令列
$env:LIAN_KEY_PASS = $p
try {
  $ErrorActionPreference = 'Continue'
  & $keytool -genkeypair -keystore $jks -alias lian -keyalg RSA -keysize 2048 -validity 10000 -storepass:env LIAN_KEY_PASS -keypass:env LIAN_KEY_PASS -dname 'CN=Lian'
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $jks)) { Write-Host '建立失敗。' -ForegroundColor Red; exit 1 }
} finally { Remove-Item Env:LIAN_KEY_PASS }
[IO.File]::WriteAllText($props, "storeFile=../lian-upload.jks`nstorePassword=$p`nkeyAlias=lian`n")
Write-Host ''
Write-Host '完成。請把這兩個檔案和密碼另外備份：' -ForegroundColor Green
Write-Host "  $jks"
Write-Host "  $props"
