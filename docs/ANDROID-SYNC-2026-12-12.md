# Android 同步清單（2026-12-12）：藍牙耳機通話聽不到聲音

## 問題
Android 手機接著藍牙耳機講語音通話，**耳機和手機都聽不到對方**。

NAS 日誌顯示網路沒問題：那通電話有接聽、有連上，兩邊在同一個區網直連，延遲 32ms、掉包 0%，**對方的聲音封包有收到**。
所以問題在 Android App 播放時的音訊路徑（`LianCallPlugin.java`），不是網路或伺服器。

## 這次改了什麼（commit 見 git log，`LianCallPlugin.java`）
1. **藍牙沒切成功會重試**：`setCommunicationDevice()` 回傳 false（藍牙剛連上、通話用的連線還沒準備好）時，每 0.5 秒重試，最多 5 次。切換前確認音訊模式是 `MODE_IN_COMMUNICATION`。
2. **被 WebView 改掉時改回來**：WebView 的 WebRTC 有時會自己把通訊裝置改回聽筒或清掉。通訊裝置改變時，如果有藍牙或耳機、使用者沒選擴音，就改回藍牙／耳機（每通最多 6 次，避免互搶）。
3. **LE Audio 優先**：可用裝置裡同時有 `TYPE_BLE_HEADSET` 和 `TYPE_BLUETOOTH_SCO` 時先用 LE Audio（新款 Galaxy Buds 開啟 LE Audio 時是這個）。
4. **新增 `diag()`**：回傳一行診斷文字，例如 `mode=3 cur=sco avail=ear,spk,sco, btPerm=1 outs=ear,spk,a2dp,sco, vol=5/7 re=0 retry=0`。
   - `mode`：3 是通話模式。`cur`：目前通訊裝置。`avail`：可選的通訊裝置。`btPerm`：藍牙權限（0 代表沒給）。
   - `vol`：通話音量／最大值（藍牙耳機的通話音量是另外一組，可能被調到 0）。`re`／`retry`：改回次數、重試次數。
   - 網頁（`calls.js?v=29`，已部署）會在通話開始、3 秒後、路徑改變時呼叫，通話結束時送到伺服器日誌。
5. `versionCode 4`、`versionName "1.1.1"`。

⚠️ Mac mini 沒有 Android SDK 和 Java，**還沒編譯過**，要在 MSI 上建置。

## 在 MSI 上要做的事
1. `git pull`，然後 `npx cap sync android`（在 `mobile/`），用 Android Studio 建置並安裝到手機。
2. 戴藍牙耳機打一通語音電話，講 15 秒以上再掛斷，記下：耳機聽不聽得到、按鈕顯示「藍牙」還是「聽筒」。
3. 第一次通話如果跳出「附近的裝置／藍牙」權限，要按允許。
4. 掛斷後在 Mac 上讀 NAS 日誌（需要 DSM 密碼）：
   `ssh -t lian-nas 'sudo /usr/local/bin/docker logs --since 1h lian 2>&1 | grep 通話'`
   看「通話步驟」那行的 `音訊狀態 …`，就知道聲音被送到哪個裝置。

## 還是聽不到時，依診斷判斷
- `btPerm=0`：沒給藍牙權限 → 到 App 資訊 → 權限 → 「附近的裝置」允許。
- `cur=sco` 但 `vol=0/…`：藍牙通話音量是 0 → 通話中按音量鍵調大。
- `cur=ear` 或 `cur=none` 且 `avail` 有 `sco`／`bleHead`：沒切過去，`re` 到 6 表示一直被改回去 → 需要再查 WebView 的音訊處理。
- `avail` 沒有 `sco`／`bleHead`、`outs` 只有 `a2dp`：耳機沒開通話功能（HFP），檢查手機藍牙設定裡這副耳機的「通話」選項。

## 同一次建置也包含（2026-12-12 下午）

- **相簿選照片、影片**：`MainActivity.java` 換掉 WebChromeClient 的「選檔案」部分。網頁的 accept 如果只有 `image/*`、`video/*`，就開系統的相片挑選器，可以一次選 20 個；其他檔案照舊開檔案管理。相機、麥克風、定位權限仍由 Capacitor 原本的 `BridgeWebChromeClient` 處理。
- **分享位置**：`AndroidManifest.xml` 加上 `ACCESS_COARSE_LOCATION`、`ACCESS_FINE_LOCATION`。以前沒有宣告，所以 App 沒辦法要定位權限，設定裡也看不到「位置」。裝新版後第一次按「分享位置」，會跳出要權限的視窗。
- 這兩項也還沒編譯過。如果 `getBridge().setWebChromeClient(...)` 或 `PickVisualMediaRequest.Builder` 編譯失敗，把錯誤訊息貼回來。
