import SwiftUI
import WebKit
import Capacitor

// Tela do Capacitor + plugins próprios do Dito + proteção nativa da ponte (Tarefa 1.7.2).
class TempusViewController: CAPBridgeViewController {
    private var proxyBridgeSeguro: ProxyMensagemBridgeCapacitor?

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(SegurancaNavegacaoPlugin())
        bridge?.registerPluginInstance(ContagemAoVivoPlugin())
        bridge?.registerPluginInstance(CofreSessaoPlugin())
        bridge?.registerPluginInstance(CofreConteudoPlugin())
        instalarProxySegurancaBridge()
    }

    private func instalarProxySegurancaBridge() {
        guard let wv = self.webView,
              let capBridge = self.bridge as? CapacitorBridge else {
            // Fail-closed: sem acesso ao CapacitorBridge/WKWebView, mantém o guardião inativo
            // para bloquear automaticamente qualquer operação privilegiada.
            return
        }
        let innerHandler = capBridge.webViewDelegationHandler
        let proxy = ProxyMensagemBridgeCapacitor(innerHandler: innerHandler, expectedWebView: wv)
        let ucc = wv.configuration.userContentController
        ucc.removeScriptMessageHandler(forName: "bridge")
        ucc.add(proxy, name: "bridge")
        self.proxyBridgeSeguro = proxy
        GuardiaoPonteNativa.shared.registrarWebViewEProxy(webView: wv, ativo: true)
    }

    deinit {
        self.webView?.configuration.userContentController.removeScriptMessageHandler(forName: "bridge")
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        TempusViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
