package com.drjackchang.lian;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricManager.Authenticators;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 密碼鎖的指紋／臉部解鎖，和 iOS 的 LianBioPlugin 介面相同，網頁 lock.js 共用。
 *   available() → { available, type }，Android 分不出是指紋還是臉部，type 固定是 biometric
 *   authenticate({ title, reason, cancel }) → { ok, code }；取消或失敗也是 resolve（ok: false），改用密碼
 * 比對由系統完成，App 只會知道通過或沒通過。
 */
@CapacitorPlugin(name = "LianBio")
public class LianBioPlugin extends Plugin {

    private static final int KIND = Authenticators.BIOMETRIC_WEAK;
    /** 等結果的呼叫。網頁可能在辨識途中重新載入（自動更新），新畫面再呼叫時就接手同一次辨識，不會卡住 */
    private PluginCall current;
    private boolean running;

    @PluginMethod
    public void available(PluginCall call) {
        boolean ok = BiometricManager.from(getContext()).canAuthenticate(KIND) == BiometricManager.BIOMETRIC_SUCCESS;
        JSObject r = new JSObject();
        r.put("available", ok);
        r.put("type", ok ? "biometric" : "none");
        call.resolve(r);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (current != null) finish(false, "replaced");
            current = call;
            // App 還沒回到前景時叫出辨識視窗會被系統忽略，等 onResume 再開始
            if (!running && getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)) run(call);
        });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (current == null || running) return;
        // onResume 進行中狀態還沒更新完，排到下一輪再顯示
        getActivity().getWindow().getDecorView().post(() -> {
            if (current != null && !running) run(current);
        });
    }

    private void run(PluginCall call) {
        running = true;
        try {
            BiometricPrompt prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        running = false;
                        finish(true, null);
                    }

                    @Override
                    public void onAuthenticationError(int error, @NonNull CharSequence message) {
                        running = false;
                        finish(false, code(error));
                    }
                });
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(call.getString("title", "Lian"))
                .setNegativeButtonText(call.getString("cancel", "Cancel"))
                .setAllowedAuthenticators(KIND)
                .setConfirmationRequired(false);
            String reason = call.getString("reason", "");
            if (reason != null && !reason.isEmpty()) info.setSubtitle(reason);
            prompt.authenticate(info.build());
        } catch (RuntimeException e) {
            running = false;
            finish(false, "failed");
        }
    }

    private static String code(int error) {
        switch (error) {
            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
            case BiometricPrompt.ERROR_USER_CANCELED:
            case BiometricPrompt.ERROR_CANCELED:
                return "cancel";
            case BiometricPrompt.ERROR_LOCKOUT:
            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                return "lockout";
            case BiometricPrompt.ERROR_HW_NOT_PRESENT:
            case BiometricPrompt.ERROR_HW_UNAVAILABLE:
            case BiometricPrompt.ERROR_NO_BIOMETRICS:
                return "unavailable";
            default:
                return "failed";
        }
    }

    private void finish(boolean ok, String code) {
        PluginCall call = current;
        current = null;
        if (call == null) return;
        JSObject r = new JSObject();
        r.put("ok", ok);
        if (code != null) r.put("code", code);
        call.resolve(r);
    }
}
