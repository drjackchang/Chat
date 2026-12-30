package com.drjackchang.lian;

import android.content.res.Configuration;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 狀態列（時間、電量）和底部導覽列的圖示顏色跟著 Lian 的主題。
 * EdgeToEdge 預設跟著手機的深色模式：手機是深色、Lian 用淺色主題時，白色圖示疊在淺色標題列上會看不到。
 * 網頁 native.js 的 setNativeBars() 在主題改變時呼叫 setBars({ dark })。
 * 手機切換深淺色、旋轉時，EdgeToEdge 和 Capacitor 的 SystemBars 會把顏色改回去，所以記住主題、之後再套用一次。
 */
@CapacitorPlugin(name = "LianUi")
public class LianUiPlugin extends Plugin {

    /** 網頁最後指定的主題；null 代表還沒指定，用系統預設 */
    private Boolean dark = null;

    @PluginMethod
    public void setBars(PluginCall call) {
        boolean d = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            dark = d;
            apply();
            call.resolve();
        });
    }

    private void apply() {
        if (dark == null || getActivity() == null) return;
        Window w = getActivity().getWindow();
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
        c.setAppearanceLightStatusBars(!dark);
        c.setAppearanceLightNavigationBars(!dark);
    }

    /** 等其他人都改完再套用（post 排到這一輪之後） */
    private void applyLater() {
        if (getActivity() != null) getActivity().getWindow().getDecorView().post(this::apply);
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        applyLater();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        applyLater();
    }
}
