import ImageIO
import UIKit
import UniformTypeIdentifiers

/// 系統分享選單裡的「Lian」。把分享進來的文字、網址、照片、影片、檔案存到 App Group 的 incoming/<隨機>/，
/// 寫好 incoming/pending.json，再打開 Lian（lian://share）。之後由 App 的 LianSharePlugin 交給網頁選聊天室傳送。
/// 照片如果是 HEIC 會先轉成 JPEG（網頁只會壓縮、顯示 JPEG／PNG 這類格式）。
final class ShareViewController: UIViewController {
    private static let appGroup = "group.com.drjackchang.lian"
    private static let maxFiles = 20

    private let label = UILabel()
    private var done = false

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.03, green: 0.03, blue: 0.05, alpha: 0.92)
        let spinner = UIActivityIndicatorView(style: .large)
        spinner.color = .white
        spinner.startAnimating()
        label.text = "正在交給 Lian…"
        label.textColor = .white
        label.font = .preferredFont(forTextStyle: .headline)
        label.textAlignment = .center
        label.numberOfLines = 0
        let stack = UIStackView(arrangedSubviews: [spinner, label])
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: view.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: view.layoutMarginsGuide.trailingAnchor),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !done else { return }
        done = true
        Task { await run() }
    }

    // MARK: - 收下分享的內容

    private struct Saved {
        var file: String
        var name: String
        var mime: String
        var size: Int
    }

    private func run() async {
        guard let root = FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup)?
            .appendingPathComponent("incoming", isDirectory: true) else {
            return fail("無法存取 Lian 的共用資料夾")
        }
        // 上一次沒傳的分享直接蓋掉
        try? FileManager.default.removeItem(at: root)
        let batch = UUID().uuidString
        let dir = root.appendingPathComponent(batch, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        } catch {
            return fail("無法建立暫存資料夾")
        }

        var texts: [String] = []
        var subject = ""
        var files: [Saved] = []
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        for item in items {
            if subject.isEmpty, let t = item.attributedTitle?.string { subject = t }
            for provider in item.attachments ?? [] {
                if files.count >= Self.maxFiles { break }
                if let f = await saveFile(provider, into: dir, batch: batch, index: files.count) {
                    files.append(f)
                } else if let t = await loadText(provider), !t.isEmpty, !texts.contains(t) {
                    texts.append(t)
                }
            }
            // 有些 App 只把文字放在 attributedContentText
            if texts.isEmpty, files.isEmpty, let t = item.attributedContentText?.string, !t.isEmpty { texts.append(t) }
        }

        guard !files.isEmpty || !texts.isEmpty else {
            try? FileManager.default.removeItem(at: root)
            return fail("沒有可以分享的內容")
        }

        let manifest: [String: Any] = [
            "text": texts.joined(separator: "\n"),
            "subject": subject,
            "files": files.map { ["file": $0.file, "name": $0.name, "mime": $0.mime, "size": $0.size] },
        ]
        do {
            let data = try JSONSerialization.data(withJSONObject: manifest)
            try data.write(to: root.appendingPathComponent("pending.json"), options: .atomic)
        } catch {
            return fail("無法儲存分享內容")
        }

        if await openLian() {
            extensionContext?.completeRequest(returningItems: nil)
        } else {
            // 打不開就請使用者自己打開，內容已經存好
            label.text = "已交給 Lian\n打開 Lian 就能選聊天室傳送"
            try? await Task.sleep(nanoseconds: 1_600_000_000)
            extensionContext?.completeRequest(returningItems: nil)
        }
    }

    /// 照片、影片、其他檔案：存成檔案。網址和純文字回 nil，交給 loadText。
    private func saveFile(_ p: NSItemProvider, into dir: URL, batch: String, index: Int) async -> Saved? {
        let types = p.registeredTypeIdentifiers.compactMap { UTType($0) }
        let isWebURL = types.contains { $0.conforms(to: .url) && !$0.conforms(to: .fileURL) }
        let pick = types.first { $0.conforms(to: .movie) || $0.conforms(to: .audiovisualContent) }
            ?? types.first { $0.conforms(to: .image) }
            ?? (isWebURL ? nil : types.first { ($0.conforms(to: .data) || $0.conforms(to: .content)) && !$0.conforms(to: .text) })
            ?? (isWebURL ? nil : types.first { $0.conforms(to: .fileURL) })
        guard let type = pick else { return nil }

        guard let tmp = await loadFile(p, type: type) else { return nil }
        let isImage = type.conforms(to: .image)
        let isHEIC = isImage && (type.conforms(to: .heic) || type.conforms(to: .heif)
            || ["heic", "heif"].contains(tmp.pathExtension.lowercased()))

        var name = Self.safeName(p.suggestedName, tmp.lastPathComponent)
        let ext = (name as NSString).pathExtension
        if ext.isEmpty, let e = UTType(filenameExtension: tmp.pathExtension)?.preferredFilenameExtension ?? type.preferredFilenameExtension {
            name += "." + e
        }
        defer { try? FileManager.default.removeItem(at: tmp.deletingLastPathComponent()) }
        var file = ""
        var dest = dir
        if isHEIC {
            let jpgName = (name as NSString).deletingPathExtension + ".jpg"
            file = "\(index + 1)-\(jpgName)"
            dest = dir.appendingPathComponent(file)
            if Self.jpeg(from: tmp, to: dest) { name = jpgName } else { file = "" }
        }
        if file.isEmpty {
            file = "\(index + 1)-\(name)"
            dest = dir.appendingPathComponent(file)
            try? FileManager.default.removeItem(at: dest)
            do { try FileManager.default.copyItem(at: tmp, to: dest) } catch { return nil }
        }
        let size = (try? dest.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        let mime = UTType(filenameExtension: dest.pathExtension)?.preferredMIMEType
            ?? type.preferredMIMEType ?? "application/octet-stream"
        return Saved(file: "\(batch)/\(file)", name: name, mime: mime, size: size)
    }

    /// loadFileRepresentation 給的暫存檔在回呼結束後就會被刪掉，所以在回呼裡先搬到自己的暫存區
    private func loadFile(_ p: NSItemProvider, type: UTType) async -> URL? {
        await withCheckedContinuation { cont in
            p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                if let url = url {
                    let copy = FileManager.default.temporaryDirectory
                        .appendingPathComponent(UUID().uuidString, isDirectory: true)
                        .appendingPathComponent(url.lastPathComponent)
                    do {
                        try FileManager.default.createDirectory(at: copy.deletingLastPathComponent(), withIntermediateDirectories: true)
                        try FileManager.default.copyItem(at: url, to: copy)
                        return cont.resume(returning: copy)
                    } catch { }
                }
                // 有些 App（例如截圖編輯）只給 UIImage，沒有檔案
                guard type.conforms(to: .image) else { return cont.resume(returning: nil) }
                p.loadItem(forTypeIdentifier: type.identifier) { item, _ in
                    var data: Data?
                    if let img = item as? UIImage { data = img.pngData() }
                    else if let d = item as? Data { data = d }
                    guard let d = data else { return cont.resume(returning: nil) }
                    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
                    let out = folder.appendingPathComponent("image." + (item is UIImage ? "png" : (type.preferredFilenameExtension ?? "img")))
                    let ok = (try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)) != nil
                        && (try? d.write(to: out)) != nil
                    cont.resume(returning: ok ? out : nil)
                }
            }
        }
    }

    private func loadText(_ p: NSItemProvider) async -> String? {
        for type in [UTType.url, UTType.plainText, UTType.text] where p.hasItemConformingToTypeIdentifier(type.identifier) {
            let s: String? = await withCheckedContinuation { cont in
                p.loadItem(forTypeIdentifier: type.identifier) { item, _ in
                    if let u = item as? URL { cont.resume(returning: u.isFileURL ? nil : u.absoluteString) }
                    else if let s = item as? String { cont.resume(returning: s) }
                    else if let a = item as? NSAttributedString { cont.resume(returning: a.string) }
                    else if let d = item as? Data { cont.resume(returning: String(data: d, encoding: .utf8)) }
                    else { cont.resume(returning: nil) }
                }
            }
            if let s = s?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty { return s }
        }
        return nil
    }

    // MARK: - 小工具

    private static func jpeg(from src: URL, to dest: URL) -> Bool {
        guard let source = CGImageSourceCreateWithURL(src as CFURL, nil),
              let out = CGImageDestinationCreateWithURL(dest as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { return false }
        CGImageDestinationAddImageFromSource(out, source, 0, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        return CGImageDestinationFinalize(out)
    }

    private static func safeName(_ suggested: String?, _ fallback: String) -> String {
        var n = (suggested?.isEmpty == false ? suggested! : fallback)
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "\\", with: "_")
            .replacingOccurrences(of: "\0", with: "")
            .replacingOccurrences(of: "\n", with: " ")
        // suggestedName 常常沒有副檔名，用暫存檔的補上
        if (n as NSString).pathExtension.isEmpty, !(fallback as NSString).pathExtension.isEmpty {
            n += "." + (fallback as NSString).pathExtension
        }
        if n.count > 120 { n = String(n.suffix(120)) }
        return n.isEmpty ? "file" : n
    }

    /// 分享延伸功能不能直接用 UIApplication.shared.open，沿著 responder chain 找到 UIApplication 再呼叫
    @MainActor
    private func openLian() async -> Bool {
        guard let url = URL(string: "lian://share") else { return false }
        let sel = NSSelectorFromString("openURL:options:completionHandler:")
        var r: UIResponder? = self
        while let cur = r {
            if let app = cur as? UIApplication, app.responds(to: sel) {
                typealias Open = @convention(c) (AnyObject, Selector, NSURL, NSDictionary, ((Bool) -> Void)?) -> Void
                let f = unsafeBitCast(app.method(for: sel), to: Open.self)
                return await withCheckedContinuation { cont in
                    f(app, sel, url as NSURL, NSDictionary(), { ok in cont.resume(returning: ok) })
                }
            }
            r = cur.next
        }
        return false
    }

    private func fail(_ msg: String) {
        label.text = msg
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            self?.extensionContext?.cancelRequest(withError: NSError(domain: "Lian", code: 1,
                userInfo: [NSLocalizedDescriptionKey: msg]))
        }
    }
}
