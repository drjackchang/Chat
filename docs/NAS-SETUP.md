# Lian 連：Synology NAS 架設步驟

這份文件是從零開始的步驟清單。照順序做，大約 1 小時可以完成，做完後家人朋友就能用手機連上你家 NAS 上的 Lian。

架設方式是**「NAS + Cloudflare Tunnel」**：

- 資料存在你家的 NAS。
- Cloudflare 只負責讓外面連得進來，並自動處理 HTTPS。
- 路由器**不用開任何 port**，也不會暴露家裡的 IP。

其他做法（DSM 反向代理、全部放 Cloudflare）的比較請見 [DEPLOY.md](../DEPLOY.md)。

---

## 第 0 步：先準備好這些東西

| 項目 | 說明 |
|---|---|
| Synology NAS | DSM 7.2 以上。Plus 系列或 x86 機型最穩，ARM64 機型也可以。Lian 只用約 100MB 記憶體 |
| 一個網域 | 例如 `你的名字.com`。沒有的話可以在 Cloudflare 直接買，一年約 10 美元 |
| Cloudflare 帳號 | 免費方案就夠用，網域要交給 Cloudflare 管理 DNS |
| 一台電腦 | 用來下載程式、開啟 DSM 和 Cloudflare 後台 |

先決定好下面幾個值，後面會用到：

| 要決定的值 | 範例 | 用在哪 |
|---|---|---|
| 對外網址 | `chat.你的網域.com` | 大家連線用的網址 |
| 邀請碼 | 一串只有你知道的字，例如 `ourfamily-2026` | 註冊時要輸入，避免陌生人註冊 |
| 營運者名稱 | 你的名字 | 顯示在隱私權政策和服務條款 |
| 聯絡 Email | 你的 Email | 顯示在法律頁面；推播服務（尤其 Apple）也會用到 |

---

## 第 1 步：在 NAS 安裝 Container Manager

1. 登入 DSM，開啟**套件中心**。
2. 搜尋 **Container Manager**，然後按安裝。
3. 安裝完成後，系統會自動建立一個共用資料夾 `docker`。

## 第 2 步：把程式放到 NAS

1. 在電腦上開啟 GitHub 的 `drjackchang/chat` 頁面，按綠色的 **Code → Download ZIP** 下載，然後解壓縮。
2. 在 DSM 開啟 **File Station**，進入 `docker` 資料夾，新增資料夾 `lian`。
3. 把解壓縮後的檔案上傳到 `/docker/lian`：

   | 要上傳 | 不需要上傳 |
   |---|---|
   | `server.js`、`apns.js`、`fcm.js`、`package.json`、`package-lock.json`、`Dockerfile`、`.dockerignore`、`docker-compose.synology.yml`、整個 `public/` 資料夾 | `mobile/`、`docs/`（這兩個是 iOS App 和文件，伺服器用不到） |

4. 在 `/docker/lian` 裡新增一個空資料夾 `data`。之後所有訊息、照片和金鑰都會存在這裡。

完成後的資料夾長這樣：

```
/docker/lian/
├── data/                     ← 資料都在這（要備份的就是它）
├── public/
├── server.js
├── apns.js
├── fcm.js
├── package.json
├── package-lock.json
├── Dockerfile
├── .dockerignore
└── docker-compose.synology.yml
```

> `.dockerignore` 是隱藏檔。如果 File Station 沒顯示，沒有關係，少了它也能建置，只是會稍微慢一點。

## 第 3 步：先在區網內跑起來（還不接 Cloudflare）

先確認 Lian 本身能動，再處理對外連線，出問題時比較好找原因。

1. 開啟 **Container Manager → 專案 → 新增**，然後填寫：
   - 專案名稱：`lian`
   - 路徑：選 `/docker/lian`
   - 來源：選「建立 docker-compose.yml」
2. 把 `docker-compose.synology.yml` 的內容貼進去，然後修改以下幾項：

   | 項目 | 怎麼改 |
   |---|---|
   | `INVITE_CODE` | 改成你在第 0 步決定的邀請碼 |
   | `OPERATOR_NAME` | 改成你的名字 |
   | `CONTACT_EMAIL` | 改成你的 Email |
   | `VAPID_SUBJECT` | 改成 `mailto:你的Email` |
   | 整段 `cloudflared:` | **先刪掉**，第 5 步再加回來 |

3. 按下一步，完成後開始建置。第一次建置要下載 Node.js 映像檔，大約需要 1～3 分鐘。
4. 在**容器**頁面看到 `lian` 是「執行中」，就代表建置成功了。
5. 用同一個區網裡的電腦開啟 `http://NAS的IP:3000`，應該會看到 Lian 的登入畫面。

## 第 4 步：註冊你自己（成為管理員）

**第一個註冊的帳號會自動成為管理員，所以請你自己先註冊。**

1. 在登入畫面切到「註冊」，填寫帳號、顯示名稱、密碼和邀請碼，然後勾選同意條款。
2. 登入後到「設定」，確認看得到「管理後台」。
3. 開啟管理後台 → 設定，確認營運者名稱和聯絡信箱是正確的。之後要改也可以直接在這裡改，不用動 compose 檔。

## 第 5 步：接上 Cloudflare Tunnel，讓外面連得到

### 5-1 把網域交給 Cloudflare

如果網域是在 Cloudflare 買的，可以跳過這一步。

1. 登入 Cloudflare，選 **Add a site**，輸入你的網域，方案選 Free。
2. Cloudflare 會給你兩組 nameserver。到你買網域的地方，把 nameserver 改成這兩組。
3. 等待 Cloudflare 顯示網域為 Active。通常幾分鐘到幾小時會完成。

### 5-2 建立 Tunnel

1. 在 Cloudflare 後台進入 **Zero Trust**，再進入 **Networks → Tunnels**。不同時期的介面名稱可能略有不同，找「Tunnels」即可。
2. 按 **Create a tunnel**，類型選 **Cloudflared**，名稱填 `lian-nas`。
3. 在安裝說明頁面，複製指令裡 `--token` 後面那一長串字。這就是 **Tunnel Token**，請不要給別人。
4. 設定 **Public Hostname**：

   | 欄位 | 填法 |
   |---|---|
   | Subdomain | `chat` |
   | Domain | 選你的網域 |
   | Service Type | `HTTP` |
   | URL | `lian:3000`（填容器名稱，不要填 localhost 或 NAS 的 IP） |

5. 儲存設定。

### 5-3 在 NAS 啟動 Tunnel

1. 在 File Station 的 `/docker/lian` 新增一個文字檔，檔名是 `.env`，內容只有一行：

   ```
   TUNNEL_TOKEN=貼上剛剛複製的token
   ```

   > 如果 File Station 不好建立以點開頭的檔案，也可以直接在 compose 裡把 `TUNNEL_TOKEN: ${TUNNEL_TOKEN}` 改成 `TUNNEL_TOKEN: "你的token"`。但這樣 token 會寫在 compose 檔裡，之後分享這個檔案時要小心。

2. 回到 **Container Manager → 專案 → lian**，先停止專案，再編輯 compose，把 `cloudflared:` 那一整段加回來（可以從 `docker-compose.synology.yml` 複製）。
3. 重新建置並啟動專案。
4. 確認**容器**頁面出現 `lian-tunnel`，而且狀態是「執行中」；Cloudflare 的 Tunnel 頁面也會顯示 **Healthy**。

### 5-4 確認可以從外面連

1. 手機**關掉 Wi-Fi、改用行動網路**，開啟 `https://chat.你的網域.com`。
2. 能看到登入畫面，而且網址列有鎖頭，就代表成功了。
3. 登入後傳一則訊息給「我的筆記」，確認訊息能即時出現。這表示 WebSocket 也能穿過 Tunnel。

> 確認外面連得到之後，可以把 compose 裡 `lian` 底下的 `ports: - "3000:3000"` 刪掉，只讓 Cloudflare 連進來，區網就不能再用 `:3000` 直接連。這一步可做可不做。

## 第 6 步：開啟推播通知

推播一定要用 `https://` 網址開啟才能用，所以要在第 5 步完成之後做。

| 裝置 | 怎麼開 |
|---|---|
| **iPhone／iPad（還沒有 App 時）** | iOS 16.4 以上。用 Safari 開啟網址，按「分享 → 加入主畫面」，**之後一律從主畫面的 Lian 圖示打開**。到「設定 → 推播通知」打開「關掉網頁也收得到」，再按「傳送測試通知」 |
| Android | 用 Chrome 開啟網址，選「加入主畫面」，再到設定打開推播並測試 |
| 電腦 | 用 Chrome、Edge 或 Safari 開啟，到設定打開推播 |

每台裝置都要各自開啟一次。

## 第 7 步：邀請家人朋友

1. 把網址 `https://chat.你的網域.com` 和邀請碼傳給對方。
2. 對方註冊之後，你們可以互相用 ID 加好友。
3. 全部的人都註冊完以後，可以到「管理後台 → 設定」關閉註冊，之後就沒有人能再註冊新帳號。

## 第 8 步：設定備份（一定要做）

所有資料都在 `/docker/lian/data`：

| 檔案 | 內容 |
|---|---|
| `linkup.db`（還有 `-wal`、`-shm`） | 所有帳號、訊息、圈子、人脈資料 |
| `uploads/` | 照片、影片、語音、檔案 |
| `vapid.json` | 推播金鑰。弄丟的話，每台裝置都要重新開啟推播 |
| `AuthKey_XXXX.p8` | 之後設定 iOS App 推播時才會有 |

> 資料庫檔名還是舊名 `linkup.db`，這是刻意保留的，不用改。

建議用 **Hyper Backup** 每天備份 `/docker/lian/data`，最好備份到另一顆硬碟或雲端。如果 NAS 的儲存空間是 Btrfs，也可以再加上 **Snapshot Replication** 的每日快照。

---

## 之後要更新 Lian 時

1. 下載新版的 ZIP，把程式檔案覆蓋上傳到 `/docker/lian`。**不要動 `data/` 資料夾和 `.env`。**
2. 到 **Container Manager → 專案 → lian**，先停止，再重新建置，然後啟動。
3. 資料庫的結構升級會在啟動時自動完成。保險起見，更新前先手動跑一次 Hyper Backup。

**確認真的換成新版**：每次更新後，用手機的行動網路開一個新功能的網址，例如 `https://chat.你的網域/api/stickers`。看到 `{"error":"請先登入"}` 就是新版；看到 `{"error":"找不到此 API"}` 表示外面連到的還是舊程式，照下面的方法強制重建。

**強制重建（新功能沒出現、或出現「找不到此 API」時）**：
1. 專案 lian：**停止**，然後 **動作 → 清除**。
2. 到 **容器**，把名字前面帶一串亂碼的（例如 `36716c6902aa_lian`）停止並刪除。這是上次重建卡住留下的舊容器，Tunnel 會一直連到它。
3. 到 **映像檔**，刪除 `lian-lian`（`cloudflare/cloudflared` 不用刪）。
4. 回到專案：**建置 → 啟動**，再用上面的網址確認一次。

刪容器、刪映像檔都不會動到 `data/` 裡的訊息、帳號和照片。

## 通話轉接（Cloudflare TURN，建議設定）

語音／視訊通話時，聲音和畫面是兩台手機直接傳。大部分網路都能直連，但部分行動網路、公司網路會擋，這時要有「轉接伺服器」。不設定也能通話，只是少數情況會出現「連不上對方」。

1. 登入 Cloudflare 後台，左側選單找 **Realtime**（舊名 Calls），進入 **TURN Server**，按 **Create**，名稱填 `lian`。
2. 建立後會顯示 **Turn Token ID** 和 **API Token**。API Token 只會顯示一次，先複製到備忘錄，**不要給別人**。
3. 到 Container Manager → 專案 → lian → YAML 設定，在 `lian` 的 `environment:` 底下加兩行（和 `VAPID_SUBJECT` 對齊）：
   ```yaml
         CF_TURN_KEY_ID: "你的 Turn Token ID"
         CF_TURN_KEY_API_TOKEN: "你的 API Token"
   ```
4. 儲存後 **停止 → 啟動**（只改設定不用重新建置）。容器日誌出現「通話轉接（Cloudflare TURN）已啟用」就完成了。

Cloudflare 的 TURN 有免費額度，家人朋友之間的通話量通常用不完；實際額度以 Cloudflare 後台顯示為準。

## AI 做貼圖（用 Mac 上的 LM Studio）

貼圖選單裡的「✨ AI 做貼圖」會把文字描述交給你自己的 AI 來畫。用 Gemma 這類語言模型時，AI 會畫成向量圖（SVG），再由 App 轉成貼圖。

1. **Mac 上的 LM Studio**
   - 下載並載入 Gemma 模型。建議 `gemma-3-12b` 以上，越大畫得越好。
   - 左側 **Developer**（開發者）→ 打開 **Start Server**。
   - 在 **Settings** 裡打開 **Serve on Local Network**，NAS 才連得到。預設埠號是 `1234`。
   - 記下 Mac 的區域網路 IP：系統設定 → Wi-Fi／網路 → 詳細資訊，例如 `192.168.1.20`。
   - 建議到路由器把這個 IP 設成固定，不然 Mac 重開機後可能換 IP。
2. **Lian 管理後台**：設定 → 管理後台 → 設定 → **AI 做貼圖**。
   - AI 伺服器網址填 `http://192.168.1.20:1234/v1`（換成你的 Mac IP；沒寫 `/v1` 也可以，會自動補上）。
   - 按 **測試連線**，成功會列出模型。語言模型欄選 Gemma。
   - 按 **儲存設定**。
3. 回到聊天室，打開貼圖選單，就會出現「✨ AI 做貼圖」。

注意事項：
- Mac 要開著、LM Studio 的伺服器要啟動，才能產生貼圖。關著的時候會顯示「連不上 AI 伺服器」。
- 一張大約要 30 秒到 2 分鐘，看模型大小和 Mac 效能。
- 以後如果改用會畫圖的模型（任何支援 OpenAI `/images/generations` 的伺服器），把模型名稱填在「圖片模型」欄。產生的圖會自動去背。
- 也可以用環境變數設定：`AI_BASE_URL`、`AI_MODEL`、`AI_IMAGE_MODEL`、`AI_API_KEY`。管理後台填的值優先。

## 之後要接 iOS App 時（現在不用做）

等你在 Mac 上把 App 建置好，再回來做這一步。詳細步驟在 [mobile/README.md](../mobile/README.md)。

1. 把 Apple 的 `AuthKey_XXXX.p8` 放進 `/docker/lian/data/`。
2. 在 compose 裡把 `APNS_KEY_ID`、`APNS_TEAM_ID`、`APNS_BUNDLE_ID`、`APNS_KEY_FILE` 四行的註解拿掉，填入你的值。
3. 重新建置專案。容器日誌出現「Apple 推播（APNs）已啟用」，就代表設定成功了。

## 之後要接 Android App 時

1. 把 Firebase 服務帳戶金鑰放進 `/docker/lian/data/`，檔名改成 `firebase-service-account.json`（取得方式見 [mobile/README.md](../mobile/README.md) 的 Android 章節）。
2. 修改**專案目前使用的 compose**：Container Manager → 專案 → `lian` → **YAML 設定**（或「動作 → 編輯」）。第 3 步是把內容貼進 Container Manager，所以實際生效的是 `/docker/lian/docker-compose.yml`，改 `docker-compose.synology.yml` 沒有作用。在 `environment:` 底下加一行（縮排要和上下行對齊）：

   ```yaml
   FCM_SERVICE_ACCOUNT_FILE: "/data/firebase-service-account.json"
   ```

3. 儲存後重新建置專案。容器日誌出現「Android 推播（FCM）已啟用：你的專案 ID」，就代表設定成功了。

---

## 出問題時

| 狀況 | 檢查這些 |
|---|---|
| 建置失敗 | 確認 `Dockerfile`、`package.json`、`package-lock.json` 都在 `/docker/lian` 的最上層，沒有多包一層資料夾。在 Container Manager 的專案頁面可以看到建置日誌 |
| `http://NAS的IP:3000` 打不開 | 確認容器 `lian` 是執行中；如果 DSM 開了防火牆，要允許 3000 port |
| 外面網址顯示 Cloudflare 錯誤頁（502、1033） | 1033 代表 Tunnel 沒連上，請看 `lian-tunnel` 的日誌、確認 token 正確。502 代表 Tunnel 有連上但找不到 Lian，請確認 Public Hostname 的 URL 是 `lian:3000` |
| 頁面打得開，但訊息不會即時出現 | 先重新整理一次。如果在 Cloudflare 裡關閉過 WebSocket，請到網域的 **Network** 設定把 WebSockets 打開 |
| 推播測試沒反應 | 確認是用 `https://` 網址開的。iPhone 要從主畫面圖示打開，並到 iPhone 的「設定 → 通知」允許 Lian |
| 網頁版有新功能，手機沒有；或出現「找不到此 API」 | 伺服器還在跑舊程式，照上面「強制重建」做。只差畫面時，把手機上的 Lian 從多工畫面滑掉再開兩次 |
| Android 開了推播卻沒跳通知 | 先按「傳送測試通知」，失敗會顯示是哪個推播服務與原因。成功卻沒跳：到 Android「設定 → 應用程式 → Lian（或 Chrome）→ 通知」打開，並把「電池最佳化」設為不限制 |
| 忘記管理員密碼 | 目前沒有「忘記密碼」功能，請跟我說，我可以幫你加一個從 NAS 端重設密碼的方法 |

需要看伺服器日誌時，到 **Container Manager → 容器 → lian → 日誌**。正常啟動時會看到「Lian 已啟動」，以及資料目錄的位置。
