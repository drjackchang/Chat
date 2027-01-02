# 上架 Google Play

「你的網域」換成實際的聊天網址。隱私權政策和刪除帳號網址會公開在商店頁上。

## 1. 建立上傳金鑰（只做一次）

在 `mobile/android` 開 PowerShell 執行，密碼自己設定：

```powershell
& "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot\bin\keytool.exe" -genkeypair -keystore lian-upload.jks -alias lian -keyalg RSA -keysize 2048 -validity 10000
```

然後在同一個資料夾建立 `keystore.properties`：

```
storeFile=../lian-upload.jks
storePassword=你的密碼
keyAlias=lian
```

`.jks` 和 `keystore.properties` 都不會進 git。**兩個檔案都要另外備份。** 弄丟上傳金鑰要向 Google 申請重設。

## 2. 打包

```powershell
$env:JAVA_HOME = "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot"; .\gradlew.bat bundleRelease
```

檔案在 `app/build/outputs/bundle/release/app-release.aab`。每次送新版前，把 `app/build.gradle` 的 `versionCode` 加一。

Play 版和直接傳 APK 的版本簽章不同。已經裝 APK 的人要先移除再安裝，聊天紀錄在伺服器上，不受影響。

## 3. Play Console 要填的資料

| 項目 | 填法 |
|---|---|
| 隱私權政策 | `https://你的網域/privacy.html` |
| 刪除帳號網址（資料安全表單） | `https://你的網域/delete-account.html` |
| 廣告 | 沒有 |
| 登入詳細資料 | 提供審查用帳號的 ID 和密碼。先放幾則對話、一位好友，讓審查員看得到功能 |
| 目標年齡 | 隱私權政策寫明不適合 13 歲以下，請選 13 歲以上的組別 |
| 內容分級 | 社交／通訊類，使用者可以互相傳訊息、分享位置 |
| 應用程式類別 | 通訊 |

### 資料安全表單

全部都是「為了 App 功能」而蒐集，不分享給第三方，傳輸有加密，使用者可以要求刪除。

| 資料 | 蒐集 | 必要或選用 |
|---|---|---|
| 名稱、使用者 ID | 是 | 必要 |
| 訊息（App 內訊息） | 是 | 必要 |
| 照片、影片、語音、檔案 | 是 | 選用 |
| 精確位置 | 是，只有按「分享位置」時 | 選用 |
| 裝置 ID（推播代碼） | 是 | 選用 |

表單的「分享」不包含替你處理資料的服務商，推播（Google、Apple）和通話轉接（Cloudflare）屬於這一類。送出前請對照表單當時的說明。

### 權限申報

| 權限 | 用途說明（可直接貼上） |
|---|---|
| 全螢幕通知 `USE_FULL_SCREEN_INTENT` | 核心功能是接聽語音／視訊來電。Lian is a messaging app with voice and video calls. Full-screen intents are used only to show incoming calls. |
| 前景服務：麥克風 | Keeps the microphone working during an ongoing voice or video call that the user started or answered, when the screen turns off or the user switches apps. If interrupted, the other person can no longer hear the user. |
| 前景服務：相機 | Keeps the camera working during an ongoing video call when the user briefly switches apps. If interrupted, the other person can no longer see the user. |

前景服務要附示範影片連結。錄手機畫面即可：打開聊天 → 按視訊通話 → 對方接聽 → 切到桌面，通知列顯示「通話中」→ 回到 App → 掛斷。影片可以用不公開的 YouTube 連結，畫面不要拍到真實對話。

## 4. 商店文字

**名稱**：Lian 連

**簡短說明（80 字元內）**
- 中文：私人聊天、通話、相簿和活動，資料存在自己的伺服器。
- English: Private chat, calls, albums and events, on a self-hosted server.

**完整說明（中文）**

> Lian 是一款自架伺服器的私人通訊 App。沒有廣告，不追蹤，也不使用第三方分析工具。
>
> 聊天：一對一和群組、照片、影片、語音、檔案、貼圖、回覆、表情、@提及和 #標籤。
> 通話：語音和視訊通話。
> 相簿：每個聊天室都有共用相簿，可以整本打包下載。
> 活動：約時間、投票、分工和分帳，結束後自動封存。
> 人脈：用圈子整理朋友，記下只有你看得到的備註。
> 安全：封鎖、檢舉、解鎖密碼和指紋解鎖。
>
> 每人有 1GB 檔案空間。滿了會從最早的檔案開始自動刪除，相簿和貼圖會保留。
>
> 訊息傳輸有加密，但不是端對端加密，伺服器管理者在技術上可以存取。

**Full description (English)**

> Lian is a private messaging app that runs on a self-hosted server. No ads, no tracking and no third-party analytics.
>
> Chat: one-to-one and group chats with photos, videos, voice messages, files, stickers, replies, reactions, @mentions and #tags.
> Calls: voice and video calls.
> Albums: a shared album in every chat, with whole-album download.
> Events: pick a date, vote, split tasks and expenses, then archive automatically.
> People: organize friends into circles and keep private notes.
> Safety: block, report, passcode and fingerprint lock.
>
> Each person has 1 GB of file storage. When it is full, the oldest files are deleted automatically. Albums and stickers are kept.
>
> Messages are encrypted in transit but not end-to-end encrypted. The server administrator can technically access them.

**圖片**
- 圖示 512×512：`public/icon-512.png`
- 主題圖片 1024×500：`mobile/assets/play-feature.png`
- 手機截圖：至少 2 張，用不含真實對話的示範帳號

## 5. 測試與送審

個人開發者帳號（2023/11/13 之後建立）要先做封閉測試：至少 12 人加入，連續 14 天，再申請正式版。建議找 15 人以上，避免有人中途退出。
