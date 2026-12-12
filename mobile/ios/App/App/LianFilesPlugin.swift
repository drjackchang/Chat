import Capacitor
import Photos
import UIKit

/// 檔案分享外掛：把聊天裡的照片、影片、檔案下載到 App 暫存區，再開系統分享選單
/// （儲存影像、儲存到「檔案」、AirDrop、傳給其他 App）。
///   share({ url, name }) → 完成時 resolve { completed, activity }，使用者取消也算完成（completed: false）
///   save({ url, name })  → 照片、影片直接存進「照片」App，resolve { folder: "photos" }；
///                          其他檔案回 UNSUPPORTED，網頁改開分享選單（可以「儲存到檔案」）
@objc(LianFilesPlugin)
public class LianFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LianFilesPlugin"
    public let jsName = "LianFiles"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
    ]

    @objc func share(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else {
            call.reject("網址無效")
            return
        }
        let name = Self.safeName(call.getString("name"), fallback: url.lastPathComponent)

        URLSession.shared.downloadTask(with: url) { tmp, response, error in
            if let error = error { call.reject("下載失敗：\(error.localizedDescription)"); return }
            if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                call.reject("下載失敗（\(http.statusCode)）")
                return
            }
            guard let tmp = tmp else { call.reject("下載失敗"); return }
            // 每次放在獨立資料夾，保留原始檔名，分享出去時名稱才正確
            let dir = FileManager.default.temporaryDirectory
                .appendingPathComponent("lian-share", isDirectory: true)
                .appendingPathComponent(UUID().uuidString, isDirectory: true)
            let dest = dir.appendingPathComponent(name)
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try FileManager.default.moveItem(at: tmp, to: dest)
            } catch {
                call.reject("無法暫存檔案")
                return
            }
            DispatchQueue.main.async { self.present(dest, dir: dir, call: call) }
        }.resume()
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else {
            call.reject("網址無效")
            return
        }
        let name = Self.safeName(call.getString("name"), fallback: url.lastPathComponent)
        let ext = (name as NSString).pathExtension.lowercased()
        let isImage = ["jpg", "jpeg", "png", "gif", "heic", "heif", "webp", "avif"].contains(ext)
        let isVideo = ["mp4", "mov", "m4v", "3gp"].contains(ext)
        guard isImage || isVideo else { call.reject("這種檔案不能存到照片", "UNSUPPORTED"); return }

        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("沒有加入照片的權限，請到「設定 > Lian > 照片」允許")
                return
            }
            URLSession.shared.downloadTask(with: url) { tmp, response, error in
                if let error = error { call.reject("下載失敗：\(error.localizedDescription)"); return }
                if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                    call.reject("下載失敗（\(http.statusCode)）")
                    return
                }
                guard let tmp = tmp else { call.reject("下載失敗"); return }
                // 照片 App 靠副檔名判斷格式，搬到有正確檔名的位置再匯入
                let dir = FileManager.default.temporaryDirectory
                    .appendingPathComponent("lian-save", isDirectory: true)
                    .appendingPathComponent(UUID().uuidString, isDirectory: true)
                let dest = dir.appendingPathComponent(name)
                do {
                    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                    try FileManager.default.moveItem(at: tmp, to: dest)
                } catch {
                    call.reject("無法暫存檔案")
                    return
                }
                PHPhotoLibrary.shared().performChanges({
                    if isImage { PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: dest) }
                    else { PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: dest) }
                }) { ok, _ in
                    try? FileManager.default.removeItem(at: dir)
                    if ok { call.resolve(["folder": "photos"]) } else { call.reject("存到照片失敗") }
                }
            }.resume()
        }
    }

    private func present(_ file: URL, dir: URL, call: CAPPluginCall) {
        guard let vc = bridge?.viewController else { call.reject("無法顯示分享選單"); return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        // iPad 一定要指定錨點，否則會閃退；放在畫面中央下方
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = vc.view
            pop.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.maxY - 80, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        sheet.completionWithItemsHandler = { activity, completed, _, _ in
            try? FileManager.default.removeItem(at: dir)
            call.resolve(["completed": completed, "activity": activity?.rawValue ?? ""])
        }
        vc.present(sheet, animated: true)
    }

    /// 去掉路徑字元，避免檔名跳出暫存資料夾
    static func safeName(_ name: String?, fallback: String) -> String {
        let bad = CharacterSet(charactersIn: "/\\:\0")
        let cleaned = (name ?? "").components(separatedBy: bad).joined(separator: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let base = cleaned.isEmpty || cleaned == "." || cleaned == ".." ? fallback : cleaned
        return String(base.prefix(200))
    }
}
