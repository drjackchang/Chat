package com.drjackchang.lian;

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
 */
@CapacitorPlugin(name = "LianUi")
public class LianUiPlugin extends Plugin {

    @PluginMethod
    public void setBars(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            Window w = getActivity().getWindow();
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
            c.setAppearanceLightStatusBars(!dark);
            c.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }
}
