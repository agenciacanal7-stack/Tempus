import Foundation
import UIKit
import UserNotifications
import Capacitor
#if canImport(ActivityKit)
import ActivityKit
#endif

// Ponte do site com a Live Activity e troca de ícone do app no iPhone.
@objc(ContagemAoVivoPlugin)
public class ContagemAoVivoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ContagemAoVivoPlugin"
    public let jsName = "ContagemAoVivo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "iniciar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "parar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disponivel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "trocarIcone", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "versao", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "abrirExterno", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "badge", returnType: CAPPluginReturnPromise),
    ]

    @objc func badge(_ call: CAPPluginCall) {
        let n = max(0, call.getInt("count") ?? 0)
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(n) { _ in }
            }
            UIApplication.shared.applicationIconBadgeNumber = n
            call.resolve(["ok": true])
        }
    }

    @objc func versao(_ call: CAPPluginCall) {
        let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
        let b = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        call.resolve(["versao": v, "build": b])
    }

    @objc func abrirExterno(_ call: CAPPluginCall) {
        let s = call.getString("url") ?? ""
        DispatchQueue.main.async {
            guard let u = URL(string: s) else { call.resolve(["ok": false]); return }
            UIApplication.shared.open(u, options: [:]) { ok in
                call.resolve(["ok": ok])
            }
        }
    }

    @objc func trocarIcone(_ call: CAPPluginCall) {
        let nome = call.getString("nome")
        DispatchQueue.main.async {
            guard UIApplication.shared.supportsAlternateIcons else {
                call.resolve(["ok": false, "erro": "nao suportado"]); return
            }
            UIApplication.shared.setAlternateIconName((nome ?? "").isEmpty ? nil : nome) { err in
                if let err = err { call.resolve(["ok": false, "erro": err.localizedDescription]) }
                else { call.resolve(["ok": true]) }
            }
        }
    }

    @objc func disponivel(_ call: CAPPluginCall) {
        if #available(iOS 16.1, *) {
            call.resolve(["ok": ActivityAuthorizationInfo().areActivitiesEnabled])
        } else {
            call.resolve(["ok": false])
        }
    }

    // iniciar({ taskId, titulo, hora, inicio: ms, fim: ms })
    @objc func iniciar(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(["ok": false, "erro": "precisa iOS 16.2"]); return }
        let taskId = call.getString("taskId") ?? ""
        let titulo = call.getString("titulo") ?? "Tarefa"
        let hora = call.getString("hora") ?? ""
        let inicio = Date(timeIntervalSince1970: (call.getDouble("inicio") ?? Date().timeIntervalSince1970 * 1000) / 1000)
        let fim = Date(timeIntervalSince1970: (call.getDouble("fim") ?? 0) / 1000)
        Task {
            // Uma contagem por vez: se já é a mesma tarefa e horário, mantém; senão troca.
            for a in Activity<ContagemAtributos>.activities {
                if a.attributes.taskId == taskId && a.content.state.fim == fim && a.attributes.titulo == titulo {
                    call.resolve(["ok": true, "mantida": true]); return
                }
                await a.end(nil, dismissalPolicy: .immediate)
            }
            do {
                let estado = ContagemAtributos.ContentState(fim: fim)
                let conteudo = ActivityContent(state: estado, staleDate: fim.addingTimeInterval(5 * 60))
                _ = try Activity.request(attributes: ContagemAtributos(titulo: titulo, hora: hora, inicio: inicio, taskId: taskId), content: conteudo, pushType: nil)
                call.resolve(["ok": true])
            } catch {
                call.resolve(["ok": false, "erro": error.localizedDescription])
            }
        }
    }

    @objc func parar(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        Task {
            for a in Activity<ContagemAtributos>.activities { await a.end(nil, dismissalPolicy: .immediate) }
            call.resolve()
        }
    }
}
