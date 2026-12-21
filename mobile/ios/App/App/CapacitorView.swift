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
    }
}
