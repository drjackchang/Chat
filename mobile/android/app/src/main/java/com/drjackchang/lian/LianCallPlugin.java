package com.drjackchang.lian;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.view.WindowManager;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.List;

/**
 * 通話音訊外掛（規格見 docs/NATIVE-CALLS.md，與 iOS 版介面相同）。
 *   start({ video })      → 進入通話模式：語音走聽筒並開距離感測器，視訊走擴音
 *   setRoute({ route })   → 'earpiece' | 'speaker'；有藍牙或耳機時 earpiece 改走它們
 *   end()                 → 恢復一般音訊、關距離感測器（重複呼叫不會出錯）
 *   事件 routeChange      → { route }，插拔耳機、藍牙連線或斷線時通知網頁
 * route 只會是 'earpiece' | 'speaker' | 'bluetooth' | 'headphones'。
 *
 * 原生來電畫面（docs/NATIVE-CALLS.md「來電畫面」）：
 *   capabilities()        → { incomingCallUi: true }（舊版 App 沒有這個方法）
 *   setSession({ origin, token }) → 記住登入，讓鎖定畫面的「拒接」不用打開 App；token 空字串＝登出
 *   getPendingAction()    → { action: 'answer', callId, chatId } 或 {}（冷啟動時從來電畫面按接聽）
 *   clearIncoming({ callId? }) → 停止原生來電響鈴
 *   callSetup()           → { fullScreen }：Android 14 以上要允許「全螢幕通知」才能在鎖定畫面跳出來電
 *   openCallSetup()       → 開系統設定讓使用者允許
 *   事件 callAction       → { action: 'answer', callId, chatId }（App 已在背景時按接聽）
 */
@CapacitorPlugin(
    name = "LianCall",
    permissions = { @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }) }
)
public class LianCallPlugin extends Plugin {

    private AudioManager am;
    private PowerManager.WakeLock proximity;
    private final Handler main = new Handler(Looper.getMainLooper());

    private boolean active = false;
    private boolean video = false;
    private String wanted = "earpiece";   // 使用者（或預設）要的路徑：earpiece | speaker
    private String lastRoute = null;      // 上次通知網頁的路徑，避免重複送事件
    private boolean legacyBt = false;     // Android 11 以下：是否已開啟藍牙 SCO
    private int reasserts = 0;            // 通話中被別人（WebView 的 WebRTC）改掉通訊裝置後，改回來的次數
    private int retries = 0;              // setCommunicationDevice 沒切成功時重試的次數

    private AudioDeviceCallback deviceCallback;
    private AudioManager.OnCommunicationDeviceChangedListener commListener;

    private JSObject pendingAction = null;

    @Override
    public void load() {
        am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        IncomingCall.ensureChannel(getContext());
        if (getActivity() != null) takeCallIntent(getActivity().getIntent(), false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        takeCallIntent(intent, true);
    }

    /** 來電畫面按「接聽」開進來的 Intent：記下來給網頁（只處理一次） */
    private synchronized void takeCallIntent(Intent i, boolean emit) {
        if (i == null || !IncomingCall.ACTION_ANSWER.equals(i.getStringExtra(IncomingCall.EXTRA_ACTION))) return;
        JSObject a = new JSObject();
        a.put("action", "answer");
        a.put("callId", i.getStringExtra(IncomingCall.EXTRA_CALL_ID));
        a.put("chatId", i.getStringExtra(IncomingCall.EXTRA_CHAT_ID));
        i.removeExtra(IncomingCall.EXTRA_ACTION);
        IncomingCall.cancel(getContext(), null);
        pendingAction = a;
        if (emit) notifyListeners("callAction", a);
    }

    // ───────────── 原生來電畫面 ─────────────

    @PluginMethod
    public void capabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("incomingCallUi", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setSession(PluginCall call) {
        IncomingCall.saveSession(getContext(), call.getString("origin", ""), call.getString("token", ""));
        call.resolve();
    }

    @PluginMethod
    public synchronized void getPendingAction(PluginCall call) {
        JSObject ret = pendingAction != null ? pendingAction : new JSObject();
        pendingAction = null;
        call.resolve(ret);
    }

    @PluginMethod
    public void clearIncoming(PluginCall call) {
        IncomingCall.cancel(getContext(), call.getString("callId", null));
        call.resolve();
    }

    @PluginMethod
    public void callSetup(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("fullScreen", IncomingCall.canFullScreen(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void openCallSetup(PluginCall call) {
        try {
            Intent i;
            if (Build.VERSION.SDK_INT >= 34) {
                i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()));
            } else {
                i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("無法開啟設定：" + e.getMessage());
        }
    }

    // ───────────── 介面 ─────────────

    @PluginMethod
    public void start(PluginCall call) {
        // Android 12 以上要有 BLUETOOTH_CONNECT 才能把聲音切到藍牙耳機；沒給也照樣通話
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("bluetooth") != PermissionState.GRANTED) {
            requestPermissionForAlias("bluetooth", call, "startAfterPermission");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void startAfterPermission(PluginCall call) {
        doStart(call);
    }

    private synchronized void doStart(PluginCall call) {
        IncomingCall.cancel(getContext(), null);
        try {
            video = Boolean.TRUE.equals(call.getBoolean("video", false));
            active = true;
            lastRoute = null;
            reasserts = 0;
            retries = 0;
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            // 預設：語音走聽筒、視訊走擴音；但已經接著耳機或藍牙時優先用它們
            wanted = (video && findExternal() == null) ? "speaker" : "earpiece";
            registerCallbacks();
            CallService.start(getContext(), video);
            keepScreenOn(true);
            setVolumeStream(AudioManager.STREAM_VOICE_CALL);
            String route = applyRoute();
            lastRoute = route;
            JSObject ret = new JSObject();
            ret.put("route", route);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("無法切換通話音訊：" + e.getMessage(), e);
        }
    }

    @PluginMethod
    public synchronized void setRoute(PluginCall call) {
        String r = call.getString("route", "earpiece");
        if (!"speaker".equals(r) && !"earpiece".equals(r)) {
            call.reject("route 只能是 earpiece 或 speaker");
            return;
        }
        wanted = r;
        if (!active) {
            // 還沒 start：只記下來，start 時會依通話類型重新決定
            JSObject ret = new JSObject();
            ret.put("route", r);
            call.resolve(ret);
            return;
        }
        String route = applyRoute();
        lastRoute = route;
        JSObject ret = new JSObject();
        ret.put("route", route);
        call.resolve(ret);
    }

    /** 診斷用：目前的通訊裝置、可用的裝置、音訊模式、藍牙權限（網頁寫進通話步驟，送到伺服器日誌） */
    @PluginMethod
    public void diag(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("text", diagText());
        call.resolve(ret);
    }

    @SuppressWarnings("deprecation")
    private String diagText() {
        StringBuilder b = new StringBuilder();
        b.append("mode=").append(am.getMode());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo cur = am.getCommunicationDevice();
            b.append(" cur=").append(cur == null ? "none" : typeName(cur.getType()));
            b.append(" avail=");
            for (AudioDeviceInfo d : am.getAvailableCommunicationDevices()) b.append(typeName(d.getType())).append(',');
            b.append(" btPerm=").append(getPermissionState("bluetooth") == PermissionState.GRANTED ? 1 : 0);
        } else {
            b.append(" sco=").append(am.isBluetoothScoOn() ? 1 : 0).append(" spk=").append(am.isSpeakerphoneOn() ? 1 : 0);
        }
        b.append(" outs=");
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) b.append(typeName(d.getType())).append(',');
        b.append(" vol=").append(am.getStreamVolume(AudioManager.STREAM_VOICE_CALL)).append('/').append(am.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL));
        b.append(" re=").append(reasserts).append(" retry=").append(retries);
        return b.toString();
    }

    private static String typeName(int t) {
        switch (t) {
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE: return "ear";
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER: return "spk";
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO: return "sco";
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP: return "a2dp";
            case AudioDeviceInfo.TYPE_BLE_HEADSET: return "bleHead";
            case AudioDeviceInfo.TYPE_BLE_SPEAKER: return "bleSpk";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET: return "wired";
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES: return "wiredHp";
            case AudioDeviceInfo.TYPE_USB_HEADSET: return "usb";
            default: return "t" + t;
        }
    }

    @PluginMethod
    public void end(PluginCall call) {
        cleanup();
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        cleanup();
        super.handleOnDestroy();
    }

    // ───────────── 音訊路徑 ─────────────

    /** 依 wanted 切換輸出，回傳實際路徑，並依路徑開關距離感測器 */
    private synchronized String applyRoute() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            List<AudioDeviceInfo> devs = am.getAvailableCommunicationDevices();
            AudioDeviceInfo pick;
            if ("speaker".equals(wanted)) {
                pick = find(devs, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
            } else {
                pick = findExternal(devs);
                if (pick == null) pick = find(devs, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE);
            }
            if (pick != null) {
                AudioDeviceInfo cur = am.getCommunicationDevice();
                if (cur == null || cur.getId() != pick.getId()) {
                    // 通話模式要先設好，切到藍牙才會建立通話用的連線（HFP／LE Audio）
                    if (am.getMode() != AudioManager.MODE_IN_COMMUNICATION) am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    boolean ok = am.setCommunicationDevice(pick);
                    // 藍牙剛連上時可能還沒準備好，稍後再試幾次
                    if (!ok && retries < 5) { retries++; main.postDelayed(this::reapply, 500); }
                }
            }
        } else {
            applyLegacy();
        }
        String route = currentRoute();
        updateProximity(route);
        return route;
    }

    @SuppressWarnings("deprecation")
    private void applyLegacy() {
        if ("speaker".equals(wanted)) {
            if (legacyBt) { am.stopBluetoothSco(); am.setBluetoothScoOn(false); legacyBt = false; }
            am.setSpeakerphoneOn(true);
            return;
        }
        am.setSpeakerphoneOn(false);
        boolean bt = hasOutput(AudioDeviceInfo.TYPE_BLUETOOTH_SCO);
        if (bt && !legacyBt) { am.startBluetoothSco(); am.setBluetoothScoOn(true); legacyBt = true; }
        else if (!bt && legacyBt) { am.stopBluetoothSco(); am.setBluetoothScoOn(false); legacyBt = false; }
    }

    @SuppressWarnings("deprecation")
    private String currentRoute() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo d = am.getCommunicationDevice();
            if (d == null) return "earpiece";
            return routeOf(d.getType());
        }
        if (am.isSpeakerphoneOn()) return "speaker";
        if (legacyBt) return "bluetooth";
        if (hasOutput(AudioDeviceInfo.TYPE_WIRED_HEADSET) || hasOutput(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
            || hasOutput(AudioDeviceInfo.TYPE_USB_HEADSET)) return "headphones";
        return "earpiece";
    }

    private static String routeOf(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return "speaker";
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_BLE_SPEAKER:
                return "bluetooth";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
                return "headphones";
            default:
                return "earpiece";
        }
    }

    private static final int[] EXTERNAL = {
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_USB_HEADSET,
    };

    private AudioDeviceInfo findExternal() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return findExternal(am.getAvailableCommunicationDevices());
        AudioDeviceInfo[] outs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
        for (int t : EXTERNAL) for (AudioDeviceInfo d : outs) if (d.getType() == t) return d;
        return null;
    }

    private static AudioDeviceInfo findExternal(List<AudioDeviceInfo> devs) {
        for (int t : EXTERNAL) {
            AudioDeviceInfo d = find(devs, t);
            if (d != null) return d;
        }
        return null;
    }

    private static AudioDeviceInfo find(List<AudioDeviceInfo> devs, int type) {
        for (AudioDeviceInfo d : devs) if (d.getType() == type) return d;
        return null;
    }

    private boolean hasOutput(int type) {
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) if (d.getType() == type) return true;
        return false;
    }

    private static boolean isExternal(int type) {
        for (int t : EXTERNAL) if (t == type) return true;
        return false;
    }

    // ───────────── 耳機、藍牙插拔 ─────────────

    private void registerCallbacks() {
        if (deviceCallback == null) {
            deviceCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                    if (!active) return;
                    // 接上耳機或藍牙：跟一般電話一樣改走它
                    for (AudioDeviceInfo d : added) if (d.isSink() && isExternal(d.getType())) wanted = "earpiece";
                    reapply();
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                    if (active) reapply();
                }
            };
            am.registerAudioDeviceCallback(deviceCallback, main);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && commListener == null) {
            // WebView 的 WebRTC 或系統改了通訊裝置時，同步按鈕文字
            commListener = (device) -> main.post(this::onCommDeviceChanged);
            am.addOnCommunicationDeviceChangedListener(getContext().getMainExecutor(), commListener);
        }
    }

    private void unregisterCallbacks() {
        if (deviceCallback != null) { am.unregisterAudioDeviceCallback(deviceCallback); deviceCallback = null; }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && commListener != null) {
            am.removeOnCommunicationDeviceChangedListener(commListener);
            commListener = null;
        }
    }

    /** 通訊裝置被改了：WebView 的 WebRTC 有時會自己改回聽筒或清掉，要用藍牙／耳機時改回來（每通最多 6 次，避免互搶） */
    private synchronized void onCommDeviceChanged() {
        if (!active) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !"speaker".equals(wanted)) {
            AudioDeviceInfo ext = findExternal(am.getAvailableCommunicationDevices());
            AudioDeviceInfo cur = am.getCommunicationDevice();
            if (ext != null && (cur == null || cur.getId() != ext.getId()) && reasserts < 6) {
                reasserts++;
                main.postDelayed(this::reapply, 200);
                return;
            }
        }
        emitIfChanged();
    }

    private synchronized void reapply() {
        if (!active) return;
        applyRoute();
        emitIfChanged();
    }

    private synchronized void emitIfChanged() {
        if (!active) return;
        String route = currentRoute();
        updateProximity(route);
        if (route.equals(lastRoute)) return;
        lastRoute = route;
        JSObject data = new JSObject();
        data.put("route", route);
        notifyListeners("routeChange", data);
    }

    // ───────────── 距離感測器（語音通話、走聽筒時才開）─────────────

    private void updateProximity(String route) {
        boolean want = active && !video && "earpiece".equals(route);
        if (want) acquireProximity(); else releaseProximity();
    }

    private void acquireProximity() {
        if (proximity == null) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm == null || !pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return;
            proximity = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "lian:call-proximity");
            proximity.setReferenceCounted(false);
        }
        if (!proximity.isHeld()) proximity.acquire(4 * 60 * 60 * 1000L); // 最長 4 小時，避免忘了釋放
    }

    private void releaseProximity() {
        if (proximity != null && proximity.isHeld()) proximity.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY);
    }

    // ───────────── 結束 ─────────────

    @SuppressWarnings("deprecation")
    private synchronized void cleanup() {
        if (!active) return;
        active = false;
        lastRoute = null;
        unregisterCallbacks();
        releaseProximity();
        CallService.stop(getContext());
        keepScreenOn(false);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.clearCommunicationDevice();
            } else {
                am.setSpeakerphoneOn(false);
                if (legacyBt) { am.stopBluetoothSco(); am.setBluetoothScoOn(false); legacyBt = false; }
            }
            am.setMode(AudioManager.MODE_NORMAL);
        } catch (Exception ignored) {
            // 恢復失敗也不能影響通話結束
        }
        setVolumeStream(AudioManager.USE_DEFAULT_STREAM_TYPE);
        // 從鎖定畫面接起的通話結束：主畫面不再顯示在鎖定畫面上
        if (getActivity() instanceof MainActivity) {
            MainActivity a = (MainActivity) getActivity();
            a.runOnUiThread(() -> a.setOverLock(false));
        }
    }

    /** 通話中螢幕不要自動關掉（貼近耳朵時仍由距離感測器關） */
    private void keepScreenOn(boolean on) {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    /** 通話中按音量鍵調整通話音量 */
    private void setVolumeStream(int stream) {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> getActivity().setVolumeControlStream(stream));
    }
}
