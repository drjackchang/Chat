# LinkUp iOS App

這個資料夾是 LinkUp 的 iOS App。它用 [Capacitor](https://capacitorjs.com) 做外殼，**打開後直接載入你自架的 LinkUp 伺服器**，所以：

- 改了網頁（介面、功能）只要更新伺服器，**不必重新送審**。
- App 會用 Apple 原生推播（APNs），不需要「加入主畫面」，iOS 16 以上都能收到通知。
- App 圖示上會顯示未讀數字。點通知會直接打開對應的聊天室。
- 下載檔案時用系統預覽開啟，可以分享或存到「檔案」。

| 檔案 | 用途 |
|---|---|
| `linkup.config.json` | **你只需要改這個**：伺服器網址、Bundle ID、App 名稱 |
| `capacitor.config.ts` | Capacitor 設定，會讀取上面的檔案 |
| `www/offline.html` | 連不上伺服器時顯示的頁面 |
| `ios/` | Xcode 專案（Swift Package Manager，不需要 CocoaPods） |
| `assets/` | 圖示和啟動畫面的原始 SVG |

---

## 一、準備

- 一台 Mac，安裝 **Xcode 16 以上**。
- **Node.js 24 以上**，Capacitor 9 需要這個版本。可以用 `brew install node` 安裝，或從 nodejs.org 下載。
- Apple Developer 帳號（你已經有）。
- 伺服器已經用 **HTTPS** 架好，例如 `https://chat.你的網域.com`。

## 二、設定 App

1. 編輯 `linkup.config.json`：

   ```json
   {
     "serverUrl": "https://chat.你的網域.com",
     "appId": "com.你的名字.linkup",
     "appName": "LinkUp"
   }
   ```

   - `serverUrl`：你的伺服器網址，一定要是 https。
   - `appId`：Bundle ID，全世界不能跟別人重複。預設是 `com.drjackchang.linkup`。
   - `appName`：顯示在主畫面圖示下方的名稱。

2. 安裝套件並同步到 Xcode：

   ```bash
   cd mobile
   npm install
   npx cap sync ios
   npx cap open ios      # 打開 Xcode
   ```

   以後每次改了 `linkup.config.json`，都要再執行一次 `npx cap sync ios`。

## 三、在 Xcode 設定簽署

1. 左邊點 **App** 專案，選 **TARGETS → App**，再點 **Signing & Capabilities**。
2. 勾選 **Automatically manage signing**，Team 選你的開發者帳號。
3. 確認 **Bundle Identifier** 和 `linkup.config.json` 的 `appId` 一樣。改了 `appId` 後，這裡要手動改成相同的值。
4. 確認有 **Push Notifications** 這個 capability。專案已經附上 `App.entitlements`，通常會自動出現；如果沒有，就按「+ Capability」把它加上去。

## 四、建立 Apple 推播金鑰（只要做一次）

1. 到 [Apple Developer → Certificates, Identifiers & Profiles → Keys](https://developer.apple.com/account/resources/authkeys/list)，按「+」。
2. 名稱隨便填，例如 `LinkUp Push`，勾選 **Apple Push Notifications service (APNs)**，然後按 Continue 和 Register。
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
   APNS_BUNDLE_ID: "com.drjackchang.linkup"        # 和 App 的 Bundle ID 相同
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

原始檔是 `assets/icon.svg`（1024×1024，滿版、不透明，這是 App Store 的規定）和 `assets/splash.svg`。改完後要輸出成 PNG，放到這兩個位置：

| 檔案 | 位置 |
|---|---|
| 圖示 | `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`（1024×1024，不能有透明） |
| 啟動畫面 | `ios/App/App/Assets.xcassets/Splash.imageset/` 裡的三個 PNG（2732×2732） |

## 常見問題

| 狀況 | 處理方式 |
|---|---|
| 打開 App 顯示「暫時連不上伺服器」 | 確認 `serverUrl` 是否正確、伺服器是否正常，以及有沒有執行 `npx cap sync ios` |
| 設定頁提示「伺服器尚未設定 Apple 推播」 | 伺服器的 `APNS_*` 環境變數沒設好，請看伺服器啟動日誌 |
| 開了推播，但收不到通知 | 1. 確認 `APNS_BUNDLE_ID` 和 App 的 Bundle ID 完全相同<br>2. 確認 Xcode 有 Push Notifications capability<br>3. 到 iPhone「設定 → 通知 → LinkUp」確認通知已允許 |
| 伺服器日誌出現 `APNs 推播失敗 403 InvalidProviderToken` | Key ID、Team ID 或 `.p8` 檔不對 |
| 伺服器日誌出現 `APNs 推播失敗 400 DeviceTokenNotForTopic` | `APNS_BUNDLE_ID` 和 App 不一致 |
| `npx cap` 出現 Node 版本錯誤 | Capacitor 9 需要 Node 24 以上 |
