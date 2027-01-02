<#
  Lian：一鍵把伺服器部署到 Synology NAS
  ------------------------------------------------------------
  做的事：
    1. 把伺服器需要的檔案（server.js、apns.js、fcm.js、linkpreview.js、events.js、storage.js、zip.js、package*.json、Dockerfile、.dockerignore、public/）打包
    2. 用 SSH 傳到 NAS 的 /volume1/docker/lian（不會動 data/、.env、compose.yaml）
    3. 在 NAS 上執行 scripts/nas-rebuild.sh：重新建置映像檔並重啟 lian 專案（等同 Container Manager 的「建置 → 啟動」）
    4. 確認網站有回應
  部署前會先檢查 Git：要部署的檔案沒有未提交的修改，而且和 GitHub 上的 main 完全一樣（沒落後、沒未推送），
  否則拒絕部署，避免 iOS／Android 兩台電腦互相把對方的修改蓋回舊版。NAS 上的 DEPLOYED 檔記錄最後一次部署的提交。

  第一次使用：
    .\scripts\deploy-nas.ps1 -Setup
      （要改位址或帳號：-Reconfigure）
      問 NAS 位址和 DSM 帳號，存到 scripts\nas.local.json（不會進 git），
      並建立 SSH 金鑰、放到 NAS 上，之後連線就不用再輸入 SSH 密碼。

  之後每次更新：
    .\scripts\deploy-nas.ps1
      建置 Docker 需要管理員權限，NAS 會詢問一次 DSM 密碼（sudo）。

  事前準備（DSM 只要做一次）：
    - 控制台 → 終端機和 SNMP → 勾選「啟動 SSH 功能」
    - 控制台 → 使用者與群組 → 進階 → 勾選「啟動家目錄服務」（放 SSH 金鑰用）
    - 使用的 DSM 帳號必須在 administrators 群組
#>
param(
  [switch]$Setup,        # 放 SSH 金鑰到 NAS（第一次用）；沒有設定檔時會先詢問連線資料
  [switch]$Reconfigure,  # 重新輸入 NAS 位址、帳號等
  [switch]$NoBuild,  # 只上傳檔案、不重建（除錯用）
  [switch]$Force     # 略過 Git 檢查（緊急時用，可能把 NAS 蓋回舊版）
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$ConfigFile = Join-Path $PSScriptRoot 'nas.local.json'
$Key = Join-Path $HOME '.ssh\id_ed25519'

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

# ── 設定
$newConfig = $Reconfigure -or -not (Test-Path $ConfigFile)
if ($newConfig) {
  Write-Step '設定 NAS 連線'
  $old = if (Test-Path $ConfigFile) { Get-Content $ConfigFile -Raw | ConvertFrom-Json } else { $null }
  $nasHost = Read-Host "NAS 的區網位址（例如 192.168.1.20）$(if ($old) { "[$($old.host)]" })"
  if (-not $nasHost -and $old) { $nasHost = $old.host }
  $nasUser = Read-Host "DSM 管理員帳號$(if ($old) { "[$($old.user)]" })"
  if (-not $nasUser -and $old) { $nasUser = $old.user }
  $nasPort = Read-Host "SSH 連接埠 [$(if ($old) { $old.port } else { 22 })]"
  if (-not $nasPort) { $nasPort = if ($old) { $old.port } else { 22 } }
  $nasPath = Read-Host "NAS 上的 Lian 資料夾 [$(if ($old) { $old.path } else { '/volume1/docker/lian' })]"
  if (-not $nasPath) { $nasPath = if ($old) { $old.path } else { '/volume1/docker/lian' } }
  [pscustomobject]@{ host = $nasHost; user = $nasUser; port = [int]$nasPort; path = $nasPath; url = 'https://chat.drjack.store' } |
    ConvertTo-Json | Out-File $ConfigFile -Encoding utf8
  Write-Host "已存到 $ConfigFile"
}
if ($Setup -or $newConfig) {
  $c0 = Get-Content $ConfigFile -Raw | ConvertFrom-Json
  $nasHost = $c0.host; $nasUser = $c0.user; $nasPort = $c0.port
  Write-Step '建立 SSH 金鑰並放到 NAS（這一步會要你輸入一次 DSM 密碼）'
  if (-not (Test-Path $Key)) {
    New-Item -ItemType Directory -Force (Split-Path $Key) | Out-Null
    ssh-keygen -t ed25519 -N '""' -f $Key -C 'lian-deploy' | Out-Null
  }
  $pub = (Get-Content "$Key.pub" -Raw).Trim()
  # Synology 的家目錄權限太寬時 sshd 會拒絕金鑰，順便修正
  $remote = "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; grep -qF '$pub' ~/.ssh/authorized_keys || echo '$pub' >> ~/.ssh/authorized_keys; chmod 755 ~; chmod 700 ~/.ssh; chmod 600 ~/.ssh/authorized_keys"
  Write-Host "連線到 $nasUser@$nasHost（第一次會問是否信任這台主機，輸入 yes）"
  ssh -p $nasPort "$nasUser@$nasHost" $remote
  if ($LASTEXITCODE) { throw '無法把金鑰放到 NAS。確認 SSH 已開啟、帳號密碼正確、已啟動家目錄服務。' }
  Write-Host '完成。之後連線不用再輸入 SSH 密碼。' -ForegroundColor Green
  if ($Setup -or $Reconfigure) { return }
}
$cfg = Get-Content $ConfigFile -Raw | ConvertFrom-Json
$target = "$($cfg.user)@$($cfg.host)"
$sshOpts = @('-p', "$($cfg.port)", '-o', 'ConnectTimeout=10')

$files = @('server.js', 'apns.js', 'fcm.js', 'linkpreview.js', 'events.js', 'storage.js', 'zip.js', 'package.json', 'package-lock.json', 'Dockerfile', '.dockerignore', 'public', 'scripts/nas-rebuild.sh')

# ── Git 檢查：iOS（Mac）和 Android（Windows）兩邊都會部署，只允許部署「和 GitHub 最新版完全一樣」的程式，
#    避免從沒 pull 的資料夾部署，把對方已上線的修改蓋回舊版
function Test-GitReady {
  $problems = @()
  git -C $Root fetch -q origin
  if ($LASTEXITCODE) { return @('無法連到 GitHub 取得最新版（git fetch 失敗）') }
  $branch = (git -C $Root rev-parse --abbrev-ref HEAD).Trim()
  if ($branch -ne 'main') { $problems += "目前在分支 $branch，請切回 main" }
  $dirty = git -C $Root status --porcelain -- @files
  if ($dirty) { $problems += "要部署的檔案有還沒提交的修改：`n" + (($dirty | ForEach-Object { "    $_" }) -join "`n") }
  $counts = (git -C $Root rev-list --left-right --count 'HEAD...origin/main').Trim() -split '\s+'
  $ahead = [int]$counts[0]; $behind = [int]$counts[1]
  if ($behind -gt 0) { $problems += "GitHub 上有 $behind 個新提交還沒拉下來（可能是另一台電腦的修改），請先執行 git pull --rebase" }
  if ($ahead -gt 0) { $problems += "本機有 $ahead 個提交還沒推上 GitHub，請先 git push（讓另一台電腦也拿得到）" }
  return $problems
}
Write-Step '檢查 Git：要部署的必須是 GitHub 上的最新版'
if ($Force) {
  Write-Host '已用 -Force 略過檢查。如果另一台電腦部署過較新的版本，這次會把它蓋掉。' -ForegroundColor Yellow
} else {
  $problems = @(Test-GitReady)
  if ($problems.Count) {
    Write-Host '不能部署：' -ForegroundColor Red
    $problems | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
    Write-Host '處理好再執行一次。確定要部署目前的檔案，可以加 -Force。' -ForegroundColor Yellow
    exit 1
  }
}
$commit = (git -C $Root rev-parse --short HEAD).Trim()
$subject = (git -C $Root log -1 --format=%s).Trim()
Write-Host "OK，部署 $commit  $subject"

# ── 打包
Write-Step '打包伺服器檔案'
foreach ($f in $files) { if (-not (Test-Path (Join-Path $Root $f))) { throw "找不到 $f" } }
$tarFile = Join-Path $env:TEMP 'lian-deploy.tar.gz'
Remove-Item $tarFile -ErrorAction SilentlyContinue
& "$env:SystemRoot\System32\tar.exe" -czf $tarFile -C $Root @files
if ($LASTEXITCODE) { throw '打包失敗' }
Write-Host ("{0:N0} KB" -f ((Get-Item $tarFile).Length / 1KB))

# ── 上傳並解開（覆蓋程式檔；data/、.env、compose.yaml 不在包裡，不會被動到）
Write-Step "上傳到 $($cfg.host):$($cfg.path)"
$remoteTar = '/tmp/lian-deploy.tar.gz'
# -O：用傳統 scp 協定，DSM 沒開 SFTP 也能傳
scp -O -P $cfg.port -o ConnectTimeout=10 $tarFile "${target}:$remoteTar"
if ($LASTEXITCODE) { throw '上傳失敗' }
$stamp = "$commit $(Get-Date -Format 'yyyy-MM-dd HH:mm') $env:COMPUTERNAME$(if ($Force) { ' (-Force)' })"
ssh @sshOpts $target "set -e; cd '$($cfg.path)'; if [ -f DEPLOYED ]; then echo 上一次部署：; cat DEPLOYED; fi; rm -rf public; tar -xzf $remoteTar; rm -f $remoteTar; echo '$stamp' > DEPLOYED"
if ($LASTEXITCODE) { throw '解開檔案失敗' }
Remove-Item $tarFile -ErrorAction SilentlyContinue

if ($NoBuild) { Write-Host '已上傳（-NoBuild，未重建）。'; return }

# ── 重建並重啟（Container Manager 的專案就是 docker compose 專案，名稱 = 資料夾名稱 lian）
Write-Step '重新建置並啟動（NAS 會詢問 DSM 密碼）'
ssh -t @sshOpts $target "sudo sh '$($cfg.path)/scripts/nas-rebuild.sh'"
if ($LASTEXITCODE) { throw '建置或啟動失敗，請看上面的訊息，或到 Container Manager → 專案 → lian 看日誌。' }

# ── 確認
Write-Step "確認 $($cfg.url) 有回應"
$ok = $false
foreach ($i in 1..15) {
  try { $r = Invoke-WebRequest "$($cfg.url)/api/config" -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {}
  Start-Sleep 2
}
if ($ok) { Write-Host "部署完成：$($r.Content)" -ForegroundColor Green }
else { Write-Host '伺服器 30 秒內沒有回應，請到 Container Manager 看日誌。' -ForegroundColor Yellow }
