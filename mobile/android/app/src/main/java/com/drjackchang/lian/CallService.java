package com.drjackchang.lian;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.util.Locale;

/**
 * 通話中的前景服務（通知列顯示「通話中」）。
 * 沒有它的話，螢幕關掉或切到別的 App 時，Android 會把麥克風靜音、暫停網路，通話就突然沒聲音。
 * 由 LianCallPlugin 在通話開始時啟動（這時 App 一定在前景，系統才允許用麥克風）、結束時停止。
 */
public class CallService extends Service {

    private static final String TAG = "LianCall";
    private static final String CHANNEL = "ongoing_call";
    private static final int NOTIF_ID = 7002;
    private static final String EXTRA_VIDEO = "video";

    private PowerManager.WakeLock cpu;

    static void start(Context ctx, boolean video) {
        try {
            ContextCompat.startForegroundService(ctx, new Intent(ctx, CallService.class).putExtra(EXTRA_VIDEO, video));
        } catch (Exception e) {
            // 系統不允許時通話照常，只是切到背景可能沒聲音
            Log.w(TAG, "無法啟動通話服務", e);
        }
    }

    static void stop(Context ctx) {
        ctx.stopService(new Intent(ctx, CallService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean video = intent != null && intent.getBooleanExtra(EXTRA_VIDEO, false);
        try {
            int type = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                if (video && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }
            }
            ServiceCompat.startForeground(this, NOTIF_ID, notification(video), type);
        } catch (Exception e) {
            Log.w(TAG, "無法進入前景服務", e);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (cpu == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            cpu = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lian:call");
            cpu.setReferenceCounted(false);
            cpu.acquire(4 * 60 * 60 * 1000L); // 最長 4 小時，避免忘了釋放
        }
        return START_NOT_STICKY;
    }

    private android.app.Notification notification(boolean video) {
        boolean zh = Locale.getDefault().getLanguage().equals("zh");
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel ch = new NotificationChannel(CHANNEL, zh ? "通話中" : "Ongoing call", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lian)
            .setColor(ContextCompat.getColor(this, R.color.lian_accent))
            .setContentTitle(zh ? (video ? "視訊通話中" : "語音通話中") : (video ? "Video call in progress" : "Voice call in progress"))
            .setContentText(zh ? "點一下回到通話" : "Tap to return to the call")
            .setContentIntent(PendingIntent.getActivity(this, NOTIF_ID, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(true)
            .setSilent(true)
            .build();
    }

    /** 從最近使用的清單滑掉 App：通話畫面沒了，服務也要停 */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (cpu != null && cpu.isHeld()) cpu.release();
        cpu = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
