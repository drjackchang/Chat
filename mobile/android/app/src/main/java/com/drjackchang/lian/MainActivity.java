package com.drjackchang.lian;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.List;

public class MainActivity extends BridgeActivity {

    /** App 畫面正在前景：來電推播交給網頁顯示，不再跳原生來電畫面 */
    static volatile boolean visible = false;

    /** 網頁選「照片、影片」時改開系統的相片挑選器（像 LINE 開相簿），不開檔案管理 */
    private ValueCallback<Uri[]> mediaCallback;
    private final ActivityResultLauncher<PickVisualMediaRequest> mediaPicker =
        registerForActivityResult(new ActivityResultContracts.PickMultipleVisualMedia(20), this::onMediaPicked);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 自訂外掛要在 super.onCreate 之前註冊（docs/NATIVE-CALLS.md）
        registerPlugin(LianCallPlugin.class);
        registerPlugin(LianFilesPlugin.class);
        registerPlugin(LianSharePlugin.class);
        registerPlugin(LianUiPlugin.class);
        registerPlugin(LianBioPlugin.class);
        registerPlugin(LianNotifPlugin.class);
        showOverLockIfAnswering(getIntent());
        super.onCreate(savedInstanceState);
        LianSharePlugin.accept(this, getIntent());
        EdgeToEdge.enable(this);
        // 沿用 Capacitor 的 WebChromeClient（相機、麥克風、定位權限照舊），只改「選照片、影片」
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
                if (!onlyMedia(params)) return super.onShowFileChooser(view, callback, params);
                if (mediaCallback != null) mediaCallback.onReceiveValue(null);
                mediaCallback = callback;
                try {
                    mediaPicker.launch(new PickVisualMediaRequest.Builder()
                        .setMediaType(ActivityResultContracts.PickVisualMedia.ImageAndVideo.INSTANCE)
                        .build());
                } catch (Exception e) {
                    mediaCallback = null;
                    return super.onShowFileChooser(view, callback, params);
                }
                return true;
            }
        });
    }

    /** accept 只有 image/*、video/*（而且不是要直接開相機拍）才用相片挑選器 */
    private static boolean onlyMedia(WebChromeClient.FileChooserParams params) {
        if (params.isCaptureEnabled()) return false;
        String[] types = params.getAcceptTypes();
        boolean any = false;
        if (types != null) for (String raw : types) {
            for (String t : raw.split(",")) {
                t = t.trim();
                if (t.isEmpty()) continue;
                if (!t.startsWith("image/") && !t.startsWith("video/")) return false;
                any = true;
            }
        }
        return any;
    }

    private void onMediaPicked(List<Uri> uris) {
        ValueCallback<Uri[]> cb = mediaCallback;
        mediaCallback = null;
        if (cb == null) return;
        cb.onReceiveValue(uris == null || uris.isEmpty() ? null : uris.toArray(new Uri[0]));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        showOverLockIfAnswering(intent);
        LianSharePlugin.accept(this, intent);
        super.onNewIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        visible = true;
    }

    @Override
    public void onPause() {
        visible = false;
        super.onPause();
    }

    /** 從鎖定畫面的來電按「接聽」：通話畫面要能顯示在鎖定畫面上（通話結束時 LianCall.end 會關掉） */
    private void showOverLockIfAnswering(Intent i) {
        if (i == null || !IncomingCall.ACTION_ANSWER.equals(i.getStringExtra(IncomingCall.EXTRA_ACTION))) return;
        setOverLock(true);
    }

    void setOverLock(boolean on) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(on);
            setTurnScreenOn(on);
        } else if (on) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }
}
