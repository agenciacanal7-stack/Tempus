import Foundation
import CryptoKit
import Security
import UIKit
import WebKit
import Capacitor

// ============================================================================
// SEGURANÇA DA COMUNICAÇÃO NATIVA iOS, NAVEGAÇÃO E DEEP LINKS (TAREFA 1.7.2)
// ============================================================================
// - Valida nativamente origem real (WKFrameInfo.securityOrigin), frame principal
//   (WKFrameInfo.isMainFrame), instância exata do WKWebView e contexto da sessão.
// - Nunca confia exclusivamente em `webView.url` nem em `uid`/`origin` enviados pelo JS.
// - Fail-closed: se o proxy de WKScriptMessageHandler não estiver ativo ou o ticket
//   efêmero de `callbackId` não existir/expirar, toda operação privilegiada é bloqueada.
// - Restringe navegação do WebView privilegiado às origens legítimas necessárias e
//   abre páginas externas no Safari (fora da ponte nativa).

public enum DecisaoNavegacaoIOS: Equatable {
    case permitirNoWebView
    case abrirExternamente(URL)
    case bloquear(String)
}

public struct SessaoKeychainValidada {
    public let uid: String
    public let expiresAt: TimeInterval?
    public let savedAtMs: Double?
    public let geracao: Int
}

public enum PoliticaSegurancaIOS {
    public static let esquemaAppPermitido = "https"
    public static let hostAppPermitido = "tempus-mu-three.vercel.app"
    public static let portasHttpsPadrao: Set<Int> = [0, 443]
    public static let janelaOfflineMaxSegundos: TimeInterval = 72 * 3600
    public static let esquemasDeepLinkPermitidos: Set<String> = ["dito", "tempus"]
    public static let pluginsPrivilegiados: Set<String> = [
        "CofreSessao",
        "CofreConteudo",
        "ContagemAoVivo",
        "Preferences", // protege inclusive a leitura da sessão legada
    ]

    private static let caminhosOAuthGoogle: [String] = [
        "/o/oauth2/",
        "/v3/signin",
        "/signin/",
        "/servicelogin",
        "/accountchooser",
        "/checkcookie",
        "/interactivelogin",
    ]

    private static let hostReleaseIpaPermitido = "github.com"
    private static let prefixoPathReleaseIpa = "/agenciacanal7-stack/Tempus/releases/download/"

    public static func ehOrigemAppAutorizada(protocolo: String, host: String, porta: Int) -> Bool {
        let p = protocolo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let h = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return p == esquemaAppPermitido && h == hostAppPermitido && portasHttpsPadrao.contains(porta)
    }

    public static func ehUrlOrigemApp(_ url: URL?) -> Bool {
        guard let u = url,
              let scheme = u.scheme?.lowercased(),
              let host = u.host?.lowercased(),
              u.user == nil,
              u.password == nil else {
            return false
        }
        let porta = u.port ?? 443
        return ehOrigemAppAutorizada(protocolo: scheme, host: host, porta: porta)
    }

    private static func ehHostSupabaseValido(_ host: String) -> Bool {
        let h = host.lowercased()
        guard h.hasSuffix(".supabase.co") else { return false }
        let sub = String(h.dropLast(".supabase.co".count))
        guard !sub.isEmpty, !sub.contains(".") else { return false }
        return sub.range(of: "^[a-z0-9-]+$", options: .regularExpression) != nil
    }

    public static func ehUrlOAuthPermitida(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "https",
              let host = url.host?.lowercased(),
              url.user == nil, url.password == nil,
              (url.port == nil || url.port == 443) else {
            return false
        }
        let pathLower = url.path.lowercased()
        if host == "accounts.google.com" {
            return caminhosOAuthGoogle.contains { pathLower.hasPrefix($0) }
        }
        if host == "hcvaeffqxqucjiqihtyl.supabase.co" {
            return pathLower.hasPrefix("/auth/v1/")
        }
        return false
    }

    private static func ehHostPrivadoOuLocal(_ host: String) -> Bool {
        let h = host.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        if h.isEmpty || h == "localhost" || h == "::1" || h.hasSuffix(".local") || h.hasSuffix(".internal") {
            return true
        }
        if h.hasPrefix("127.") || h.hasPrefix("10.") || h.hasPrefix("169.254.") || h.hasPrefix("192.168.") || h.hasPrefix("0.") {
            return true
        }
        if h.hasPrefix("172.") {
            let parts = h.split(separator: ".")
            if parts.count >= 2, let second = Int(parts[1]), (16...31).contains(second) {
                return true
            }
        }
        return false
    }

    public static func validarUrlExterna(_ bruto: String) -> URL? {
        let limpo = bruto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !limpo.isEmpty, limpo.count <= 2048 else { return nil }
        guard !limpo.contains(where: { $0.isNewline || ($0.asciiValue ?? 32) < 32 }) else { return nil }
        guard let url = URL(string: limpo),
              let scheme = url.scheme?.lowercased() else {
            return nil
        }

        if scheme == "altstore" {
            guard url.host?.lowercased() == "install",
                  let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
                  let ipaParam = comps.queryItems?.first(where: { $0.name == "url" })?.value,
                  let ipaUrl = URL(string: ipaParam),
                  ipaUrl.scheme?.lowercased() == "https",
                  ipaUrl.host?.lowercased() == hostReleaseIpaPermitido,
                  ipaUrl.user == nil, ipaUrl.password == nil,
                  (ipaUrl.port == nil || ipaUrl.port == 443),
                  ipaUrl.path.hasPrefix(prefixoPathReleaseIpa),
                  ipaUrl.path.lowercased().hasSuffix(".ipa"),
                  !ipaUrl.path.contains("..") else {
                return nil
            }
            return url
        }

        guard scheme == "https",
              let host = url.host?.lowercased(),
              !host.isEmpty,
              host.contains("."),
              !ehHostPrivadoOuLocal(host),
              url.user == nil,
              url.password == nil else {
            return nil
        }
        if let porta = url.port, porta != 443 {
            return nil
        }
        return url
    }

    public static func validarDeepLink(_ url: URL) -> Bool {
        let abs = url.absoluteString
        guard !abs.isEmpty, abs.count <= 2048 else { return false }
        guard !abs.contains(where: { $0.isNewline || ($0.asciiValue ?? 32) < 32 }) else { return false }
        guard url.user == nil, url.password == nil else { return false }
        guard let scheme = url.scheme?.lowercased() else { return false }

        if esquemasDeepLinkPermitidos.contains(scheme) {
            let path = url.path
            if path.contains("..") || abs.lowercased().contains("javascript:") {
                return false
            }
            let host = (url.host ?? "").lowercased()
            let hostsPermitidos: Set<String> = ["", "auth-callback", "oauth", "redefinir-senha", "abrir", "agora", "hoje", "foco", "agenda", "tarefas", "ajustes"]
            return hostsPermitidos.contains(host)
        }

        if scheme == "https" {
            return ehUrlOrigemApp(url) && !url.path.contains("..")
        }

        return false
    }

    public static func decidirNavegacao(url: URL?, isMainFrame: Bool) -> DecisaoNavegacaoIOS {
        guard let url = url, let scheme = url.scheme?.lowercased() else {
            return .bloquear("url_ausente_ou_malformada")
        }

        if scheme == "capacitor" {
            if isMainFrame && (url.host?.lowercased() == "localhost") {
                return .permitirNoWebView
            }
            return .bloquear("capacitor_url_invalida")
        }

        if scheme == "about" {
            return url.absoluteString.lowercased() == "about:blank" ? .permitirNoWebView : .bloquear("about_invalido")
        }

        guard scheme == "https" else {
            if esquemasDeepLinkPermitidos.contains(scheme) && validarDeepLink(url) {
                return .abrirExternamente(url)
            }
            return .bloquear("esquema_nao_autorizado_\(scheme)")
        }

        if ehUrlOrigemApp(url) {
            return .permitirNoWebView
        }

        if !isMainFrame {
            return .bloquear("subframe_origem_externa")
        }

        if ehUrlOAuthPermitida(url) {
            return .permitirNoWebView
        }

        if let externa = validarUrlExterna(url.absoluteString) {
            return .abrirExternamente(externa)
        }
        return .bloquear("url_externa_invalida")
    }
}

// Swift Result exige um tipo Error; mensagens categóricas não carregam segredos.
public struct ErroPonteNativa: Error, ExpressibleByStringLiteral, CustomStringConvertible {
    public let description: String
    public init(stringLiteral value: String) { self.description = value }
}

public final class GuardiaoPonteNativa {
    public static let shared = GuardiaoPonteNativa()

    private struct TicketAutorizacao {
        let webViewId: ObjectIdentifier
        let pluginId: String
        let methodName: String
        let origem: String
        let emitidoEm: TimeInterval
    }

    private let lock = NSLock()
    private var proxyInstalado = false
    private var webViewRegistradoId: ObjectIdentifier?
    private var tickets: [String: TicketAutorizacao] = [:]
    private var geracaoSessaoNativa: Int = 0
    private var uidSessaoRegistrado: String?

    private let validadeTicketSegundos: TimeInterval = 10.0

    private init() {}

    public func registrarWebViewEProxy(webView: WKWebView, ativo: Bool) {
        lock.lock()
        defer { lock.unlock() }
        self.webViewRegistradoId = ObjectIdentifier(webView)
        self.proxyInstalado = ativo
        self.tickets.removeAll()
    }

    public func registrarTicket(callbackId: String, webView: WKWebView, pluginId: String, methodName: String, origem: String) {
        let agora = Date().timeIntervalSince1970
        lock.lock()
        defer { lock.unlock() }
        tickets = tickets.filter { agora - $0.value.emitidoEm <= validadeTicketSegundos }
        tickets[callbackId] = TicketAutorizacao(
            webViewId: ObjectIdentifier(webView),
            pluginId: pluginId,
            methodName: methodName,
            origem: origem,
            emitidoEm: agora
        )
    }

    public func validarEConsumirChamada(call: CAPPluginCall, pluginId: String, methodName: String, webView: WKWebView?) -> Result<Void, ErroPonteNativa> {
        guard let wv = webView else {
            return .failure("webview_ausente")
        }
        let wvId = ObjectIdentifier(wv)
        guard let cbId = call.callbackId, !cbId.isEmpty else {
            return .failure("callback_ausente")
        }
        let agora = Date().timeIntervalSince1970

        lock.lock()
        let ativo = proxyInstalado
        let esperado = webViewRegistradoId
        let ticket = tickets.removeValue(forKey: cbId)
        lock.unlock()

        guard ativo, esperado == wvId else {
            return .failure("proxy_seguranca_inativo_ou_webview_divergente")
        }
        guard let t = ticket else {
            return .failure("chamada_sem_validacao_frame_origem")
        }
        guard agora - t.emitidoEm <= validadeTicketSegundos else {
            return .failure("ticket_origem_expirado")
        }
        guard t.webViewId == wvId, t.pluginId == pluginId, t.methodName == methodName else {
            return .failure("contexto_chamada_divergente")
        }

        if Thread.isMainThread {
            guard PoliticaSegurancaIOS.ehUrlOrigemApp(wv.url) else {
                return .failure("url_webview_nao_autorizada")
            }
        }
        return .success(())
    }

    public func atualizarSessaoNativa(uid: String?) -> Int {
        let limpo = uid?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizado = (limpo?.isEmpty == false) ? limpo : nil
        lock.lock()
        defer { lock.unlock() }
        if normalizado == nil {
            if uidSessaoRegistrado != nil || geracaoSessaoNativa == 0 {
                geracaoSessaoNativa += 1
            }
            uidSessaoRegistrado = nil
            tickets.removeAll()
        } else if uidSessaoRegistrado != normalizado {
            geracaoSessaoNativa += 1
            uidSessaoRegistrado = normalizado
            tickets.removeAll()
        }
        return geracaoSessaoNativa
    }

    public func obterGeracaoAtual() -> Int {
        lock.lock()
        defer { lock.unlock() }
        return geracaoSessaoNativa
    }
}

public final class ProxyMensagemBridgeCapacitor: NSObject, WKScriptMessageHandler {
    private let innerHandler: WKScriptMessageHandler
    private weak var expectedWebView: WKWebView?

    public init(innerHandler: WKScriptMessageHandler, expectedWebView: WKWebView) {
        self.innerHandler = innerHandler
        self.expectedWebView = expectedWebView
        super.init()
    }

    public func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let expectedWV = expectedWebView else { return }
        let inner = innerHandler

        guard let msgWV = message.webView, msgWV === expectedWV else {
            return
        }

        guard let body = message.body as? [String: Any] else {
            inner.userContentController(userContentController, didReceive: message)
            return
        }

        let pluginId = (body["pluginId"] as? String) ?? ""
        let methodName = (body["methodName"] as? String) ?? ""
        let callbackId = (body["callbackId"] as? String) ?? ""

        if PoliticaSegurancaIOS.pluginsPrivilegiados.contains(pluginId) {
            let frame = message.frameInfo
            let origin = frame.securityOrigin

            guard frame.isMainFrame else {
                responderErroBloqueio(webView: msgWV, callbackId: callbackId, motivo: "chamada_subframe_bloqueada")
                return
            }

            guard PoliticaSegurancaIOS.ehOrigemAppAutorizada(
                protocolo: origin.protocol,
                host: origin.host,
                porta: origin.port
            ) else {
                responderErroBloqueio(webView: msgWV, callbackId: callbackId, motivo: "origem_nao_autorizada")
                return
            }

            guard PoliticaSegurancaIOS.ehUrlOrigemApp(frame.request.url),
                  PoliticaSegurancaIOS.ehUrlOrigemApp(msgWV.url) else {
                responderErroBloqueio(webView: msgWV, callbackId: callbackId, motivo: "url_contexto_nao_autorizada")
                return
            }

            guard !callbackId.isEmpty else {
                return
            }

            let origemFmt = "\(origin.protocol.lowercased())://\(origin.host.lowercased())"
            GuardiaoPonteNativa.shared.registrarTicket(
                callbackId: callbackId,
                webView: msgWV,
                pluginId: pluginId,
                methodName: methodName,
                origem: origemFmt
            )
        }

        inner.userContentController(userContentController, didReceive: message)
    }

    private func responderErroBloqueio(webView: WKWebView, callbackId: String, motivo: String) {
        guard !callbackId.isEmpty,
              callbackId.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) != nil else {
            return
        }
        let js = "window.Capacitor && window.Capacitor.fromNative && window.Capacitor.fromNative({callbackId:'\(callbackId)',success:false,error:{message:'Acesso nativo bloqueado (\(motivo))'}});"
        DispatchQueue.main.async {
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}

@objc(SegurancaNavegacaoPlugin)
public class SegurancaNavegacaoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SegurancaNavegacaoPlugin"
    public let jsName = "SegurancaNavegacao"
    public let pluginMethods: [CAPPluginMethod] = []

    @objc public override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        let isMain = navigationAction.targetFrame?.isMainFrame ?? true
        let decisao = PoliticaSegurancaIOS.decidirNavegacao(
            url: navigationAction.request.url,
            isMainFrame: isMain
        )
        switch decisao {
        case .permitirNoWebView:
            return NSNumber(value: false)
        case .abrirExternamente(let urlExterna):
            DispatchQueue.main.async {
                UIApplication.shared.open(urlExterna, options: [:], completionHandler: nil)
            }
            return NSNumber(value: true)
        case .bloquear:
            return NSNumber(value: true)
        }
    }
}

private func decodificarBase64Url(_ str: String) -> Data? {
    var b64 = str
        .replacingOccurrences(of: "-", with: "+")
        .replacingOccurrences(of: "_", with: "/")
    let resto = b64.count % 4
    if resto > 0 {
        b64.append(String(repeating: "=", count: 4 - resto))
    }
    return Data(base64Encoded: b64)
}

private func extrairSubDeJwt(_ jwt: String) -> String? {
    let partes = jwt.split(separator: ".")
    guard partes.count >= 2,
          let data = decodificarBase64Url(String(partes[1])),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let sub = obj["sub"] as? String else {
        return nil
    }
    let limpo = sub.trimmingCharacters(in: .whitespacesAndNewlines)
    return limpo.isEmpty ? nil : limpo
}

public func obterChavePublicaGrantOfflineJwkPinada() -> String? {
    if let raw = Bundle.main.infoDictionary?["DitoOfflineGrantPublicKeyJwk"] as? String {
        let limpo = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if !limpo.isEmpty { return limpo }
    }
    return nil
}

/// Verifica criptograficamente um grant offline ES256 (`DITO-OFFLINE+JWT`) com chave pública ECDSA P-256.
/// Nunca utiliza segredo privado no app cliente (somente chave pública JWK pinada).
public func verificarGrantOfflineES256Nativo(
    token: String,
    uidEsperado: String,
    publicKeyJwkRaw: String? = obterChavePublicaGrantOfflineJwkPinada(),
    agora: TimeInterval = Date().timeIntervalSince1970
) -> Bool {
    let partes = token.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ".")
    guard partes.count == 3,
          let pubRaw = publicKeyJwkRaw?.trimmingCharacters(in: .whitespacesAndNewlines),
          !pubRaw.isEmpty,
          let pubData = pubRaw.data(using: .utf8),
          let jwk = try? JSONSerialization.jsonObject(with: pubData) as? [String: Any],
          (jwk["kty"] as? String) == "EC",
          (jwk["crv"] as? String) == "P-256",
          let xStr = jwk["x"] as? String,
          let yStr = jwk["y"] as? String,
          let xData = decodificarBase64Url(xStr),
          let yData = decodificarBase64Url(yStr),
          xData.count == 32,
          yData.count == 32 else {
        return false
    }

    guard let headerData = decodificarBase64Url(String(partes[0])),
          let header = try? JSONSerialization.jsonObject(with: headerData) as? [String: Any],
          (header["alg"] as? String) == "ES256",
          (header["typ"] as? String) == "DITO-OFFLINE+JWT",
          let payloadData = decodificarBase64Url(String(partes[1])),
          let payload = try? JSONSerialization.jsonObject(with: payloadData) as? [String: Any],
          let sigData = decodificarBase64Url(String(partes[2])) else {
        return false
    }

    let rawPubKey = xData + yData
    guard let publicKey = try? P256.Signing.PublicKey(rawRepresentation: rawPubKey),
          let signature = try? P256.Signing.ECDSASignature(rawRepresentation: sigData),
          let signingInput = "\(partes[0]).\(partes[1])".data(using: .ascii),
          publicKey.isValidSignature(signature, for: signingInput) else {
        return false
    }

    let v = (payload["v"] as? NSNumber)?.intValue ?? 0
    let uid = (payload["uid"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let status = (payload["status"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard v == 3,
          !uid.isEmpty,
          uid == uidEsperado,
          status == "aprovado",
          let iatMs = (payload["iat"] as? NSNumber)?.doubleValue,
          let expMs = (payload["exp"] as? NSNumber)?.doubleValue else {
        return false
    }

    let agoraMs = agora * 1000.0
    let janelaMaxMs = PoliticaSegurancaIOS.janelaOfflineMaxSegundos * 1000.0
    let toleranciaRelogioMs = 5.0 * 60.0 * 1000.0
    guard expMs > iatMs,
          expMs - iatMs <= janelaMaxMs,
          agoraMs <= expMs,
          agoraMs + toleranciaRelogioMs >= iatMs else {
        return false
    }

    return true
}

public func selarSessaoComOrigemConfiavel(_ raw: String) -> Data? {
    guard let data = raw.data(using: .utf8),
          var obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return nil
    }
    obj["origem_nativa_verificada"] = true
    obj["origem_validada"] = "\(PoliticaSegurancaIOS.esquemaAppPermitido)://\(PoliticaSegurancaIOS.hostAppPermitido)"
    return try? JSONSerialization.data(withJSONObject: obj, options: [])
}

public func validarEstruturaSessaoJson(_ raw: String) -> (uid: String, expiresAt: TimeInterval?, savedAtMs: Double?, grantOffline: String?, origemConfiavel: Bool)? {
    guard let data = raw.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return nil
    }
    let access = (obj["access_token"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let refresh = (obj["refresh_token"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !access.isEmpty, !refresh.isEmpty else { return nil }

    var uid = (obj["uid"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if uid.isEmpty, let user = obj["user"] as? [String: Any], let id = user["id"] as? String {
        uid = id.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    if let subJwt = extrairSubDeJwt(access) {
        if uid.isEmpty {
            uid = subJwt
        } else if uid != subJwt {
            return nil
        }
    }
    guard !uid.isEmpty else { return nil }

    let expiresAt: TimeInterval?
    if let expNum = obj["expires_at"] as? NSNumber {
        expiresAt = expNum.doubleValue
    } else {
        expiresAt = nil
    }

    let savedAtMs: Double?
    if let savedNum = obj["saved_at"] as? NSNumber {
        savedAtMs = savedNum.doubleValue
    } else {
        savedAtMs = nil
    }

    let grantOfflineRaw = (obj["grant_offline"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    let grantOffline = (grantOfflineRaw?.isEmpty == false) ? grantOfflineRaw : nil

    let origemVerificadaFlag = (obj["origem_nativa_verificada"] as? Bool) ?? false
    let origemValidada = (obj["origem_validada"] as? String) ?? ""
    let origemEsperada = "\(PoliticaSegurancaIOS.esquemaAppPermitido)://\(PoliticaSegurancaIOS.hostAppPermitido)"
    let origemConfiavel = origemVerificadaFlag && (origemValidada == origemEsperada)

    return (uid: uid, expiresAt: expiresAt, savedAtMs: savedAtMs, grantOffline: grantOffline, origemConfiavel: origemConfiavel)
}

public func lerSessaoAtivaValidadaKeychain(
    exigirNaoExpiradaOnline: Bool = false,
    agora: TimeInterval = Date().timeIntervalSince1970
) -> SessaoKeychainValidada? {
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "app.dito.ios.session",
        kSecAttrAccount as String: "sessao_ativa",
        kSecReturnData as String: kCFBooleanTrue as Any,
        kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var out: AnyObject?
    let status = SecItemCopyMatching(query as CFDictionary, &out)
    guard status == errSecSuccess,
          let data = out as? Data,
          let raw = String(data: data, encoding: .utf8),
          let parsed = validarEstruturaSessaoJson(raw) else {
        return nil
    }

    let chavePinada = obterChavePublicaGrantOfflineJwkPinada()
    if let grant = parsed.grantOffline, chavePinada != nil {
        guard verificarGrantOfflineES256Nativo(
            token: grant,
            uidEsperado: parsed.uid,
            publicKeyJwkRaw: chavePinada,
            agora: agora
        ) else {
            return nil
        }
    }

    if let exp = parsed.expiresAt {
        if exigirNaoExpiradaOnline && agora >= exp {
            return nil
        }
        if agora >= exp {
            // Sessão online expirada operando em modo offline: exige janela máxima de 72h
            // e, quando a chave pública ES256 está pinada no build, exige grant ES256 válido.
            if agora > exp + PoliticaSegurancaIOS.janelaOfflineMaxSegundos {
                return nil
            }
            if chavePinada != nil {
                guard let grant = parsed.grantOffline,
                      verificarGrantOfflineES256Nativo(
                          token: grant,
                          uidEsperado: parsed.uid,
                          publicKeyJwkRaw: chavePinada,
                          agora: agora
                      ) else {
                    return nil
                }
            }
        }
    }
    if let savedMs = parsed.savedAtMs {
        let savedSec = savedMs / 1000.0
        if agora > savedSec + PoliticaSegurancaIOS.janelaOfflineMaxSegundos {
            return nil
        }
    }

    let geracao = GuardiaoPonteNativa.shared.atualizarSessaoNativa(uid: parsed.uid)
    return SessaoKeychainValidada(
        uid: parsed.uid,
        expiresAt: parsed.expiresAt,
        savedAtMs: parsed.savedAtMs,
        geracao: geracao
    )
}
