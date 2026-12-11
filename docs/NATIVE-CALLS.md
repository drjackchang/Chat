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

### iOS（要在 Mac 上做：PushKit + CallKit）

iOS 唯一能在鎖定畫面顯示「像電話一樣的來電」並叫醒 App 的方法是 **PushKit VoIP 推播 + CallKit**。伺服器端已經準備好，App 端要做：

1. **Xcode 設定**：Signing & Capabilities → Background Modes 勾 **Voice over IP**、**Audio, AirPlay, and Picture in Picture**（Info.plist `UIBackgroundModes` 會有 `voip`、`audio`）。不需要新的金鑰：伺服器用現有的 .p8（Token-based）送 VoIP 推播，topic 是 `com.drjackchang.lian.voip`。
2. **註冊 VoIP token**：App 啟動就建立 `PKPushRegistry(queue: .main)`，`desiredPushTypes = [.voip]`；拿到 token（hex 小寫）後交給網頁，網頁登入後呼叫 `POST /api/push/voip { token }`（登出時 `POST /api/push/voip/unregister { token }`）。建議做法：`LianCall` 外掛加 `voipToken()` 方法回傳 `{ token }`，`public/native.js` 在 iOS 開推播時一起註冊（網頁這邊我可以接，告訴我方法名稱就好）。
3. **收到 VoIP 推播**（`didReceiveIncomingPushWith`）：**每一則都一定要立刻**呼叫 `CXProvider.reportNewIncomingCall`，否則 iOS 會殺掉 App，多次之後就再也收不到 VoIP 推播。
   - `type == "call"`：UUID 用 callId 推導（同一個 callId 永遠同一個 UUID），`CXCallUpdate.remoteHandle = CXHandle(type: .generic, value: name)`、`localizedCallerName = name`、`hasVideo = video == "1"`。
   - `type == "call_end"`：如果這通還在響 → `provider.reportCall(with: uuid, endedAt: nil, reason: .remoteEnded)`；如果找不到（已經結束）→ 仍要先 report 一通再立刻 `reportCall(... reason: .remoteEnded)`（Apple 規定）。
4. **CXProviderDelegate**：
   - `CXAnswerCallAction`：記下要接的 callId，`action.fulfill()`；把它交給網頁（例如 `notifyListeners("callAction", { action: "answer", callId, chatId })`，冷啟動時用 `getPendingAction()`，跟 Android 同一套介面，網頁已經寫好）。
   - `CXEndCallAction`：如果還沒接 → 用存好的登入 token 呼叫 `POST /api/calls/:callId/decline`（網頁會用 `LianCall.setSession({ origin, token })` 給你，登出時 token 是空字串）；如果已經在通話中 → 通知網頁掛斷（可以加 `callAction` 的 `action: "end"`，網頁端我再補）。
   - `didActivate audioSession`／`didDeactivate`：WebRTC 的聲音要在 CallKit 啟動音訊之後才會出來；`LianCall.start()` 不要自己再 `setActive`，交給 CallKit。
5. **通話結束**：網頁呼叫 `LianCall.end()` 時對 CallKit 送 `CXEndCallAction`（`CXCallController.request`），系統的通話畫面才會消失。
6. 有 VoIP token 的帳號，伺服器**不再**送一般 APNs 來電通知（避免跳兩次）。
7. 送審注意：App Store 審核會檢查 VoIP 推播確實用在來電；中國區 App Store 不允許 CallKit（台灣沒問題）。

## 三邊同時開發時避免衝突

- **iOS（Mac mini）**：只改 `mobile/ios/`，必要時改 `mobile/capacitor.config.ts`、`mobile/package.json`。
- **Android（另一個 chat）**：改 `mobile/android/`；推播的部分會改 `server.js`、`public/native.js`。
- **網頁與伺服器（這個 chat）**：`public/`、`server.js`、`docs/`。
- 每次開工前先 `git pull --rebase`，推不上去就 `git pull --rebase` 之後再推。同一個檔案若兩邊都改了，處理衝突時要保留兩邊的修改。
