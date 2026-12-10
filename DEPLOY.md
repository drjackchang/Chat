# 部署指南：Synology NAS 與 Cloudflare

**結論：可以架在 Synology NAS 上。最推薦的做法是「NAS 存資料，Cloudflare Tunnel 負責對外連線」。**

> 第一次架設？請直接照 [docs/NAS-SETUP.md](docs/NAS-SETUP.md) 的步驟清單做，從準備到上線一步一步列好了。這份文件是各方案的說明與比較。

| 方案 | 資料放哪 | 難度 | 適合 |
|---|---|---|---|
| **A. NAS + Cloudflare Tunnel（推薦）** | 你家的 NAS | ★★☆ | 想完全掌控資料，又不想開 port、不想處理憑證 |
| B. NAS + DSM 反向代理 + Let's Encrypt | 你家的 NAS | ★★★ | 不想經過 Cloudflare，但需要在路由器開 443 port |
| C. 全部放在 Cloudflare（Workers） | Cloudflare | ★★★★ | 不想維護任何主機。需要改寫後端，請見最後一節 |

---

## 1. NAS 需求

- DSM 7.2 以上，並安裝 **Container Manager**（套件中心可下載）。
- 大部分 Plus 系列（例如 DS220+、DS923+）和 x86 機型都可以使用。ARM64 機型也能跑，因為 `node:22-alpine` 映像檔支援 arm64。
- 記憶體只要 512MB 以上即可，Lian 本身大約佔 60–100MB。

## 2. 在 NAS 上跑起來

1. 用 File Station 建立資料夾 `/docker/lian`，把整個專案（`server.js`、`public/`、`package.json`、`Dockerfile`……）上傳進去。
2. 開啟 Container Manager，選「專案」→「新增」：
   - 專案名稱填 `lian`
   - 路徑選 `/docker/lian`
   - 來源選「建立 docker-compose.yml」，貼上 `docker-compose.synology.yml` 的內容
   - 如果暫時不用 Cloudflare，先刪掉 `cloudflared` 那一段
3. 記得把 `INVITE_CODE` 改成你自己的邀請碼，然後按下建置。
4. 在區網內開啟 `http://NAS的IP:3000`，應該就能看到登入畫面。

> 資料存放在 `/docker/lian/data`：`linkup.db` 是所有訊息，`uploads/` 是照片和檔案。
> 建議用 **Hyper Backup** 或快照（Snapshot Replication）定期備份這個資料夾。

## 3. 用 Cloudflare Tunnel 讓外面連得到（方案 A）

需要準備一個已經交給 Cloudflare 管理 DNS 的網域（免費方案就夠用）。

1. 進入 Cloudflare Zero Trust 後台的 **Networks → Tunnels**，選擇 Create a tunnel，類型選 **Cloudflared**，名稱可以取 `lian-nas`。
2. 在安裝說明那一頁複製 **Token**（`--token` 後面那一長串字）。
3. 在 NAS 的 `/docker/lian/` 建立一個 `.env` 檔：
   ```
   TUNNEL_TOKEN=貼上你的token
   ```
4. 回到 Cloudflare，在 Tunnel 的 **Public Hostname** 新增一筆：
   - Subdomain 填 `chat`，Domain 選你的網域
   - Service 選 `HTTP`，URL 填 `lian:3000`（用容器名稱，不要填 localhost）
5. 在 Container Manager 重新建置專案，`lian-tunnel` 會自動連上。
6. 手機開啟 `https://chat.你的網域`，選「加入主畫面」，就能當成 App 使用。

這個方案的好處：

- 路由器不需要開任何 port，也不會暴露家裡的 IP。
- HTTPS 憑證由 Cloudflare 自動處理，所以語音錄音和通知都能正常使用。
- WebSocket 即時訊息可以穿過 Tunnel 正常運作。

要注意的地方：

- Cloudflare 免費方案限制每次上傳最大 100MB。Lian 預設上限是 50MB，所以沒有問題。
- 連線會在 Cloudflare 那一端解密，理論上 Cloudflare 看得到傳輸內容。不過資料只存放在你的 NAS 上。如果在意這點，請選方案 B，或之後加上端對端加密。
- 還可以再加一層 Cloudflare Access，例如只允許特定 Email 登入，等於在入口多一道門禁。

## 推播通知（關掉網頁也收得到）

推播已經內建，**但一定要用 HTTPS 開啟網站**（方案 A 或 B 都可以）。

1. 在 compose 檔裡把 `VAPID_SUBJECT` 改成你的 Email，例如 `mailto:you@gmail.com`。
2. 每台裝置都要各自開啟一次：進入「設定 → 推播通知 → 關掉網頁也收得到」，然後按「傳送測試通知」確認有收到。

不同裝置的注意事項：

| 裝置 | 怎麼開 |
|---|---|
| Android（Chrome、Edge、Samsung） | 直接在瀏覽器開啟即可。加入主畫面後體驗更好 |
| **iPhone／iPad** | 需要 iOS 16.4 以上。**一定要先在 Safari 按「分享 → 加入主畫面」，再從主畫面的 Lian 圖示打開**，才能開啟推播。在 Safari 分頁裡無法開啟 |
| 電腦（Chrome、Edge、Firefox、Safari） | 直接開啟即可。瀏覽器完全關閉時，要看瀏覽器是否允許在背景執行 |

推播運作的方式：你的伺服器把**加密過的**通知交給手機或瀏覽器廠商的推播服務（Google、Apple、Mozilla），再由它送到你的裝置。這些推播服務無法讀到內容。如果在意連「有人傳訊息給你」這件事都不想透露，可以開啟「通知顯示訊息內容 → 關」。

> 如果 NAS 設了對外防火牆，要允許 NAS **連出**到 `fcm.googleapis.com`、`*.push.apple.com`、`*.push.services.mozilla.com`、`*.notify.windows.com` 的 443 port（一般家用網路預設就允許）。

### iPhone 用 App 收推播（建議）

iOS App（`mobile/` 資料夾）用的是 Apple 原生推播，不用加入主畫面，iOS 16 以上都能用。伺服器需要設定 Apple 的 `.p8` 金鑰：

1. 把金鑰放進 `data/` 資料夾。
2. 在 compose 檔填好 `APNS_KEY_ID`、`APNS_TEAM_ID`、`APNS_BUNDLE_ID`、`APNS_KEY_FILE`。

完整步驟請見 [mobile/README.md](mobile/README.md)。如果 NAS 有對外防火牆，要允許 NAS 連出到 `api.push.apple.com` 和 `api.sandbox.push.apple.com` 的 443 port。

### Android 用 App 收推播

Android 的 WebView 不支援 Web Push，所以 Android App 用 Firebase Cloud Messaging（FCM）。伺服器需要 Firebase 的服務帳戶金鑰：

1. 把金鑰 JSON 放進 `data/` 資料夾，例如 `data/firebase-service-account.json`。
2. 在 compose 檔填好 `FCM_SERVICE_ACCOUNT_FILE: "/data/firebase-service-account.json"`。
3. 重新建置並啟動容器，日誌出現 `Android 推播（FCM）已啟用：…` 就成功了。

完整步驟請見 [mobile/README.md](mobile/README.md)。如果 NAS 有對外防火牆，要允許 NAS 連出到 `fcm.googleapis.com` 和 `oauth2.googleapis.com` 的 443 port。

## 管理員與上架準備

- 架好之後，**第一個註冊的帳號就是管理員**，請自己先註冊。
- 在 compose 檔填好 `OPERATOR_NAME` 和 `CONTACT_EMAIL`，或在「設定 → 管理後台 → 設定」填寫。這兩項會顯示在 `https://你的網域/privacy.html` 和 `/terms.html`。送審 App Store 時，就把這兩個網址填進 App Store Connect 的「隱私權政策網址」和「支援網址」。
- 管理後台可以處理檢舉、停權帳號、設定不當字詞過濾。有人檢舉時，在線上的管理員會立即收到提示。

## 4. 方案 B：DSM 反向代理（不經過 Cloudflare）

1. 進入控制台 →「登入入口」→「進階」→「反向代理伺服器」，按「新增」：
   - 來源：`HTTPS`，主機名稱填 `chat.你的網域`，連接埠 `443`
   - 目的地：`HTTP`，`localhost`，連接埠 `3000`
   - 在「自訂標題」中按「建立 → WebSocket」。**一定要加這項，否則即時訊息會失效。**
2. 進入控制台 →「安全性」→「憑證」，用 Let's Encrypt 為 `chat.你的網域` 申請憑證，並套用到上面這筆反向代理。
3. 在路由器上把 443 port 轉發到 NAS。
4. DNS 可以用 Synology DDNS，或在你的網域上設定 A 紀錄指向家裡的 IP。

## 5. 可以全部放在 Cloudflare 嗎？（方案 C）

**可以，但需要改寫後端，無法直接把現在的程式放上去。** 原因是 Cloudflare Workers 沒有常駐的伺服器和硬碟。對應的改法如下：

| 目前的做法 | 換成 Cloudflare 的服務 |
|---|---|
| Node.js 常駐伺服器 | Workers |
| SQLite 檔案 | **D1**（Cloudflare 的 SQLite，資料表結構幾乎可以照搬） |
| `uploads/` 資料夾 | **R2**（物件儲存） |
| WebSocket 即時推播 | **Durable Objects**，每個使用者或聊天室一個，搭配 Hibernation API |
| 前端 `public/` | Workers Static Assets（或 Pages） |

優點是不需要任何硬體，而且全球的連線速度都很快。缺點是資料會放在 Cloudflare 上，這和「自己掌控資料」的初衷不太一樣；用量變大時也可能開始收費。

**建議：先用方案 A。** 資料在你家，Cloudflare 只負責轉送連線，兩邊的優點都能拿到。如果之後想改成方案 C，前端完全不需要改，只要改寫 `server.js`。
