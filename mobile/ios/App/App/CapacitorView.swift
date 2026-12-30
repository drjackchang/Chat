import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        LianBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// 註冊 App 內建的原生外掛（不是從 npm 安裝的那些）
class LianBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(LianCallPlugin())
        bridge?.registerPluginInstance(LianFilesPlugin())
        bridge?.registerPluginInstance(LianSharePlugin())
        bridge?.registerPluginInstance(LianUiPlugin())
        bridge?.registerPluginInstance(LianBioPlugin())
    }
}

/// 狀態列（時間、電量）的顏色跟著 Lian 的主題。
/// 不設的話狀態列跟著 iPhone 的深淺色：iPhone 是深色、Lian 用淺色主題時，白色的時間疊在淺色標題列上看不到。
/// 做法是把整個視窗指定成淺色或深色（狀態列、鍵盤、系統選單都會一致）；主題設「跟隨系統」時不指定，
/// 讓網頁照樣收到系統深淺色的變化。網頁 native.js 的 setNativeBars() 呼叫。
@objc(LianUiPlugin)
public class LianUiPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LianUiPlugin"
    public let jsName = "LianUi"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setBars", returnType: CAPPluginReturnPromise),
    ]

    @objc func setBars(_ call: CAPPluginCall) {
        let dark = call.getBool("dark") ?? false
        let follow = call.getBool("followSystem") ?? false
        DispatchQueue.main.async {
            let style: UIUserInterfaceStyle = follow ? .unspecified : (dark ? .dark : .light)
            self.bridge?.viewController?.view.window?.overrideUserInterfaceStyle = style
            call.resolve()
        }
    }
}
