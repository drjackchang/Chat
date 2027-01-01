import Foundation
import AVFoundation
import UIKit
import Capacitor

/// 通話音訊外掛（規格見 docs/NATIVE-CALLS.md）
/// - start({ video })：切成通話模式。語音 → 聽筒＋距離感測器；視訊 → 擴音
/// - setRoute({ route: 'earpiece' | 'speaker' })：切換輸出
/// - proximity({ enabled })：只開關距離感測器（貼近耳朵關螢幕），完全不碰音訊
/// - end()：恢復一般音訊模式（重複呼叫不會出錯）
/// - 事件 routeChange { route }：插拔耳機、藍牙連線變化時通知網頁
///
/// 系統來電畫面（實作在 LianCallKit.swift）：
/// - voipToken()：{ token }，給伺服器送 VoIP 來電推播
/// - pendingAnswer()：{ callId }，App 冷啟動前在系統畫面按了接聽的那通
/// - callAccepted({ callId })／callEnded({ callId })：網頁接聽／結束時同步系統畫面
/// - 事件 callIncoming、callAnswer、callEnd { callId }，callMute { callId, muted }
///
/// WKWebView 的 WebRTC 會自己調整 audio session，所以這裡監聽 routeChange，
/// 在它改動之後重新套用使用者選的路徑。所有狀態都只在主執行緒上讀寫。
@objc(LianCallPlugin)
public class LianCallPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LianCallPlugin"
    public let jsName = "LianCall"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "proximity", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "voipToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pendingAnswer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "callAccepted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "callEnded", returnType: CAPPluginReturnPromise)
    ]

    private enum Wanted { case earpiece, speaker }

    private var active = false
    private var wanted: Wanted = .earpiece
    private var lastReported: String?
    private var reapplyScheduled = false
    private var observers: [NSObjectProtocol] = []

    override public func load() {
        LianCallKit.shared.plugin = self
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
            self?.handleRouteChange(note)
        })
        // 被來電等中斷後恢復時，WebRTC 可能把設定改回去
        observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard let self = self, self.active,
                  let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
            self.scheduleReapply()
        })
        observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self = self, self.active else { return }
            self.configureSession()
            self.applyWanted()
            self.reportRoute()
        })
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
    }

    // MARK: - JS 方法

    @objc func start(_ call: CAPPluginCall) {
        let video = call.getBool("video") ?? false
        DispatchQueue.main.async {
            self.active = true
            self.wanted = video ? .speaker : .earpiece
            self.configureSession()
            self.applyWanted()
            UIDevice.current.isProximityMonitoringEnabled = !video
            let route = self.currentRoute()
            self.lastReported = route
            call.resolve(["route": route])
        }
    }

    @objc func setRoute(_ call: CAPPluginCall) {
        guard let route = call.getString("route"), route == "earpiece" || route == "speaker" else {
            call.reject("route 必須是 'earpiece' 或 'speaker'")
            return
        }
        DispatchQueue.main.async {
            self.wanted = route == "speaker" ? .speaker : .earpiece
            if self.active {
                self.configureSession()
                self.applyWanted()
            }
            let actual = self.currentRoute()
            self.lastReported = actual
            call.resolve(["route": actual])
        }
    }

    /// 通話音訊由 WKWebView 自己管理時用這個，不能呼叫 start()：它會啟用 audio session，通話會沒聲音
    @objc func proximity(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async {
            UIDevice.current.isProximityMonitoringEnabled = enabled
            // 網頁只在通話中呼叫這個方法：通話時不要自動鎖定，end() 時恢復
            UIApplication.shared.isIdleTimerDisabled = true
            // 沒有感測器的裝置設成 true 之後仍然是 false
            call.resolve(["enabled": UIDevice.current.isProximityMonitoringEnabled])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let wasActive = self.active
            self.active = false
            self.lastReported = nil
            UIDevice.current.isProximityMonitoringEnabled = false
            UIApplication.shared.isIdleTimerDisabled = false
            if wasActive {
                let session = AVAudioSession.sharedInstance()
                try? session.overrideOutputAudioPort(.none)
                // 回到一般播放模式，之後的語音訊息、影片才會從喇叭出聲
                try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
                try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            }
            call.resolve()
        }
    }

    // MARK: - 系統來電畫面

    @objc func voipToken(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            LianCallKit.shared.waitForToken { token in
                if let token = token { call.resolve(["token": token]) } else { call.reject("無法取得來電推播 token") }
            }
        }
    }

    @objc func pendingAnswer(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["callId": LianCallKit.shared.pendingAnswer ?? ""])
        }
    }

    @objc func callAccepted(_ call: CAPPluginCall) {
        let id = call.getString("callId") ?? ""
        DispatchQueue.main.async {
            if !id.isEmpty { LianCallKit.shared.webAccepted(id) }
            call.resolve()
        }
    }

    @objc func callEnded(_ call: CAPPluginCall) {
        let id = call.getString("callId") ?? ""
        DispatchQueue.main.async {
            if !id.isEmpty { LianCallKit.shared.webEnded(id) }
            call.resolve()
        }
    }

    // MARK: - 音訊設定

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        let needsCategory = session.category != .playAndRecord
            || session.mode != .voiceChat
            || session.categoryOptions.contains(.defaultToSpeaker)
            || !session.categoryOptions.contains(.allowBluetooth)
        if needsCategory {
            do {
                try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])
            } catch {
                CAPLog.print("LianCall: setCategory 失敗：\(error.localizedDescription)")
            }
        }
        try? session.setActive(true)
    }

    private func applyWanted() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.overrideOutputAudioPort(wanted == .speaker ? .speaker : .none)
        } catch {
            CAPLog.print("LianCall: overrideOutputAudioPort 失敗：\(error.localizedDescription)")
        }
    }

    /// 目前實際的輸出路徑
    private func currentRoute() -> String {
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
        for port in outputs {
            switch port.portType {
            case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .carAudio:
                return "bluetooth"
            case .headphones, .usbAudio, .lineOut:
                return "headphones"
            case .builtInSpeaker, .airPlay, .HDMI:
                return "speaker"
            case .builtInReceiver:
                return "earpiece"
            default:
                continue
            }
        }
        return wanted == .speaker ? "speaker" : "earpiece"
    }

    // MARK: - 路徑變化

    private func handleRouteChange(_ note: Notification) {
        guard active else { return }
        let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
        let reason = raw.flatMap { AVAudioSession.RouteChangeReason(rawValue: $0) }
        // 我們自己 override 造成的變化不用再套用一次，避免來回觸發
        if reason != .override && reason != .newDeviceAvailable {
            scheduleReapply()
        }
        reportRoute()
    }

    /// WebRTC 改動 audio session 之後，下一輪再把使用者選的路徑套回去
    private func scheduleReapply() {
        guard !reapplyScheduled else { return }
        reapplyScheduled = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            guard let self = self else { return }
            self.reapplyScheduled = false
            guard self.active else { return }
            let route = self.currentRoute()
            let external = route == "bluetooth" || route == "headphones"
            let mismatch = (self.wanted == .speaker && route != "speaker")
                || (self.wanted == .earpiece && route == "speaker")
            let session = AVAudioSession.sharedInstance()
            let categoryDrifted = session.category != .playAndRecord
                || session.categoryOptions.contains(.defaultToSpeaker)
            // 接了藍牙或耳機而使用者要聽筒時，交給系統走外接裝置
            if categoryDrifted || (mismatch && !(external && self.wanted == .earpiece)) {
                self.configureSession()
                self.applyWanted()
            }
            self.reportRoute()
        }
    }

    private func reportRoute() {
        guard active else { return }
        let route = currentRoute()
        if route != lastReported {
            lastReported = route
            notifyListeners("routeChange", data: ["route": route])
        }
    }
}
