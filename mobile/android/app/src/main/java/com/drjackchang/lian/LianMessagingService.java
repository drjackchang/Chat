package com.drjackchang.lian;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * 取代 Capacitor 推播外掛的 MessagingService（AndroidManifest 裡把原本的移除）：
 * 來電的 data 推播在這裡直接顯示原生來電畫面（App 被關掉也會被叫醒），其他推播照舊交給外掛。
 */
public class LianMessagingService extends MessagingService {

    @Override
    public void onMessageReceived(@NonNull RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String type = d.get("type");
        if ("call".equals(type)) {
            String callId = d.get("callId");
            if (callId == null) return;
            // App 正開在前景：網頁自己會顯示來電畫面並響鈴，不用再跳通知
            if (MainActivity.visible) return;
            String name = d.get("name");
            IncomingCall.show(this, callId, d.get("chatId"), name == null || name.isEmpty() ? "Lian" : name,
                "1".equals(d.get("video")), "1".equals(d.get("en")));
            return;
        }
        if ("call_end".equals(type)) {
            IncomingCall.cancel(this, d.get("callId"));
            return;
        }
        super.onMessageReceived(msg);
    }

    /**
     * Firebase 換了推播 token。App 沒打開時網頁收不到這件事，伺服器會一直送到舊的 token，通知就漏掉了，
     * 所以在這裡直接向伺服器重新登記（這個方法在背景執行緒，可以連網路）。
     */
    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        IncomingCall.registerPushToken(this, token);
    }
}
