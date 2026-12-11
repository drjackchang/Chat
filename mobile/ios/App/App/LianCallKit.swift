import Foundation
import AVFoundation
import CallKit
import PushKit
import UIKit

/// 系統來電畫面（CallKit）＋ VoIP 推播（PushKit），規格見 docs/NATIVE-CALLS.md「來電畫面」
///
/// - App 啟動時就註冊 PushKit，取得 VoIP token（網頁用 LianCall.voipToken() 拿去伺服器登記）。
/// - 收到 VoIP 推播一定要立刻回報 CallKit：鎖定時會點亮螢幕、全螢幕響鈴，未鎖定時跳出來電橫幅。
/// - 網頁可能還沒載入（App 被關掉、在背景），所以拒接、查詢對方是否掛斷都直接用推播裡的一次性 key 呼叫伺服器。
/// - 按了接聽：記下 pendingAnswer 並通知網頁；網頁連上後收到 call_invite 就自動接聽。
/// 所有狀態只在主執行緒上讀寫（PushKit、CallKit 都設定在主佇列）。
final class LianCallKit: NSObject {
    static let shared = LianCallKit()

    /// 目前的 LianCall 外掛（網頁載入後才有），用來發事件給網頁
    weak var plugin: LianCallPlugin?

    private struct Call {
        let uuid: UUID
        let id: String
        let key: String
        let video: Bool
        var answered = false     // 在系統畫面或網頁接聽了
        var webAccepted = false  // 網頁已經送出接聽（之後由網頁負責通話）
    }

    private let provider: CXProvider
    private let controller = CXCallController()
    private var registry: PKPushRegistry?
    private var calls: [UUID: Call] = [:]
    private var webAnswering: Set<UUID> = []  // 網頁要求的接聽，不用再通知網頁
    private var webEnding: Set<UUID> = []     // 網頁要求的掛斷，不用再通知網頁
    private var pollTimer: Timer?
    private var tokenWaiters: [(String?) -> Void] = []

    private(set) var voipToken: String?
    /// 在系統畫面按了接聽、網頁還沒接手的那通電話
    private(set) var pendingAnswer: String?

    private override init() {
        let config = CXProviderConfiguration()
        config.supportsVideo = true
        config.maximumCallGroups = 1
        config.maximumCallsPerCallGroup = 1
        config.supportedHandleTypes = [.generic]
        config.includesCallsInRecents = false
        if let icon = UIImage(named: "CallKitIcon")?.pngData() {
            config.iconTemplateImageData = icon
        }
        provider = CXProvider(configuration: config)
        super.init()
        provider.setDelegate(self, queue: nil)
    }

    /// AppDelegate 在 App 啟動時呼叫。每次啟動都要註冊，被 VoIP 推播喚醒時才收得到
    func start() {
        guard registry == nil else { return }
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registry = r
        #if DEBUG
        // 模擬器收不到 VoIP 推播：測試時用環境變數 LIAN_TEST_VOIP 帶入推播內容（JSON），啟動 3 秒後當成收到來電
        if let raw = ProcessInfo.processInfo.environment["LIAN_TEST_VOIP"], let data = raw.data(using: .utf8),
           let payload = try? JSONSerialization.jsonObject(with: data) as? [AnyHashable: Any] {
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.reportIncoming(payload) {} }
        }
        #endif
    }

    /// 網頁要 VoIP token；還沒拿到就等一下
    func waitForToken(timeout: TimeInterval = 10, _ done: @escaping (String?) -> Void) {
        if let t = voipToken { done(t); return }
        tokenWaiters.append(done)
        DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in
            guard let self = self, !self.tokenWaiters.isEmpty, self.voipToken == nil else { return }
            let waiters = self.tokenWaiters
            self.tokenWaiters = []
            waiters.forEach { $0(nil) }
        }
    }

    // MARK: - 網頁通知的狀態

    /// 網頁接聽了：系統畫面若還在響，改成接聽中（鎖定畫面、動態島會顯示通話）
    func webAccepted(_ callId: String) {
        if pendingAnswer == callId { pendingAnswer = nil }
        guard let uuid = uuidFor(callId), var c = calls[uuid] else { return }
        c.webAccepted = true
        let needsAnswer = !c.answered
        c.answered = true
        calls[uuid] = c
        if needsAnswer {
            webAnswering.insert(uuid)
            controller.request(CXTransaction(action: CXAnswerCallAction(call: uuid))) { [weak self] error in
                guard error != nil else { return }
                DispatchQueue.main.async { self?.webAnswering.remove(uuid) }
            }
        }
        stopPollingIfIdle()
    }

    /// 網頁這通電話結束了（任何原因）：收掉系統的通話畫面
    func webEnded(_ callId: String) {
        if pendingAnswer == callId { pendingAnswer = nil }
        guard let uuid = uuidFor(callId) else { return }
        webEnding.insert(uuid)
        controller.request(CXTransaction(action: CXEndCallAction(call: uuid))) { [weak self] error in
            guard error != nil else { return }
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.webEnding.remove(uuid)
                self.finish(uuid, reason: .remoteEnded)
            }
        }
    }

    // MARK: - 內部

    private func uuidFor(_ callId: String) -> UUID? {
        calls.first { $0.value.id == callId }?.key
    }

    /// 由伺服器或網頁結束（不是使用者在系統畫面按的）
    private func finish(_ uuid: UUID, reason: CXCallEndedReason) {
        guard let c = calls.removeValue(forKey: uuid) else { return }
        if pendingAnswer == c.id { pendingAnswer = nil }
        provider.reportCall(with: uuid, endedAt: nil, reason: reason)
        stopPollingIfIdle()
    }

    private func configureAudio() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth, .allowBluetoothA2DP])
    }

    private func notify(_ event: String, _ data: [String: Any], retain: Bool = false) {
        plugin?.notifyListeners(event, data: data, retainUntilConsumed: retain)
    }

    // MARK: - 伺服器（用推播裡的一次性 key）

    private static let serverURL: URL? = {
        guard let file = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let server = json["server"] as? [String: Any],
              let url = server["url"] as? String else { return nil }
        return URL(string: url)
    }()

    private func endpoint(_ c: Call, _ action: String) -> URL? {
        Self.serverURL?.appendingPathComponent("api/calls/\(c.id)/\(action)")
    }

    private func post(_ action: String, _ c: Call) {
        guard let url = endpoint(c, action) else { return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["k": c.key])
        URLSession.shared.dataTask(with: req).resume()
    }

    /// 響鈴中每 2 秒問一次伺服器：對方掛斷、在別的裝置接了，就收掉系統畫面
    private func startPolling() {
        guard pollTimer == nil else { return }
        pollTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.poll() }
    }

    private func stopPollingIfIdle() {
        if !calls.values.contains(where: { !$0.webAccepted }) {
            pollTimer?.invalidate()
            pollTimer = nil
        }
    }

    private func poll() {
        for c in calls.values where !c.webAccepted {
            guard let base = endpoint(c, "state"), var comps = URLComponents(url: base, resolvingAgainstBaseURL: false) else { continue }
            comps.queryItems = [URLQueryItem(name: "k", value: c.key)]
            guard let url = comps.url else { continue }
            URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 5)) { [weak self] data, _, error in
                guard error == nil, let data = data,
                      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let state = json["state"] as? String else { return }
                DispatchQueue.main.async {
                    guard let self = self, let cur = self.calls[c.uuid], !cur.webAccepted else { return }
                    if state == "ended" {
                        self.finish(c.uuid, reason: cur.answered ? .remoteEnded : .unanswered)
                        self.notify("callEnd", ["callId": c.id])
                    } else if state == "answered" && !cur.answered {
                        self.finish(c.uuid, reason: .answeredElsewhere)
                    }
                }
            }.resume()
        }
    }
}

// MARK: - PushKit

extension LianCallKit: PKPushRegistryDelegate {
    func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
        voipToken = token
        let waiters = tokenWaiters
        tokenWaiters = []
        waiters.forEach { $0(token) }
        notify("voipToken", ["token": token])
    }

    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        voipToken = nil
    }

    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
                      for type: PKPushType, completion: @escaping () -> Void) {
        reportIncoming(payload.dictionaryPayload, completion: completion)
    }

    fileprivate func reportIncoming(_ d: [AnyHashable: Any], completion: @escaping () -> Void) {
        let id = d["callId"] as? String ?? ""
        let key = d["key"] as? String ?? ""
        let name = (d["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Lian"
        let handle = d["handle"] as? String ?? name
        // 伺服器送字串 "1"／"0"（和 Android 共用格式），也接受布林
        let video = (d["video"] as? String).map { $0 == "1" } ?? (d["video"] as? Bool) ?? ((d["video"] as? NSNumber)?.boolValue ?? false)
        // 「來電結束」推播（目前伺服器不送給 iOS，以防萬一）：收掉還在響的那通
        if (d["type"] as? String) == "call_end", let uuid = uuidFor(id) {
            finish(uuid, reason: .remoteEnded)
        }
        // iOS 規定：每一則 VoIP 推播都要回報一通來電，否則之後會收不到。
        // 重複的推播（同一通電話）、結束推播或格式不對的，回報後立刻結束
        let valid = (d["type"] as? String ?? "call") == "call" && !id.isEmpty && !key.isEmpty && uuidFor(id) == nil

        let uuid = UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: handle)
        update.localizedCallerName = name
        update.hasVideo = video
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        if valid { calls[uuid] = Call(uuid: uuid, id: id, key: key, video: video) }

        provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            DispatchQueue.main.async {
                guard let self = self else { completion(); return }
                if !valid {
                    self.provider.reportCall(with: uuid, endedAt: nil, reason: .failed)
                } else if error != nil {
                    // 勿擾模式、封鎖等，系統不讓它響：當作沒這通
                    self.calls.removeValue(forKey: uuid)
                } else {
                    self.notify("callIncoming", ["callId": id])
                    self.startPolling()
                }
                completion()
            }
        }
    }
}

// MARK: - CallKit

extension LianCallKit: CXProviderDelegate {
    func providerDidReset(_ provider: CXProvider) {
        calls.removeAll()
        webAnswering.removeAll()
        webEnding.removeAll()
        pendingAnswer = nil
        stopPollingIfIdle()
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        guard var c = calls[action.callUUID] else { action.fail(); return }
        configureAudio()
        c.answered = true
        calls[action.callUUID] = c
        if webAnswering.remove(action.callUUID) == nil {
            // 在系統畫面按的接聽：交給網頁（還沒載入的話，等它載入後自動接聽）
            pendingAnswer = c.id
            notify("callAnswer", ["callId": c.id], retain: true)
            post("answering", c)
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        let uuid = action.callUUID
        guard let c = calls.removeValue(forKey: uuid) else { action.fulfill(); return }
        if pendingAnswer == c.id { pendingAnswer = nil }
        if webEnding.remove(uuid) == nil {
            // 在系統畫面按了拒接或結束：網頁沒開也要讓伺服器知道
            if !c.webAccepted { post("decline", c) }
            notify("callEnd", ["callId": c.id])
        }
        action.fulfill()
        stopPollingIfIdle()
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        if let c = calls[action.callUUID] {
            notify("callMute", ["callId": c.id, "muted": action.isMuted])
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {}
    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {}
}
