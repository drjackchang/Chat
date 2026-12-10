# 原生 App 通話外掛 `LianCall`（iOS／Android 共用規格）

網頁版（`public/calls.js`）已經寫好了呼叫端。iOS 和 Android App 只要各自實作一個名叫 **`LianCall`** 的 Capacitor 外掛，通話時就會自動：

- 語音通話預設用**聽筒**，視訊通話預設用**擴音**
- 通話畫面出現「聽筒／擴音／藍牙／耳機」切換鈕
- 語音通話時靠近臉自動關螢幕

在一般瀏覽器裡沒有這個外掛，網頁會維持原本的做法，兩邊互不影響。

## 介面（兩個平台都要一模一樣）

外掛名稱：`LianCall`（網頁用 `Capacitor.Plugins.LianCall` 取得）

| 方法 | 參數 | 回傳 | 什麼時候呼叫 | 要做的事 |
|---|---|---|---|---|
| `start` | `{ video: boolean }` | `{ route }` | 接聽或對方接起、開始建立連線時 | 把音訊切成通話模式。語音 → 聽筒並開啟距離感測器；視訊 → 擴音。回傳實際的路徑 |
| `setRoute` | `{ route: 'earpiece' \| 'speaker' }` | `{ route }` | 使用者按切換鈕 | 切換輸出。有藍牙或耳機時，`earpiece` 可以改走藍牙或耳機，並回傳實際的路徑 |
| `end` | — | — | 通話結束（任何原因） | 恢復一般音訊模式、關閉距離感測器。重複呼叫不能出錯 |

事件 `routeChange`，資料是 `{ route }`：插拔耳機、連上或斷開藍牙時通知網頁，讓按鈕文字跟著變。

`route` 只能是：`'earpiece'`、`'speaker'`、`'bluetooth'`、`'headphones'`。

網頁端的保證：
- `start` 每通電話只呼叫一次。
- `end` 一定會在通話結束時呼叫。
- 呼叫失敗時網頁會忽略，不會影響通話本身。

## iOS 實作重點（Mac mini 那邊）

- 在 App target 裡新增 Swift 外掛類別：`LianCallPlugin: CAPPlugin, CAPBridgedPlugin`，`jsName = "LianCall"`。
- 在 `CapacitorView.swift` 改用自訂的 `CAPBridgeViewController` 子類別，於 `capacitorDidLoad()` 裡執行 `bridge?.registerPluginInstance(LianCallPlugin())`。
- **音訊**：
  - `AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])`
  - 擴音用 `overrideOutputAudioPort(.speaker)`，聽筒用 `.none`。
- **注意**：WKWebView 的 WebRTC 會自己調整 audio session，可能把設定蓋掉。要監聽 `AVAudioSession.routeChangeNotification`，在 WebRTC 改動之後重新套用使用者選的路徑，同時發出 `routeChange` 事件。
- **距離感測器**：`UIDevice.current.isProximityMonitoringEnabled = true`（只有語音通話），`end` 時關掉。
- **Info.plist**：已經有麥克風、相機的權限說明。可以把說明文字改成也涵蓋通話，例如「錄製語音訊息與語音／視訊通話」。
- **測試**：TestFlight 裝好後打一通語音電話，應該從聽筒出聲；按「聽筒」切到擴音；靠近臉時螢幕會熄滅。

## Android 實作重點（已完成：`mobile/android/`）

- 用 `npx cap add android` 建立 `mobile/android/`，跟 iOS 一樣載入 `lian.config.json` 的 `serverUrl`（`capacitor.config.ts` 已經共用）。
- **權限**：`RECORD_AUDIO`、`CAMERA`、`MODIFY_AUDIO_SETTINGS`、`BLUETOOTH_CONNECT`（Android 12 以上）、`WAKE_LOCK`。網頁的 `getUserMedia` 需要 App 先取得 `RECORD_AUDIO`／`CAMERA` 權限。
- **外掛**：`@CapacitorPlugin(name = "LianCall")`，在 `MainActivity` 的 `onCreate` 裡，於 `super.onCreate` 之前呼叫 `registerPlugin(LianCallPlugin.class)`。
- **音訊**：
  - `AudioManager.setMode(MODE_IN_COMMUNICATION)`。
  - Android 12 以上用 `setCommunicationDevice()`，從 `availableCommunicationDevices` 選 `TYPE_BUILTIN_EARPIECE`、`TYPE_BUILTIN_SPEAKER` 或藍牙。舊版用 `setSpeakerphoneOn()`。
  - `end` 時 `clearCommunicationDevice()` 並 `setMode(MODE_NORMAL)`。
- **距離感測器**：`PowerManager.newWakeLock(PROXIMITY_SCREEN_OFF_WAKE_LOCK, …)`，語音通話時取得，`end` 時釋放。
- **推播（重要）**：Android 的 WebView **不支援 Web Push**，App 裡收通知要改用 **Firebase Cloud Messaging（FCM）**。
  - 伺服器目前只會送 Web Push 和 Apple 推播，所以需要在 `server.js` 加上 FCM 發送（HTTP v1 API + 服務帳戶金鑰），做法比照現有的 `apns_tokens`：新增 `fcm_tokens` 資料表和 `/api/push/fcm` 註冊 API。
  - 網頁端在 `public/native.js` 依平台選擇 APNs 或 FCM。
  - 這部分會動到伺服器，請在 Android 那個 chat 一起做，做完記得在 NAS 重建。
- **實作說明**：
  - 外掛在 `mobile/android/app/src/main/java/com/drjackchang/lian/LianCallPlugin.java`。
  - 視訊通話開始時，若已接著耳機或藍牙就先走它們，否則走擴音。
  - 通話中接上耳機或藍牙會自動改走它們；拔掉後回到聽筒（或使用者選的擴音）。
  - 距離感測器只在「語音通話＋走聽筒」時開啟，切到擴音或藍牙會自動關掉。
  - 伺服器：`fcm.js`（不需套件，HTTP v1 API）、`fcm_tokens` 資料表、`/api/push/fcm` 與 `/api/push/fcm/unregister`，環境變數 `FCM_SERVICE_ACCOUNT_FILE`。`/api/config` 多了 `fcm: true|false`。
  - 推播通知頻道：`messages`（一般訊息）、`calls`（來電，最高重要性），由 `public/native.js` 建立。

## 三邊同時開發時避免衝突

- **iOS（Mac mini）**：只改 `mobile/ios/`，必要時改 `mobile/capacitor.config.ts`、`mobile/package.json`。
- **Android（另一個 chat）**：改 `mobile/android/`；推播的部分會改 `server.js`、`public/native.js`。
- **網頁與伺服器（這個 chat）**：`public/`、`server.js`、`docs/`。
- 每次開工前先 `git pull --rebase`，推不上去就 `git pull --rebase` 之後再推。同一個檔案若兩邊都改了，處理衝突時要保留兩邊的修改。
