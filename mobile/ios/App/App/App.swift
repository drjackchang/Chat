import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            // 滿版：網頁延伸到四邊，自己用 env(safe-area-inset-*) 避開瀏海、Home 指示條，
            // 以及 iPhone Duo 外螢幕側邊的狀態列（那一欄放直立分頁列，背景用主題色，不會出現黑邊）。
            // 不忽略鍵盤區域：鍵盤出現時畫面會縮到鍵盤上方。
            CapacitorView()
                .ignoresSafeArea(.container)
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
