package com.drjackchang.lian;

import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.UUID;

/**
 * 檔案分享外掛（與 iOS 版介面相同）：把聊天裡的照片、影片、檔案下載到 App 暫存區，
 * 再開系統分享選單（存到相簿／雲端硬碟、傳給其他 App）。
 *   share({ url, name }) → 分享選單關閉後 resolve { completed }
 *   save({ url, name })  → 交給系統的下載管理員存到手機：照片放「Pictures/Lian」、影片放「Movies/Lian」
 *                          （相簿看得到），其他檔案放「Download/Lian」。開始下載就 resolve { folder }，
 *                          通知列會顯示進度與完成。Android 9 以下要儲存權限，回 UNSUPPORTED，網頁改用分享。
 * completed：使用者有沒有在選單裡選了某個 App。Android 的分享選單關閉後幾乎都回 RESULT_CANCELED，
 * 所以改用選單的「已選擇目標」回呼（EXTRA_CHOSEN_COMPONENT）來判斷。
 * 暫存檔：接收的 App 可能在選單關閉後才讀檔（例如雲端硬碟上傳），所以不立刻刪，
 * 而是每次分享前清掉 1 小時以前的暫存資料夾。
 */
@CapacitorPlugin(name = "LianFiles")
public class LianFilesPlugin extends Plugin {

    private static final String CHOSEN = "com.drjackchang.lian.LIAN_FILES_CHOSEN";
    private static final long KEEP_MS = 60 * 60 * 1000L;
    private volatile boolean chosen = false;
    private BroadcastReceiver chosenReceiver;

    @Override
    public void load() {
        chosenReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) { chosen = true; }
        };
        ContextCompat.registerReceiver(getContext(), chosenReceiver, new IntentFilter(CHOSEN), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        if (chosenReceiver != null) {
            try { getContext().unregisterReceiver(chosenReceiver); } catch (Exception ignored) { }
            chosenReceiver = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void share(PluginCall call) {
        String raw = call.getString("url");
        if (raw == null || !(raw.startsWith("https://") || raw.startsWith("http://"))) {
            call.reject("網址無效");
            return;
        }
        String name = safeName(call.getString("name"), raw);
        new Thread(() -> {
            File root = new File(getContext().getCacheDir(), "lian-share");
            cleanOld(root);
            File dir = new File(root, UUID.randomUUID().toString());
            File dest = new File(dir, name);
            HttpURLConnection conn = null;
            String mime = null;
            try {
                if (!dir.mkdirs()) throw new Exception("mkdir");
                conn = (HttpURLConnection) new URL(raw).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) { call.reject("下載失敗（" + code + "）"); return; }
                mime = conn.getContentType();
                try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
            } catch (Exception e) {
                call.reject("下載失敗");
                return;
            } finally {
                if (conn != null) conn.disconnect();
            }
            if (mime == null || mime.startsWith("application/octet-stream")) {
                String ext = MimeTypeMap.getFileExtensionFromUrl(Uri.encode(name));
                String guess = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
                mime = guess != null ? guess : "application/octet-stream";
            } else {
                mime = mime.split(";")[0].trim();
            }
            final String type = mime;
            if (getActivity() == null) { call.reject("下載失敗"); return; }
            getActivity().runOnUiThread(() -> {
                try {
                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", dest);
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType(type);
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.setClipData(ClipData.newRawUri(name, uri));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    // 使用者選了某個 App 時，系統會送這個廣播（只送給自己的 App）
                    Intent picked = new Intent(CHOSEN).setPackage(getContext().getPackageName());
                    PendingIntent pi = PendingIntent.getBroadcast(getContext(), 0, picked,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
                    chosen = false;
                    startActivityForResult(call, Intent.createChooser(send, null, pi.getIntentSender()), "shareResult");
                } catch (Exception e) {
                    call.reject("下載失敗");
                }
            });
        }).start();
    }

    @PluginMethod
    public void save(PluginCall call) {
        String raw = call.getString("url");
        if (raw == null || !(raw.startsWith("https://") || raw.startsWith("http://"))) {
            call.reject("網址無效");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("這個 Android 版本不支援直接下載", "UNSUPPORTED");
            return;
        }
        String name = safeName(call.getString("name"), raw);
        String ext = MimeTypeMap.getFileExtensionFromUrl(Uri.encode(name));
        String mime = ext == null || ext.isEmpty() ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
        String dir = mime != null && mime.startsWith("image/") ? Environment.DIRECTORY_PICTURES
            : mime != null && mime.startsWith("video/") ? Environment.DIRECTORY_MOVIES
            : Environment.DIRECTORY_DOWNLOADS;
        try {
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(raw))
                .setTitle(name)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(dir, "Lian/" + name);
            if (mime != null) req.setMimeType(mime);
            DownloadManager dm = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(req);
            JSObject ret = new JSObject();
            ret.put("folder", dir + "/Lian");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("下載失敗");
        }
    }

    @ActivityCallback
    private void shareResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("completed", chosen || result.getResultCode() == android.app.Activity.RESULT_OK);
        chosen = false;
        call.resolve(ret);
    }

    /** 刪掉 1 小時以前的暫存資料夾 */
    private static void cleanOld(File root) {
        File[] dirs = root.listFiles();
        if (dirs == null) return;
        long cutoff = System.currentTimeMillis() - KEEP_MS;
        for (File d : dirs) if (d.lastModified() < cutoff) deleteTree(d);
    }

    private static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** 去掉路徑字元，避免檔名跳出暫存資料夾 */
    static String safeName(String name, String url) {
        String n = name == null ? "" : name.replaceAll("[/\\\\:\\x00]", "_").trim();
        if (n.isEmpty() || n.equals(".") || n.equals("..")) {
            String path = Uri.parse(url).getLastPathSegment();
            n = path == null || path.isEmpty() ? "file" : path;
        }
        return n.length() > 200 ? n.substring(0, 200) : n;
    }
}
