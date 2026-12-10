import type { CapacitorConfig } from '@capacitor/cli';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// 只要改 lian.config.json（伺服器網址、Bundle ID、App 名稱），再執行 npx cap sync（iOS、Android 共用）
const app = JSON.parse(readFileSync(join(__dirname, 'lian.config.json'), 'utf8'));
const url = String(app.serverUrl).replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.appName,
  webDir: 'www',
  server: {
    url,                        // App 直接載入你的伺服器，網頁更新不必重新送審
    errorPath: 'offline.html',  // 連不上伺服器時顯示
    allowNavigation: [new URL(url).host],
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#07080d',
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    backgroundColor: '#07080d',
  },
  plugins: {
    PushNotifications: { presentationOptions: [] }, // 前景時不跳橫幅（App 內已即時顯示）
    // iOS：resize 交給 SwiftUI（App.swift 不忽略鍵盤區域）。外掛的 native 模式用整個螢幕計算，在 iPhone Duo 這類可調整視窗大小的裝置上會算錯
    Keyboard: { resize: 'none', resizeOnFullScreen: true },
  },
};
export default config;
