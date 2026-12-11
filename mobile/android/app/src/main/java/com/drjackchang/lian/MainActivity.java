package com.drjackchang.lian;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** App 畫面正在前景：來電推播交給網頁顯示，不再跳原生來電畫面 */
    static volatile boolean visible = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 自訂外掛要在 super.onCreate 之前註冊（docs/NATIVE-CALLS.md）
        registerPlugin(LianCallPlugin.class);
        registerPlugin(LianFilesPlugin.class);
        showOverLockIfAnswering(getIntent());
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        showOverLockIfAnswering(intent);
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
