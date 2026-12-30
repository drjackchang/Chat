package com.drjackchang.lian;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 原生來電畫面（規格見 docs/NATIVE-CALLS.md「來電畫面」）。
 * 伺服器送來 FCM data 推播 { type: 'call', callId, chatId, name, video, en } 時，
 * 顯示「來電」通知：鎖定時直接全螢幕（IncomingCallActivity），使用中跳出有接聽／拒接按鈕的橫幅，並像電話一樣持續響鈴。
 * { type: 'call_end', callId } → 停止響鈴、關掉來電畫面。
 */
final class IncomingCall {

    static final String CHANNEL = "incoming_calls";
    static final int NOTIF_ID = 7001;
    static final String EXTRA_CALL_ID = "lian_call_id";
    static final String EXTRA_CHAT_ID = "lian_chat_id";
    static final String EXTRA_ACTION = "lian_call_action";
    static final String EXTRA_NAME = "lian_call_name";
    static final String EXTRA_VIDEO = "lian_call_video";
    static final String EXTRA_EN = "lian_call_en";
    static final String ACTION_ANSWER = "answer";
    static final String ACTION_DECLINE = "com.drjackchang.lian.CALL_DECLINE";
    static final String ACTION_ENDED = "com.drjackchang.lian.CALL_ENDED";
    private static final String PREFS = "lian_call";
    private static final long RING_MS = 45000;

    /** 正在響的來電（只會有一通） */
    static volatile String ringingId = null;

    private IncomingCall() {}

    // ───────────── 網頁登入資訊（拒接時不用打開 App 就能通知伺服器）─────────────

    static void saveSession(Context ctx, String origin, String token) {
        SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        if (token == null || token.isEmpty()) e.remove("token"); else e.putString("token", token);
        if (origin != null && !origin.isEmpty()) e.putString("origin", origin);
        e.apply();
    }

    /** 背景執行緒呼叫：POST /api/calls/:id/decline */
    static void declineOnServer(Context ctx, String callId) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String origin = p.getString("origin", null), token = p.getString("token", null);
        if (origin == null || token == null || callId == null) return;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(origin + "/api/calls/" + Uri.encode(callId) + "/decline").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setDoOutput(true);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = c.getOutputStream()) { os.write("{}".getBytes("UTF-8")); }
            c.getResponseCode();
        } catch (Exception ignored) {
            // 失敗也沒關係：對方響鈴 45 秒後會變成未接
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** 背景執行緒呼叫：用登入資訊把新的推播 token 登記到伺服器，換掉舊的。沒登入或關掉推播時（沒有 token）只記下來 */
    static void registerPushToken(Context ctx, String fcm) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String origin = p.getString("origin", null), token = p.getString("token", null), old = p.getString("fcm", "");
        if (fcm.equals(old)) return;
        if (origin == null || token == null) {
            p.edit().putString("fcm", fcm).apply();
            return;
        }
        HttpURLConnection c = null;
        try {
            org.json.JSONObject body = new org.json.JSONObject().put("token", fcm).put("callUi", true);
            if (!old.isEmpty()) body.put("replaces", old);
            c = (HttpURLConnection) new URL(origin + "/api/push/fcm").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setDoOutput(true);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes("UTF-8")); }
            if (c.getResponseCode() < 300) p.edit().putString("fcm", fcm).apply();
        } catch (Exception ignored) {
            // 失敗也沒關係：下次打開 App 時網頁會重新登記
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // ───────────── 通知 ─────────────

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "來電響鈴", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("語音與視訊來電：全螢幕顯示並響鈴");
        Uri ring = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        ch.setSound(ring, new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] { 0, 800, 600, 800, 600 });
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.setBypassDnd(false);
        nm.createNotificationChannel(ch);
    }

    static boolean canFullScreen(Context ctx) {
        if (Build.VERSION.SDK_INT < 34) return true;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        return nm == null || nm.canUseFullScreenIntent();
    }

    private static int piFlags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }

    /** 接聽：直接開主畫面（不能經過 BroadcastReceiver 再開 Activity，Android 12 以上會被擋） */
    static Intent answerIntent(Context ctx, String callId, String chatId) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        i.putExtra(EXTRA_ACTION, ACTION_ANSWER);
        i.putExtra(EXTRA_CALL_ID, callId);
        i.putExtra(EXTRA_CHAT_ID, chatId);
        return i;
    }

    static void show(Context ctx, String callId, String chatId, String name, boolean video, boolean en) {
        ensureChannel(ctx);
        ringingId = callId;
        int req = callId.hashCode();

        Intent full = new Intent(ctx, IncomingCallActivity.class);
        full.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        full.putExtra(EXTRA_CALL_ID, callId);
        full.putExtra(EXTRA_CHAT_ID, chatId);
        full.putExtra(EXTRA_NAME, name);
        full.putExtra(EXTRA_VIDEO, video);
        full.putExtra(EXTRA_EN, en);
        PendingIntent fullPi = PendingIntent.getActivity(ctx, req, full, piFlags());

        PendingIntent answerPi = PendingIntent.getActivity(ctx, req + 1, answerIntent(ctx, callId, chatId), piFlags());

        Intent decline = new Intent(ctx, CallActionReceiver.class);
        decline.setAction(ACTION_DECLINE);
        decline.putExtra(EXTRA_CALL_ID, callId);
        PendingIntent declinePi = PendingIntent.getBroadcast(ctx, req + 2, decline, piFlags());

        String text = en ? (video ? "Incoming video call" : "Incoming voice call") : (video ? "視訊來電" : "語音來電");
        Person caller = new Person.Builder().setName(name).setImportant(true).build();
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lian)
            .setColor(ctx.getResources().getColor(R.color.lian_accent, null))
            .setContentTitle(name)
            .setContentText("Lian " + text)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(RING_MS)
            .setContentIntent(fullPi)
            .setFullScreenIntent(fullPi, true)
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
            .setVibrate(new long[] { 0, 800, 600, 800, 600 })
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, declinePi, answerPi).setIsVideo(video));
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT; // 一直響到接聽、拒接或逾時
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIF_ID, n);
    }

    /** 停止響鈴；callId 為 null 代表不管哪一通都停 */
    static void cancel(Context ctx, String callId) {
        if (callId != null && ringingId != null && !callId.equals(ringingId)) return;
        ringingId = null;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIF_ID);
        // 通知全螢幕來電畫面關掉自己
        Intent i = new Intent(ACTION_ENDED);
        i.setPackage(ctx.getPackageName());
        if (callId != null) i.putExtra(EXTRA_CALL_ID, callId);
        ctx.sendBroadcast(i);
    }
}
