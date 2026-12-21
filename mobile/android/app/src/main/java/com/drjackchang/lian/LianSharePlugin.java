package com.drjackchang.lian;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * 從其他 App 分享到 Lian（系統分享選單選 Lian）。
 * MainActivity 收到 ACTION_SEND／ACTION_SEND_MULTIPLE 時呼叫 accept()：把文字記下來、檔案複製到 App 暫存區
 * （cache/lian-incoming/<隨機>/檔名），完成後通知網頁（"shared" 事件）。網頁再呼叫：
 *   take()  → { text, subject, files: [{ path, name, mime, size }] }，取走後清空
 *   read({ path, offset }) → { data(base64), length }：一次最多 1MB（網頁讀不到本機檔案網址時用）
 *   clear() → 刪掉暫存檔
 */
@CapacitorPlugin(name = "LianShare")
public class LianSharePlugin extends Plugin {

    private static final int CHUNK = 1024 * 1024;
    private static final Object LOCK = new Object();
    private static JSObject pending;
    private static LianSharePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }

    static boolean isShare(Intent i) {
        if (i == null) return false;
        String a = i.getAction();
        return Intent.ACTION_SEND.equals(a) || Intent.ACTION_SEND_MULTIPLE.equals(a);
    }

    /** 在背景執行緒把分享進來的內容存好（content:// 的讀取權限只在這個 Intent 有效，所以要先複製） */
    static void accept(Context ctx, Intent intent) {
        if (!isShare(intent)) return;
        final Context app = ctx.getApplicationContext();
        final String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        final String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        final List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> list = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        } else {
            Uri u = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        }
        if (uris.isEmpty() && intent.getClipData() != null) {
            for (int k = 0; k < intent.getClipData().getItemCount(); k++) {
                Uri u = intent.getClipData().getItemAt(k).getUri();
                if (u != null) uris.add(u);
            }
        }
        final String type = intent.getType();
        // 同一個分享不要處理兩次（Activity 重建時 getIntent() 還是同一個）
        intent.setAction(Intent.ACTION_MAIN);
        new Thread(() -> {
            File root = new File(app.getCacheDir(), "lian-incoming");
            deleteTree(root);
            File dir = new File(root, UUID.randomUUID().toString());
            dir.mkdirs();
            JSArray files = new JSArray();
            for (int n = 0; n < uris.size() && n < 20; n++) {
                try {
                    JSObject f = copy(app, uris.get(n), dir, n, type);
                    if (f != null) files.put(f);
                } catch (Exception ignored) { }
            }
            JSObject d = new JSObject();
            d.put("text", text == null ? "" : text);
            d.put("subject", subject == null ? "" : subject);
            d.put("files", files);
            synchronized (LOCK) { pending = d; }
            LianSharePlugin p = instance;
            if (p != null) p.notifyListeners("shared", new JSObject(), true);
        }).start();
    }

    private static JSObject copy(Context ctx, Uri uri, File dir, int n, String fallbackType) throws Exception {
        ContentResolver cr = ctx.getContentResolver();
        String name = null;
        long size = -1;
        // 只接受別的 App 透過 content:// 給的檔案；file:// 可能指向 Lian 自己的私人檔案
        if (!"content".equals(uri.getScheme())) return null;
        {
            try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME), si = c.getColumnIndex(OpenableColumns.SIZE);
                    if (ni >= 0) name = c.getString(ni);
                    if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
                }
            } catch (Exception ignored) { }
        }
        String mime = cr.getType(uri);
        if (mime == null || mime.isEmpty()) mime = fallbackType != null && !fallbackType.contains("*") ? fallbackType : "application/octet-stream";
        if (name == null || name.isEmpty()) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
            name = "shared-" + (n + 1) + (ext != null ? "." + ext : "");
        }
        name = name.replaceAll("[\\\\/\\x00\\r\\n]", "_");
        if (name.length() > 120) name = name.substring(name.length() - 120);
        File out = new File(dir, (n + 1) + "-" + name);
        long total = 0;
        try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) return null;
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) { os.write(buf, 0, r); total += r; }
        }
        JSObject f = new JSObject();
        f.put("path", out.getAbsolutePath());
        f.put("name", name);
        f.put("mime", mime);
        f.put("size", total > 0 ? total : Math.max(size, 0));
        return f;
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSObject d;
        synchronized (LOCK) { d = pending; pending = null; }
        call.resolve(d == null ? new JSObject() : d);
    }

    @PluginMethod
    public void read(PluginCall call) {
        String path = call.getString("path");
        long offset = call.getLong("offset", 0L);
        File root = new File(getContext().getCacheDir(), "lian-incoming");
        try {
            File f = new File(path == null ? "" : path).getCanonicalFile();
            if (!f.getPath().startsWith(root.getCanonicalPath() + File.separator) || !f.isFile()) {
                call.reject("找不到檔案");
                return;
            }
            try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
                raf.seek(Math.max(0, offset));
                byte[] buf = new byte[CHUNK];
                int len = raf.read(buf);
                if (len < 0) len = 0;
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(buf, 0, len, Base64.NO_WRAP));
                r.put("length", len);
                call.resolve(r);
            }
        } catch (Exception e) {
            call.reject("讀取失敗");
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        new Thread(() -> deleteTree(new File(getContext().getCacheDir(), "lian-incoming"))).start();
        call.resolve();
    }

    private static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
