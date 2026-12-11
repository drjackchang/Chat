package com.drjackchang.lian;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 來電通知上的「拒接」：停止響鈴，並在背景通知伺服器（不打開 App） */
public class CallActionReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!IncomingCall.ACTION_DECLINE.equals(intent.getAction())) return;
        String callId = intent.getStringExtra(IncomingCall.EXTRA_CALL_ID);
        IncomingCall.cancel(ctx, callId);
        Context app = ctx.getApplicationContext();
        PendingResult pr = goAsync();
        new Thread(() -> {
            try { IncomingCall.declineOnServer(app, callId); } finally { pr.finish(); }
        }).start();
    }
}
