# Lian 連 功能整理

> 最後更新：2026-12-10
> 基礎資料：開發紀錄（2026-12-09，程式碼 `drjackchang/chat` 的 `main` 分支，最新 commit `7e62e84`）加上後續討論確認的功能與原型
> 命名：本專案原名 LinkUp／連起來，2026-12-10 改定為 **Lian／連**（理由與查名結果見「Icon 與命名定案」與「名稱重複查詢結果」兩節）。
> 程式碼已改名（2026-12-10）：畫面、通知、法律頁面、PWA、iOS App 名稱與 Bundle ID（`com.drjackchang.lian`）都已改成 Lian。為了不讓舊使用者被登出、不用搬資料，以下內部識別字暫時沿用舊名：資料庫檔 `linkup.db`、瀏覽器儲存的 `linkup.*` 設定鍵、compose 的服務名稱 `linkup`。repo 名稱維持 `drjackchang/chat`。

Lian 連是一套可以取代 LINE 的自架通訊軟體。所有資料都存在自己的伺服器上，例如 Synology NAS 或 VPS，不經過第三方。這份文件整理到目前為止討論到的全部功能：已經完成的、已做成原型確認的，以及規劃要做的。

## 目錄

- 已完成的功能（階段 1–6）
- 三項設計原則
- 與伴日的串連（只做 Lian 端，伴日不改）
- 貼圖與主題
- 通訊軟體目前沒有的六項功能
- 網頁版與 App 版並行
- Icon 與命名定案（2026-12-10）
- 名稱重複查詢結果（2026-12-10）
- App Store 上架文案（可直接貼上）
- 尚未開始與待驗證
- 建議的下一步順序

## 已完成的功能（階段 1–6）

| 階段 | 內容 | 狀態 |
|---|---|---|
| 1 | 基本通訊軟體（聊天、群組、檔案、PWA） | 完成 |
| 2 | 介面重新設計、人脈分群（圈子、網絡圖）、NAS／Cloudflare 部署說明 | 完成 |
| 3 | 推播通知（關掉網頁也收得到） | 完成 |
| 4 | 上架規劃 | 已決定方向 |
| 5 | 上架必備功能：刪除帳號、檢舉／封鎖、管理後台、法律頁面 | 完成 |
| 6 | 介面改成「紙本文具風」 | 完成 |
| 7 | iOS App 打包（Capacitor + Apple 原生推播） | 程式完成，待在 Mac 上建置 |
| 8 | 送審上架（先用 TestFlight） | 尚未開始 |
| 9 | 三種介面風格一鍵切換（清爽／霓光／紙本）、改名 Lian、套用霓光鏈 Icon | 完成 |

### 基本通訊

- 一對一聊天、群組，以及「我的筆記」（類似 LINE Keep）。
- 訊息類型：文字、自動轉成連結的網址、大型表情、貼圖、圖片、影片、語音訊息、任何檔案。
- 互動：回覆引用、表情反應（點兩下按愛心）、轉傳、置頂、編輯、收回。
- 狀態：已讀／已讀 N、正在輸入、在線狀態、最後上線時間。
- 搜尋：全域搜尋與聊天室內搜尋，點結果會跳到那則訊息。
- 檔案：拖曳上傳、用 Ctrl+V 貼上圖片，大圖自動壓縮，聊天室資訊裡有相簿和檔案列表。
- PWA：可以「加入主畫面」，用起來像原生 App。

### 人脈分群

- 圈子分成三種：人際關係（家人、同事）、交友圈（社團、興趣）、專案。同一個人可以同時在多個圈子。
- 人脈卡：只有自己看得到的暱稱、公司、在哪認識、#標籤、備註和星號，也會列出共同群組。
- 多角度找人：搜尋名字、暱稱、ID、公司、認識經過、標籤、備註、圈子或共同群組都能找到，結果會說明「為什麼符合」。
- 網絡圖：互動式關係圖，可以拖曳、縮放，點圈子會聚焦。
- 圈子篩選：左側欄一鍵篩選聊天；專案圈子可以一鍵開群組。

### 推播通知

- 使用 Web Push（VAPID 簽章、aes128gcm 加密）。網頁關掉、手機鎖定也收得到。
- 點通知直接開啟該聊天室，App 圖示顯示未讀數。
- 靜音的聊天室不推播。可以開「隱私模式」，通知只顯示「你有一則新訊息」。
- 網頁開著而且在前景時，不會重複跳通知。
- 安全：只接受 Google、Apple、Mozilla、Microsoft 推播服務的 HTTPS 網址，防止 SSRF。
- iPhone 要 iOS 16.4 以上，而且必須先「加入主畫面」才能開啟推播。

### 上架必備功能

| 功能 | 說明 |
|---|---|
| 刪除帳號 | 輸入密碼並打「刪除」確認。刪掉個人資料、頭像、傳過的所有訊息和檔案、好友、圈子、人脈筆記和推播設定，並退出所有群組 |
| 檢舉 | 訊息和使用者都可以檢舉，7 種原因可選，可以勾選同時封鎖。檢舉時保存訊息和前後文的證據快照，對方事後收回也還看得到 |
| 封鎖 | 被封鎖的人不能傳一對一訊息、不會推播；群組裡他的訊息會收起來，點一下才顯示 |
| 管理後台 | 總覽統計、處理檢舉（移除訊息、停權）、使用者管理（停權、指派管理員）、線上修改註冊／邀請碼／聯絡資訊／過濾字詞 |
| 停權 | 立刻登出（WebSocket 以 4003 關閉），之後無法登入，也搜尋不到 |
| 不當字詞過濾 | 訊息和編輯中的字詞會被換成＊ |
| 法律頁面 | `/privacy.html`、`/terms.html`，營運者和聯絡信箱自動帶入；註冊時必須勾選同意 |
| 管理員 | 第一位註冊者自動成為管理員；舊資料庫升級時由最早註冊的帳號擔任 |

### 技術架構

| 項目 | 內容 |
|---|---|
| 後端 | `server.js`：Node.js 22、內建 `node:sqlite`、`ws`（WebSocket）、`web-push`，只依賴這兩個套件 |
| 前端 | `public/`：原生 JS 的 PWA，不需要建置 |
| 前端檔案 | `app.js`（聊天）、`people.js`（人脈）、`push.js`（推播）、`safety.js`（安全與管理）、`sw.js`（Service Worker） |
| 資料 | 全部在 `data/`：`linkup.db`、`uploads/`、`vapid.json` |
| 安全 | 密碼用 scrypt 加鹽雜湊；登入憑證是 256-bit token；上傳檔案用隨機檔名；HTML／SVG 一律強制下載；頁面加上 CSP |
| 加密 | 沒有端對端加密，隱私權政策裡有如實說明 |
| 部署 | `Dockerfile`、`docker-compose.yml`、`docker-compose.synology.yml`；部署說明見 `DEPLOY.md`（Synology Container Manager、Cloudflare Tunnel、DSM 反向代理、推播設定） |

環境變數包括 `PORT`、`DATA_DIR`、`SERVER_NAME`、`OPERATOR_NAME`、`CONTACT_EMAIL`、`INVITE_CODE`、`ALLOW_REGISTER`、`MAX_UPLOAD_MB`、`VAPID_SUBJECT`、`VAPID_PUBLIC_KEY`／`VAPID_PRIVATE_KEY`、`PUSH_EXTRA_HOSTS`。其中註冊、邀請碼、營運者名稱和聯絡信箱也可以在管理後台修改，後台設定會覆蓋環境變數。

### 已通過的測試

- 伺服器 API（檢舉、封鎖、刪除帳號、停權、管理後台、字詞過濾、法律頁面）：47 / 47 通過。
- 推播（加密、VAPID、暱稱、未讀數、群組、靜音、隱私模式、封鎖、410 清除）：15 / 15 通過。
- Service Worker：前景不跳通知、背景顯示通知、點通知開啟聊天室，通過。
- 瀏覽器端對端（桌機與手機）：聊天、圈子、網絡圖、搜尋、檢舉、封鎖、後台、停權，通過，無 JS 錯誤。
- 舊資料庫升級（角色欄位、圈子顏色）：通過。


## 三項設計原則

這三項原則是後續所有新功能的共同前提。

### 1. 避免 AI 味：風格由使用者自己選

> 2026-12-10 更新：介面改成三種風格可切換，**預設是「清爽」**（系統黑體、冷灰底、深色導覽列、實心氣泡，像 iOS 原生 App），另有「霓光」（第一版的霓虹毛玻璃）與「紙本」（下面描述的紙本文具風）。左側欄的調色盤按鈕一鍵切換，設定頁「外觀 → 介面風格」也能選；三種風格共用七組配色，預設「紫藍」，與霓光鏈 Icon 一致。下面的紙本設計語言保留給「紙本」風格與便條卡、印章類的新功能使用；新功能做的時候，三種風格都要能正常顯示。


- 顏色：米白紙張底、墨黑文字，只用一個朱紅當重點色。配色共 6 個傳統單色：朱、藍、松、柿、藤、墨。
- 字體：標題用明體。
- 版面：平面版面，用細線分隔；拿掉紫藍漸層、毛玻璃、發光陰影、極光背景和裝飾用的 emoji。
- 圈子顯示成「印章」，也就是名稱的第一個字。階段 6 當時的 App 圖示是朱紅印章，2026-12-10 已改定案為紫藍霓光鏈，見「Icon 與命名定案」一節。
- 深色模式：暖黑色的墨色調。
- 舊資料：舊的鮮豔圈子顏色會自動換成新的配色。

落實到新功能上的具體做法：

- 用紙，不用光。交辦的東西長得像一張便條紙或手帳頁，不是 AI 卡片；上面有細線，日期用明體大字，重點用朱紅筆圈起來。
- 用蓋章，不用自動完成。需要確認的動作做成印章按鈕（確認加入、修改、丟棄），蓋了章才算數。
- 來源要看得見。卡片上寫清楚來自哪個群組、誰說的，並附原文引用，像剪下來貼上去的紙條；理由攤開寫，不只寫「AI 建議」。
- 待辦就是待辦。用方框加打勾、紅筆劃線，不用進度環和彩色徽章。
- 每日摘要做成今日手帳：一頁紙從早到晚列出，不做成聊天對話。
- AI 的角色像一個安靜的秘書，把紙條整理好放在桌上等使用者蓋章，而不是一直發光、一直想聊天的助手。

### 2. 伴日是選配，不是必要

- 有的人可能不用伴日，所以 Lian 的所有功能都必須能在 Lian 內獨立運作，包括自己的行事曆、待辦與帳本。
- 有裝伴日的人，再自己選擇要不要同步過去；沒裝的人功能一個都不少。
- 串連一律由使用者主動按一下才送出，不在背後自動把群組對話送給 AI。這同時符合 Lian「資料在自己伺服器」的定位，以及伴日使用 AI 前先徵求同意的做法。

### 3. 網頁版與 App 版功能一致

同一份前端共用，改一次兩邊一起改。細節見後面「網頁版與 App 版並行」一節。

## 與伴日的串連（只做 Lian 端，伴日不改）

串連的核心想法是：聊天裡講好的事，變成行程和待辦，不要沉下去。以下五項都已做成可點的原型並確認，伴日本身不做任何修改。

### 1. 訊息一鍵交給伴日

- 在 Lian 長按一則訊息，選單出現「交給伴日」，可選類型：行程、待辦、提醒、等待回覆。
- 送出內容帶著時間、群組與說話的人，伴日那邊再讓使用者確認。
- 確認畫面是一張「待確認」便條卡：有膠帶、類型印章、時間地點、準備事項方框，附來源與原文剪貼；可以先修改或丟棄。
- 按「確認送交」會蓋上「伴日收訖」印，聊天室裡留一張已交辦的小紙條，旁邊有送交紀錄。
- 實作順序：先用分享連結加結構化文字跑起來，之後再做真正的 API 對接。

### 2. 群組活動邀請卡

- 在群組裡開活動，做成一張邀請函：日期、地點、議程，出席者用印章排好。
- 點「蓋章參加」會蓋上參加印、把自己的印章加進出席名單。
- 可同步到伴日的共用行事曆；伴日再幫每個人留移動時間、發開始前提醒。
- 適用場景：學會年會、研究室會議、兩個小孩的學校活動。
- 原型中，蓋章參加後，今日手帳裡對應的待辦會跟著打勾。

### 3. 等待回覆與準備事項追蹤

- 在 Lian 問了別人一件事、對方還沒回，會變成一張等待回覆卡；可以按「提醒一下」，收到回覆後蓋章結案。
- 群組裡決定的事，變成有負責人與到期日的準備清單，在群組裡打勾大家都看得到，進度即時更新。
- 若有伴日，可接上伴日的等待回覆追蹤，以及行程前 7、3、1 天的準備事項檢查提醒。

### 4. 語音與照片轉交辦

- 群組裡的語音訊息、海報照片、公文截圖，都能跟文字訊息一樣長按「交給伴日」。
- 語音先轉文字，照片走辨識，抓出日期與期限帶進便條，不用跳出去重打一次。
- 註：原型裡的語音播放是模擬的（跑進度條與轉文字示範流程），不是真的錄音。

### 5. 每日手帳摘要

- 每天一頁紙，列出今天的行程、可打勾的待辦，以及要等誰回覆。
- 不用進伴日，在 Lian 內就能看完；有伴日的人可再同步。


## 貼圖與主題

以下三項已加進同一個原型確認。照片做貼圖與主題切換已落實到正式版，AI 貼圖仍是原型。

### 1. 照片做貼圖（已完成）

- 正式版做法：貼圖面板「貼圖」分頁最前面的「照片做貼圖」，或在聊天裡的圖片上長按（右鍵）選「做成貼圖」。別人傳來的自製貼圖可長按「加入我的貼圖」。「我的貼圖」右上角「編輯」可刪除。
- 輸出 512×512（WebP，不支援時用 PNG），存在自己的伺服器；每人最多 300 張，刪除帳號時一起刪除。

原型規劃：


- 入口：輸入列的相機，或貼圖面板的「照片做貼圖」。可以拍照、選照片，或用範例照片試流程。
- 裁切：裁切框內可拖曳移動、拉滑桿縮放；形狀可選方形、圓角、圓形，可加白邊。
- 裁好存進「我的貼圖」（自己的貼圖包），之後直接貼到聊天室。
- 技術：網頁與 App 都用 canvas 裁切，邏輯同一份。

### 2. 文字自動生成 AI 貼圖（自己接 API）

- 打一句話，選風格（原型提供可愛、線條、像素、水彩四種），生成 4 張，挑一張存起來用。
- 設定面板可填自己的 API：網址、API Key、模型，採 OpenAI 相容格式。
- API 在伺服器端接一次，網頁與 App 共用，金鑰不要放在 App 裡。
- 沒填 API 時，原型先用示範圖跑流程並標明是示範；正式使用要填自己的 API。

### 3. 主題切換（已完成，三種風格）

- 「清爽」（預設）：系統黑體、冷灰底、白色卡片、深色導覽列、主色實心氣泡。
- 「霓光」：第一版的風格，極光背景、毛玻璃浮動島嶼、漸層按鈕與發光陰影、圓潤氣泡。
- 「紙本」：米白紙張、墨色文字、明體標題、印章式圈子。
- 左側欄的調色盤按鈕一鍵輪流切換；設定頁「外觀 → 介面風格」也能直接選。每種風格都有淺色與深色模式，七組配色共用。
- 實作：三份獨立樣式表（`style.css`、`theme-neon.css`、`theme-paper.css`），切換時直接換掉；`theme-boot.js` 在畫面出來前先套用，不會閃一下。網頁與 App 共用同一份。

## 通訊軟體目前沒有的六項功能

這六項是 Lian 的差異化方向。中央伺服器型的通訊軟體靠廣告與留住人賺錢，不會讓使用者把人脈帶走，也不會幫忙把聊天變成有責任的紀錄；Lian 資料在使用者手上，正好可以反過來做。六項都已加進同一個原型確認，全部用 Lian 自己的紀錄運作，不依賴伴日；原型中有「伴日同步是選配」開關，預設關閉，打開後各功能才多顯示同步說明。

### 1. 承諾帳本

- 聊天裡講好的事不只變待辦，還記成一本帳：誰承諾、什麼時候、到期日、兌現狀態，全部留底。
- 出處像學術引用一樣標〔1〕〔2〕，點「引用」就把出處寫進輸入框。
- 長按訊息的選單多一個「記入承諾帳本」。
- 適用：學會開會、研究室分工、家裡說好誰接小孩。LINE 只有置頂與收回，沒有「誰說了要做」的帳本。

### 2. 人脈介紹鏈

- 建立在既有的人脈網絡圖上：想認識某個人，系統指出中間要經過誰。
- 每一站的中間人都要蓋章同意，才往下走下一步介紹。
- 與 LinkedIn 介紹的差別：完全私密，資料不離開自己的 NAS。

### 3. 關係保鮮提醒

- 根據自己的互動紀錄，提醒哪個圈子裡的人很久沒聯絡，並附一句建議開頭。
- 點「傳這句過去」會真的送進聊天室，該人的未聯絡天數歸零。
- 不是演算法推播，是使用者自己的人脈在提醒自己。適合同時要顧教授、學會秘書長與爸爸三種圈子的使用情境。

### 4. 群組議程模式

- 把一個群組切換成開會模式：有議程、計時、發言順序。
- 議程可逐步推進，成員可投同意與反對。
- 結束會議時蓋章產出一份決議：誰同意、誰反對、待辦是什麼，並對應到承諾帳本的編號。

### 5. 共同記憶年鑑

- 家庭群組、學會群組裡的照片與重要訊息，自動排成一年的時間軸。
- 可依群組切換篩選（例如學會、家庭），有雙頁排版預覽。
- 年底可以印成一本紙本年鑑，接續紙本文具風：小孩的成長、學會的年度活動，都變成可以留著的東西。

### 6. 跨伺服器聯邦

- 帳號、圈子與人脈在自己的 NAS 上，不在平台手上；換伺服器、換網域，人還在、群組還在。
- 地址形式像 Email；與朋友或學會的另一台 Lian 伺服器連線，需要雙向同意。
- 原型可模擬換網域後，成員與群組都不變。


## 網頁版與 App 版並行

結論：可以，而且這正是目前架構最適合的做法。上架後仍維持網頁版，兩邊功能一樣。

Lian 本來就是同一套東西：後端是 `server.js`，前端是 `public/` 的原生 JS PWA。Capacitor 只是把同一份網頁包進 iOS 的殼裡，前端寫一次，後面加一層判斷：是網頁就走 Web Push 與瀏覽器檔案選擇，是 App 就走 Capacitor 的推播與相機外掛，其他功能不用分叉。

### 幾乎完全一樣

- 聊天、群組、搜尋、回覆、反應、置頂、編輯、收回。
- 圈子、人脈卡、網絡圖。
- 交給伴日、活動邀請卡、等待回覆、準備清單、今日手帳。
- 六項差異化功能（承諾帳本、介紹鏈、關係保鮮、議程模式、年鑑、聯邦）。
- 照片裁切做貼圖：兩邊都用 canvas 裁，邏輯同一份。
- 文字生成 AI 貼圖：API 在伺服器端接一次，兩邊都用得到。
- 主題切換：清爽、霓光、紙本三份樣式表，兩邊共用。

### 一定要分開處理的三件事

| 項目 | 網頁版 | iOS App 版 |
|---|---|---|
| 推播 | Web Push | APNs（WebView 裡 Web Push 不能用）。伺服器同時存瀏覽器推播訂閱與 App 的 device token，發送時看對方用哪一邊 |
| 拍照、相簿、檔案 | 拖曳、上傳、Ctrl+V 貼上 | 另外要相機、麥克風、相簿權限，並處理安全區域與鍵盤遮住輸入框 |
| 更新方式 | 改完部署就生效 | 殼改了要重新送審；內容走打包好的版本送 TestFlight 較穩，遠端載入更新快但 Apple 審查較嚴格 |

維護成本主要多在推播要測兩條路、iOS 要多測真機，不需要維護兩套聊天功能。

### 上架方向（階段 4 已決定）

- iOS：用 Capacitor 包成原生 App 上架 App Store，推播改用 APNs。
- Android：暫時維持 PWA，不上 Google Play。新的個人開發者帳號要找 12 位測試者連續測 14 天，太麻煩；之後也可以從 NAS 直接提供 APK 下載。
- 伺服器：只連自己的伺服器，用邀請碼註冊。

## Icon 與命名定案（2026-12-10）

- **Icon 定案並已套用：第二款「紫藍霓光鏈」。** 已輸出成網頁 favicon、PWA 圖示（192／512）、Apple 主畫面圖示，以及 iOS App 的 1024 滿版圖示和深色啟動畫面。 紫藍漸層的鏈結圖形，發光、現代科技感，不用紙本風、不用印章。之後輸出 App Store、PWA 與網站 favicon 時都以這一款為準，取代階段 6 的朱紅印章 Icon。改名為 Lian 連之後，鏈結圖形與「連」的意思仍然相符，Icon 不需要重做；只有圖形旁邊或商店頁面上的文字標示改成新名。
- **新名定案（2026-12-10，取代 LinkUp／連起來）：英文 `Lian`、中文 `連`，對外顯示寫法 `Lian 連`。**
  - Lian 就是「連」的拼音，四個字母、一個字，簡單好記、好拼、念一次就記得住，這正是改名的原因：先前的 LinkUp 太長，而且在 App Store 高度重複（見下一節的歷史查詢）。
  - 英文與中文講的是同一個字，不用另外翻譯，也不用再解釋名字是什麼意思。
- 舊名 LinkUp／連起來即日起只作歷史紀錄與備案，不再是對外名稱；若 `Lian 連` 在 App Store Connect 實際登記時已被占用，備案依序是 `Lian 連 — 自架通訊`、再退回組合名 `LinkUp 連起來`。
- 介面主題不受這次定案影響：清爽、霓光、紙本三種風格可切換，Icon 統一用霓光鏈這一款，不隨風格切換。

## 名稱重複查詢結果（2026-12-10）

查詢範圍：公開網路搜尋 App Store、Google Play 與產品官網，查詢日 2026-12-10，包含舊名 LinkUp 的查詢與新名 Lian 的深查。這是上架前的初步名稱檢查，不是正式商標檢索，也不保證 Apple 最終核准；正式送審前仍要在 App Store Connect 實際建立 App 時確認名稱是否可登記，並建議另查台灣智慧財產局商標檢索系統。

### 結論：新名 Lian 連

| 名稱 | 結果 | 風險 |
|---|---|---|
| 英文 `Lian`（完全相同） | **未找到同名的通訊 App。** 本次深查沒有找到名稱就叫 Lian 的訊息／社交 App；最接近的名稱是 Liao、Lia、Liyan、LianWan，都不是通訊軟體（見下） | 低至中（以本次搜尋為限）：完全同名這一關比 LinkUp 乾淨很多，但還要過下面兩關 |
| `LianChat`（近似名＋同定位） | **已存在，而且定位非常接近。** [LianChat](https://lianchat.app/) 自稱 “Private, self-hosted communication”，官網標語是 “Your conversations, your terms. Your connections, your servers.”，同樣是自架、私人通訊 | **本名最大的風險。** 名字只差一個 Chat、定位幾乎重疊，使用者與審查都可能混淆；而且 LianChat 宣稱有端對端加密，本 App 目前沒有，文案絕對不能讓人誤以為兩者有關或功能相同 |
| 與 `LINE` 的發音與搜尋干擾 | Lian 與 LINE 發音相近；實際搜尋 “Lian” 時，結果幾乎被 LINE 的 App Store 頁面佔滿 | 中：口頭推薦時可能被聽成 LINE，App Store 搜尋 Lian 也很難直接找到本 App；要用中文「連」、副標題與 Icon 一起建立辨識，不能只靠英文名被搜到 |
| 中文 `連`（單字） | 未找到以單字「連」為名的通訊 App；但單字太通用，商標與搜尋都不可能只靠它 | 中：中文名的作用是輔助辨識與口碑（「連」很好講），正式登記仍以組合 `Lian 連` 為準 |

### Lian 深查：近似名與兩個真正的風險

名稱接近、但不是通訊軟體的 App（節錄）：

- [Liao AI](https://apps.apple.com/in/app/liao-ai/id6807252559)：Education，學中文口說的 AI 對話 App，名字只差一個字母 o，不是通訊軟體。
- [Lia Labs](https://apps.apple.com/us/app/lia-labs/id6739617523)：Utilities，Web3 獎勵 App，名稱是 Lia，不是 Lian。
- [Liyan: Muslim Marriage Coach](https://appshunter.io/ios/app/liyan-muslim-marriage-coach/id6813687535)：婚姻輔導 App，名稱是 Liyan，不是通訊軟體。
- [LianWan: Party Games Pack](https://apps.apple.com/ca/app/lianwan-party-games-pack/id6746756275?platform=ipad)：Trivia 派對遊戲包，名稱是 LianWan，與通訊無關。

真正的風險只有兩個：

1. **[LianChat](https://lianchat.app/)**：私人、自架通訊產品，官網寫 “Private, self-hosted communication” 與 “Your conversations, your terms. Your connections, your servers.”，並宣稱端對端加密、原生三平台。這是與本 App 定位最接近的既有產品，名字又只差一個字。應對方式：對外一律用組合名 `Lian 連` 加副標題「資料在自己伺服器的私人通訊」、用定案的霓光鏈 Icon 建立區別，文案中不使用與對方相同的標語，也不宣稱端對端加密。
2. **[LINE](https://apps.apple.com/us/app/line/id443904275?l=en-US)**：Lian 發音與 LINE 相近，搜尋 “Lian” 時結果被 LINE 佔滿，搜尋能見度先天吃虧。應對方式：推廣時中英一起講（「Lian，連起來那個連」）、給使用者直接連結或 QR Code，不要期待使用者靠搜尋英文名找到。

### 歷史查詢：舊名 LinkUp／連起來（2026-12-10，同日稍早）

改名前的查詢結果保留在此，作為改名的依據：

| 名稱 | 結果 | 風險 |
|---|---|---|
| 英文 `LinkUp` | **高度重複。** App Store 與 Google Play 都有多款同名或幾乎同名 App，且好幾款就在 Social Networking 類別 | 高：搜尋會被稀釋、使用者容易下載錯，單獨用 `LinkUp` 當 App 名稱很可能已被占用 |
| 中文 `連起來` | **未找到同名 App。** 本次搜尋沒有找到以「連起來」為 App 名稱的上架 App，出現的只是名稱或說明裡含有「連起來」字樣的遊戲等不相關結果 | 低（以本次搜尋為限） |
| 組合 `LinkUp 連起來` | 本次搜尋未找到相同組合 | 已降為備案名稱 |

英文 LinkUp 已找到的同名／近似名 App（節錄）：

- [LinkUp – Meetup Finder](https://apps.apple.com/ng/app/linkup-meetup-finder/id6824801191)：Social Networking，賣家 RAFAEL CESAR OLIVEIRA，主打地圖找聚會、站內訊息。與本 App 同類別，混淆風險最高的一款。
- [Link Up AI](https://apps.apple.com/us/app/link-up-ai/id6792370943)：Social Networking，賣家 EDR LLC，主打群組約時間見面。
- [Linkup: Meet New People, IRL.](https://apps.apple.com/us/app/linkup-meet-new-people-irl/id1641118100)：Social Networking，賣家 Linkup Social Ltd，主打認識新朋友與在地活動。
- [Linkup: Networking Reimagined](https://apps.apple.com/us/app/linkup-networking-reimagined/id6754034659?platform=mac)：Productivity，賣家 Spice Block Inc，主打活動場合交換聯絡資訊、QR Code 名片。
- [LinkUp Athletics](https://apps.apple.com/us/app/linkup-athletics/id6773773504)：Sports，賣家 LinkUp Athletics LLC。
- [Recent Contacts - LinkUp](https://apps.apple.com/us/app/recent-contacts-linkup/id6584519416?platform=mac)：Utilities，主打最近聯絡人整理。
- Google Play 另有 [LINKUP - Group Dating & Meetup](https://play.google.com/store/apps/details?id=com.app.yeopteible) 與 [LinkUp Network](https://play.google.com/store/apps/details?id=no.linkutvikling.hive&hl=en-us&gl=us)（主打公司、社團、組織的內部溝通、頻道、群組聊天與活動）。

### 對上架的實際影響

- 送審前三件事：(1) 在 App Store Connect 建立 App 時以 `Lian 連` 試登記，確認名稱可用；(2) 到智慧財產局商標檢索系統查「Lian」與「連」在第 9 類（軟體）與第 38 類（通訊服務），並留意 LianChat 是否有商標或上架紀錄；(3) 若 `Lian 連` 已被占用，備案依序是 `Lian 連 — 自架通訊`、`LinkUp 連起來`。
- 分類若選 Social Networking，截圖與副標題必須第一眼講清楚「自架伺服器、邀請制、私人通訊」，並與 LianChat 做出區別：不抄對方標語、不宣稱端對端加密。
- Bundle ID 不要用已被他人使用的字串，也不要用 `lianchat` 相關字串；用自己網域反寫即可，名稱重複不影響 Bundle ID。

## App Store 上架文案（可直接貼上）

以下文案已依新名 Lian 連改寫。撰寫原則：依目前已完成與已確認的功能撰寫，不宣稱端對端加密，不宣稱尚未完成的聯邦等功能已上線，也不使用近似產品 LianChat 的標語（“Your conversations, your terms” 等），避免混淆。原型已確認但尚未落實到正式版的功能（承諾帳本、AI 貼圖等），送審時若該版本還沒有，就先不要寫進該版的「新功能」欄位，等功能真的進版再更新文案。

### 基本欄位

| 欄位 | 英文版 | 繁體中文版 |
|---|---|---|
| App 名稱（30 字元內） | Lian 連 | Lian 連 |
| 副標題（30 字元內） | Private chat on your server | 資料在自己伺服器的私人通訊 |
| 主要類別 | Social Networking（社交） | 社交 |
| 次要類別 | Productivity（生產力） | 生產力 |
| 價格 | Free（免費） | 免費 |
| 年齡分級建議 | 依問卷如實填寫；含使用者生成內容、訊息與社交功能，通常會落在 12+ 或更高，以 App Store Connect 問卷結果為準 | 同左 |

### 宣傳文字 Promotional Text（170 字元內，可隨時改不用送審）

繁體中文：

> Lian 連：聊天資料不放在別人的平台，放在你自己的 NAS 或 VPS。邀請制加入、圈子整理人脈，家人、學會與團隊用同一個安心的聊天室。

英文：

> Lian keeps your chats on your own NAS or VPS — not on someone else's platform. Invite-only, circles for your people, one calm place for family, societies and teams.

### 說明 Description（繁體中文版）

> Lian 連，是一款自架的私人通訊 App。Lian 就是「連」的拼音：把重要的人連在一起，資料留在自己手上。
>
> 一般通訊軟體把你的聊天、人脈與照片放在平台的伺服器上。Lian 相反：伺服器由你自己架設，可以是家裡的 Synology NAS，也可以是 VPS，資料存在你自己的機器裡，不經過第三方平台。用邀請碼註冊，只連你自己的伺服器，只跟你邀請的人說話。
>
> 【聊天與群組】
> 一對一聊天、群組與「我的筆記」；文字、圖片、影片、語音、檔案與貼圖都可傳送，支援回覆引用、表情反應、轉傳、置頂、編輯與收回。全域與聊天室內搜尋，點結果直接跳到那則訊息。
>
> 【圈子與人脈】
> 用「圈子」整理人：家人、同事、社團、專案，同一個人可以同時在多個圈子。人脈卡記下只有你看得到的暱稱、公司、在哪認識、標籤與備註；互動式網絡圖，讓你一眼看清人與人的關係。
>
> 【把說好的事留下來】
> 群組活動邀請、等待回覆追蹤、準備事項清單與每日手帳，讓聊天裡講好的事不會沉下去。照片可以裁切做成自己的貼圖，也可切換清爽、霓光、紙本三種介面風格。
>
> 【安全與管理】
> 訊息與使用者檢舉、封鎖、帳號刪除、管理後台與不當字詞過濾一應俱全。被封鎖的人不能再傳一對一訊息，檢舉會保存證據快照，不怕對方事後收回。
>
> 【重要說明】
> Lian 需要連線到你自己或你所屬團體架設的 Lian 伺服器，沒有伺服器就無法註冊使用。本 App 目前沒有端對端加密，傳輸與儲存方式請見隱私權政策。請妥善備份伺服器上的資料。
>
> 把重要的人連在一起；把自己的資料，留在自己手上。

### Description（English）

> Lian is a self-hosted private messaging app.
>
> Most messengers keep your chats, contacts and photos on the platform's servers. Lian works the other way round: you run the server yourself — on a Synology NAS at home or on a VPS — and your data stays on your own machine, not on a third-party platform. Registration is invite-only, the app only connects to your server, and you only talk to people you invite.
>
> CHAT AND GROUPS
> One-to-one chats, groups and personal notes, with text, photos, video, voice messages, files and stickers. Replies, reactions, forwarding, pinning, editing and recall, plus global and in-chat search that jumps straight to the message.
>
> CIRCLES AND PEOPLE
> Organise people into Circles — family, colleagues, clubs and projects — with the same person in as many circles as you need. Private contact cards hold your own nickname, company, where you met, tags and notes, and an interactive network graph shows how people connect.
>
> PLANS THAT DON'T GET BURIED
> Group event invitations, waiting-for-reply tracking, preparation checklists and a daily ledger keep the things agreed in chat from sinking out of sight. Turn your own photos into cropped stickers, and switch between clean, neon and paper-stationery styles.
>
> SAFETY AND ADMIN
> Reporting and blocking for messages and users, account deletion, an admin console and word filtering. Blocked users can't message you directly, and reports keep an evidence snapshot even if a message is later recalled.
>
> PLEASE NOTE
> Lian requires a Lian server run by you or your organisation; without a server you cannot register or use the app. Lian does not currently offer end-to-end encryption — see the Privacy Policy for how data is transmitted and stored, and keep backups of your server data.
>
> Connect the people who matter — and keep your data in your own hands.

### 關鍵字 Keywords（100 字元內，逗號分隔，不要重複名稱裡的字）

繁體中文／英文混合版（貼進 App Store Connect 的在地化關鍵字欄位）：

> 自架通訊,私人聊天,NAS,邀請制,群組,圈子,人脈,學會,家庭群組,self-hosted,messenger,private chat

注意：關鍵字不要放競品名（LINE、WhatsApp 等），不要放近似產品名（LianChat），也不要重複 App 名稱已有的 Lian、連，以免浪費字元。

### 支援與政策網址

| 欄位 | 填法 |
|---|---|
| 隱私權政策 URL | `https://你的網域/privacy.html`（送審前換成實際網域，下同） |
| 支援 URL | 指向自己架設的支援／聯絡頁，至少要有聯絡信箱；不要留空白頁 |
| 行銷 URL（選填） | Lian 介紹頁或部署說明頁 |
| 版權 | 填營運者名稱，與管理後台的 `OPERATOR_NAME` 一致 |

### 隱私標籤申報提示（依現況如實填）

- 伺服器是使用者自架的，但 App 仍會處理帳號、訊息內容、照片／檔案、推播權杖等資料，申報時以「App 功能所需、與使用者身分連結」為原則填寫，不要勾「不收集資料」。
- 目前沒有端對端加密、沒有廣告、沒有第三方追蹤：不要申報廣告追蹤用途，也不要在文案裡寫「加密聊天」。
- 若日後在伺服器端接自己設定的 AI 貼圖 API，要在該版本更新隱私標籤與政策頁，說明哪些文字會送到該 API。

### App Review 審查備註（貼進 App Review Information）

> Lian is a self-hosted messenger. The app only connects to a server run by the user or their organisation; it does not connect to any public Lian service.
>
> For review, please use the demo server and test account below:
> Server: [送審前填實際測試伺服器網址]
> Account: [送審前填測試帳號]
> Password: [送審前填測試密碼]
>
> User-generated content safety (Guideline 1.2): Report is available by long-pressing any message and from each user's profile (7 reasons, with an option to block at the same time). Blocked users cannot send direct messages. Account deletion is in Settings and permanently deletes the account and its data. The operator's contact details are shown in the app and on the Terms page.

中文提醒：測試伺服器要能從 Apple 審查網路連上、審查期間保持開機，測試帳號裡先放一個群組、一則可檢舉的訊息與一張活動邀請卡，審查人員才找得到檢舉與封鎖的位置。

### 截圖文案建議（依上架順序）

1. 聊天室主畫面 —「聊天，資料在自己的伺服器」
2. 圈子與網絡圖 —「用人脈圈子找人，不用滑清單」
3. 群組活動邀請卡 —「群組活動，一張邀請卡講清楚」
4. 承諾／待辦與今日手帳 —「說好的事，不會沉下去」
5. 照片裁切貼圖 —「自己的照片，做成自己的貼圖」
6. 檢舉／封鎖與設定 —「檢舉、封鎖、刪帳號，都做得到」
7. 風格切換 —「清爽、霓光、紙本，三種風格自己選」

截圖要用定案的霓光鏈 Icon 與實際 App 畫面，不要放原型圖冒充正式畫面。

### 版本資訊模板

- 版本號：第一版建議 `1.0`
- 此版本的新功能（第一版可寫）：「Lian 連第一版：自架伺服器私人通訊、群組、圈子與人脈網絡圖、活動邀請與待辦追蹤、照片貼圖與三種介面風格切換。」

## 尚未開始與待驗證

### 第 7 步：iOS App 打包（程式已完成，待在 Mac 上建置）

- 已完成：
  - `mobile/` 的 Capacitor 9 iOS 專案。
  - 伺服器的 APNs 推播（`.p8` 金鑰）。
  - App 端註冊 token、圖示未讀數、點通知開聊天室、下載用系統預覽。
  - 相機、麥克風、相簿的權限說明，以及離線頁。
- 測試：Apple 推播 21/21、App 模式 17/17 通過（用模擬的 Apple 伺服器和 Capacitor 外掛測試）。
- 待做：
  - 在 Mac 上用 Xcode 建置，並設定簽署。
  - 建立 APNs 金鑰並設定伺服器的 `APNS_*` 環境變數。
  - 真機測試。
  - 步驟見 `mobile/README.md`。
- 之後可再加：Face ID 鎖定、系統分享選單。

### 第 8 步：送審上架

1. 先在 App Store Connect 建立 App，用 TestFlight 內部測試。
2. 準備截圖、說明、隱私標籤，隱私權政策網址填 `https://你的網域/privacy.html`。
3. 提供審查用的測試帳號，並說明檢舉和封鎖的位置（規範 1.2）。
4. 如果只想給家人朋友用，可以考慮 Apple 的「不公開發佈」。

### 上架前要先做

- 在 compose 檔或管理後台填好 `CONTACT_EMAIL`、`OPERATOR_NAME`、`VAPID_SUBJECT`。
- 架好後第一個註冊，讓自己成為管理員。
- 備份 `data/` 資料夾，裡面的 `vapid.json` 金鑰也要一起備份。

### 還沒驗證

- 用真的手機接收推播（iPhone 和 Android）。
- 實際部署到 Synology NAS 和 Cloudflare Tunnel。
- 在 Mac 和 iPhone 上看「紙本」風格明體的實際效果（測試環境沒有中文明體字型）。
- iOS App 實際在 Xcode 建置與真機推播。

### 已知取捨

- 沒有端對端加密：已在隱私權政策如實說明，對 Apple 審查沒問題，但對「取代 LINE、自架、資料在自己手上」的定位來說，是使用者最可能問的一點。
- 與伴日的串連必須是使用者主動送出，不能在背後自動傳送整個群組對話。

## 功能狀態總表

| 類別 | 功能 | 狀態 |
|---|---|---|
| 基礎 | 聊天、群組、檔案、搜尋、我的筆記 | 已完成 |
| 基礎 | 圈子、人脈卡、網絡圖 | 已完成 |
| 基礎 | Web Push 推播 | 已完成，待真機驗證 |
| 基礎 | iOS 原生推播（APNs） | 已完成，待真機驗證 |
| 基礎 | 刪除帳號、檢舉、封鎖、管理後台、法律頁面 | 已完成 |
| 介面 | 清爽風（預設）、霓光風、紙本風 | 已完成 |
| 串連 | 訊息交給伴日（便條卡確認、蓋章） | 原型已確認 |
| 串連 | 群組活動邀請卡 | 原型已確認 |
| 串連 | 等待回覆／準備事項追蹤 | 原型已確認 |
| 串連 | 語音／照片轉交辦 | 原型已確認（語音播放為模擬） |
| 串連 | 每日手帳摘要 | 原型已確認 |
| 貼圖 | 照片裁切做貼圖 | 已完成 |
| 貼圖 | 文字生成 AI 貼圖（自接 API） | 原型已確認，未填 API 時為示範圖 |
| 介面 | 風格一鍵切換（清爽／霓光／紙本） | 已完成 |
| 差異化 | 承諾帳本 | 原型已確認 |
| 差異化 | 人脈介紹鏈 | 原型已確認 |
| 差異化 | 關係保鮮提醒 | 原型已確認 |
| 差異化 | 群組議程模式 | 原型已確認 |
| 差異化 | 共同記憶年鑑 | 原型已確認 |
| 差異化 | 跨伺服器聯邦 | 原型已確認 |
| 上架 | iOS 打包（Capacitor + APNs） | 程式完成，待 Mac 建置與真機測試 |
| 上架 | TestFlight 送審 | 尚未開始 |
| 品牌 | Icon 定案（紫藍霓光鏈，不用紙本風） | 已定案並套用到網頁、PWA、iOS App（2026-12-10） |
| 品牌 | 名稱 Lian／連 | 已定案，程式與畫面已改名（2026-12-10，取代 LinkUp／連起來）；未找到同名通訊 App，但有近似同定位產品 LianChat、且搜尋會被 LINE 干擾，送審前仍須試登記與查商標 |
| 上架 | App Store 文案（名稱、副標題、說明、關鍵字、審查備註） | 已寫入本文件，網址與測試帳號待填實際資料 |

## 建議的下一步順序

1. 先確認新名可用：在 App Store Connect 以 `Lian 連` 試登記，並查智慧財產局商標第 9、38 類（留意 LianChat）。程式裡看得到的名稱和 Bundle ID 已改成 Lian；`linkup.db` 等內部識別字暫留，之後要改時再一併處理舊資料搬移。
2. 補真機驗證：iPhone 與 Android 的真實推播、Synology NAS 加 Cloudflare Tunnel 的實際部署、明體在 Mac／iPhone 上的效果。
3. 在 Mac 上建置第 7 步已寫好的 iOS App（`mobile/README.md`），讓家人朋友能透過 TestFlight 真正使用。
4. 把已確認的原型落實到正式程式碼，優先序建議：訊息交給伴日與承諾帳本（學會與研究室馬上用得到），再來是邀請卡、等待回覆／準備清單、貼圖與主題切換，最後是介紹鏈、關係保鮮、議程模式、年鑑與聯邦。
5. 第 8 步送審上架，準備截圖、說明、隱私標籤與審查用測試帳號。
