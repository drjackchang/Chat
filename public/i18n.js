'use strict';
/* ───────────── 介面語言（繁體中文／English） ─────────────
 * 程式裡的文字都直接寫中文；選英文時，h() 產生元素、toast、提示文字時會經過 t() 翻譯。
 * 字典的 key 就是畫面上的中文原文，{0}、{1}… 代表會變動的部分（名字、數字…），
 * 變動的部分本身如果也是介面文字（例如「視訊」），會再翻一次。
 * 使用者打的訊息內容不經過 t()，不會被翻。
 */

const LANG_PREF = (() => {
  try {
    const saved = localStorage.getItem('linkup.settings');
    const s = JSON.parse(saved || '{}');
    // 已經在用的裝置（有設定但還沒選過語言）維持中文，不會突然變成英文；新安裝才跟隨裝置語言
    if (saved && !s.lang) { s.lang = 'zh'; localStorage.setItem('linkup.settings', JSON.stringify(s)); }
    return s.lang || 'auto';
  } catch { return 'auto'; }
})();
// 「跟隨裝置」：裝置的語言清單裡有中文就用中文，否則用英文
const LANG = LANG_PREF === 'zh' || LANG_PREF === 'en' ? LANG_PREF
  : [navigator.language, ...(navigator.languages || [])].some((l) => /^zh\b/i.test(l || '')) ? 'zh' : 'en';
document.documentElement.lang = LANG === 'en' ? 'en' : 'zh-Hant';

const EN = {
  // ── 活動
  '活動': 'Events',
  '建立活動': 'New event',
  '編輯活動': 'Edit event',
  '取消活動': 'Cancel event',
  '退出活動': 'Leave event',
  '辦活動': 'Event',
  '有新內容': 'New activity',
  '參加': 'Going',
  '不確定': 'Maybe',
  '不參加': 'Can’t go',
  '未回覆': 'No reply',
  '進行中': 'Happening now',
  '即將到來': 'Upcoming',
  '已結束': 'Past',
  '已取消・{0} 天後封存': 'Canceled · archives in {0} days',
  '已結束・{0} 天後封存': 'Ended · archives in {0} days',
  '{0} 人參加': '{0} going',
  '{0} 人參加・{1} 人不確定・{2} 人不參加': '{0} going · {1} maybe · {2} can’t go',
  '主揪：': 'Host: ',
  '活動已取消': 'This event was canceled',
  '還沒有活動。點右上角的日曆圖示，約大家出來吧！': 'No events yet. Tap the calendar icon at the top to plan one.',
  '{0} 自動封存：對話和檔案會存到你的「我的筆記」，活動會從大家的列表移除。': 'Archives on {0}: the chat and files are saved to your My Notes, and the event is removed for everyone.',
  '{0} 自動封存：對話和檔案會存到主揪的筆記，活動會從列表移除。想保留的話，請先下載。': 'Archives on {0}: the chat and files are saved to the host’s notes, and the event is removed. Download it first if you want a copy.',
  '下載活動內容': 'Download event',
  '延長 30 天': 'Extend 30 days',
  '已延長 30 天': 'Extended by 30 days',
  '改成一般群組': 'Turn into a group',
  '已改成一般群組': 'This is now a regular group',
  '現在封存': 'Archive now',
  '封存中，完成後會出現在你的筆記': 'Archiving. It will appear in your notes when done.',
  '改成一般群組後，內容會一直保留，不會自動封存。確定嗎？': 'As a regular group, everything is kept and nothing is archived automatically. Continue?',
  '確定要取消活動嗎？會通知所有人，內容在 7 天後封存到你的筆記。': 'Cancel this event? Everyone will be notified, and the content is archived to your notes in 7 days.',
  '現在就把內容存到你的筆記，並移除這個活動？': 'Save the content to your notes now and remove this event?',
  '正在打包對話、照片和檔案，內容多的話要等幾分鐘…': 'Packing messages, photos and files. This can take a few minutes…',
  '打包好了。解壓縮後打開「對話紀錄」，就能用瀏覽器看完整內容。': 'Ready. Unzip it and open “Chat history” in a browser to see everything.',
  '下載連結保留 1 天。': 'The download link works for 1 day.',
  '打包失敗，請稍後再試': 'Couldn’t pack the event. Try again later.',
  '活動封存': 'Event archive',
  '活動封存（已取消）': 'Event archive (canceled)',
  '參加：': 'Going: ',
  '{0} 則訊息・{1} 個檔案': '{0} messages · {1} files',
  '例如：跨年烤肉': 'e.g. New Year BBQ',
  '地點（可以不填）': 'Place (optional)',
  '要帶的東西、集合方式…（可以不填）': 'What to bring, where to meet… (optional)',
  '活動名稱': 'Event name',
  '開始': 'Starts',
  '結束': 'Ends',
  '地點': 'Place',
  '邀請誰': 'Invite',
  '搜尋名字': 'Search names',
  '找不到這個人': 'No one found',
  '還沒有可以邀請的人，請先加好友': 'No one to invite yet. Add friends first.',
  '改時間會通知所有人，封存時間也會跟著改。': 'Everyone is notified if you change the time, and the archive date moves with it.',
  '活動結束 30 天後自動封存：對話和檔案會存到主揪的「我的筆記」，活動會從大家的列表移除。': '30 days after it ends, the chat and files are saved to the host’s My Notes, and the event is removed for everyone.',
  '請輸入活動名稱': 'Enter an event name',
  '請選擇活動日期和時間': 'Choose a date and time',
  '結束時間要晚於開始時間': 'The end must be after the start',
  '結束時間已經過了，請選擇之後的時間': 'That end time has passed. Choose a later one.',
  '活動日期太長或太遠': 'The event is too long or too far away',
  '只能邀請好友或同群組的人': 'You can only invite friends or people in your groups',
  '一個活動最多邀請 200 人': 'You can invite up to 200 people',
  '活動已經取消了': 'This event was canceled',
  '活動已經結束了': 'This event has ended',
  '找不到這個活動': 'Event not found',
  '只有主揪可以這樣做': 'Only the host can do this',
  '活動已經封存了': 'This event was archived',
  '已經延長到上限了，可以改成一般群組': 'It can’t be extended further. You can turn it into a group.',
  '還有其他人在活動裡，時間到了會自動封存': 'Others are still in this event. It will archive on schedule.',
  '只剩你一個人了，請改用「現在封存」，內容才會存到你的筆記': 'You’re the last one here. Use “Archive now” so the content is saved to your notes.',
  '{0} 發起了活動「{1}」': '{0} created the event “{1}”',
  '{0} 更改了活動時間': '{0} changed the event time',
  '{0} 更新了活動資訊': '{0} updated the event',
  '{0} 取消了活動，{1} 天後封存': '{0} canceled the event. It archives in {1} days.',
  '{0} 把封存時間延長了 {1} 天': '{0} extended the archive date by {1} days',
  '{0} 把活動改成一般群組，內容會一直保留': '{0} turned the event into a regular group. Everything is kept.',
  '{0} 現在是主揪': '{0} is now the host',
  '這個活動 {0} 天後封存，對話和檔案會存到主揪 {1} 的筆記': 'This event archives in {0} day(s). The chat and files go to the notes of the host, {1}.',
  '{0} 邀請了 {1} 加入活動': '{0} invited {1} to the event',
  '{0} 已退出活動': '{0} left the event',
  '{0} 已刪除帳號並離開活動': '{0} deleted their account and left the event',
  // ── 檢查通知
  '檢查通知': 'Check notifications', '打開設定': 'Open settings', '這台裝置不能收通知': 'This device can’t receive notifications',
  '通知權限已允許': 'Notification permission is on', '通知權限沒有打開': 'Notification permission is off',
  '請到瀏覽器（或系統）設定裡允許 Lian 通知': 'Allow Lian notifications in your browser or system settings',
  'Lian 的通知開關是關閉的': 'Notifications are turned off in Lian', '請打開上面的「新訊息通知」': 'Turn on “New message notifications” in Settings',
  '這台裝置已登記': 'This device is registered', '這台裝置原本沒有登記，已經補上': 'This device wasn’t registered. Fixed.',
  '這台裝置沒有登記成功': 'This device couldn’t be registered', '請確認網路後再檢查一次': 'Check your connection and try again',
  '「{0}」通知類別被關掉了': 'The “{0}” notification category is off', '「{0}」通知設成靜音': 'The “{0}” notification category is silent',
  '新訊息': 'New messages', '來電': 'Calls', '來電響鈴': 'Call ringing',
  '請到手機的 Lian 通知設定打開': 'Turn it on in your phone’s notification settings for Lian', '收得到，但不會響也不會跳出來': 'You’ll receive them, but with no sound or pop-up',
  '通知類別都有開啟': 'All notification categories are on', '沒有允許全螢幕來電': 'Full-screen calls aren’t allowed', '鎖定時來電只會是一般通知': 'On the lock screen, calls appear as a normal notification',
  '無法檢查電池限制': 'Can’t check battery limits', '更新 Lian App 後可以檢查。也可以自己到手機「設定 → 應用程式 → Lian → 電池」選「不受限制」。': 'Update the Lian app to check this, or go to Settings → Apps → Lian → Battery and choose Unrestricted.',
  '手機限制了 Lian 在背景執行': 'Your phone restricts Lian in the background', '這會擋掉通知。請到「電池」選「不受限制」': 'This blocks notifications. Under Battery, choose Unrestricted.',
  '手機把 Lian 列為很少使用的 App': 'Your phone treats Lian as a rarely used app', '通知會被延後。請到「電池」選「不受限制」': 'Notifications are delayed. Under Battery, choose Unrestricted.',
  '電池設定是「最佳化」': 'Battery is set to Optimized', '通知偶爾會延遲。請到「電池」選「不受限制」': 'Notifications may be late at times. Under Battery, choose Unrestricted.',
  '沒有電池限制': 'No battery limits', '勿擾模式開著': 'Do Not Disturb is on', '通知會收到，但不會響': 'Notifications arrive without sound',
  '有 {0} 個聊天室關閉了通知': 'Notifications are off for {0} chats', '這些聊天室只有被 @ 提到才會通知': 'You’ll only be notified there when you’re @mentioned',
  '測試通知送不出去': 'Couldn’t send a test notification', '測試通知送到 {0}／{1} 台裝置': 'Test notification reached {0} of {1} devices', '測試通知已送到 {0} 台裝置': 'Test notification sent to {0} device(s)',
  'App 開著時不會跳出來，關掉 App 後的新訊息才會跳通知': 'It doesn’t pop up while the app is open. New messages will show once you leave the app.',
  '檢查沒有完成': 'The check didn’t finish', '{0} 同意了你的好友邀請': '{0} accepted your friend request',
  '這台手機的通知目前是關閉的，收不到新訊息、好友邀請和來電。要打開嗎？': 'Notifications are off on this phone, so you won’t get new messages, friend requests or calls. Turn them on?',
  'App 關閉或手機鎖定時，新訊息、好友邀請和來電會跳通知': 'Get notified of new messages, friend requests and calls when the app is closed or your phone is locked',
  // ── 密碼鎖
  '指紋或臉部辨識': 'fingerprint or face', '用{0}解鎖': 'Unlock with {0}', '使用{0}': 'Use {0}', '輸入密碼': 'Enter passcode',
  '開啟生物辨識解鎖': 'Turn on biometric unlock', '辨識沒有通過，請再試一次': 'Not recognized. Try again.',
  '辨識失敗太多次，請輸入密碼': 'Too many failed attempts. Enter your passcode.',
  '這台手機目前不能用生物辨識，請輸入密碼': 'Biometrics aren’t available right now. Enter your passcode.',
  '更新 Lian App 後，可以用 Face ID 或指紋解鎖。': 'Update the Lian app to unlock with Face ID or fingerprint.',
  '比對由手機完成，Lian 不會拿到你的臉部或指紋資料': 'Checked by your phone. Lian never receives your face or fingerprint data.',
  '請先在手機的系統設定裡設定，並允許 Lian 使用': 'Set it up in your phone’s settings first, and allow Lian to use it.',
  '密碼鎖': 'Passcode lock', '上鎖': 'Lock', '已上鎖': 'Locked', '取消上鎖': 'Unlock', '輸入解鎖密碼': 'Enter passcode',
  'Lian 已上鎖': 'Lian is locked', '「{0}」已上鎖': '“{0}” is locked', '設定解鎖密碼': 'Set a passcode', '輸入 6 個數字': 'Enter 6 digits',
  '再輸入一次': 'Enter it again', '確認剛才的 6 個數字': 'Confirm your 6 digits', '兩次輸入不一樣，請重新設定': 'The codes didn’t match. Try again.',
  '輸入目前的解鎖密碼': 'Enter current passcode', '忘記密碼？': 'Forgot passcode?', '忘記解鎖密碼': 'Forgot passcode',
  '輸入 Lian 帳號的登入密碼，就能重新設定解鎖密碼': 'Enter your Lian account password to set a new passcode', '登入密碼': 'Account password',
  '下一步': 'Next', '登出': 'Log out', '背景': 'Background', '解鎖密碼錯誤': 'Wrong passcode', '登入密碼錯誤': 'Wrong account password', '密碼要是 6 個數字': 'The passcode must be 6 digits',
  '請先設定解鎖密碼': 'Set a passcode first', '錯誤次數太多，請 {0} 秒後再試': 'Too many attempts. Try again in {0} seconds.',
  '打開 Lian 時要輸入密碼': 'Require passcode to open Lian', '只套用在這台裝置': 'Applies to this device only',
  '離開多久後上鎖': 'Lock after leaving for', '立即': 'Immediately', '1 分鐘': '1 min', '5 分鐘': '5 min', '30 分鐘': '30 min',
  '現在上鎖': 'Lock now', '變更解鎖密碼': 'Change passcode', '移除解鎖密碼': 'Remove passcode', '解鎖密碼已更新': 'Passcode updated',
  '確定要移除解鎖密碼嗎？所有上鎖的聊天室都會解鎖。': 'Remove the passcode? All locked chats will be unlocked.', '解鎖密碼已移除': 'Passcode removed',
  '聊天室已上鎖': 'Chat locked', '已取消上鎖': 'Chat unlocked', '刪除一個數字': 'Delete digit',
  '單一聊天室：打開聊天室，點上方的名字，再按「上鎖」。': 'For a single chat: open it, tap the name at the top, then tap “Lock”.',
  '上鎖的聊天室不會在列表、通知、搜尋、標籤和相簿頁顯示內容。': 'Locked chats don’t show their content in the chat list, notifications, search, tags or albums pages.',
  // ── 共用
  '取消': 'Cancel', '儲存': 'Save', '建立': 'Create', '確認': 'Confirm', '確定': 'OK', '關閉': 'Close', '返回': 'Back',
  '刪除': 'Delete', '編輯': 'Edit', '完成': 'Done', '傳送': 'Send', '送出': 'Send', '更多': 'More', '搜尋': 'Search',
  '載入中…': 'Loading…', '已儲存': 'Saved', '已更新': 'Updated', '邀請': 'Invite', '變更': 'Change', '改名': 'Rename',
  '名稱': 'Name', '類型': 'Type', '顏色': 'Color', '說明': 'Details', '狀態': 'Status', '備註': 'Notes', '全部': 'All', '未讀': 'Unread',
  '我': 'Me', '你': 'You', '（你）': ' (you)', '使用者': 'User', '管理員': 'Admin', '系統': 'System', '其他': 'Other',
  '下載中…': 'Downloading…', '下載失敗': 'Download failed', '網址無效': 'Invalid link', '無法暫存檔案': 'Couldn’t save the file', '無法顯示分享選單': 'Couldn’t open the share sheet',
  '複製': 'Copy', '已複製': 'Copied', '下載': 'Download', '貼圖': 'Sticker', '訊息': 'Messages', '群組': 'Groups',
  // 介面風格、配色
  '紫藍': 'Violet', '青綠': 'Teal', '海藍': 'Ocean', '草綠': 'Green', '橙': 'Orange', '莓紅': 'Berry', '石墨': 'Graphite',
  '清爽': 'Clean', '霓光': 'Neon', '紙本': 'Paper', '介面風格：': 'Style: ',
  // 時間、上線狀態
  '昨天': 'Yesterday', '今天': 'Today', '線上': 'Online', '離線': 'Offline', '剛剛上線': 'Active just now',
  '{0} 分鐘前上線': 'Active {0} min ago', '{0} 小時前上線': 'Active {0} h ago', '最後上線 {0}': 'Last seen {0}',
  // 連線、錯誤
  '登入已過期': 'Your session has expired', '登入已過期，請重新登入': 'Your session has expired. Please log in again.',
  '錯誤 {0}': 'Error {0}', '上傳失敗': 'Upload failed', '已連線': 'Connected',
  '連線中斷，重新連線中…': 'Disconnected, reconnecting…', '連線中斷，正在重新連線…': 'Disconnected, reconnecting…',
  // 聊天列表
  '已刪除的帳號': 'Deleted account', '我的筆記': 'My Notes', '只有你看得到的私人空間': 'A private space only you can see',
  '筆': 'N', '{0} 位成員': '{0} members', '訊息已被管理員移除': 'Message removed by admin', '訊息已收回': 'Message unsent',
  '已封鎖使用者的訊息': 'Message from a blocked user', '[圖片]': '[Photo]', '[影片]': '[Video]', '[語音訊息]': '[Voice message]',
  '[貼圖]': '[Sticker]', '[檔案] {0}': '[File] {0}', '[位置]': '[Location]', '[位置] {0}': '[Location] {0}', '[通話]': '[Call]', '[通話] {0}': '[Call] {0}',
  '你：': 'You: ', '有 {0} 則檢舉待處理': '{0} reports waiting for review',
  // 登入、註冊
  '例如 amy_chen': 'e.g. amy_chen', '朋友會看到的名字': 'The name your friends will see', '至少 6 個字元': 'At least 6 characters',
  '向管理員索取': 'Ask the admin', '顯示名稱': 'Display name', '邀請碼': 'Invite code', '我已閱讀並同意': 'I have read and agree to the',
  '服務條款': 'Terms of Service', '與': 'and', '隱私權政策': 'Privacy Policy',
  '，並了解本服務不容許任何令人反感的內容或騷擾行為。': ', and understand that objectionable content and harassment are not tolerated.',
  '登入': 'Log in', '註冊': 'Sign up', '建立帳號': 'Create account', '密碼': 'Password',
  '請先閱讀並同意服務條款與隱私權政策': 'Please read and accept the Terms of Service and Privacy Policy first',
  '你的資料，存在你自己的伺服器上。': 'Your data lives on your own server.',
  // 側欄
  '個人設定': 'Profile', '連線狀態': 'Connection', '聊天': 'Chats', '人脈': 'People', '設定': 'Settings',
  '切換深色/淺色': 'Toggle dark/light', '切換介面風格（清爽／霓光／紙本）': 'Switch style (Clean / Neon / Paper)', '風格': 'Style',
  '淺色': 'Light', '深色': 'Dark',
  // 首頁
  '夜深了': 'Up late', '早安': 'Good morning', '午安': 'Good afternoon', '下午好': 'Good afternoon', '晚安': 'Good evening',
  '{0} 位朋友現在在線上': '{0} friends online now', '你的對話，只存在你自己的伺服器。': 'Your conversations live only on your own server.',
  '人脈網絡': 'People map', '從圈子、專案、交友圈找人': 'Find people by circles, projects and groups',
  '建立圈子': 'New circle', '把人分進不同的生活圈': 'Sort people into circles', '加好友': 'Add friend',
  '用 ID 搜尋新朋友': 'Find new friends by ID', '只有你看得到的空間': 'A space only you can see',
  '小技巧：拖曳檔案即可傳送・Ctrl+V 貼上圖片・雙擊訊息按愛心': 'Tips: drag files to send · Ctrl+V to paste images · double-click a message to like it',
  '搜尋聊天室或訊息': 'Search chats or messages', '建立群組': 'New group',
  '{0} 正在輸入…': '{0} is typing…', '正在輸入…': 'typing…', '{0} 正在輸入': '{0} is typing', '對方正在輸入': 'typing',
  '記下想法、存放檔案與連結': 'Jot down ideas, keep files and links', '聊天室': 'Chats', '找不到結果': 'No results',
  '這個篩選下沒有聊天': 'No chats in this filter', '還沒有聊天，去「人脈」找朋友聊聊吧！': 'No chats yet. Find friends in People!',
  '取消釘選': 'Unpin', '釘選聊天室': 'Pin chat', '開啟通知': 'Unmute', '關閉通知': 'Mute', '標為已讀': 'Mark as read',
  '已將 {0} 加為好友': 'Added {0} as a friend',
  // 個人設定
  '分享你的心情…': 'Share how you feel…', '頭像已更新': 'Profile photo updated', '更換頭像': 'Change photo',
  '點擊頭像即可更換': 'Tap your photo to change it', '狀態消息': 'Status message', '儲存個人資料': 'Save profile',
  '外觀': 'Appearance', '介面風格': 'Style', '主題': 'Theme', '跟隨系統': 'System', '配色': 'Accent', '字體大小': 'Text size',
  '小': 'S', '中': 'M', '大': 'L', '按 Enter 送出': 'Press Enter to send', '關閉後使用 Ctrl/⌘ + Enter 送出': 'When off, use Ctrl/⌘ + Enter to send',
  '帳號': 'Account', '變更密碼': 'Change password', ' 登出': ' Log out', '刪除帳號': 'Delete account', '永久刪除所有資料': 'Permanently delete all your data',
  '{0} · 自架伺服器 · {1}': '{0} · Self-hosted · {1}', '目前密碼': 'Current password', '新密碼': 'New password', '密碼已變更': 'Password changed',
  '語言 Language': 'Language', '跟隨裝置': 'Device default',
  // 群組
  '搜尋好友': 'Search friends', '沒有符合的好友': 'No matching friends', '沒有可以加入的好友，請先加好友': 'No friends to add yet. Add some friends first.',
  '例如：週末登山團': 'e.g. Weekend hikers', '群組名稱': 'Group name', '邀請成員': 'Invite members',
  // 聊天室
  '找不到這則訊息': 'Message not found', '↓ 新訊息': '↓ New messages', '語音通話': 'Voice call', '視訊通話': 'Video call',
  '搜尋訊息': 'Search messages', '聊天室資訊': 'Chat info', '放開以傳送檔案': 'Drop to send files', '取消置頂': 'Unpin',
  '向上捲動載入更多': 'Scroll up to load more', '這是只屬於你的空間。\n可以存放筆記、連結、照片和檔案。': 'This space is just for you.\nKeep notes, links, photos and files here.',
  '還沒有訊息，打聲招呼吧。': 'No messages yet. Say hi!', '此訊息已被管理員移除': 'This message was removed by an admin',
  '你已收回訊息': 'You unsent a message', '對方已收回訊息': 'This message was unsent', '點一下顯示': 'Tap to show',
  '已封鎖使用者的訊息・點一下顯示': 'Message from a blocked user · tap to show', ' · 點擊下載': ' · tap to download', '(已編輯)': '(edited)',
  '已讀 {0}': 'Read by {0}', '已讀': 'Read', '已傳送': 'Sent', '傳送中…': 'Sending…', '取消傳送': 'Cancel sending', '訊息無法傳送': 'Message could not be sent', '你已不在這個聊天室': 'You are no longer in this chat', '表情反應': 'React', '回覆': 'Reply',
  '複製位置': 'Copy location', '轉傳': 'Forward', '置頂訊息': 'Pin message', '加入我的貼圖': 'Add to my stickers', '做成貼圖': 'Make a sticker',
  '收回': 'Unsend', '要收回這則訊息嗎？所有人都將看不到內容。': 'Unsend this message? No one will be able to see it.', '檢舉': 'Report',
  '封鎖 {0}': 'Block {0}', '移除訊息（管理員）': 'Remove message (admin)',
  '以管理員身分移除這則訊息？所有人都會看到「此訊息已被管理員移除」。': 'Remove this message as an admin? Everyone will see “This message was removed by an admin”.',
  '已移除': 'Removed', '已轉傳到「{0}」': 'Forwarded to “{0}”', '轉傳到…': 'Forward to…', '編輯訊息': 'Edit message', '回覆 {0}': 'Replying to {0}',
  '對方已刪除帳號，無法再傳送訊息': 'This account was deleted. You can no longer send messages.', '你已封鎖這位使用者': 'You blocked this user',
  '已解除封鎖': 'Unblocked', '解除封鎖': 'Unblock', '輸入訊息': 'Message', '照片、影片或檔案': 'Photo, video or file', '分享位置': 'Share location', '存到相簿': 'Save to album', '新增相簿': 'New album', '建立新相簿': 'New album', '從手機加入': 'Add from device', '從聊天室加入': 'Add from chat', '重新命名': 'Rename', '刪除相簿': 'Delete album', '從相簿移除': 'Remove from album', '相簿名稱': 'Album name', '加入': 'Add', '還沒有相簿': 'No albums yet', '打開聊天室': 'Open chat', '拖曳調整聊天清單寬度（雙擊恢復）': 'Drag to resize the chat list (double-click to reset)', '關閉聊天（新訊息不會自動已讀）': 'Close chat (new messages won’t be marked as read)', '已關閉聊天，新訊息不會自動已讀': 'Chat closed. New messages won’t be marked as read', '重新命名相簿': 'Rename album', '已刪除相簿': 'Album deleted', '存到': 'Save to', '拍照': 'Take photo', '拍照或錄影': 'Camera', '錄影': 'Record video', '相簿': 'Albums', '檔案': 'File',
  '傳送檔案或位置': 'Send a file or location', '表情與貼圖': 'Emoji & stickers', '錄製語音': 'Record voice', '表情符號': 'Emoji',
  '「{0}」超過 {1}MB 上限': '“{0}” is over the {1} MB limit', '上傳中 {0}…': 'Uploading {0}…', '上傳中 {0}… {1}%': 'Uploading {0}… {1}%',
  '瀏覽器不支援錄音（需 HTTPS）': 'This browser can’t record audio (HTTPS required)', '無法使用麥克風': 'Can’t use the microphone',
  '錄音中…': 'Recording…', '在此聊天室中搜尋…': 'Search in this chat…', '沒有符合的訊息': 'No matching messages',
  // 聊天室資訊
  '更換群組圖片': 'Change group photo', '已釘選': 'Pinned', '釘選': 'Pin', '已靜音': 'Muted', '通知': 'Notifications', '人脈卡': 'Contact card',
  '成員 {0}': 'Members {0}', '照片・影片': 'Photos · Videos', '檔案・語音': 'Files · Voice', '確定要退出「{0}」嗎？': 'Leave “{0}”?',
  '退出群組': 'Leave group', '尚無照片或影片': 'No photos or videos yet', '尚無檔案': 'No files yet', '變更群組名稱': 'Rename group',
  '此帳號已被停權，如有疑問請聯絡管理員': 'This account has been suspended. Contact the admin if you have questions.',
  '收到新的檢舉，請到管理後台處理': 'New report received. Review it in the admin console.',

  // ── 人脈（people.js）
  '人際關係': 'Relationships', '人際': 'Relations', '人': 'R', '家人、同事、同學、鄰居': 'Family, coworkers, classmates, neighbors',
  '交友圈': 'Social', '交友': 'Social', '友': 'S', '興趣社團、運動夥伴、朋友圈': 'Clubs, sports buddies, friend groups',
  '專案': 'Projects', '案': 'P', '工作專案、活動籌備、短期任務': 'Work projects, event planning, short-term tasks', '圈': 'C',
  '家人': 'Family', '同事': 'Coworkers', '好朋友': 'Close friends',
  '本名': 'Real name', '公司': 'Company', '認識於': 'Met at', '圈子：{0}': 'Circle: {0}', '群組：{0}': 'Group: {0}',
  '{0}（{1}・{2} 人）': '{0} ({1} · {2} people)', '新增圈子': 'New circle', '只顯示「{0}」': 'Show only “{0}”',
  '名字、公司、#標籤、圈子、在哪認識…': 'Name, company, #tag, circle, where you met…', '人脈網絡圖': 'People map',
  '符合「{0}」・{1} 人': 'Matches for “{0}” · {1}', '你的人脈中沒有符合的人。\n': 'No one in your network matches.\n',
  '星號聯絡人・{0}': 'Starred · {0}', '還沒有{0}圈子': 'No {0} circles yet', '＋ 建立圈子': '+ New circle',
  '未分類・{0}': 'Not in a circle · {0}', '點開人脈卡即可分到圈子': 'Open a contact card to add them to circles',
  '還沒有任何人脈。\n': 'Your network is empty.\n', '加第一位好友': 'Add your first friend', '{0}・{1} 人': '{0} · {1} people',
  '開啟圈子群組': 'Open circle group', '建立圈子群組': 'Create circle group', '還沒有成員': 'No members yet', '加入成員': 'Add members',
  '認識於 {0}': 'Met at {0}', '也在其他圈子': 'Also in other circles', '編輯圈子與成員': 'Edit circle & members',
  '建立圈子群組聊天': 'Create a group chat for this circle', '在網絡圖中檢視': 'View in people map', '刪除圈子': 'Delete circle',
  '刪除「{0}」？成員和聊天都不會被刪除。': 'Delete “{0}”? Members and chats won’t be deleted.', '先加入成員再建立群組': 'Add members before creating a group',
  '例如：大學同學、羽球社、Q3 官網改版': 'e.g. College friends, Badminton club, Q3 website redesign', '新圈子': 'New circle', '編輯圈子': 'Edit circle',
  '成員（同一個人可以同時在很多圈子）': 'Members (one person can be in many circles)', '「{0}」已更新': '“{0}” updated', '「{0}」已建立': '“{0}” created',
  '這個帳號已被刪除': 'This account has been deleted', '例如：台大資工、ABC 設計': 'e.g. NTU CS, ABC Design', '例如：2023 京都旅行': 'e.g. Kyoto trip 2023',
  '#攝影 #咖啡 #前端': '#photography #coffee #frontend', '生日、喜好、上次聊到的事…（只有你看得到）': 'Birthday, likes, what you talked about last… (only you can see this)',
  '星號': 'Star', '＋ 新圈子': '+ New circle', '本名 {0}・': 'Real name {0} · ', '所屬圈子': 'Circles', '點一下加入／移出': 'Tap to add / remove',
  '共同群組・{0}': 'Groups in common · {0}', '只有你看得到，也能用來搜尋': 'Only you can see this, and it’s searchable', '暱稱': 'Nickname',
  '公司／學校': 'Company / school', '在哪認識': 'Where you met', '標籤': 'Tags', '封鎖': 'Block', '刪除好友': 'Remove friend',
  '把 {0} 從好友中移除？': 'Remove {0} from your friends?', '人脈卡已儲存': 'Contact card saved', '輸入對方的 ID 或名稱': 'Enter their ID or name',
  '找不到使用者': 'User not found', '{0}・{1}人': '{0} · {1}', '在網絡中找人…': 'Find someone in your network…',
  '{0} 人・{1} 個圈子': '{0} people · {1} circles', '顯示同在某個群組的人之間的連線': 'Show links between people who share a group',
  '┄ 共同群組': '┄ Shared groups', '放大': 'Zoom in', '縮小': 'Zoom out', '全部顯示': 'Fit all', '重新排列': 'Re-arrange',
  '點人看人脈卡・點圈子聚焦・雙擊開聊・拖曳移動・滾輪縮放': 'Tap a person for their card · tap a circle to focus · double-click to chat · drag to move · scroll to zoom',
  '你的人脈網絡還是一顆種子': 'Your network is still a seed', '加好友、建立圈子，網絡就會長出來。': 'Add friends and create circles to grow it.',

  // ── 通話（calls.js）
  '麥克風和相機': 'microphone and camera', '麥克風': 'microphone', '相機': 'camera',
  '這個瀏覽器不支援通話，請改用最新版的 Safari 或 Chrome（網址必須是 https）': 'This browser doesn’t support calls. Use the latest Safari or Chrome (the site must be https).',
  '沒有{0}權限。請到手機或瀏覽器的設定允許 Lian 使用{0}，再試一次': 'No {0} permission. Allow Lian to use the {0} in your phone or browser settings, then try again.',
  '找不到{0}': 'No {0} found', '{0}正被其他 App 使用中': 'The {0} is being used by another app', '無法使用{0}：{1}': 'Can’t use the {0}: {1}',
  '你已經在通話中': 'You’re already in a call', '通話中斷了': 'The call dropped',
  '連不上對方，可能是網路限制。管理員設定通話轉接（TURN）後就能改善': 'Couldn’t reach them, possibly due to network restrictions. The admin can fix this by setting up a TURN relay.',
  '視訊來電': 'Incoming video call', '語音來電': 'Incoming voice call', '已在其他裝置接聽': 'Answered on another device',
  '對方已拒接': 'Call declined', '對方忙線中': 'They’re on another call', '對方沒有接聽': 'No answer', '通話失敗': 'Call failed',
  '無法切換鏡頭': 'Can’t switch camera', '通話': 'Call', '網路不穩…{0}': 'Weak connection… {0}', '視訊': 'Video', '語音': 'Voice',
  '{0}通話撥號中…': (k) => `Calling (${k.toLowerCase()})…`, '{0}來電': (k) => `Incoming ${k.toLowerCase()} call`, '連線中…': 'Connecting…', '對方已接聽，連線中…': 'Answered, connecting…',
  '拒接': 'Decline', '接聽': 'Answer', '靜音': 'Mute', '取消靜音': 'Unmute', '關鏡頭': 'Camera off', '開鏡頭': 'Camera on', '翻轉': 'Flip',
  '掛斷': 'Hang up', '擴音': 'Speaker', '聽筒': 'Earpiece', '藍牙': 'Bluetooth', '耳機': 'Headphones', '{0}通話': '{0} call', '{0}通話 {1}': '{0} call {1}', '對方未接聽': 'No answer', '已取消': 'Cancelled', '已拒接': 'Declined',
  '未接{0}來電': (k) => `Missed ${k.toLowerCase()} call`, '回撥': 'Call back',

  // ── 貼圖（stickers.js）
  '方形': 'Square', '圓角': 'Rounded', '圓形': 'Circle', '已經在你的貼圖裡了': 'Already in your stickers', '已加入我的貼圖': 'Added to my stickers',
  '要從「我的貼圖」刪除這張貼圖嗎？已經傳出去的不受影響。': 'Delete this sticker from My stickers? Ones you already sent won’t be affected.',
  '我的貼圖': 'My stickers', '用照片做貼圖': 'Make a sticker from a photo', '照片做貼圖': 'Photo sticker',
  '匯入貼圖': 'Import stickers', '一次匯入多張貼圖圖檔': 'Import several sticker images at once', '匯入中 {0} / {1}': 'Importing {0} of {1}', '停止': 'Stop',
  '已匯入 {0} 張貼圖': 'Stickers imported: {0}', '貼圖最多 {0} 張，有 {1} 張沒有匯入': 'You can have up to {0} stickers, so {1} weren’t imported',
  '{0} 張匯入失敗：': 'Failed to import ({0}):', '動態貼圖超過 5MB': 'Animated sticker is over 5 MB',
  '用照片做一張，或一次匯入多張現成的圖檔。': 'Make one from a photo, or import several ready-made images.', '表情貼圖': 'Emoji stickers',
  '讀不到這張圖片': 'Couldn’t read this image', '這個檔案無法當成圖片開啟': 'This file can’t be opened as an image', '請選擇圖片檔': 'Please choose an image file',
  '這張圖片無法使用': 'This image can’t be used', '縮放': 'Zoom', '貼圖產生失敗': 'Couldn’t create the sticker',
  '已存進我的貼圖並傳送': 'Saved to my stickers and sent', '已存進我的貼圖': 'Saved to my stickers',
  '拖曳移動照片，用滑桿或雙指縮放': 'Drag to move the photo, use the slider or pinch to zoom', '形狀': 'Shape', '加白邊': 'White border',
  ' 換一張照片': ' Choose another photo',
  '✨ 去背': '✨ Cutout',
  '✨ Lian 有新版本，點這裡更新': '✨ A new version of Lian is ready — tap to update', '這則訊息需要更新 App 才能顯示': 'Update the app to see this message',
  '風格': 'Style', '去背中…': 'Removing background…', '去背失敗': 'Background removal failed',
  '第一次使用要下載去背模型（約 20MB），請稍候…': 'Downloading the cutout model for first use (about 20 MB)…',
  '點一下照片裡想保留的主體，可以重新選取': 'Tap the subject you want to keep to reselect it',
  '找不到主體，點一下照片裡想保留的東西再試一次': 'No subject found. Tap what you want to keep and try again.', '只儲存': 'Save only', '儲存貼圖': 'Save sticker', '儲存並傳送': 'Save & send',

  // ── 位置（location.js）
  '分享的位置': 'Shared location', '在地圖中開啟': 'Open in Maps', '・誤差約 {0}': ' · ±{0}', '{0}・誤差約 {1}': '{0} · ±{1}', '{0} 公尺': '{0} m', '{0} 公里': '{0} km',
  'Google 地圖': 'Google Maps', 'Apple 地圖': 'Apple Maps', '已複製位置': 'Location copied', '這個裝置不支援定位': 'This device doesn’t support location',
  '沒有定位權限。請到手機的「設定」允許 Lian（或瀏覽器）使用位置，再試一次。': 'No location permission. Allow Lian (or your browser) to use location in Settings, then try again.',
  '定位逾時，請到戶外或開啟 Wi-Fi 後再試一次。': 'Location timed out. Go outdoors or turn on Wi-Fi and try again.',
  '目前無法取得位置，請稍後再試。': 'Can’t get your location right now. Please try again later.', '正在取得你的位置…': 'Getting your location…',
  '地點名稱（選填），例如：公司樓下的咖啡店': 'Place name (optional), e.g. the café downstairs', '地點名稱': 'Place name',
  '只會傳送這一次的位置，不會持續追蹤。': 'Only your current location is sent once. You won’t be tracked.', '傳送位置': 'Send location',
  '還沒取得位置': 'No location yet', '已取得位置': 'Location found',

  // ── 推播（push.js、native.js）
  '推播需要 HTTPS 連線（或 localhost）。請照 DEPLOY.md 設定 Cloudflare Tunnel 或反向代理。': 'Push notifications need HTTPS (or localhost). Set up Cloudflare Tunnel or a reverse proxy as described in DEPLOY.md.',
  'iPhone／iPad 請先在 Safari 按「分享 → 加入主畫面」，再從主畫面打開 Lian 開啟推播（需 iOS 16.4 以上）。': 'On iPhone/iPad, tap Share → Add to Home Screen in Safari, then open Lian from the Home Screen to enable notifications (iOS 16.4+).',
  '這個瀏覽器不支援推播通知。': 'This browser doesn’t support push notifications.',
  '通知權限被拒絕，請到瀏覽器（或系統）設定裡允許 Lian 通知': 'Notification permission was denied. Allow Lian notifications in your browser (or system) settings.',
  '開啟推播失敗：{0}': 'Couldn’t turn on notifications: {0}', '{0}\n失敗：{1}': '{0}\nFailed: {1}',
  '已送出測試通知到 {0}／{1} 台裝置': 'Test notification sent to {0} of {1} devices', '送出失敗，請重新開啟推播再試一次': 'Sending failed. Turn notifications off and on again, then retry.',
  '推播通知': 'Push notifications', '新訊息通知': 'New message notifications', '關掉網頁也收得到': 'Even when the page is closed',
  '目前無法使用，原因見下方': 'Not available right now — see below', 'App 關閉或手機鎖定時，新訊息會跳通知': 'Get notified of new messages when the app is closed or your phone is locked',
  '手機鎖定、瀏覽器關閉時，新訊息也會跳通知': 'Get notified of new messages even when your phone is locked or the browser is closed',
  '推播已開啟': 'Notifications on', '通知顯示訊息內容': 'Show message content', '關閉後只顯示「你有一則新訊息」，適合重視隱私': 'When off, notifications only say “You have a new message” — better for privacy',
  '提示音': 'Sound', 'App 開著時收到新訊息播放音效，點下方選擇並試聽': 'Plays when a message arrives while the app is open. Tap one below to choose and preview.',
  '手機鎖定或 App 關閉時跳出的通知，聲音由手機系統決定（可到手機的「設定 → 通知」調整）。': 'When your phone is locked or the app is closed, the sound is set by your phone (Settings → Notifications).',
  '傳送測試通知': 'Send test notification', '你之前封鎖了通知，請到瀏覽器網址列左邊的「網站設定」把通知改成允許。': 'You blocked notifications earlier. Use the site settings next to the address bar to allow them.',
  '註冊推播失敗': 'Couldn’t register for notifications', '這個 App 版本不支援推播，請更新 App': 'This app version doesn’t support notifications. Please update the app.',
  '伺服器尚未設定 Apple 推播，請管理員參考 mobile/README.md': 'The server hasn’t set up Apple push yet. Admin: see mobile/README.md.',
  '通知權限被關閉了，請到 iPhone「設定 → 通知 → Lian」開啟': 'Notifications are off. Turn them on in iPhone Settings → Notifications → Lian.',
  '伺服器尚未設定 Android 推播，請管理員參考 mobile/README.md': 'The server hasn’t set up Android push yet. Admin: see mobile/README.md.',
  '通知權限被關閉了，請到手機「設定 → 應用程式 → Lian → 通知」開啟': 'Notifications are off. Turn them on in Settings → Apps → Lian → Notifications.',
  '等候 Firebase 推播服務逾時': 'Timed out waiting for Firebase push',
  '等候 Apple 推播服務逾時': 'Timed out waiting for Apple push', '你有一則新訊息': 'You have a new message',
  // 提示音
  '叮': 'Ding', '叮咚': 'Chime', '水滴': 'Drop', '木琴': 'Marimba', '鐘聲': 'Bell', '啵': 'Pop',

  // ── 安全、檢舉、管理（safety.js）
  '騷擾或霸凌': 'Harassment or bullying', '垃圾訊息或詐騙': 'Spam or scam', '不當或色情內容': 'Inappropriate or sexual content', '仇恨言論': 'Hate speech',
  '暴力或危險行為': 'Violence or dangerous behavior', '冒充他人': 'Impersonation',
  '封鎖 {0}？\n對方將無法傳一對一訊息給你，你也不會收到對方的通知。對方不會知道被你封鎖。': 'Block {0}?\nThey won’t be able to message you directly and you won’t get their notifications. They won’t be told.',
  '已封鎖 {0}': 'Blocked {0}', '你沒有封鎖任何人': 'You haven’t blocked anyone', '封鎖名單': 'Blocked users', '補充說明（選填）': 'Additional details (optional)',
  '檢舉訊息': 'Report message', '檢舉 {0}': 'Report {0}', '這則訊息和前後幾則對話會一起傳給管理員審查。對方不會知道是誰檢舉的。': 'This message and a few around it will be sent to the admin for review. They won’t know who reported them.',
  '對方的個人資料會一起傳給管理員審查。對方不會知道是誰檢舉的。': 'Their profile will be sent to the admin for review. They won’t know who reported them.',
  '同時封鎖 {0}': 'Also block {0}', '送出檢舉': 'Submit report', '請選擇檢舉原因': 'Please choose a reason',
  '已送出檢舉，管理員會在 24 小時內處理，謝謝你': 'Report sent. The admin will review it within 24 hours. Thank you.',
  '輸入密碼確認': 'Enter your password to confirm', '輸入「刪除」': 'Type “delete”', '永久刪除帳號': 'Delete account permanently',
  '這個動作無法復原。': 'This can’t be undone.', '你的個人資料、頭像會被刪除': 'Your profile and photo will be deleted',
  '你傳過的所有訊息、照片、檔案會從所有聊天室移除': 'All messages, photos and files you sent will be removed from every chat',
  '好友、圈子、人脈筆記和推播設定會全部刪除': 'Friends, circles, contact notes and notification settings will all be deleted',
  '你會退出所有群組': 'You’ll leave all groups', '永久刪除': 'Delete permanently', '請在確認欄輸入「刪除」': 'Type “delete” in the confirmation box',
  '帳號已刪除，謝謝你使用': 'Account deleted. Thanks for using Lian.', '隱私與安全': 'Privacy & safety', '{0} 人': '{0} people',
  '關於與支援': 'About & support', '聯絡管理員': 'Contact the admin', '營運者：{0}': 'Operator: {0}', '管理後台': 'Admin console',
  '總覽': 'Overview', '重新整理': 'Refresh', '待處理檢舉': 'Open reports', '請在 24 小時內處理': 'Handle within 24 hours', '目前沒有': 'None right now',
  '{0} 人在線上 · 7 天內活躍 {1}': '{0} online · {1} active in 7 days', '24 小時內 {0}': '{0} in 24 h', '檔案空間': 'File storage', '資料庫': 'Database',
  '停權帳號': 'Suspended accounts', '上架提醒': 'App store requirements', '通話轉接（TURN）': 'Call relay (TURN)', '✅ 已啟用：行動網路之間也能通話。': '✅ On: calls work across mobile networks too.',
  '⚠️ 已填金鑰，但向 Cloudflare 取得憑證失敗（{0}）。請確認 Turn Token ID 和 API Token 沒有貼錯。': '⚠️ Keys are set, but getting credentials from Cloudflare failed ({0}). Check the Turn Token ID and API Token.',
  '❌ 未設定：部分行動網路會出現「連不上對方」。請照 NAS-SETUP.md 的「通話轉接」設定 CF_TURN_KEY_ID 與 CF_TURN_KEY_API_TOKEN。': '❌ Not set: calls may fail to connect on some mobile networks. Set CF_TURN_KEY_ID and CF_TURN_KEY_API_TOKEN (see NAS-SETUP.md).',
  'App Store 與 Google Play 要求有使用者產生內容的 App：提供檢舉與封鎖、在 24 小時內處理檢舉、移除違規內容並停權違規者。這些都可以在這裡完成。': 'App Store and Google Play require apps with user-generated content to offer reporting and blocking, handle reports within 24 hours, remove violating content and suspend offenders. You can do all of that here.',
  '待處理': 'Open', '已處理': 'Resolved', '已駁回': 'Dismissed', '訊息仍在': 'message still there', '已被收回': 'unsent', '已由管理員移除': 'removed by admin',
  '已不存在': 'no longer exists', '檢舉人：{0}': 'Reported by: {0}', ' @{0} · 已停權': ' @{0} · suspended', '被檢舉的訊息：{0}': 'Reported message: {0}',
  '檢舉使用者': 'User report', '已移除訊息': 'Message removed', '移除訊息': 'Remove message',
  '停權 {0}？對方會立即被登出，且無法再登入。': 'Suspend {0}? They’ll be logged out right away and can’t log in again.', '已停權': 'Suspended', '駁回': 'Dismiss',
  '已標記為處理完成': 'Marked as resolved', '標記已處理': 'Mark resolved', '已處理・{0}': 'Resolved · {0}', '已駁回・{0}': 'Dismissed · {0}', '重新開啟': 'Reopen',
  '沒有待處理的檢舉': 'No open reports', '沒有紀錄': 'Nothing here', '搜尋 ID 或名稱': 'Search ID or name',
  '@{0} · {1} 則訊息 · {2} 次被檢舉 · 加入 {3}': '@{0} · {1} messages · reported {2} times · joined {3}', '解除停權': 'Unsuspend', '已解除停權': 'Unsuspended', '停權': 'Suspend',
  '停權 {0}？對方會立即被登出。': 'Suspend {0}? They’ll be logged out right away.', '取消管理員': 'Remove admin', '設為管理員': 'Make admin',
  '取消 {0} 的管理員身分？': 'Remove admin rights from {0}?', '把 {0} 設為管理員？對方將能看到所有檢舉並停權使用者。': 'Make {0} an admin? They’ll see all reports and can suspend users.',
  '留空表示不需要邀請碼': 'Leave empty to allow sign-up without a code', '顯示在隱私權政策與服務條款': 'Shown in the Privacy Policy and Terms',
  'support@example.com（上架必填）': 'support@example.com (required for app stores)', '一行一個，或用逗號分隔。訊息中的這些字詞會被替換成＊': 'One per line or comma-separated. These words are replaced with ＊ in messages.',
  '開放註冊': 'Open sign-up', '關閉後只有現有使用者能登入': 'When off, only existing users can log in', '營運資訊': 'Operator info', '營運者名稱': 'Operator name',
  '聯絡信箱': 'Contact email', '預覽隱私權政策': 'Preview Privacy Policy', '預覽服務條款': 'Preview Terms', '不當字詞過濾': 'Word filter',
  '設定已儲存': 'Settings saved', '儲存設定': 'Save settings',

  // ── 伺服器回傳的錯誤
  '需要管理員權限': 'Admin rights required', '找不到聊天室': 'Chat not found', '內容過大': 'Content too large', 'JSON 格式錯誤': 'Invalid JSON',
  '此伺服器已關閉註冊': 'Sign-up is closed on this server', '邀請碼錯誤': 'Wrong invite code', 'ID 需為 3–20 個英數字、底線或點': 'ID must be 3–20 letters, numbers, underscores or dots',
  '密碼至少需要 6 個字元': 'Password must be at least 6 characters', '此 ID 已被使用': 'This ID is taken', '帳號或密碼錯誤': 'Wrong ID or password',
  '名稱不可空白': 'Name can’t be empty', '無效的頭像': 'Invalid photo', '舊密碼錯誤': 'Current password is wrong', '新密碼至少需要 6 個字元': 'New password must be at least 6 characters',
  '無效的使用者': 'Invalid user', '無法與此使用者開始聊天': 'Can’t start a chat with this user', '請輸入群組名稱': 'Enter a group name', '未知的聊天室類型': 'Unknown chat type',
  '無效的圖片': 'Invalid image', '無效的訊息': 'Invalid message', '只有群組可以邀請成員': 'Only groups can invite members', '只能退出群組': 'You can only leave groups',
  '找不到圈子': 'Circle not found', '請輸入圈子名稱': 'Enter a circle name', '今天的檢舉次數已達上限，請稍後再試': 'You’ve reached today’s report limit. Try again later.',
  '不能檢舉自己的訊息': 'You can’t report your own message', '一對一聊天': 'Direct chat', '已刪除': 'Deleted', '密碼錯誤': 'Wrong password',
  '你是唯一的管理員，請先在管理後台指派另一位管理員': 'You’re the only admin. Make someone else an admin first.', '無效的狀態': 'Invalid status', '找不到檢舉': 'Report not found',
  '不能停權自己': 'You can’t suspend yourself', '請先取消對方的管理員身分': 'Remove their admin rights first', '至少要保留一位管理員': 'There must be at least one admin',
  '已停權的帳號不能成為管理員': 'Suspended accounts can’t be admins', '找不到訊息（可能已被刪除）': 'Message not found (it may have been deleted)', '聯絡信箱格式錯誤': 'Invalid contact email',
  '不支援的推播服務': 'Unsupported push service', '推播金鑰格式錯誤': 'Invalid push key', '伺服器尚未設定 Apple 推播（APNs），請管理員參考 mobile/README.md': 'The server hasn’t set up Apple push (APNs). Admin: see mobile/README.md.',
  '伺服器尚未設定 Android 推播（FCM），請管理員參考 mobile/README.md': 'The server hasn’t set up Android push (FCM). Admin: see mobile/README.md.',
  '推播 token 格式錯誤': 'Invalid push token', '這個帳號還沒有開啟推播的裝置': 'No devices have notifications turned on for this account yet',
  '貼圖必須是圖片': 'Stickers must be images', '找不到這張圖片': 'Image not found', '貼圖最多 {0} 張，請先刪掉一些': 'You can have up to {0} stickers. Delete some first.',
  '找不到這張貼圖': 'Sticker not found', '檔案超過 {0}MB 上限': 'File is over the {0} MB limit', '檔案過大': 'File too large', '上傳中斷': 'Upload interrupted',
  '請先登入': 'Please log in', '找不到此 API': 'API not found', '伺服器錯誤': 'Server error', '對方已刪除帳號，無法傳送訊息': 'This account was deleted. Messages can’t be sent.',
  '你已封鎖對方，解除封鎖後才能傳送訊息': 'You blocked this user. Unblock them to send messages.', '目前無法傳送訊息給對方': 'You can’t message this user right now',
  '目前只支援一對一通話': 'Only one-to-one calls are supported for now', '對方已刪除帳號，無法通話': 'This account was deleted. You can’t call them.',
  '目前無法撥打給對方': 'You can’t call this user right now', '操作失敗': 'Something went wrong',
  // 伺服器寫進聊天室的系統訊息
  '{0} 建立了群組「{1}」': '{0} created the group “{1}”',
  '{0} 建立了相簿「{1}」，加入 {2} 張照片': '{0} created the album “{1}” with {2} photos', '{0} 建立了相簿「{1}」，加入 {2} 部影片': '{0} created the album “{1}” with {2} videos',
  '{0} 建立了相簿「{1}」，加入 {2} 張照片和影片': '{0} created the album “{1}” with {2} photos and videos', '{0} 建立了相簿「{1}」': '{0} created the album “{1}”',
  '{0} 在相簿「{1}」新增了 {2} 張照片': '{0} added {2} photos to the album “{1}”', '{0} 在相簿「{1}」新增了 {2} 部影片': '{0} added {2} videos to the album “{1}”',
  '{0} 在相簿「{1}」新增了 {2} 張照片和影片': '{0} added {2} photos and videos to the album “{1}”', '{0} 刪除了相簿「{1}」': '{0} deleted the album “{1}”',
  '{0} 個項目': '{0} items', '{0}・{1} 個項目': '{0} · {1} items', '會一起加入 {0} 個項目': '{0} items will be added', '已加入 {0} 個項目': 'Added {0} items', '加入 {0} 個': 'Add {0}', '傳送 {0} 個': 'Send {0}', 'Lian 相簿': 'Lian albums', '從 Lian 相簿傳送': 'Send from Lian albums', '傳送照片或影片': 'Send photos or videos', '這個相簿是空的': 'This album is empty', '還沒有放了照片的相簿。可以在聊天室資訊 → 相簿建立，或長按聊天裡的照片「存到相簿」。': 'No albums with photos yet. Create one in chat info → Albums, or long-press a photo in a chat and choose “Save to album”.',
  '分享到…': 'Share to…', '要一起傳的文字（可以不填）': 'Message to send along (optional)', '搜尋聊天室': 'Search chats', '一次最多分享到 10 個聊天室': 'You can share to up to 10 chats at once', '沒有符合的聊天室': 'No matching chats', '傳送到 {0} 個聊天室': 'Send to {0} chats', '已分享到 {0} 個聊天室': 'Shared to {0} chats', '已分享': 'Shared', '讀不到「{0}」': 'Couldn’t read “{0}”', '「{0}」超過 {1}MB 上限，不會傳送': '“{0}” is over the {1}MB limit and won’t be sent', '傳送失敗': 'Couldn’t send',
  '找不到訊息': 'Message not found', '加標籤': 'Add tag', '有人提到你': 'Mentioned you', '@ 有人提到你': '@ You were mentioned', '所有人': 'Everyone', '通知這個群組的所有成員': 'Notify everyone in this group', '新標籤': 'New tag', '{0} 則訊息': '{0} messages', '{0} 則': '{0}', '拿掉標籤': 'Remove tag', '這則訊息還沒有標籤': 'No tags on this message yet', '輸入標籤，例如 重要、會議、待辦': 'Type a tag, e.g. important, meeting, todo', '常用標籤': 'Frequent tags', '標籤只能用文字、數字或底線，最多 30 字': 'Tags can only use letters, numbers or underscores, up to 30 characters', '標記重點訊息，聊天室成員都看得到；點標籤就能找到所有標了這個標籤的訊息。': 'Mark key messages. Everyone in the chat can see tags; tap a tag to find every message that has it.', '這個聊天室': 'This chat', '所有聊天室': 'All chats', '沒有標了這個標籤的訊息': 'No messages with this tag', '搜尋標籤': 'Search tags', '沒有符合的標籤': 'No matching tags', '還沒有標籤': 'No tags yet', '在訊息裡打 #標籤，或長按訊息選「加標籤」，重要的訊息就會整理到這裡。': 'Type #tag in a message, or long-press a message and choose “Add tag”, and important messages will be collected here.', '還沒有標籤。長按訊息選「加標籤」，或在訊息裡打 #標籤。': 'No tags yet. Long-press a message and choose “Add tag”, or type #tag in a message.', '一則訊息最多 10 個標籤': 'A message can have at most 10 tags', '這個標籤寫在訊息裡，編輯訊息才能拿掉': 'This tag is written in the message. Edit the message to remove it', '只有加標籤的人、發訊息的人或群組建立者可以拿掉': 'Only the person who added the tag, the sender or the group creator can remove it', '找不到標籤': 'Tag not found',
  '請輸入相簿名稱': 'Enter an album name', '已建立相簿「{0}」': 'Album “{0}” created', '已存到相簿「{0}」': 'Saved to “{0}”', '分享': 'Share',
  '上傳已失效，請重新上傳': 'This upload expired. Please try again.', '不支援這種影片格式': 'This video format isn\'t supported', '同時上傳的影片太多，請稍後再試': 'Too many videos uploading. Try again shortly.',
  '伺服器空間不足': 'The server is out of space', '影片還沒傳完': 'The video hasn\'t finished uploading', '檔案大小不正確': 'Invalid file size',
  '相簿裡還沒有照片或影片，按「從手機加入」或「從聊天室加入」': 'No photos or videos yet. Tap “Add from device” or “Add from chat”.',
  '要把這個項目從相簿移除嗎？聊天裡的原始訊息不受影響。': 'Remove this from the album? The original message in the chat stays.',
  '上傳中 0／{0}…': 'Uploading 0/{0}…', '上傳中 {0}／{1}… {2}%': 'Uploading {0}/{1}… {2}%', '「{0}」不是照片或影片': '“{0}” isn\'t a photo or video',
  '請先選擇照片或影片': 'Select photos or videos first', '這個聊天室還沒有照片或影片': 'No photos or videos in this chat yet',
  '要刪除相簿「{0}」嗎？相簿裡的照片會一起刪除，聊天裡的原始訊息不受影響。': 'Delete the album “{0}”? Its photos are removed from the album; the original messages in the chat stay.',
  '在聊天室按右上角的資訊 → 相簿 →「新增相簿」，或在聊天裡長按照片選「存到相簿」。': 'In a chat, tap Info (top right) → Albums → “New album”, or long-press a photo and choose “Save to album”.', '{0} 將群組名稱改為「{1}」': '{0} renamed the group to “{1}”', '{0} 置頂了一則訊息': '{0} pinned a message',
  '{0} 邀請了 {1} 加入群組': '{0} added {1} to the group', '{0} 已退出群組': '{0} left the group', '{0} 已刪除帳號並離開群組': '{0} deleted their account and left the group',
  // 好友邀請
  '{0} 個好友邀請': '{0} friend requests', '你和 {0} 已經是好友了': 'You and {0} are now friends',
  '已送出好友邀請給 {0}，對方同意後就是好友': 'Friend request sent to {0}. You’ll be friends once they accept.',
  '要讓來電在鎖定畫面直接跳出接聽畫面（像一般電話），請在接下來的設定頁開啟「允許全螢幕通知」。': 'To show incoming calls on the lock screen like a phone call, turn on "Allow full screen notifications" on the next settings page.',
  '已拒絕好友邀請': 'Friend request declined', '已取消好友邀請': 'Friend request canceled', '{0} 想加你為好友': '{0} wants to add you as a friend',
  '已和 {0} 成為好友': 'You and {0} are now friends', '{0} 掃描你的 QR code，成為好友了': '{0} scanned your QR code and is now your friend',
  '掃描 QR code': 'Scan QR code', '我的 QR code': 'My QR code', '重設 QR code': 'Reset QR code', '掃 QR code 或用 ID 搜尋': 'Scan a QR code or search by ID',
  '掃描 QR code 直接成為好友；用 ID 搜尋要等對方同意': 'Scanning a QR code adds the friend right away; searching by ID needs their approval',
  '對方掃描後會直接成為你的好友，不需要你同意。請只給信任的人掃描。': 'Anyone who scans this becomes your friend right away, without your approval. Only show it to people you trust.',
  '重設後，舊的 QR code（包含截圖、已分享的）都會失效。確定要重設嗎？': 'After resetting, your old QR code (including screenshots and shared copies) stops working. Reset it?',
  '已重設，舊的 QR code 已失效': 'Reset. Your old QR code no longer works', '把對方的 QR code 對準框框': 'Point the camera at their QR code',
  '從相片讀取': 'Scan from photo', '這不是 Lian 的好友 QR code': 'This isn\'t a Lian friend QR code', '加好友中…': 'Adding friend…',
  '相片裡找不到 QR code': 'No QR code found in the photo', '這個瀏覽器不能開相機，請改用「從相片讀取」': 'This browser can\'t open the camera. Use “Scan from photo” instead.',
  '沒有相機權限，請到設定允許，或改用「從相片讀取」': 'No camera permission. Allow it in Settings, or use “Scan from photo”.', '無法開啟相機': 'Can\'t open the camera',
  '載入失敗，請檢查網路': 'Failed to load, check your connection',
  '掃描太多次了，請稍後再試': 'Too many scans, try again later', '這個 QR code 已失效，請對方重新出示': 'This QR code no longer works. Ask them to show it again.',
  '這是你自己的 QR code': 'This is your own QR code',
  '好友邀請・{0}': 'Friend requests · {0}', '等待對方同意・{0}': 'Waiting for approval · {0}',
  '拒絕': 'Decline', '接受': 'Accept', '取消邀請': 'Cancel request', '已送出好友邀請': 'Request sent', '接受好友邀請': 'Accept request',
  '已送出邀請': 'Request sent', '點一下取消邀請': 'Tap to cancel the request', '對方想加你為好友': 'Wants to add you as a friend',
  '等待對方同意好友邀請': 'Waiting for them to accept', '還不是好友，對方同意後才能聊天': 'Not friends yet. You can chat once they accept.',
  '要先成為好友才能聊天': 'You need to be friends to start a chat', '只能把好友加進群組': 'Only friends can be added to a group',
  '無法加這位使用者為好友': 'You can’t add this user as a friend', '今天送出的好友邀請太多了，請明天再試': 'You’ve sent too many friend requests today. Try again tomorrow.',
  '這個好友邀請已經不存在': 'This friend request no longer exists',
  '圈子裡還有不是好友的人：{0}。等對方同意好友邀請，或先把他們移出圈子': 'Some people in this circle aren’t your friends yet: {0}. Wait for them to accept, or remove them from the circle.',
};

const I18N = { exact: new Map(), patterns: [], cache: new Map() };
for (const [k, v] of Object.entries(EN)) {
  if (!/\{\d\}/.test(k)) { I18N.exact.set(k, v); continue; }
  const order = [];
  const src = k.split(/(\{\d\})/).map((part) => {
    const m = /^\{(\d)\}$/.exec(part);
    if (!m) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const i = Number(m[1]);
    if (order.includes(i)) return '\\' + (order.indexOf(i) + 1);
    order.push(i); return '([\\s\\S]*?)';
  }).join('');
  // 固定文字越長越先比對，避免「{0} 人」搶走「{0} 人・{1} 個圈子」
  I18N.patterns.push({ re: new RegExp('^' + src + '$'), order, v, weight: k.replace(/\{\d\}/g, '').length });
}
I18N.patterns.sort((a, b) => b.weight - a.weight);
const HAS_CJK = /[　-〿㐀-鿿＀-￯]/;

// 翻譯一段介面文字；沒有對應的英文就原樣傳回
function t(s) {
  if (LANG !== 'en' || typeof s !== 'string' || !HAS_CJK.test(s)) return s;
  if (I18N.exact.has(s)) return I18N.exact.get(s);
  if (I18N.cache.has(s)) return I18N.cache.get(s);
  let out = s;
  for (const p of I18N.patterns) {
    const m = p.re.exec(s);
    if (!m) continue;
    const args = [];
    p.order.forEach((idx, gi) => { args[idx] = t(m[gi + 1]); });
    out = typeof p.v === 'function' ? p.v(...args) : p.v.replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
    break;
  }
  if (I18N.cache.size > 3000) I18N.cache.clear();
  I18N.cache.set(s, out);
  return out;
}

// 隱私權政策／服務條款依語言開對應的頁面
const legalUrl = (name) => `/${name}${LANG === 'en' ? '-en' : ''}.html`;
