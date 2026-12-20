import UIKit
import Capacitor
import AVFoundation

class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Música do foco: deixa o som continuar com o app fechado ou a tela bloqueada (e não para com a chave de silencioso).
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
        try? AVAudioSession.sharedInstance().setActive(true)
        // Exclui apenas caches recuperáveis e arquivos temporários do backup automático iCloud/iTunes.
        // Nunca exclui bancos locais que possam conter alterações offline pendentes sem cópia confirmada.
        excluirCachesETemporariosDeBackup()
        return true
    }

    private func excluirCachesETemporariosDeBackup() {
        let fm = FileManager.default
        var alvos: [URL] = []
        if let cachesDir = fm.urls(for: .cachesDirectory, in: .userDomainMask).first {
            alvos.append(cachesDir)
        }
        alvos.append(fm.temporaryDirectory)
        for var dir in alvos {
            var valores = URLResourceValues()
            valores.isExcludedFromBackup = true
            try? dir.setResourceValues(valores)
        }
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
