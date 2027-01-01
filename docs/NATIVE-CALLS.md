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
| `proximity`（iOS） | `{ enabled: boolean }` | `{ enabled }` | 語音通話接通、切換聽筒／擴音時 | 只開關距離感測器，不碰音訊。iOS 網頁不再呼叫 `start`（會和 WKWebView 搶 audio session，通話沒聲音） |
| `end` | — | — | 通話結束（任何原因） | 恢復一般音訊模式、關閉距離感測器。重複呼叫不能出錯 |

事件 `routeChange`，資料是 `{ route }`：插拔耳機、連上或斷開藍牙時通知網頁，讓按鈕文字跟著變。

`diag()`（選用，目前只有 Android）→ `{ text }`：一行診斷文字（目前通訊裝置、可用裝置、音訊模式、通話音量、藍牙權限）。網頁在開始通話、3 秒後、路徑改變時呼叫，寫進通話步驟；原生 App 的通話結束時送到伺服器日誌（`通話步驟（…）`）。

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
- **通話中的前景服務**：`start` 時啟動 `CallService`（通知列顯示「通話中」），`end` 時停止。沒有它，App 到背景後系統會停掉麥克風。
- **實作說明**：
  - 外掛在 `mobile/android/app/src/main/java/com/drjackchang/lian/LianCallPlugin.java`。
  - 視訊通話開始時，若已接著耳機或藍牙就先走它們，否則走擴音。
  - 通話中接上耳機或藍牙會自動改走它們；拔掉後回到聽筒（或使用者選的擴音）。
  - 距離感測器只在「語音通話＋走聽筒」時開啟，切到擴音或藍牙會自動關掉。
  - 伺服器：`fcm.js`（不需套件，HTTP v1 API）、`fcm_tokens` 資料表、`/api/push/fcm` 與 `/api/push/fcm/unregister`，環境變數 `FCM_SERVICE_ACCOUNT_FILE`。`/api/config` 多了 `fcm: true|false`。
  - 推播通知頻道：`messages`（一般訊息）、`calls`（來電，最高重要性），由 `public/native.js` 建立。

## 來電畫面（像一般電話：鎖定時也會叫醒螢幕、全螢幕顯示、響鈴到接聽或拒接）

App 被關掉或手機鎖定時，來電不能只是通知列的一個小圖示。兩個平台都用系統的「來電」機制。

### 伺服器（已完成，`server.js`、`apns.js`）

- 來電推播的內容（兩個平台相同的欄位，值都是字串）：
  `{ type: 'call', callId, chatId, name, video: '1'|'0', en: '1'|'0' }`
  - `name`：要顯示的來電者名稱（有備註名就用備註名）；`en: '1'` 代表介面用英文。
- 來電結束（對方取消、未接、拒接、在其他裝置接聽）會再送一則：`{ type: 'call_end', callId }`，收到就停止響鈴、關掉來電畫面。
- **拒接（不打開 App）**：`POST /api/calls/:callId/decline`（帶 `Authorization: Bearer <登入 token>`）。只有被叫的人、而且還沒接聽時有效；其他情況也回 `{ ok: true }`。
- **接聽**：打開 App，網頁版的 WebSocket 連上後，伺服器會重送這通來電（`call_invite`），網頁看到它是剛才按了接聽的那通就自動接起。

### Android（已完成：`mobile/android/`，versionCode 3）

- 註冊 FCM token 時多送 `callUi: true`（`LianCall.capabilities()` 有回 `incomingCallUi` 才送）。伺服器對這種裝置的來電改送**只有 data、最高優先權**的 FCM 推播；舊版 App 照舊收一般通知。
- `LianMessagingService`（取代 Capacitor 推播外掛的服務）收到 `type: 'call'` → `IncomingCall.show()`：
  - 通知頻道 `incoming_calls`：系統鈴聲、震動、鎖定畫面顯示；`CATEGORY_CALL`、`CallStyle`（接聽／拒接按鈕）、`FLAG_INSISTENT`（一直響）、45 秒自動消失。
  - 鎖定或螢幕關著 → 全螢幕 `IncomingCallActivity`（點亮螢幕、不用解鎖就看得到誰打來）；手機使用中 → 上方跳出來電橫幅。
  - App 正開在前景時不跳（網頁自己會顯示來電）。
- 接聽 → 開 `MainActivity`（帶 `lian_call_action=answer`），主畫面暫時可以顯示在鎖定畫面上；`LianCall.end()` 時恢復。網頁用 `LianCall.getPendingAction()`／`callAction` 事件知道要自動接起。
- 拒接 → `CallActionReceiver` 在背景呼叫 `/api/calls/:id/decline`（登入 token 由網頁用 `LianCall.setSession()` 存在 App 私有空間，登出時清掉）。
- Android 14 以上要「允許全螢幕通知」：網頁第一次開推播時用 `LianCall.callSetup()` 檢查，沒開就問使用者，`LianCall.openCallSetup()` 開設定頁。

### iOS（已完成：`LianCallKit.swift`，需要新的 Build）

- **PushKit**：App 啟動時（`AppDelegate`）就註冊。
  - 網頁開推播時呼叫 `LianCall.voipToken()`，再用 `POST /api/push/voip { token, apns }` 登記。`apns` 是同一台 iPhone 的一般推播 token。
  - 伺服器只對這台配對過的 iPhone 停送「點一下接聽」的通知，同帳號的其他舊版裝置照舊。
- **推播內容**：和 Android 同一份 `ring`，多了兩個欄位：
  - `key`：這通電話的一次性驗證碼，32 個十六進位字元。
  - `handle`：來電者 ID，顯示在系統通話紀錄。
- **收到推播**：立刻 `reportNewIncomingCall`。
  - 同一通電話重複的推播、`call_end`、格式不對的推播，也會先回報再立刻結束（Apple 規定）。
- **不用登入 token**：iOS 的原生程式拿不到網頁的登入狀態，所以用 `key` 呼叫下面這幾個 API（Android 帶登入 token 也可以用）：

| API | 用途 |
|---|---|
| `POST /api/calls/:id/decline` `{ k }` | 拒接（還沒接通時才有效） |
| `GET /api/calls/:id/state?k=` | `ringing`／`answering`／`answered`／`ended`。驗證不過一律回 `ended` |
| `POST /api/calls/:id/answering` `{ k }` | 在系統畫面按了接聽：<br>• 停止響鈴計時、其他裝置停止響鈴。<br>• 等 App 開啟連上 60 秒，逾時記成未接。<br>• 撥打方畫面顯示「對方已接聽，連線中…」。 |

- **伺服器不送 `call_end` 的 VoIP 推播給 iOS**：iOS 規定每則 VoIP 推播都要回報一通新來電，結束通知會讓畫面閃一下。改由 App 響鈴時每 2 秒查一次 `state`：對方掛斷就收掉畫面，在別的裝置接了就顯示「已在其他裝置接聽」。
- **外掛 `LianCall` 新增**：
  - 方法：`voipToken()`、`pendingAnswer()`、`callAccepted({ callId })`、`callEnded({ callId })`。
  - 事件：`callIncoming`、`callAnswer`、`callEnd`、`callMute`。
  - 網頁端（`public/calls.js`）在非 Android 時使用。
- **Info.plist**：`UIBackgroundModes` 加了 `voip`。
- **限制**：
  - 鎖定時接聽語音電話，iOS 會停在系統的通話畫面。網頁要等使用者解鎖、點進 App 才能開麥克風接通。
  - 模擬器不會顯示 CallKit 畫面，要用實機測試。
  - Debug 版可以用環境變數 `LIAN_TEST_VOIP`（推播的 JSON）模擬來電。
- **送審**：
  - 中國大陸的 App Store 不允許 CallKit，要把中國大陸從銷售地區移除。
  - App 審核會檢查 VoIP 推播確實用在來電。

## 三邊同時開發時避免衝突

- **iOS（Mac mini）**：只改 `mobile/ios/`，必要時改 `mobile/capacitor.config.ts`、`mobile/package.json`。
- **Android（另一個 chat）**：改 `mobile/android/`；推播的部分會改 `server.js`、`public/native.js`。
- **網頁與伺服器（這個 chat）**：`public/`、`server.js`、`docs/`。
- 每次開工前先 `git pull --rebase`，推不上去就 `git pull --rebase` 之後再推。同一個檔案若兩邊都改了，處理衝突時要保留兩邊的修改。
