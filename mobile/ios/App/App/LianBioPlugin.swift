import Capacitor
import LocalAuthentication
import UIKit

/// 密碼鎖的 Face ID／Touch ID 解鎖，和 Android 的 LianBioPlugin 介面相同，網頁 lock.js 共用。
///   available() → { available, type }，type 是 face、touch、optic 或 none
///   authenticate({ reason, cancel }) → { ok, code }；使用者取消或辨識失敗也是 resolve（ok: false），改用密碼
/// 比對由 iOS 完成，App 只會知道通過或沒通過。
@objc(LianBioPlugin)
public class LianBioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LianBioPlugin"
    public let jsName = "LianBio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise),
    ]

    /// 等結果的呼叫。網頁可能在辨識途中重新載入（自動更新），新畫面再呼叫時就接手同一次辨識，不會卡住
    private var current: CAPPluginCall?
    private var running = false

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(becameActive),
                                               name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    deinit { NotificationCenter.default.removeObserver(self) }

    @objc func available(_ call: CAPPluginCall) {
        let ctx = LAContext()
        let ok = ctx.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        let type: String
        switch ctx.biometryType {
        case .faceID: type = "face"
        case .touchID: type = "touch"
        case .opticID: type = "optic"
        default: type = "none"
        }
        call.resolve(["available": ok, "type": type])
    }

    @objc func authenticate(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.current?.resolve(["ok": false, "code": "replaced"])
            self.current = call
            if self.running { return }
            // 從背景回來時，網頁比 App 更早知道自己看得見；這時叫出 Face ID 會直接失敗，等 App 真的在前景再開始
            if UIApplication.shared.applicationState == .active { self.run(call) }
        }
    }

    @objc private func becameActive() {
        guard !running, let call = current else { return }
        run(call)
    }

    private func run(_ call: CAPPluginCall) {
        let ctx = LAContext()
        ctx.localizedFallbackTitle = "" // 不顯示系統的「輸入密碼」，Lian 有自己的密碼畫面
        if let cancel = call.getString("cancel"), !cancel.isEmpty { ctx.localizedCancelTitle = cancel }
        let reason = call.getString("reason") ?? ""
        running = true
        ctx.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason.isEmpty ? "Lian" : reason) { ok, error in
            DispatchQueue.main.async {
                self.running = false
                let call = self.current
                self.current = nil
                if ok {
                    call?.resolve(["ok": true])
                    return
                }
                let code: String
                switch (error as? LAError)?.code {
                case .userCancel, .appCancel, .systemCancel: code = "cancel"
                case .biometryLockout: code = "lockout"
                case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet: code = "unavailable"
                default: code = "failed"
                }
                call?.resolve(["ok": false, "code": code])
            }
        }
    }
}
