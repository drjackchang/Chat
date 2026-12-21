import Capacitor
import UIKit

/// 從其他 App 分享到 Lian（系統分享選單選 Lian），和 Android 的 LianSharePlugin 介面相同，網頁 share.js 共用。
/// 分享延伸功能（ShareExtension/ShareViewController.swift）把文字、檔案存到 App Group 的 incoming/<隨機>/，
/// 寫好 incoming/pending.json 後打開 lian://share。App 回到前景、或網頁啟動時呼叫 take()，就會拿到內容：
///   take()  → { text, subject, files: [{ path, name, mime, size }] }，取走後刪掉 pending.json
///   read({ path, offset }) → { data(base64), length }：一次最多 1MB
///   clear() → 刪掉暫存檔
@objc(LianSharePlugin)
public class LianSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LianSharePlugin"
    public let jsName = "LianShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    static let appGroup = "group.com.drjackchang.lian"
    private static let chunk = 1024 * 1024

    static var incomingRoot: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
            .appendingPathComponent("incoming", isDirectory: true)
    }
    private static var pendingFile: URL? { incomingRoot?.appendingPathComponent("pending.json") }

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(becameActive),
                                               name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    deinit { NotificationCenter.default.removeObserver(self) }

    /// 有新的分享就通知網頁（網頁再呼叫 take()）。網頁還沒載入時事件會保留到有人聽。
    @objc private func becameActive() {
        guard let f = Self.pendingFile, FileManager.default.fileExists(atPath: f.path) else { return }
        notifyListeners("shared", data: [:], retainUntilConsumed: true)
    }

    @objc func take(_ call: CAPPluginCall) {
        guard let root = Self.incomingRoot, let f = Self.pendingFile,
              let data = try? Data(contentsOf: f),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            call.resolve([:])
            return
        }
        try? FileManager.default.removeItem(at: f)
        var files: [[String: Any]] = []
        for item in obj["files"] as? [[String: Any]] ?? [] {
            guard let rel = item["file"] as? String else { continue }
            let url = root.appendingPathComponent(rel)
            guard Self.inside(url, root), FileManager.default.fileExists(atPath: url.path) else { continue }
            files.append([
                "path": url.path,
                "name": item["name"] as? String ?? url.lastPathComponent,
                "mime": item["mime"] as? String ?? "application/octet-stream",
                "size": item["size"] as? Int ?? 0,
            ])
        }
        call.resolve([
            "text": obj["text"] as? String ?? "",
            "subject": obj["subject"] as? String ?? "",
            "files": files,
        ])
    }

    @objc func read(_ call: CAPPluginCall) {
        guard let root = Self.incomingRoot, let path = call.getString("path") else {
            call.reject("找不到檔案")
            return
        }
        let url = URL(fileURLWithPath: path)
        guard Self.inside(url, root), let h = try? FileHandle(forReadingFrom: url) else {
            call.reject("找不到檔案")
            return
        }
        defer { try? h.close() }
        let offset = max(0, call.getInt("offset") ?? 0)
        do {
            try h.seek(toOffset: UInt64(offset))
            let data = try h.read(upToCount: Self.chunk) ?? Data()
            call.resolve(["data": data.base64EncodedString(), "length": data.count])
        } catch {
            call.reject("讀取失敗")
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        if let root = Self.incomingRoot {
            DispatchQueue.global(qos: .utility).async {
                // pending.json 還在表示有新的分享還沒取走，留著
                let items = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
                if items.contains(where: { $0.lastPathComponent == "pending.json" }) { return }
                for u in items { try? FileManager.default.removeItem(at: u) }
            }
        }
        call.resolve()
    }

    /// 只允許讀 incoming 資料夾裡面的檔案
    private static func inside(_ url: URL, _ root: URL) -> Bool {
        let p = url.standardizedFileURL.resolvingSymlinksInPath().path
        let r = root.standardizedFileURL.resolvingSymlinksInPath().path
        return p.hasPrefix(r + "/")
    }
}
