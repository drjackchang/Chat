import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            // 網頁自己用 env(safe-area-inset-*) 處理上下（瀏海、Home 指示條），所以只延伸到上下邊。
            // 左右不延伸：避開 iPhone Duo 等裝置側邊的狀態列。也不忽略鍵盤區域：鍵盤出現時畫面會縮到鍵盤上方。
            CapacitorView()
                .ignoresSafeArea(.container, edges: .vertical)
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
