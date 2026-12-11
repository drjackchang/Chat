#!/bin/sh
# 在 NAS 上執行（由 deploy-nas.ps1 以 sudo 呼叫）：重新建置映像檔並重啟 lian 專案。
# Container Manager 的專案就是 docker compose 專案，名稱 = 資料夾名稱 lian，設定檔是同資料夾的 docker-compose.yml。
set -e
cd "$(dirname "$0")/.."
D=$(command -v docker || echo /usr/local/bin/docker)
if $D compose version >/dev/null 2>&1; then
  $D compose -p lian up -d --build --remove-orphans
  $D compose -p lian ps
else
  C=$(command -v docker-compose || echo /usr/local/bin/docker-compose)
  $C -p lian up -d --build --remove-orphans
  $C -p lian ps
fi
$D image prune -f >/dev/null 2>&1 || true
