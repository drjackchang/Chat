package com.drjackchang.lian;

import android.Manifest;
import android.content.Context;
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

    private AudioDeviceCallback deviceCallback;
    private AudioManager.OnCommunicationDeviceChangedListener commListener;

    @Override
    public void load() {
        am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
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
        try {
            video = Boolean.TRUE.equals(call.getBoolean("video", false));
            active = true;
            lastRoute = null;
            am.setMode(AudioManager.MODE_IN_COMMUNICATION);
            // 預設：語音走聽筒、視訊走擴音；但已經接著耳機或藍牙時優先用它們
            wanted = (video && findExternal() == null) ? "speaker" : "earpiece";
            registerCallbacks();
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
                if (cur == null || cur.getId() != pick.getId()) am.setCommunicationDevice(pick);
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
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_BLE_HEADSET,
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
            commListener = (device) -> main.post(this::emitIfChanged);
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
    }

    /** 通話中按音量鍵調整通話音量 */
    private void setVolumeStream(int stream) {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> getActivity().setVolumeControlStream(stream));
    }
}
