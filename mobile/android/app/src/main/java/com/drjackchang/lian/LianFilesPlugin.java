package com.drjackchang.lian;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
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
 */
@CapacitorPlugin(name = "LianFiles")
public class LianFilesPlugin extends Plugin {

    @PluginMethod
    public void share(PluginCall call) {
        String raw = call.getString("url");
        if (raw == null || !(raw.startsWith("https://") || raw.startsWith("http://"))) {
            call.reject("網址無效");
            return;
        }
        String name = safeName(call.getString("name"), raw);
        new Thread(() -> {
            File dir = new File(getContext().getCacheDir(), "lian-share/" + UUID.randomUUID());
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
            getActivity().runOnUiThread(() -> {
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", dest);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(type);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri(name, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(call, Intent.createChooser(send, null), "shareResult");
            });
        }).start();
    }

    @ActivityCallback
    private void shareResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("completed", result.getResultCode() == android.app.Activity.RESULT_OK);
        call.resolve(ret);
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
