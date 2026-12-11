package com.drjackchang.lian;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 自訂外掛要在 super.onCreate 之前註冊（docs/NATIVE-CALLS.md）
        registerPlugin(LianCallPlugin.class);
        registerPlugin(LianFilesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
