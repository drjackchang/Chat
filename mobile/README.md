# Lian iOS／Android App

這個資料夾是 Lian 的 iOS 與 Android App（Android 的步驟在[下半部](#android-app)）。它用 [Capacitor](https://capacitorjs.com) 做外殼，**打開後直接載入你自架的 Lian 伺服器**，所以：

- 改了網頁（介面、功能）只要更新伺服器，**不必重新送審**。
- App 會用 Apple 原生推播（APNs），不需要「加入主畫面」，iOS 16 以上都能收到通知。
- App 圖示上會顯示未讀數字。點通知會直接打開對應的聊天室。
- 下載檔案時用系統預覽開啟，可以分享或存到「檔案」。

| 檔案 | 用途 |
|---|---|
| `lian.config.json` | **你只需要改這個**：伺服器網址、Bundle ID、App 名稱 |
| `capacitor.config.ts` | Capacitor 設定，會讀取上面的檔案 |
| `www/offline.html` | 連不上伺服器時顯示的頁面 |
| `ios/` | Xcode 專案（Swift Package Manager，不需要 CocoaPods） |
| `android/` | Android Studio 專案（Gradle） |
| `assets/` | 圖示原始檔（1024 PNG） |

---

## 一、準備

- 一台 Mac，安裝 **Xcode 16 以上**。
- **Node.js 24 以上**，Capacitor 9 需要這個版本。可以用 `brew install node` 安裝，或從 nodejs.org 下載。
- Apple Developer 帳號（你已經有）。
- 伺服器已經用 **HTTPS** 架好，例如 `https://chat.你的網域.com`。

## 二、設定 App

1. 編輯 `lian.config.json`：

   ```json
   {
     "serverUrl": "https://chat.你的網域.com",
     "appId": "com.你的名字.lian",
     "appName": "Lian"
   }
   ```

   - `serverUrl`：你的伺服器網址，一定要是 https。
   - `appId`：Bundle ID，全世界不能跟別人重複。預設是 `com.drjackchang.lian`。
   - `appName`：顯示在主畫面圖示下方的名稱。

2. 安裝套件並同步到 Xcode：

   ```bash
   cd mobile
   npm install
   npx cap sync ios
   npx cap open ios      # 打開 Xcode
   ```

   以後每次改了 `lian.config.json`，都要再執行一次 `npx cap sync ios`。

## 三、在 Xcode 設定簽署

1. 左邊點 **App** 專案，選 **TARGETS → App**，再點 **Signing & Capabilities**。
2. 勾選 **Automatically manage signing**，Team 選你的開發者帳號。
3. 確認 **Bundle Identifier** 和 `lian.config.json` 的 `appId` 一樣。改了 `appId` 後，這裡要手動改成相同的值。
4. 確認有 **Push Notifications** 這個 capability。專案已經附上 `App.entitlements`，通常會自動出現；如果沒有，就按「+ Capability」把它加上去。

## 四、建立 Apple 推播金鑰（只要做一次）

1. 到 [Apple Developer → Certificates, Identifiers & Profiles → Keys](https://developer.apple.com/account/resources/authkeys/list)，按「+」。
2. 名稱隨便填，例如 `Lian Push`，勾選 **Apple Push Notifications service (APNs)**，然後按 Continue 和 Register。
3. 下載 `AuthKey_XXXXXXXXXX.p8`。**這個檔案只能下載一次，請好好保存。**
4. 記下兩個值：
   - **Key ID**：這把金鑰的 ID，10 碼。
   - **Team ID**：在 [Membership](https://developer.apple.com/account#MembershipDetailsCard) 頁面看得到，10 碼。

> 同一把 `.p8` 金鑰可以給你所有的 App 用，正式環境和測試環境都通用。

## 五、在伺服器啟用 Apple 推播

1. 把 `AuthKey_XXXXXXXXXX.p8` 放到伺服器的 `data/` 資料夾。
2. 在 `docker-compose.yml`（NAS 的話是 `docker-compose.synology.yml`）把這幾行的註解拿掉，並填入你的值：

   ```yaml
   APNS_KEY_ID: "XXXXXXXXXX"                       # Key ID
   APNS_TEAM_ID: "YYYYYYYYYY"                      # Team ID
   APNS_BUNDLE_ID: "com.drjackchang.lian"        # 和 App 的 Bundle ID 相同
   APNS_KEY_FILE: "/data/AuthKey_XXXXXXXXXX.p8"
   ```

3. 重新啟動容器。看到日誌出現 `Apple 推播（APNs）已啟用：com.…`，就代表設定成功。

伺服器會自動判斷每台 iPhone 該用哪個 Apple 環境：

| 安裝方式 | 環境 |
|---|---|
| 從 Xcode 直接安裝 | 測試環境（sandbox） |
| TestFlight、App Store | 正式環境（production） |

所以兩種安裝方式可以同時使用，不用另外設定。

## 六、裝到 iPhone 測試

1. 用線接上 iPhone，在 Xcode 上方選你的 iPhone，然後按 ▶︎。第一次需要在 iPhone 的「設定 → 隱私權與安全性 → 開發者模式」打開開發者模式。
2. App 打開後登入，到「設定 → 推播通知 → 新訊息通知」打開，iPhone 會詢問是否允許通知。
3. 按「傳送測試通知」，然後把 App 滑到背景，應該會收到通知。
4. 再用另一個帳號傳訊息給自己，確認以下幾點：
   - 鎖定畫面會跳通知。
   - App 圖示上有數字。
   - 點通知會直接打開那個聊天室。

> 模擬器也能測大部分功能，但推播請用真機測試。

## 七、上傳 TestFlight 和送審

1. Xcode 上方的裝置選 **Any iOS Device (arm64)**，然後選 **Product → Archive**。
2. 完成後在 Organizer 按 **Distribute App → App Store Connect → Upload**。
3. 到 [App Store Connect](https://appstoreconnect.apple.com)：
   - **TestFlight**：先加入自己和家人做內部測試。
   - **App 資訊**：
     - 「隱私權政策網址」填 `https://你的網域/privacy.html`。
     - 「支援網址」可以填 `https://你的網域/terms.html` 或你的網站。
   - **App 隱私權**：
     - 收集的資料：名稱、使用者 ID、照片或影片、音訊、其他使用者內容（訊息）。
     - 用途都選「App 功能」，並註明「不用於追蹤」。
   - **審查資訊**：
     - 提供一組測試帳號和密碼。伺服器要能讓審查人員登入，建議先建一個測試帳號，並建一個有內容的群組。
     - 在備註寫上：
       - 這是自架通訊軟體。
       - 檢舉和封鎖的位置：在訊息上長按或右鍵，或在聯絡人卡片底部。
       - 刪除帳號的位置：設定 → 帳號 → 刪除帳號。
       - 管理員會在 24 小時內處理檢舉。
4. 每次送新版本前，先在 Xcode 把 **Version**（例如 1.0.1）或 **Build**（例如 2）加一。

> **只想給家人朋友用？** 你可以：
> - 一直用 TestFlight（每個版本 90 天有效，最多 1 萬人）；或
> - 向 Apple 申請「不公開發佈（Unlisted）」，App 不會出現在搜尋結果，只有拿到連結的人能安裝。

## 八、更換圖示或啟動畫面

圖示原始檔是 `assets/icon.png`（霓光鏈，1024×1024，滿版、不透明，這是 App Store 的規定）。啟動畫面是深色底，中間放圖示。要更換的話，把 PNG 放到這兩個位置：

| 檔案 | 位置 |
|---|---|
| 圖示 | `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`（1024×1024，不能有透明） |
| 啟動畫面 | `ios/App/App/Assets.xcassets/Splash.imageset/` 裡的三個 PNG（2732×2732） |

## 常見問題

| 狀況 | 處理方式 |
|---|---|
| 打開 App 顯示「暫時連不上伺服器」 | 確認 `serverUrl` 是否正確、伺服器是否正常，以及有沒有執行 `npx cap sync ios` |
| 設定頁提示「伺服器尚未設定 Apple 推播」 | 伺服器的 `APNS_*` 環境變數沒設好，請看伺服器啟動日誌 |
| 開了推播，但收不到通知 | 1. 確認 `APNS_BUNDLE_ID` 和 App 的 Bundle ID 完全相同<br>2. 確認 Xcode 有 Push Notifications capability<br>3. 到 iPhone「設定 → 通知 → Lian」確認通知已允許 |
| 伺服器日誌出現 `APNs 推播失敗 403 InvalidProviderToken` | Key ID、Team ID 或 `.p8` 檔不對 |
| 伺服器日誌出現 `APNs 推播失敗 400 DeviceTokenNotForTopic` | `APNS_BUNDLE_ID` 和 App 不一致 |
| `npx cap` 出現 Node 版本錯誤 | Capacitor 9 需要 Node 24 以上 |

---

<a id="android-app"></a>
# Android App

和 iOS 共用同一個 `lian.config.json`（伺服器網址、App ID、名稱），打開後一樣直接載入你的伺服器。差別在推播：Android 的 WebView 不支援 Web Push，所以改用 **Firebase Cloud Messaging（FCM）**。

| 檔案 | 用途 |
|---|---|
| `android/app/src/main/java/com/drjackchang/lian/LianCallPlugin.java` | 通話音訊外掛（聽筒／擴音／藍牙／耳機、靠近臉關螢幕），規格見 `docs/NATIVE-CALLS.md` |
| `android/app/google-services.json` | **要自己放**：Firebase 的 App 設定檔（沒有這個檔，App 收不到推播） |

## A1. 準備

- **Android Studio**（內含 Android SDK 與 JDK 21）。
- **Node.js 24 以上**。
- 一個 Google 帳號（建立 Firebase 專案用，免費）。

## A2. 建立 Firebase 專案（只要做一次）

1. 到 [Firebase 主控台](https://console.firebase.google.com) 新增專案，名稱隨意（例如 `Lian`），Google Analytics 可以不開。
2. 在專案首頁按 **Android 圖示** 新增 App：
   - **Android 套件名稱**填 `lian.config.json` 的 `appId`（預設 `com.drjackchang.lian`）。
   - 下載 **`google-services.json`**，放到 `mobile/android/app/google-services.json`。
   - 後面「新增 Firebase SDK」的步驟可以略過，專案已經設定好了。
3. 到 **專案設定（齒輪）→ 服務帳戶 → Firebase Admin SDK → 產生新的私密金鑰**，下載 JSON。**這是伺服器用的金鑰，請好好保存，不要放進 git。**

## A3. 在伺服器啟用 Android 推播

1. 把剛剛下載的服務帳戶 JSON 放到伺服器的 `data/` 資料夾，例如改名成 `data/firebase-service-account.json`。
2. 在 `docker-compose.yml` 把這一行的註解拿掉：

   ```yaml
   FCM_SERVICE_ACCOUNT_FILE: "/data/firebase-service-account.json"
   ```

   Synology NAS 要改的是 **Container Manager 專案裡的 YAML**（專案 → `lian` → YAML 設定），不是 `docker-compose.synology.yml`。

3. 重新建置並啟動容器。日誌出現 `Android 推播（FCM）已啟用：你的專案 ID` 就代表成功。

## A4. 建置並安裝到手機

```bash
cd mobile
npm install
npx cap sync android
npx cap open android      # 打開 Android Studio
```

以後每次改了 `lian.config.json` 或 `google-services.json`，都要再執行一次 `npx cap sync android`。

1. 手機到「設定 → 關於手機」連點「版本號碼」7 次打開開發人員選項，再打開「USB 偵錯」。
2. 用線接上手機，在 Android Studio 上方選你的手機，按 ▶︎。
3. App 打開後登入，到「設定 → 推播通知 → 新訊息通知」打開，手機會詢問是否允許通知（Android 13 以上）。
4. 按「傳送測試通知」，把 App 滑到背景，應該會收到通知。
5. 打一通語音電話：應該從聽筒出聲；按「聽筒」切到擴音；靠近臉時螢幕會熄滅。

不用 Android Studio 也可以用指令建置：在 `mobile/android` 執行 `./gradlew assembleDebug`（Windows 用 `gradlew.bat`），APK 在 `app/build/outputs/apk/debug/`。

## A5. 上架 Google Play

完整步驟、要填的表單和商店文字見 [docs/PLAY-STORE.md](../docs/PLAY-STORE.md)。

1. 建立上傳金鑰和 `android/keystore.properties`，再用 `gradlew.bat bundleRelease` 打包。**金鑰和密碼請好好備份。**
2. 到 [Google Play Console](https://play.google.com/console) 建立 App，上傳 `.aab`，先用「內部測試」給自己和家人。
3. 隱私權政策網址、資料安全表單、審查用測試帳號，填法和 iOS 一樣（見上面第七節）。
4. 每次送新版本前，把 `android/app/build.gradle` 的 `versionCode` 加一（`versionName` 可以改成例如 1.0.1）。

## Android 常見問題

| 狀況 | 處理方式 |
|---|---|
| 設定頁提示「伺服器尚未設定 Android 推播」 | 伺服器的 `FCM_SERVICE_ACCOUNT_FILE` 沒設好，請看伺服器啟動日誌 |
| 開推播時 App 閃退 | 沒有放 `android/app/google-services.json`，或放了之後沒有重新 `npx cap sync android` 並重新安裝 |
| 開了推播，但收不到通知 | 1. 確認 `google-services.json` 和伺服器的服務帳戶是**同一個** Firebase 專案<br>2. 到手機「設定 → 應用程式 → Lian → 通知」確認已允許<br>3. 部分手機（小米、OPPO、華為等）要把 Lian 的「省電限制」關掉、允許自動啟動 |
| 伺服器日誌出現 `FCM 推播失敗 403 SENDER_ID_MISMATCH` | `google-services.json` 和服務帳戶不是同一個 Firebase 專案 |
| 伺服器日誌出現 `取得 FCM 存取權杖失敗` | 服務帳戶金鑰被撤銷或格式錯誤，請重新產生一把 |
| 通話時沒有出現「聽筒／擴音」按鈕 | App 版本太舊，請重新安裝；一般瀏覽器裡不會出現 |
