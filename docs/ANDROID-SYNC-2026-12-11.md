# Android 同步清單（2026-12-10 ～ 12-11 的變更）

這份文件給 Android 版開發同步用：列出昨天到今天網頁版和 iOS 版改了什麼，以及 Android 這邊要做或要確認的事。

**前提**：App 是 Capacitor 外殼，畫面從 `https://chat.drjack.store` 載入（`mobile/lian.config.json`）。
所以 `public/` 的網頁改動已經部署到 NAS，Android App **不用重新打包就會生效**。
只有原生外掛（Java）才需要改程式、重新打包。

目前線上版本：`shared.css?v=26`、`native.js?v=25`、`i18n.js?v=25`、`calls.js?v=25`、Service Worker 快取 `lian-v26`。

---

## 一、要做：原生檔案下載／分享外掛 `LianFiles`（新增，必做）

**問題**：在聊天裡點照片、影片或檔案的「下載」，原本會開系統瀏覽器。WebView 不支援 `<a download>`。
**改法**：新增原生外掛 `LianFiles`，下載到 App 暫存區後直接開系統分享選單（存到相簿／雲端硬碟、傳給其他 App）。
iOS 版已完成，並在模擬器測過：PDF 可「儲存到檔案」，照片可「儲存影像」。

### 介面（iOS / Android 必須一致）

```js
Capacitor.Plugins.LianFiles.share({ url, name })
// url：完整的 http(s) 網址（例如 https://chat.drjack.store/uploads/<32hex>.jpg）
// name：分享時顯示的檔名（例如「花蓮行程.pdf」）
// 成功 → resolve { completed: boolean }（使用者是否真的分享或儲存了）
// 失敗 → reject，訊息直接顯示成 toast（例如「網址無效」「下載失敗」）
```

`/uploads/` 的檔案不需要登入就能下載（網址是不可猜的亂碼），所以原生端直接用網址下載即可，不用帶 cookie 或 token。

### 網頁端（已部署，不用改）

`public/native.js` 會攔截所有 `a[download]` 和 `a[href^="/uploads/"]` 的點擊：

- 有 `LianFiles` 外掛：呼叫 `share()`，超過 0.4 秒還沒好會顯示「下載中…」，同時只處理一個下載。
- 沒有 `LianFiles` 外掛（舊版 App）：退回原本的 `Browser.open()`。所以舊版 Android App 不會壞掉，只是還會開瀏覽器。

### Android 這邊已寫好、但**尚未編譯也未測試**（開發 Mac 上沒有 Android SDK）

- 新檔案 `mobile/android/app/src/main/java/com/drjackchang/lian/LianFilesPlugin.java`
  - 在背景執行緒用 `HttpURLConnection` 下載到 `cacheDir/lian-share/<UUID>/<檔名>`
  - 回應的 Content-Type 若是 `application/octet-stream`，改用副檔名猜 MIME（`MimeTypeMap`）
  - 回到 UI 執行緒，用 FileProvider（`${applicationId}.fileprovider`）產生 URI，開 `ACTION_SEND` 選單（加上 `EXTRA_STREAM`、`ClipData`、`FLAG_GRANT_READ_URI_PERMISSION`）
  - `@ActivityCallback shareResult` 會在選單關閉後 resolve `{ completed }`
  - `safeName()` 會去掉 `/ \ : \0`，避免檔名跳出暫存資料夾；名稱最長 200 字元
- `MainActivity.java`：在 `super.onCreate` 之前加了 `registerPlugin(LianFilesPlugin.class);`
- FileProvider 已在 `AndroidManifest.xml`；`res/xml/file_paths.xml` 已有 `<cache-path path="."/>`，不用再加。

### 請 Android 確認

1. `./gradlew assembleDebug` 能編過（`androidx.activity.result.ActivityResult` 和 `@ActivityCallback` 的 import 是否正確）。
2. 在聊天裡點「花蓮行程.pdf」這類**檔案卡片**：出現「下載中…」後跳出分享選單，檔名和類型正確。
3. 點**照片** → 放大檢視 → 右上角下載鍵：分享選單裡有 Google 相簿、雲端硬碟等。
   - 注意：Android 的分享選單通常沒有「存到相簿」這個選項。如果覺得不好用，可以考慮另外加
     `saveToGallery`（用 MediaStore 寫入 `Pictures/Lian`，Android 10 以上不需要權限），兩邊介面一樣即可。
4. 長按訊息 → 選單的「下載」也走同一條路（`public/app.js` 會建立一個 `<a download>` 再點它）。
5. 下載失敗（例如斷網）時只顯示 toast，App 不會當掉。
6. 暫存檔：iOS 在分享選單關閉後就會刪掉；Android 目前沒刪，留在 `cacheDir` 由系統清。如果要一致，可以在 `shareResult` 裡刪掉該 UUID 資料夾。
7. 打包時把 `versionCode` 改成 2（目前是 1）。

---

## 二、要確認：長按訊息與輸入框（網頁 CSS，已上線）

`public/shared.css` 新增兩條規則：

```css
@media (pointer: coarse) {          /* 觸控裝置，Android 也適用 */
  .line, .menu { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
}
@supports (-webkit-touch-callout: none) {   /* 只有 iOS */
  input, textarea, select { font-size: 16px !important; }
}
```

- 第一條：iOS 長按訊息時，系統的拷貝／查詢／翻譯列會蓋住 Lian 的選單，還會選到文字。現在長按只開 Lian 的選單；要複製就用選單裡的「複製」。
- 第二條：iOS 點輸入框時整頁會放大，只影響 iOS。

**請 Android 確認**：

- 長按訊息時只出現 Lian 的選單，沒有系統的文字選取或拷貝列。
- 選單只開一次。Android 長按可能**同時**觸發 `touchstart` 計時器（480ms）和 `contextmenu` 事件（`public/app.js` 約 918–920 行），導致選單閃兩次或位置跳動。如果有，請回報，網頁端再修。

---

## 三、要確認：訊息收回與編輯（原本就有的功能，iOS 已驗證）

- 長按**自己的**訊息 → 選單有「編輯」（只限文字訊息）和「收回」（需確認）。
- 編輯後氣泡加上「(已編輯)」，其他人那邊即時更新。
- 收回後自己看到「你已收回訊息」，其他人看到「對方已收回訊息」，聊天列表顯示「訊息已收回」；伺服器上的內容和附件都會清除。
- **別人的**訊息不會有「編輯」和「收回」。

請在 Android 上跑一次同樣的流程。

---

## 四、要確認：其他昨天上線的網頁修正

| 變更 | Commit | Android 要看什麼 |
|---|---|---|
| 大型 emoji／emoji 貼圖不再壓到下一則訊息 | `67bd372` | 這個問題原本就是 Android 回報的：傳單一個 emoji，確認不會溢出、不會出現橫向捲軸 |
| 視訊通話：連上後自己的小畫面不再變黑；只有前鏡頭會左右鏡像 | `c0302f1` | 視訊通話切換前後鏡頭，確認自己的畫面正常 |
| 移除 AI 製圖（`/api/ai/*` 回 404，貼圖面板只剩「照片做貼圖」） | `aa256ee` | 確認 Android 沒有任何地方還呼叫 AI 功能 |
| 註冊要邀請碼，但可以在後台關掉 | 不需改程式 | 後台：設定 → 管理後台 → 設定 → 註冊 → 邀請碼；清空就能免邀請碼註冊 |
| CSS／JS 加上 `?v=` 版本號 | `cec7491` | Cloudflare 會把 JS／CSS 快取 4 小時，改版時記得一起更新版本號 |

## 五、iOS 這邊做了、Android 可以對照的

- **iOS Build 3**（`66374f4`）：鍵盤和 iPhone Duo 側邊狀態列不再蓋住網頁。
  - 做法：SwiftUI 只忽略上下的安全區域，`capacitor.config.ts` 的 Keyboard `resize: 'none'`。這個設定只影響 iOS。
  - **Android 請確認**：鍵盤打開時輸入框不被蓋住；摺疊機或分割畫面時，左右的系統列不會壓到內容（`MainActivity` 已經用 `EdgeToEdge.enable`）。
- **iOS Build 4**（還沒上傳）：加入 `LianFilesPlugin.swift`。

## 六、不用重做的（Android 專案裡已經有）

- `LianCall` 外掛（聽筒／擴音／藍牙切換、`routeChange`、接近感應關螢幕）：`8e1c2f4`，規格在 `docs/NATIVE-CALLS.md`
- FCM 推播：伺服器 `fcm.js`、`google-services.json`（`ebf52fb`）、通知頻道

---

## Android 回覆（12-11，Windows 開發機）

- `./gradlew assembleDebug` 編譯通過（JDK 21、compileSdk 37），`ActivityResult`／`@ActivityCallback` 的 import 正確。
- `versionCode` 改成 2，`versionName` 改成 1.0.1。
- `LianFilesPlugin` 做了兩個修正：
  - **`completed`**：Android 的分享選單關閉後幾乎都回 `RESULT_CANCELED`，原本的寫法會一直回 `false`。改用 `Intent.createChooser(…, IntentSender)` 的「已選擇目標」回呼判斷，使用者選了某個 App 就回 `true`。
  - **暫存檔**：沒有在選單關閉時刪，因為接收的 App（例如雲端硬碟）可能在選單關閉後才讀檔。改成每次分享前刪掉 1 小時以前的 `cacheDir/lian-share/` 子資料夾。
- 還沒在手機上測：第一節的 2～5 項、第二～五節的確認項目，等裝上新版 APK 後再回報。
- `saveToGallery` 先不做，等實際用過分享選單再決定。
