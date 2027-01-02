# Lian 連 開發紀錄

> 2026-12-10 起改名為 **Lian 連**（原名 LinkUp）。功能整理、設計原則與後續規劃見 [`FEATURES.md`](FEATURES.md)。

> 最後更新：2026-12-11 · 程式碼：`drjackchang/chat` 的 `main` 分支

Lian 是一套可以取代 LINE 的**自架通訊軟體**。所有資料都存在你自己的伺服器上，例如 Synology NAS 或 VPS，不經過第三方。

---

## 一、進度總覽

| 階段 | 內容 | 狀態 | Commit |
|---|---|---|---|
| 1 | 基本通訊軟體（聊天、群組、檔案、PWA） | ✅ 完成 | `1b1ed06` |
| 2 | 介面重新設計、人脈分群（圈子、網絡圖）、NAS／Cloudflare 部署說明 | ✅ 完成 | `1b1ed06` |
| 3 | 推播通知（關掉網頁也收得到） | ✅ 完成 | `28d40bc` |
| 4 | 上架規劃 | ✅ 已決定方向 | — |
| 5 | 上架必備功能：刪除帳號、檢舉／封鎖、管理後台、法律頁面 | ✅ 完成 | `a25bd4e` |
| 6 | 介面改成「紙本文具風」 | ✅ 完成 | `84e6c68`、`7e62e84` |
| 7 | iOS App 打包（Capacitor + Apple 原生推播） | ✅ 完成，Mac mini 上建置 | `6a91311` |
| 8 | 送審上架（先用 TestFlight） | ✅ 1.0（Build 5）12-11 上架；🟡 1.1（Build 6，分享到 Lian）12-21 送審 | `7af8f33` |
| 9 | 介面改成「清爽現代風」 | ✅ 完成 | `8620562` |
| 10 | 三種風格一鍵切換（清爽／霓光／紙本）、改名 Lian、霓光鏈 Icon | ✅ 完成 | 見 git log |
| 11 | iOS 原生通話外掛 LianCall（聽筒／擴音、距離感測器） | ✅ 完成，真機測試通過 | `3b829fc` |
| 12 | 原生下載／分享 LianFiles、iOS 長按與輸入放大修正、送審 App Store | ✅ iOS 完成並送審；Android 版待編譯測試 | `7af8f33` |

---

## 二、各階段做了什麼

### 1. 基本通訊軟體
- 一對一聊天、群組，以及「我的筆記」（類似 LINE Keep）。
- 訊息類型：文字、自動轉成連結的網址、大型表情、貼圖、圖片、影片、語音訊息、任何檔案。
- 互動：回覆引用、表情反應（點兩下按愛心）、轉傳、置頂、編輯、收回。
- 狀態：已讀／已讀 N、正在輸入、在線狀態、最後上線時間。
- 搜尋：可以全域搜尋，也可以在聊天室內搜尋，點結果會跳到那則訊息。
- 檔案：可以拖曳上傳、用 Ctrl+V 貼上圖片，大圖會自動壓縮，聊天室資訊裡有相簿和檔案列表。
- PWA：可以「加入主畫面」，用起來像原生 App。

### 2. 人脈分群（解決「用清單很難找人」）
- **圈子**分成三種：人際關係（家人、同事）、交友圈（社團、興趣）、專案。**同一個人可以同時在多個圈子。**
- **人脈卡**：只有你看得到的暱稱、公司、在哪認識、#標籤、備註和星號，也會列出共同群組。
- **多角度找人**：搜尋名字、暱稱、ID、公司、認識經過、標籤、備註、圈子或共同群組都能找到，結果會說明「為什麼符合」。
- **網絡圖**：互動式關係圖，可以拖曳、縮放，點圈子會聚焦。
- **圈子篩選**：左側欄可以一鍵篩選聊天；專案圈子可以一鍵開群組。

### 3. 推播通知
- 使用 Web Push（VAPID 簽章、aes128gcm 加密）。網頁關掉、手機鎖定也收得到。
- 點通知會直接開啟該聊天室，App 圖示會顯示未讀數。
- 靜音的聊天室不推播。可以開「隱私模式」，通知只顯示「你有一則新訊息」。
- 網頁開著而且在前景時，不會重複跳通知。
- 安全：只接受 Google、Apple、Mozilla、Microsoft 推播服務的 HTTPS 網址，防止 SSRF。
- iPhone 要 iOS 16.4 以上，而且必須先「加入主畫面」才能開啟推播。

### 4. 上架規劃（已決定）
- **iOS**：用 Capacitor 包成原生 App 上架 App Store，推播改用 Apple 原生的 APNs。在 WebView 裡面 Web Push 不能用，所以一定要換。
- **Android**：暫時維持 PWA，不上 Google Play。新的個人開發者帳號要找 12 位測試者連續測 14 天，太麻煩。之後也可以從 NAS 直接提供 APK 下載。
- **伺服器**：只連你自己的伺服器，用邀請碼註冊。

### 5. 上架必備功能（Apple 規範 1.2 和 5.1.1(v)）
| 功能 | 說明 |
|---|---|
| 刪除帳號 | 輸入密碼並打「刪除」確認。會刪掉個人資料、頭像、傳過的所有訊息和檔案、好友、圈子、人脈筆記和推播設定，並退出所有群組 |
| 檢舉 | 訊息和使用者都可以檢舉，有 7 種原因可選，可以勾選同時封鎖。檢舉時會保存那則訊息和前後文的證據快照，對方事後收回也還看得到 |
| 封鎖 | 被封鎖的人不能傳一對一訊息、不會推播；群組裡他的訊息會收起來，點一下才顯示 |
| 管理後台 | 總覽統計、處理檢舉（移除訊息、停權）、使用者管理（停權、指派管理員）、線上修改註冊／邀請碼／聯絡資訊／過濾字詞 |
| 停權 | 立刻登出（WebSocket 以 4003 關閉），之後無法登入，也搜尋不到 |
| 不當字詞過濾 | 訊息和編輯中的字詞會被換成＊ |
| 法律頁面 | `/privacy.html`、`/terms.html`，營運者和聯絡信箱自動帶入；註冊時必須勾選同意 |
| 管理員 | 第一位註冊者自動成為管理員；舊資料庫升級時由最早註冊的帳號擔任 |

### 6. 「紙本文具風」介面
- 拿掉了紫藍漸層、毛玻璃、發光陰影、極光背景，以及介面上裝飾用的 emoji。
- **顏色**：米白紙張底、墨黑文字，只用一個朱紅當重點色。
- **字體**：標題用明體。
- **版面**：平面的版面，用細線分隔。
- **圈子**：顯示成「印章」，也就是名稱的第一個字。
- **配色**：6 個傳統單色——朱、藍、松、柿、藤、墨。
- **深色模式**：暖黑色的墨色調。
- **App 圖示**：朱紅印章。
- **舊資料**：舊的鮮豔圈子顏色會自動換成新的配色。
- 截圖：[`docs/screenshots/`](screenshots/)

### 7. iOS App 打包
- **`mobile/`**：Capacitor 9 的 iOS 專案，使用 Swift Package Manager，不需要 CocoaPods。
  - App 打開後直接載入你的伺服器網址，所以網頁更新不必重新送審。
  - 只要改 `lian.config.json`（伺服器網址、Bundle ID、App 名稱）。
- **原生外掛**：
  - 推播（PushNotifications）
  - App 圖示未讀數（Badge）
  - 下載檔案用系統預覽開啟（Browser）
  - 回到前景時同步（App）
  - 鍵盤（Keyboard）
- **Xcode 專案已設定好**：
  - AppDelegate 會把推播 token 交給 Capacitor。
  - 已加入 Push Notifications 的 entitlements。
  - 已加入相機、麥克風、相簿的權限說明，以及加密出口聲明（`ITSAppUsesNonExemptEncryption = NO`）。
  - 地區設為繁體中文。
  - 已有滿版的 1024 圖示和啟動畫面。
- **伺服器 `apns.js`**：
  - 用 Node 內建的 http2 和 `.p8` 金鑰簽 ES256 JWT，直接送 Apple 推播，不需要額外套件。
  - 會自動判斷正式或測試環境：Xcode 安裝的版本用 sandbox，TestFlight 和 App Store 版本用 production。
  - token 失效（410）時自動刪除。
- **網頁端 `public/native.js`**：
  - 在 App 裡會自動改用原生推播、圖示徽章和系統下載。
  - 點通知（包括 App 沒開時）會直接進入聊天室。
  - 一般瀏覽器完全不受影響。
- **相同的推播規則**：封鎖、靜音、隱私模式、暱稱、未讀數，和網頁推播的規則一樣。
- 完整步驟見 [`mobile/README.md`](../mobile/README.md)，包括建立金鑰、Xcode 簽署、TestFlight 和送審填寫。

### 8. 「清爽現代風」介面（取代紙本風）
- 全部改用系統黑體（蘋方、Noto Sans TC），不再使用明體、米色紙張和印章。
- 主要元素：
  - 冷灰底色和白色卡片。
  - 深色左側導覽列，圈子顯示成彩色圓角方塊。
  - 自己的訊息用主色實心氣泡，對方的訊息用白色氣泡。
  - 輸入框是膠囊形，送出鈕是圓形。
- 設定頁改成像 iOS 設定的分組卡片；切換鈕、分段選擇器也都改成 iOS 樣式。
- 手機版的底部分頁列是淺色，瀏海區域和標題列同色。
- 配色有六種：青綠（預設）、海藍、草綠、橙、莓紅、石墨。頭像和圈子改用明亮色，舊圈子的顏色會自動換成新色。
- 新圖示：青綠底色上有兩個對話泡泡（網頁、PWA、iOS App 都已更新）。法律頁面和離線頁也一併換色。
- 截圖：`docs/screenshots/v6-*.png`

### 9. 三種風格切換、改名 Lian、霓光鏈 Icon
- **三種介面風格**：
  - 「清爽」，也是預設。
  - 「霓光」：第一版的極光背景、毛玻璃浮動島嶼、漸層。
  - 「紙本」：米白紙張、明體、印章式圈子。
- **切換方式**：左側欄的調色盤按鈕一鍵輪流切換；設定頁「外觀 → 介面風格」也能直接選。每種風格都有淺色與深色模式。
- **配色**：七組共用，預設「紫藍」與 Icon 一致。霓光風會用第二個顏色做漸層。
- **實作**：三份獨立樣式表 `style.css`、`theme-neon.css`、`theme-paper.css`。`theme-boot.js` 在畫面出來前先套用使用者選的風格，避免閃一下。
- **改名 Lian 連**：
  - 已改：畫面、通知、法律頁面、PWA 名稱、iOS App 名稱，以及 Bundle ID（`com.drjackchang.lian`）。
  - 沿用舊名：`linkup.db`、瀏覽器的 `linkup.*` 設定鍵。compose 服務名稱已在部署前改成 `lian`。這樣舊使用者不會被登出，也不用搬資料。
- **霓光鏈 Icon**：已套用到 favicon、PWA 圖示（192／512）、Apple 主畫面圖示、iOS 的 1024 滿版圖示、深色啟動畫面和離線頁。
- **截圖**：`docs/screenshots/v7-*.png`

### 10. NAS 實際部署、照片做貼圖
- **NAS 部署完成**：Synology Container Manager（專案 `lian`，路徑 `/docker/lian`）＋ Cloudflare Tunnel（`chat.網域` → `lian:3000`）。步驟整理在 `docs/NAS-SETUP.md`。
  - 新版 Cloudflare 要先讓 Tunnel 連上才能設定網址；路由類型選「Published application」。
  - 建議在 compose 加 `./public:/app/public:ro`，之後只改畫面的更新不用重新建置。
- **小修正**：人脈網絡沒有人時，提示改成上方小卡片，不再蓋住「我」；左側欄的「風格」「深色／淺色」按鈕加上文字。
- **照片做貼圖**（`public/stickers.js`、`public/stickers.css`，三種風格共用）：
  - 入口：貼圖面板「貼圖」分頁的「照片做貼圖」；聊天裡的圖片長按（右鍵）「做成貼圖」；別人的自製貼圖長按「加入我的貼圖」。
  - 裁切器：拖曳移動、滑桿／雙指／滾輪縮放；方形、圓角、圓形；可加白邊。輸出 512×512 WebP（不支援時 PNG）。
  - 伺服器：新資料表 `stickers`，API `GET/POST /api/stickers`、`DELETE /api/stickers/:id`；每人上限 300 張。檔案仍有訊息或貼圖包在用時不會被刪；刪除帳號時一併刪除。
  - 測試：貼圖 API 與介面 20 項（含權限、重複、刪檔、帳號刪除）全過。
- **NAS 更新踩雷**：重建卡住會留下 `亂碼_lian` 舊容器，Tunnel 一直連到舊程式（症狀：「找不到此 API」）。解法寫進 `docs/NAS-SETUP.md`「強制重建」。
- **分享位置**（`public/location.js`）：迴紋針按鈕改成選單「照片、影片或檔案／分享位置」。只送一次座標（可填地點名稱），卡片提供 Google／Apple 地圖連結；不載入外部地圖圖磚。伺服器驗證座標範圍並清理名稱。iOS 加上定位權限說明（需重新用 Xcode 建置）。
- **已傳送**：自己最後一則對方還沒讀的訊息顯示「已傳送」，讀了變「已讀」。輸入中、已讀原本就有。
- **提示音選擇**（`public/sounds.js`）：叮、叮咚、水滴、木琴、鐘聲、啵，點一下試聽。只影響 App 開著時；鎖定時的通知聲由手機系統決定。
- **推播測試回報失敗原因**：「傳送測試通知」會列出哪個推播服務失敗與狀態碼，用來查 Android 收不到的問題。
- 共用樣式 `stickers.css` 改名為 `shared.css`。
- **語音／視訊通話**（`public/calls.js`，伺服器 `server.js` 的「語音／視訊通話」區塊）：
  - 一對一聊天室標題列的電話、攝影機按鈕。WebRTC 直接傳送，伺服器只轉送訊號（`call_*` WebSocket 事件）。
  - 響鈴 45 秒沒接算未接；忙線、拒接、取消、通話中斷都有處理。同帳號多台裝置一起響，一台接了其他停止。
  - App 關著時送推播「○○ 來電」（通知停留、持續震動）；點開後 WebSocket 一連上就補送來電，直接接聽。
  - 通話中網路斷線 20 秒內重連會自動接回。
  - 聊天室留下通話紀錄（語音通話 1:23、未接語音來電…），可「回撥」。未接來電算未讀並推播，其他紀錄自動標為已讀。
  - 轉接：`/api/ice` 回傳 STUN；設定 `CF_TURN_KEY_ID`、`CF_TURN_KEY_API_TOKEN` 後向 Cloudflare 申請短期 TURN 憑證（快取 3 小時）。
  - 測試：兩個瀏覽器用假麥克風／相機實際通話 25 項全過（接通、靜音、關鏡頭、忙線、拒接、取消、多裝置、通話紀錄、未讀）。
  - 還沒做：iPhone 全螢幕響鈴（CallKit）、群組通話、語音通話中途開鏡頭。
- **Android 狀態列圖示**：原本用彩色 App 圖示當小圖示，被 Android 塗成白色方塊。改用單色鏈條 `badge-96.png`（白色＋透明）。

### 11. iOS 上 TestFlight、NAS 啟用 Apple 推播、原生通話外掛（2026-12-10，Mac mini）
- **iOS 建置**：`lian.config.json` 的 `serverUrl` 改成正式網址；Xcode 專案寫入簽署 Team（Debug／Release）；`mobile/.gitignore` 忽略 `build/`（xcarchive）。
- **TestFlight**：
  - App Store Connect 建立 App「Lian」（Bundle ID `com.drjackchang.lian`，SKU `lian-ios`，主要語言繁體中文）。
  - 用 `xcodebuild archive` ＋ `-exportArchive`（`method: app-store-connect`、`destination: upload`、`-allowProvisioningUpdates`）直接上傳，不必開 Organizer。
  - 內部測試群組「家人朋友」，開啟自動發佈新 Build。
  - 已上傳：Build 1（1.0）、Build 2（1.0，含通話外掛）。每次上傳前 `CURRENT_PROJECT_VERSION` 加一。
- **NAS 啟用 Apple 推播**：
  - DSM 開 SSH（只在區網，port 22），Mac mini 用金鑰登入（`~/.ssh/config` 的 `lian-nas`）。
  - 沿用 Apple Developer 既有的 Team Scoped APNs 金鑰（Sandbox & Production），`.p8` 放在 NAS 的 `data/`，compose 填 `APNS_*`、`OPERATOR_NAME`、`CONTACT_EMAIL`、`VAPID_SUBJECT`。
  - 日誌出現「Apple 推播（APNs）已啟用：com.drjackchang.lian」。
- **Synology SSH 踩雷**（之後透過 SSH 更新時參考）：
  - sshd 的 StrictModes：家目錄要 755、`.ssh` 700、`authorized_keys` 600，否則金鑰登入會被拒。
  - `scp`／SFTP 會出現「Connection closed」，改用 `ssh lian-nas 'cat > 檔案' < 本機檔案` 傳檔。
  - `docker` 要 `sudo`，而 `sudo` 的 PATH 沒有 `/usr/local/bin`，要寫完整路徑 `/usr/local/bin/docker-compose`。
  - NAS 上原本少了 `.dockerignore`，重建時把 `data/` 包進了映像檔；已補上並清掉舊映像。
- **原生通話外掛 `LianCall`**（規格見 [`NATIVE-CALLS.md`](NATIVE-CALLS.md)，網頁端在 `public/calls.js`）：
  - `mobile/ios/App/App/LianCallPlugin.swift`：`start({ video })`（語音 → 聽筒＋距離感測器，視訊 → 擴音）、`setRoute({ route })`、`end()`（關距離感測器、回到 `.playback`，可重複呼叫），事件 `routeChange`（earpiece／speaker／bluetooth／headphones）。
  - audio session 用 `.playAndRecord` ＋ `.voiceChat`，允許藍牙；監聽 `routeChangeNotification`、中斷結束與媒體服務重置，WebRTC 改掉設定後重新套用使用者選的路徑。
  - `CapacitorView.swift` 改用 `LianBridgeViewController`，在 `capacitorDidLoad()` 註冊外掛。
  - Info.plist 的麥克風／相機說明加上通話用途。
  - 真機測試（TestFlight Build 2）：語音通話從聽筒出聲、切換擴音、靠近臉熄螢幕，都正常。

### 12. 原生下載／分享、送審 App Store（2026-12-11，Mac mini）
- **Build 3**（`66374f4`）：鍵盤和側邊狀態列不再蓋住網頁內容。
- **其他修正**：
  - 移除 AI 做貼圖（`aa256ee`）。
  - Android 上大表情不再壓到下一則訊息（`67bd372`）。
  - iOS 接通後自己的畫面不再空白，後鏡頭不鏡像（`c0302f1`）。
- **原生下載／分享 `LianFiles`**（`7af8f33`）：
  - **問題**：原本在 App 裡點照片或檔案下載，會跳到網頁去下載。現在直接叫出系統分享選單，可以「儲存影像」「儲存到檔案」或傳給別的 App。
  - **iOS**：`LianFilesPlugin.swift`，`share({ url, name })`。
    - 只接受 http／https。用 URLSession 下載到 `tmp/lian-share/<UUID>/`，再開 `UIActivityViewController`（iPad 用 popover）。
    - 選單關閉後刪掉暫存檔，回傳 `{ completed, activity }`。
  - **Android**：`LianFilesPlugin.java`。
    - 用 FileProvider 分享 `cacheDir/lian-share/`，`ACTION_SEND` 搭配讀取權限。
    - ⚠️ 這台 Mac 沒有 Android SDK，**還沒編譯過**。
  - **網頁端**：`public/native.js`（v25）攔截 `a[download]` 和 `/uploads/` 連結。
    - 超過 0.4 秒顯示「下載中…」。一次只處理一個下載。
    - 沒有外掛時（舊版 App）退回用瀏覽器開。
  - **模擬器測試**：PDF 叫出分享選單；照片「儲存影像」後確實存進「照片」App。
- **iOS 長按與輸入框修正**（`public/shared.css` v26）：
  - 觸控裝置的訊息和選單加上 `user-select: none`、`-webkit-touch-callout: none`。長按不再跳出系統的「拷貝／查詢」選單蓋住我們的選單。
  - iOS 的輸入框字級強制 16px，點輸入框時畫面不再自動放大。
- **收回與編輯**：確認兩個功能原本就有，模擬器實測都正常。
  - 自己的文字訊息可編輯，顯示「（已編輯）」。
  - 自己的訊息可收回，對方看到「訊息已收回」。
- **NAS 部署**：
  - 上傳前用 md5 比對 NAS 檔案和 git 一致，並備份到 `/volume1/docker/lian-backups/202612110939/`。
  - 只換 `public/` 的 5 個檔案，`sw.js` 快取改成 `lian-v26`。`server.js` 沒改，不用重建容器。
- **Android 同步文件**：[`ANDROID-SYNC-2026-12-11.md`](ANDROID-SYNC-2026-12-11.md)，交給 Android 版確認 LianFiles、長按 CSS（Android 可能跳出兩次選單）等項目。
- **iOS Build 4**：`CURRENT_PROJECT_VERSION` 改為 4，archive 後直接上傳，TestFlight 顯示「準備提交」。
- **送審 App Store**：
  - 版本 1.0 改用 Build 4。
  - 用 Chrome 上傳截圖：iPhone（動態島 6.3 吋，1206×2622）和 iPad 13 吋（2064×2752）各 4 張，分別是聊天列表、家人群組、旅行、人脈。檔案在 `appstore-screenshots/`。
  - 12-11 下午送出審查，狀態「正在等待審查」。Apple 說最長約 48 小時，結果寄 email 通知。
  - 審查期間要換 Build，得先把這個版本從審查撤回。
  - 通過後是自動還是手動發佈，還沒確認。

### 13. 來電像電話一樣響、iOS Build 5 改送審（2026-12-11，Mac mini）
- **和 Android 合併**：Android 那邊的 `ac2da52`（Android 全螢幕來電、伺服器 VoIP 推播）已先部署；iOS 的 CallKit 接在它上面，兩邊流程都保留。
- **iOS（`LianCallKit.swift`）**：PushKit VoIP 推播 → CallKit，鎖定時點亮螢幕、全螢幕響鈴；接聽後交給網頁版自動接通；響鈴時每 2 秒查狀態，對方取消或別的裝置接了就停。
- **伺服器**：每通電話一把一次性 key；`/api/calls/:id/decline`、`/state`、`/answering`（登入 token 或 key 都可）；VoIP token 和同一支 iPhone 的 APNs token 配對；不送「結束」VoIP 推播給 iOS（Apple 規定每則都要顯示來電）。細節見 [`NATIVE-CALLS.md`](NATIVE-CALLS.md)。
- **部署**：commit `9771d19`，NAS 備份在 `/volume1/docker/lian-backups/20261211-195149/`，容器已重建（需 sudo，使用者輸入密碼）。
- **iOS Build 5**：撤回審查中的 Build 4，上傳 Build 5，審查備註補上來電功能的說明和測試方式，12-11 晚上 8 點送出審查。
- **App Store Connect 其他**：中國大陸本來就沒上架（CallKit 不影響）。TestFlight 外部測試 Build 2 曾因沒附測試帳號被拒（2.1(a)），要開外部測試時記得在「Beta 版 App 審查資訊」填帳號。

### 14. iPhone Duo 聊天畫面滿版、新訊息即時出現（2026-12-11～12，Mac mini）
- **iPhone Duo 外螢幕**：狀態列和動態島在右邊一欄（`html.side-r`／`side-l`，寬度 `--side-w`，由 `theme-boot.js` 量安全區決定）。
  - 清單、人脈、設定畫面的分頁列放在這一欄（`f6fad72`）。
  - 聊天畫面先讓背景延伸到這一欄（`7283821`），使用者回饋「最下面要滿版，應該說整個」，改成訊息、輸入列、置頂列、「新訊息」按鈕都延伸到最右邊，只有標題列避開動態島（`e754a39`）。狀態列只在這一欄的上方，所以下面可以放內容。
- **「今天」日期標籤**：捲動時浮在頂端，停下約 1.2 秒淡出，不再蓋住訊息（`b1fdaa9`）。
- **新訊息沒有即時出現**（要回清單再進來才看得到）：
  - 原因：手機放背景或換網路後，WebSocket 可能已經斷了卻沒觸發 `onclose`，App 以為還連著。回到前景時只重抓聊天清單，沒重抓開著的聊天室。
  - 修正（`e754a39`）：伺服器回應 `{type:'ping'}` → `{type:'pong'}`。App 在回到前景（離開超過 10 秒）、網路恢復、開著畫面每 25 秒時送 ping，5 秒沒回應就重連；回到前景時開著的聊天室用 `syncActive()` 補抓最新 50 則，只加新的、更新改過的。
  - 本機模擬器測過：開著聊天室收到、App 在背景時收到、伺服器凍結 36 秒（模擬斷線）後自動重連，三種都直接出現。
- **部署**：`7283821`、`b1fdaa9` 只改網頁檔（`public/` 是唯讀掛載，不用重建）；`e754a39` 改了 `server.js`，容器已重建。NAS 備份在 `/volume1/docker/lian-backups/` 的 `20261211-204206`、`20261211-204952`、`20261212-104727`。

### 15. 傳訊與開聊天室的修正、輸入草稿、Android 通知檢查（2026-12-12，Mac mini）
- **「無法傳訊息」**：資料庫裡看得到訊息有存進去，問題在 App 端的連線看起來還開著，其實已經收不到伺服器的回應。
  - 修正（`a7ecf1a`）：送出後 4 秒內沒收到伺服器任何事件，就重連並補抓開著的聊天室；開聊天室時如果有快取，先顯示快取再用 `syncActive()` 補抓最新的訊息。
  - 部署後 Android 曾出現黑畫面「無法連線」，先退回 `e754a39`（可以開），再重新部署 `a7ecf1a` 也正常，判斷是手機當時網路不穩，不是程式問題。
- **開聊天室停在之前看到的位置，不是最新一則**：
  - 原因：圖片在載入前沒有高度，畫面先捲到底，圖片載入後變高，把畫面往上推。
  - 修正（`d0c3cd3`）：用附件的寬高（`a.w`／`a.h`）先保留圖片的大小；用 `S.msgStick` 記住使用者是不是停在最底部，圖片、影片載入後如果停在底部就再捲到底。
  - 本機重現：修正前開聊天室 1.5 秒後離底部 883px；修正後一直是 0。往上捲的使用者不會被拉回去。
  - 再加一層保險（`1d2d93a`）：剛開聊天室時，在 50、300、800 毫秒後再對齊最底部一次（手機鍵盤、安全區、版面還在變動）。
- **YYT 回報（`1d2d93a`）**：
  - 送出訊息後鍵盤收起來，要再點一次輸入框：點送出鈕時焦點跑到按鈕上。改成按下送出鈕時不搶走輸入框的焦點。iPhone Duo 模擬器測過，送出後鍵盤留著。
  - 打到一半的字，離開聊天室再回來就不見：改成每個聊天室各自存草稿（`localStorage` 的 `lian-drafts-<使用者 id>`），回到聊天室或關掉 App 再開都還在；聊天列表用紅字顯示「草稿：…」；送出後清掉；編輯舊訊息時不會蓋掉草稿。
- **Android 通知方式檢查**（鎖定螢幕、應用程式圖示標記、通知彈出視窗，手機設定裡三種都已勾選）：
  - 通知頻道 `messages` 在 `native.js` 建立：重要性 4（高，會跳出彈出視窗）、可震動；鎖定螢幕可見度是「私人」，系統設定為「一律顯示」時會顯示完整內容。
  - 伺服器送 FCM 時帶 `channel_id: 'messages'`、`priority: 'high'`、`notification_count`（未讀總數，給圖示標記用）。App 回到前景時清掉通知，並用 Badge 外掛更新圖示上的數字。
  - 資料庫有使用者 1 的 Android 裝置 token（預覽開啟）。程式設定上三種都符合；還要在手機上實際收一則確認。
- **部署**：都只改網頁檔，不用重建。NAS 備份在 `/volume1/docker/lian-backups/` 的 `20261212-105712`、`20261212-111841`（退版前）、`20261212-112505`、`20261212-130255`。

### 16. iOS「分享到 Lian」（2026-12-21，Mac mini）
- **問題**：其他 App 按分享，系統選單裡沒有 Lian。Android 和網頁版已在 `3d32fad` 做好（Android 要裝新 APK），iOS 要另外做「分享延伸功能」。
- **分享延伸功能**（新 target `ShareExtension`，Bundle ID `com.drjackchang.lian.share`，`ShareExtension/ShareViewController.swift`）：
  - 支援文字、網址（1 個）、照片、影片、檔案（各最多 20 個）。
  - 把內容存到 App Group `group.com.drjackchang.lian` 的 `incoming/<隨機>/`，寫 `incoming/pending.json`，再用 `lian://share` 打開 Lian。打不開時顯示「打開 Lian 就能選聊天室傳送」，內容一樣保留。
  - HEIC 照片轉成 JPEG（品質 0.9），網頁才能壓縮、顯示。
- **主 App**：`LianSharePlugin.swift`，介面和 Android 的 `LianSharePlugin.java` 一樣（`take`／`read`／`clear`、`shared` 事件），網頁 `share.js` 不用改。App 回到前景時如果有 `pending.json` 就通知網頁。Info.plist 加了 `lian` URL scheme，兩個 target 的 entitlements 都加了 App Group。
- **模擬器測過**（本機伺服器、測試帳號）：從「照片」分享一張照片（Lian 沒開）→ 自動打開 Lian → 登入後跳出「分享到…」→ 傳到「我的筆記」成功，暫存檔清掉；Lian 在背景時從 Safari 分享網址 → 切回 Lian 直接跳出「分享到…」，網址帶入文字框。
- **送審前**：
  - Xcode 用自己的帳號 archive 時，自動簽署會替兩個 Bundle ID 註冊 App Group；第一次如果出現簽署錯誤，到 Signing & Capabilities 按一下修正，或在 Apple Developer 網站幫 `com.drjackchang.lian` 和 `com.drjackchang.lian.share` 勾選 App Groups → `group.com.drjackchang.lian`。
  - 改版本號或 Build 號時，`App` 和 `ShareExtension` 兩個 target 要改成一樣，否則上傳會被擋。
  - 真機還沒測。
- **送審 1.1（Build 6）**：
  - 版本號 1.0 → 1.1、Build 5 → 6（`App`、`ShareExtension` 兩個 target 都改）。用 `xcodebuild archive` 和 `-exportArchive`（app-store-connect、upload）直接上傳，自動簽署已替兩個 Bundle ID 加上 App Group。
  - App Store Connect：名稱改成「Lian 連」；副標題原本就是「家人朋友的私密聊天與通話」，沒改；關鍵字換成 100 字元的新版本（群組、訊息、視訊……chat、messenger、family、group）；填了「此版本的新增功能」；審查備註補上分享到 Lian 的測試方式；設定通過後自動發佈。
  - 12-21 下午 3:49 送出，狀態「正在等待審查」。

### 17. 左邊緣右滑返回、聊天室背景（2026-12-21，Mac mini）
- 都是網頁端（`public/`）的改動，部署後 iOS、Android App 和網頁版都會生效，不用重建 App。
- **左邊緣右滑返回**（`swipeback.js`）：觸控裝置從螢幕左邊 24px 內往右滑。
  - 在聊天室裡（上面沒有其他東西蓋著）：聊天畫面跟著手指移動，露出底下的聊天列表；放開時滑過約三分之一寬或甩得夠快就關閉聊天室，否則彈回。
  - 其他情況（資訊欄、對話框、看大圖、選單、其他分頁）：左邊出現返回箭頭，拉超過 80px 放開就呼叫 `handleBack()`，一次關一層，跟 Android 返回鍵一樣。
  - 在聊天列表首頁、通話中不攔截。往上下滑時放掉，不影響捲動。
- **聊天室背景**（`chatbg.js`）：聊天室資訊 →「背景」。
  - 可以從相簿選照片，或選 8 種內建背景（晴空、薄荷、蜜桃、紫藤、奶茶、夜空、森林、點點），或「不使用」。勾「套用到所有聊天室」會清掉各聊天室自己的設定，統一用這個。
  - 只存在這台裝置的 IndexedDB（像 LINE），不上傳伺服器，對方看不到；以使用者 ID 區分，同一台裝置換帳號不會混在一起。
  - 照片縮到長邊 1800px、存成 JPEG；算平均亮度，深色背景的時間、名字改成白字。背景畫在整個聊天區（`.main`），手機頂端狀態列那段維持標題列的顏色。
- **狀態列圖示顏色**（要裝新版 App 才有效）：原本跟著手機的深淺色模式，手機是深色、Lian 用淺色主題時，時間、訊號變白色看不到。新增原生外掛 `LianUi.setBars({ dark, followSystem })`（Android `LianUiPlugin.java`：`setAppearanceLightStatusBars`／`NavigationBars`；iOS 寫在 `CapacitorView.swift`：設定視窗的 `overrideUserInterfaceStyle`，主題「跟隨系統」時不指定）。網頁 `applySettings()` 每次套用主題時呼叫 `setNativeBars()`；舊版 App 沒有這個外掛就略過。
- **關掉網頁縮放**：viewport 加 `maximum-scale=1, user-scalable=no`，`html { touch-action: manipulation }` 關掉點兩下放大。iOS 兩指放大後縮不回來、點輸入框自動放大的問題一起解決；看大圖的縮放是自己寫的，不受影響。
- 模擬器測過：手機深色、Lian 淺色 → 狀態列變深色字；兩指撐開不會放大；點輸入框不會放大。Android 外掛還沒編譯（這台 Mac 沒有 Android SDK），要在 MSI 建置。
- **模擬器測過**（本機伺服器、測試帳號）：右滑關閉聊天室、短滑彈回、資訊欄開著時右滑只關資訊欄；選「夜空」和相簿照片當背景，重開 App 後還在，關閉聊天室後列表不受影響。真機、Android、霓虹和紙張主題還沒測。

---

### 活動（2027-01-01，Windows）
- 聊天列表上方切換「聊天｜活動」。活動 = 有 `events` 資料的群組（`chats.type` 仍是 `group`），訊息、檔案、相簿、@、通知都共用。伺服器在 `events.js`，ZIP 在 `zip.js`，畫面在 `public/events.js`。
- 可邀請好友或同一個一般群組的人。主揪可以編輯、取消、延長 30 天（最多 365 天）、改成一般群組；主揪離開或刪除帳號會自動轉交。
- 提醒：前 1 天、前 1 小時（回覆不參加的人不送）；封存前 7 天、1 天通知所有人。伺服器停機錯過最後通知時，會補送並多留一天。
- 封存：結束 30 天後（取消是 7 天後）打包成 ZIP 存進主揪的「我的筆記」，存訊息和刪活動在同一個交易裡。空間不足、打包失敗、打包途中內容有變動都不刪，之後再試，第三次失敗通知管理員。收回的訊息不放進去。
- 每個成員封存前都能自己下載，檔案保留 1 天。
- 都是伺服器和網頁端的改動，App 不用重裝。還沒在真機上測過推播和下載 ZIP。

### 活動與專案（第二版，2027-01-01，Windows）
- 原本的「專案」只是私人圈子的一種類型，和活動是兩套資料、沒有混用。現在併成「活動與專案」：`events.kind` 是 `event` 或 `project`。專案沒有開始時間，截止日選填，主揪按「結案」30 天後才封存，可以重新打開。
- 舊的「專案」圈子不自動搬，在人脈頁按「搬過去」：有連結的群組直接變成專案（訊息都留著），沒有就用成員開一個；圈子改歸「交友圈」。一般群組也能由建立者改成專案。
- 投票選日期（`event_options`、`event_votes`、`event_voters`）：決定日期後，選了那天的人算參加，投過但沒選的人算不參加。日期一直沒決定時，最後一個選項結束 30 天後封存。
- 分工清單（`event_tasks`）：認領、期限、打勾，期限前一天提醒負責的人，也會放進封存的對話紀錄。
- 共同主揪（`event_hosts`）可以編輯、安排日期、延長；取消、結案、封存、轉交只有主揪可以。主揪離開時優先交給共同主揪。
- 加到行事曆：`.ics` 網址帶 1 小時有效的簽章，不用登入；另有 Google 行事曆連結。改期後不會自動同步。

### 活動與專案（第三版，2027-01-01，Windows）
- 分帳（`event_expenses`、`event_shares`）：只記帳，不經手錢。金額存最小單位的整數，平均分攤的零頭由前幾位多分擔，總和一定相等。第一筆決定幣別。還款也是一筆紀錄，金額不能超過目前該還的。退出或刪除帳號後帳目保留，封存檔裡有明細和未結清的金額。
- 每年重複（`events.repeat`、`event_series`）：活動結束時存下成員和下次日期（同一個當地時間，2/29 平年改 2/28），下次開始前 30 天自動建立並通知大家。等待中的列在活動列表最下面，可以立刻建立或停止。
- QR code 加入（`events.join_token`，網址 `/#join=`）：主揪和共同主揪可以出示、換新、停用；掃描後先看內容再按「加入」，不用是好友。主揪可以移除成員，移除時 QR code 會失效。
- 修正：對話框按鈕的 onClick 回傳 false（視窗留著）時，按鈕會一直停用；「重設 QR code」「從相片讀取」也受影響。

### 通話中途沒聲音、Pixel 拍照變相簿（2027-01-01，Windows）
- 網頁（`public/calls.js`）：斷線時不再直接結束，由撥出方重送 offer（ICE restart）重新連線，最多 30 秒；每 5 秒檢查麥克風和播放，停掉就重新取得或重新播放；通話中用 Wake Lock 保持螢幕亮著。通話步驟改成保留開頭和最近的紀錄，並記下「App 到背景」「連線恢復」。
- Android 1.2.1（versionCode 7）：新增 `CallService` 前景服務（microphone、camera），螢幕關掉或切到別的 App 時通話繼續；通話中螢幕不自動關。Manifest 加上 `<queries>`（IMAGE_CAPTURE、VIDEO_CAPTURE），否則 Android 11 以上有些手機查不到相機，會退回選檔。
- iOS（要在 Mac 建新的 Build，還沒編譯過）：`UIBackgroundModes` 加 `audio`，通話中不自動鎖定。

## 三、技術架構

| 項目 | 內容 |
|---|---|
| 後端 | `server.js`：Node.js 22、內建 `node:sqlite`、`ws`（WebSocket）、`web-push`。只依賴這兩個套件 |
| 前端 | `public/`：原生 JS 的 PWA，不需要建置 |
| 前端檔案 | `app.js`（聊天）、`people.js`（人脈）、`push.js`（推播）、`safety.js`（安全與管理）、`sw.js`（Service Worker） |
| 資料 | 全部在 `data/`：`linkup.db`、`uploads/`、`vapid.json` |
| 安全 | 密碼用 scrypt 加鹽雜湊；登入憑證是 256-bit token；上傳檔案用隨機檔名；HTML／SVG 一律強制下載；頁面加上 CSP |
| 加密 | **沒有**端對端加密，隱私權政策裡有如實說明 |

### 部署
- `Dockerfile`、`docker-compose.yml`、`docker-compose.synology.yml`
- [`DEPLOY.md`](../DEPLOY.md)：Synology Container Manager、Cloudflare Tunnel、DSM 反向代理，以及推播設定

### 環境變數
`PORT`、`DATA_DIR`、`SERVER_NAME`、`OPERATOR_NAME`、`CONTACT_EMAIL`、`INVITE_CODE`、`ALLOW_REGISTER`、`MAX_UPLOAD_MB`、`VAPID_SUBJECT`、`VAPID_PUBLIC_KEY`／`VAPID_PRIVATE_KEY`、`PUSH_EXTRA_HOSTS`、`APNS_KEY_ID`／`APNS_TEAM_ID`／`APNS_BUNDLE_ID`／`APNS_KEY_FILE`（或 `APNS_KEY`）

其中註冊、邀請碼、營運者名稱和聯絡信箱，也可以在管理後台修改，後台的設定會覆蓋環境變數。

---

## 四、測試

| 測試 | 結果 |
|---|---|
| 伺服器 API：檢舉、封鎖、刪除帳號、停權、管理後台、字詞過濾、法律頁面 | 47 / 47 通過 |
| 推播：加密、VAPID、暱稱、未讀數、群組、靜音、隱私模式、封鎖、410 清除 | 15 / 15 通過 |
| Service Worker：前景不跳通知、背景顯示通知、點通知開啟聊天室 | 通過 |
| 瀏覽器端對端（桌機與手機）：聊天、圈子、網絡圖、搜尋、檢舉、封鎖、後台、停權 | 通過，無 JS 錯誤 |
| 舊資料庫升級（角色欄位、圈子顏色） | 通過 |
| Apple 推播（模擬 Apple 伺服器）：JWT 簽章、標頭、內容、正式／測試環境切換、隱私模式、封鎖、410 清除、登出、刪帳號 | 21 / 21 通過 |
| App 模式（模擬 Capacitor 外掛）：要權限、註冊 token、徽章、點通知開聊天室（含冷啟動）、下載、拒絕權限、一般瀏覽器不受影響 | 17 / 17 通過 |

### 還沒驗證
- 用真的手機接收推播（Android）；iPhone 的 Apple 推播與圖示未讀數（Badge 外掛原本是為 Capacitor 8 寫的）
- 通話外掛：藍牙耳機、有線耳機、通話中被來電打斷後的路徑切換
- Android 的 `LianFiles` 外掛：還沒編譯，也還沒在手機上測下載和分享
- `LianFiles` 在 iPhone 真機（Build 4）上下載和分享
- 在 Mac 和 iPhone 上看明體的實際效果（測試環境沒有中文明體字型）
- iPhone Duo 真機上聊天畫面滿版的效果、真機從背景回來時新訊息即時出現（只在模擬器測過）
- 真機上：送出後鍵盤不收起、草稿保留（只在 iPhone Duo 模擬器和瀏覽器測過）；Android 三種通知方式實際收到的樣子

---

## 五、接下來

### 第 2 步：iOS App（✅ 已建置、已上 TestFlight，見第 11 節）
1. 在 iPhone 測推播：鎖定畫面通知、圖示未讀數、點通知開啟聊天室。
2. TestFlight 每個 Build 90 天到期，到期前重新上傳（Build 號加一）。
3. 之後可以再加：Face ID 鎖定、系統分享選單（把照片分享進 Lian）、CallKit 全螢幕來電。

### 第 3 步：送審上架（🟡 1.0 Build 5 已送審，等待審查中，見第 12、13 節）
1. ✅ 已在 App Store Connect 建立 App，TestFlight 內部測試中。家人朋友要用時：加為團隊使用者，或改用外部測試（需簡易審查）。
2. ✅ 截圖、說明、隱私標籤、隱私權政策網址都已填好（2026-12-11）。
3. 提供審查用的測試帳號，並說明檢舉和封鎖的位置（規範 1.2）。
4. 如果只想給家人朋友用，可以考慮 Apple 的「不公開發佈」。
5. 等審查結果。被退件就依 Apple 的理由修正後重送；通過後確認發佈方式（自動或手動）。

### 上架前要先做
- ✅ 已在 NAS 的 compose 檔填好 `CONTACT_EMAIL`、`OPERATOR_NAME`、`VAPID_SUBJECT`。
- 架好後第一個註冊，讓自己成為管理員。
- 備份 `data/` 資料夾，裡面的 `vapid.json` 金鑰也要一起備份。

### 英文版（i18n）
- `public/i18n.js`：字典的 key 就是中文原文，`{0}` 代表會變動的部分；`h()` 的文字與 title／placeholder／aria-label／alt 都會經過 `t()`。
- 使用者打的內容（訊息、預覽）用 `raw()` 放進畫面，不會被翻。新增介面文字時，把英文加進 `EN` 字典即可。
- 設定 → 外觀 →「語言 Language」：跟隨裝置／繁體中文／English，切換後重新載入。原本就在用的裝置維持中文，新安裝才跟隨裝置語言。
- 語言會同步到伺服器（`users.lang`），推播文字（新訊息、來電、測試通知）依收件人語言送出。
- 尚未翻譯：隱私權政策／服務條款頁面、iOS 權限說明（Info.plist）。

### 法律頁面英文版、自動去背、AI 做貼圖
- `privacy-en.html`、`terms-en.html`：英文介面會開英文版（`legalUrl()`），兩種語言的頁面互相有連結。隱私權政策補上位置、通話、AI 貼圖的說明。
- 自動去背：`bgremove.js` 用 MediaPipe Interactive Segmenter（Legacy API + `magic_touch.tflite`，Apache-2.0），放在 `public/vendor/mediapipe-1.3.0/`。全部在使用者的裝置上執行；第一次使用要下載約 21MB，之後長期快取。
  - CSP 加了 `script-src 'self' 'wasm-unsafe-eval'`。
  - 貼圖形狀多了「✨ 去背」：預設以照片中心為主體，點照片其他地方可以重新選取；加白邊時沿著主體描邊。
- AI 做貼圖：`aisticker.js` 加上伺服器的 `/api/ai/sticker`（建立工作 → 每 2 秒查一次結果，避開 Cloudflare 100 秒的限制）。
  - 語言模型（LM Studio 的 Gemma）畫 SVG，伺服器過濾掉 script、外部連結等，瀏覽器轉成 512×512 的貼圖。
  - 有設定圖片模型時改用 `/images/generations`，出的圖會自動去背。
  - 每人每小時 30 張，同時只能跑一張。管理後台可設定網址、模型，也有測試連線。

### 每人 1GB 空間、打包下載、登入限制、Google Play 準備（2027-01-02）
- `storage.js`：`uploads` 表記錄每個檔案是誰上傳的，舊檔案在第一次啟動時補登。用到 80%、95% 各提醒一次。
  - 滿了才清，順序：沒人在用的 → 檔案 → 影片、照片、語音，同類從最早的開始。訊息留著，附件標成 `expired`。
  - 不會自動清：相簿、貼圖、頭像、待處理檢舉的證據、活動封存檔（也不算在 1GB 裡）。都清不掉時拒絕上傳。
  - 收回訊息現在會真的刪掉檔案（以前只清掉訊息）。
- 打包下載（`/api/pack`）：設定頁（自己上傳的）、聊天室資訊、整本相簿。邊讀邊送，不在 NAS 另存一份；支援超過 4GB。
- 登入：同一個網路對同一帳號錯 8 次、或總共錯 40 次，等 15 分鐘。註冊：同一個網路每小時 20 個。
- `/delete-account.html`：不用裝 App 也能刪除帳號。隱私權政策補上 FCM、APNs、空間上限和 IP 暫存。
- Android release 簽章設定與上架資料：`docs/PLAY-STORE.md`。

### 每人空間改成 5GB（2027-01-02）
- `USER_QUOTA_MB` 預設改成 5120。`UNLIMITED_USERS`（預設 `emtpjack`）裡的帳號不限容量：不提醒、不自動清，設定頁顯示「不限容量」。單一檔案大小與硬碟保留空間的限制照舊。
