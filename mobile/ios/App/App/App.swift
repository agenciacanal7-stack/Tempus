import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            CapacitorView()
                .ignoresSafeArea()
                .onOpenURL { url in
                    // Tarefa 1.7.2: valida esquema, host e estrutura de deep links antes de repassar.
                    guard PoliticaSegurancaIOS.validarDeepLink(url) else { return }
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    // Tarefa 1.7.2: valida universal link antes de repassar ao Capacitor.
                    guard let url = activity.webpageURL,
                          PoliticaSegurancaIOS.validarDeepLink(url) else { return }
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
