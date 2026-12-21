import Foundation
import CryptoKit
import Security
import UIKit
import UserNotifications
import Capacitor
#if canImport(ActivityKit)
import ActivityKit
#endif

// Encerra todas as Live Activities ativas (helper reutilizado em logout/troca de conta).
private func encerrarTodasLiveActivities() {
    #if canImport(ActivityKit)
    if #available(iOS 16.2, *) {
        Task {
            for a in Activity<ContagemAtributos>.activities {
                await a.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
    #endif
}

// Wrapper compatível com a auditoria 1.6.4, delegando para a validação completa 1.7.2/1.7.3
// (expiração, janela offline de 72h, geração da sessão e grant ES256 quando pinado).
private func lerUidSessaoAtivaKeychain() -> String? {
    return lerSessaoAtivaValidadaKeychain()?.uid
}

// Ponte do site com a Live Activity e troca de ícone do app no iPhone.
// Tarefa 1.7.2: todas as chamadas exigem validação nativa de origem, frame principal e WebView.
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

    private func exigirChamadaAutorizada(_ call: CAPPluginCall, metodo: String) -> Bool {
        switch GuardiaoPonteNativa.shared.validarEConsumirChamada(call: call, pluginId: jsName, methodName: metodo, webView: self.webView) {
        case .success:
            return true
        case .failure(let motivo):
            call.reject("Acesso nativo bloqueado (\(motivo))")
            return false
        }
    }

    @objc func badge(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "badge") else { return }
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
        guard exigirChamadaAutorizada(call, metodo: "versao") else { return }
        let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0.0"
        let b = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        call.resolve(["versao": v, "build": b])
    }

    @objc func abrirExterno(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "abrirExterno") else { return }
        let s = call.getString("url") ?? ""
        guard let u = PoliticaSegurancaIOS.validarUrlExterna(s) else {
            call.resolve(["ok": false, "erro": "url_externa_bloqueada"])
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(u, options: [:]) { ok in
                call.resolve(["ok": ok])
            }
        }
    }

    @objc func trocarIcone(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "trocarIcone") else { return }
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
        guard exigirChamadaAutorizada(call, metodo: "disponivel") else { return }
        if #available(iOS 16.1, *) {
            call.resolve(["ok": ActivityAuthorizationInfo().areActivitiesEnabled])
        } else {
            call.resolve(["ok": false])
        }
    }

    @objc func iniciar(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "iniciar") else { return }
        guard #available(iOS 16.2, *) else { call.resolve(["ok": false, "erro": "precisa iOS 16.2"]); return }
        let uidReq = (call.getString("uid") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard let uidSessao = lerUidSessaoAtivaKeychain(), !uidReq.isEmpty, uidReq == uidSessao else {
            Task {
                for a in Activity<ContagemAtributos>.activities { await a.end(nil, dismissalPolicy: .immediate) }
                call.resolve(["ok": false, "erro": "sessao_ou_uid_invalido"])
            }
            return
        }
        let geracaoNoInicio = GuardiaoPonteNativa.shared.obterGeracaoAtual()
        let exibirTitulo = call.getBool("exibirTitulo") ?? false
        let modoPrivado = !exibirTitulo
        let tipo = (call.getString("tipo") ?? "").lowercased()
        let ehFoco = tipo == "foco" || (call.getString("taskId") ?? "") == "foco"
        let taskIdSeguro = modoPrivado ? (ehFoco ? "privado-foco" : "privado-contagem") : (call.getString("taskId") ?? "")
        let tituloSeguro = modoPrivado ? (ehFoco ? "Foco em andamento" : "Contagem em andamento") : (call.getString("titulo") ?? "Tarefa")
        let hora = call.getString("hora") ?? ""
        let inicio = Date(timeIntervalSince1970: (call.getDouble("inicio") ?? Date().timeIntervalSince1970 * 1000) / 1000)
        let fim = Date(timeIntervalSince1970: (call.getDouble("fim") ?? 0) / 1000)
        Task {
            guard GuardiaoPonteNativa.shared.obterGeracaoAtual() == geracaoNoInicio,
                  let sessaoAtual = lerSessaoAtivaValidadaKeychain(),
                  sessaoAtual.uid == uidReq else {
                for a in Activity<ContagemAtributos>.activities { await a.end(nil, dismissalPolicy: .immediate) }
                call.resolve(["ok": false, "erro": "sessao_alterada_em_voo"])
                return
            }
            for a in Activity<ContagemAtributos>.activities {
                if a.attributes.taskId == taskIdSeguro && a.content.state.fim == fim && a.attributes.titulo == tituloSeguro && a.attributes.modoPrivado == modoPrivado {
                    call.resolve(["ok": true, "mantida": true]); return
                }
                await a.end(nil, dismissalPolicy: .immediate)
            }
            do {
                let estado = ContagemAtributos.ContentState(fim: fim)
                let conteudo = ActivityContent(state: estado, staleDate: fim.addingTimeInterval(5 * 60))
                let attrs = ContagemAtributos(titulo: tituloSeguro, hora: hora, inicio: inicio, taskId: taskIdSeguro, modoPrivado: modoPrivado)
                _ = try Activity.request(attributes: attrs, content: conteudo, pushType: nil)
                call.resolve(["ok": true, "modoPrivado": modoPrivado])
            } catch {
                call.resolve(["ok": false, "erro": error.localizedDescription])
            }
        }
    }

    @objc func parar(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "parar") else { return }
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        Task {
            for a in Activity<ContagemAtributos>.activities { await a.end(nil, dismissalPolicy: .immediate) }
            call.resolve()
        }
    }
}

@objc(CofreSessaoPlugin)
public class CofreSessaoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CofreSessaoPlugin"
    public let jsName = "CofreSessao"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "disponivel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "salvarSessao", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lerSessao", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "limparSessao", returnType: CAPPluginReturnPromise),
    ]

    private let servico = "app.dito.ios.session"
    private let conta = "sessao_ativa"

    private func exigirChamadaAutorizada(_ call: CAPPluginCall, metodo: String) -> Bool {
        switch GuardiaoPonteNativa.shared.validarEConsumirChamada(call: call, pluginId: jsName, methodName: metodo, webView: self.webView) {
        case .success:
            return true
        case .failure(let motivo):
            call.reject("Acesso nativo bloqueado (\(motivo))")
            return false
        }
    }

    private func queryBase(account: String) -> [String: Any] {
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: servico,
            kSecAttrAccount as String: account,
        ]
    }

    @objc func disponivel(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "disponivel") else { return }
        var q = queryBase(account: "__dito_probe__")
        q[kSecReturnData as String] = kCFBooleanTrue
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        let ok = (status == errSecSuccess || status == errSecItemNotFound)
        call.resolve(["ok": ok, "status": Int(status)])
    }

    @objc func salvarSessao(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "salvarSessao") else { return }
        guard let raw = call.getString("data"), !raw.isEmpty,
              let validada = validarEstruturaSessaoJson(raw),
              let bytes = selarSessaoComOrigemConfiavel(raw) else {
            call.reject("Sessao invalida ou inconsistente para o Keychain")
            return
        }

        let uidAnterior = lerSessaoAtivaValidadaKeychain()?.uid
        if let ant = uidAnterior, ant != validada.uid {
            encerrarTodasLiveActivities()
        }

        var addQuery = queryBase(account: conta)
        addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        addQuery[kSecValueData as String] = bytes

        let status = SecItemAdd(addQuery as CFDictionary, nil)
        if status == errSecSuccess {
            let geracao = GuardiaoPonteNativa.shared.atualizarSessaoNativa(uid: validada.uid)
            call.resolve(["ok": true, "geracao": geracao])
            return
        }
        if status == errSecDuplicateItem {
            let updateAttrs: [String: Any] = [
                kSecValueData as String: bytes,
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ]
            let stUpd = SecItemUpdate(queryBase(account: conta) as CFDictionary, updateAttrs as CFDictionary)
            if stUpd == errSecSuccess {
                let geracao = GuardiaoPonteNativa.shared.atualizarSessaoNativa(uid: validada.uid)
                call.resolve(["ok": true, "geracao": geracao])
                return
            }
            call.reject("Keychain indisponivel ao atualizar (OSStatus \(stUpd))")
            return
        }
        call.reject("Keychain indisponivel ao salvar (OSStatus \(status))")
    }

    @objc func lerSessao(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "lerSessao") else { return }
        var q = queryBase(account: conta)
        q[kSecReturnData as String] = kCFBooleanTrue
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        if status == errSecItemNotFound {
            call.resolve(["data": NSNull()])
            return
        }
        if status != errSecSuccess {
            call.reject("Keychain indisponivel ao ler (OSStatus \(status))")
            return
        }
        guard let data = out as? Data,
              let text = String(data: data, encoding: .utf8),
              let validada = validarEstruturaSessaoJson(text) else {
            call.reject("Sessao existente no Keychain nao pode ser interpretada")
            return
        }
        let geracao = GuardiaoPonteNativa.shared.atualizarSessaoNativa(uid: validada.uid)
        call.resolve(["data": text, "geracao": geracao])
    }

    @objc func limparSessao(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "limparSessao") else { return }
        let geracao = GuardiaoPonteNativa.shared.atualizarSessaoNativa(uid: nil)
        encerrarTodasLiveActivities()
        let status = SecItemDelete(queryBase(account: conta) as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve(["ok": true, "geracao": geracao])
        } else {
            call.reject("Keychain indisponivel ao limpar (OSStatus \(status))")
        }
    }
}

// OSStatus é Int32, não Error; mantém o código de erro categórico.
private struct ErroOSStatusCofre: Error, CustomStringConvertible {
    let status: OSStatus
    var description: String { String(status) }
}

@objc(CofreConteudoPlugin)
public class CofreConteudoPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CofreConteudoPlugin"
    public let jsName = "CofreConteudo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "disponivel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "verificarChave", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cifrar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "decifrar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "rotacionarChave", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "revogarChave", returnType: CAPPluginReturnPromise),
    ]

    private let servicoConteudo = "app.dito.ios.content-key"

    private func exigirChamadaAutorizada(_ call: CAPPluginCall, metodo: String) -> Bool {
        switch GuardiaoPonteNativa.shared.validarEConsumirChamada(call: call, pluginId: jsName, methodName: metodo, webView: self.webView) {
        case .success:
            return true
        case .failure(let motivo):
            call.reject("Acesso nativo bloqueado (\(motivo))")
            return false
        }
    }

    private func validarUidComSessaoNativa(_ uid: String) -> Bool {
        guard let uidSessao = lerUidSessaoAtivaKeychain(), !uid.isEmpty else { return false }
        return uid == uidSessao
    }

    private func validarSessaoNativaParaUid(_ uid: String, aad: String? = nil) -> SessaoKeychainValidada? {
        guard let sessao = lerSessaoAtivaValidadaKeychain(),
              !uid.isEmpty,
              uid == sessao.uid else {
            return nil
        }
        if let aadVal = aad, !aadVal.contains("|uid=\(uid)|") {
            return nil
        }
        return sessao
    }

    private func contaChave(uid: String, version: Int) -> String {
        return "content_key:\(uid):v\(max(1, version))"
    }

    private func queryChave(account: String) -> [String: Any] {
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: servicoConteudo,
            kSecAttrAccount as String: account,
        ]
    }

    private func lerChaveKeychain(uid: String, version: Int) -> Result<SymmetricKey?, ErroOSStatusCofre> {
        var q = queryChave(account: contaChave(uid: uid, version: version))
        q[kSecReturnData as String] = kCFBooleanTrue
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        if status == errSecItemNotFound {
            return .success(nil)
        }
        if status != errSecSuccess {
            return .failure(ErroOSStatusCofre(status: status))
        }
        guard let data = out as? Data, data.count == 32 else {
            return .failure(ErroOSStatusCofre(status: errSecDecode))
        }
        return .success(SymmetricKey(data: data))
    }

    private func criarESalvarChave(uid: String, version: Int) -> Result<SymmetricKey, ErroOSStatusCofre> {
        let key = SymmetricKey(size: .bits256)
        let keyData = key.withUnsafeBytes { Data($0) }
        var addQuery = queryChave(account: contaChave(uid: uid, version: version))
        addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        addQuery[kSecValueData as String] = keyData
        let status = SecItemAdd(addQuery as CFDictionary, nil)
        if status == errSecSuccess {
            return .success(key)
        }
        return .failure(ErroOSStatusCofre(status: status))
    }

    private func obterOuCriarChave(uid: String, version: Int) -> Result<SymmetricKey, ErroOSStatusCofre> {
        switch lerChaveKeychain(uid: uid, version: version) {
        case .success(let existente?):
            return .success(existente)
        case .success(nil):
            return criarESalvarChave(uid: uid, version: version)
        case .failure(let st):
            return .failure(st)
        }
    }

    @objc func disponivel(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "disponivel") else { return }
        var q = queryChave(account: "__dito_content_probe__")
        q[kSecReturnData as String] = kCFBooleanTrue
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        let status = SecItemCopyMatching(q as CFDictionary, &out)
        let ok = (status == errSecSuccess || status == errSecItemNotFound)
        call.resolve(["ok": ok, "status": Int(status)])
    }

    @objc func cifrar(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "cifrar") else { return }
        guard let uid = call.getString("uid")?.trimmingCharacters(in: .whitespacesAndNewlines), !uid.isEmpty,
              let plaintext = call.getString("plaintext"),
              let aad = call.getString("aad"), !aad.isEmpty,
              let ptData = plaintext.data(using: .utf8),
              let aadData = aad.data(using: .utf8) else {
            call.reject("Parametros invalidos para cifrar")
            return
        }
        guard validarUidComSessaoNativa(uid) else {
            call.reject("Sessao nativa ausente, expirada ou uid divergente")
            return
        }
        guard let sessaoAntes = validarSessaoNativaParaUid(uid, aad: aad) else {
            call.reject("Sessao nativa ausente, expirada ou uid/AAD divergente")
            return
        }
        let version = max(1, call.getInt("keyVersion") ?? 1)
        switch obterOuCriarChave(uid: uid, version: version) {
        case .failure(let st):
            call.reject("Cofre de conteudo indisponivel (OSStatus \(st))")
        case .success(let key):
            do {
                let nonce = AES.GCM.Nonce()
                let sealed = try AES.GCM.seal(ptData, using: key, nonce: nonce, authenticating: aadData)
                guard GuardiaoPonteNativa.shared.obterGeracaoAtual() == sessaoAntes.geracao else {
                    call.reject("Sessao alterada durante operacao")
                    return
                }
                var ctWithTag = Data(sealed.ciphertext)
                ctWithTag.append(sealed.tag)
                call.resolve([
                    "nonce_b64": Data(nonce).base64EncodedString(),
                    "ct_b64": ctWithTag.base64EncodedString(),
                    "key_version": version,
                ])
            } catch {
                call.reject("Falha ao cifrar conteudo local")
            }
        }
    }

    @objc func decifrar(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "decifrar") else { return }
        guard let uid = call.getString("uid")?.trimmingCharacters(in: .whitespacesAndNewlines), !uid.isEmpty,
              let nonceB64 = call.getString("nonce_b64"),
              let ctB64 = call.getString("ct_b64"),
              let aad = call.getString("aad"), !aad.isEmpty,
              let nonceData = Data(base64Encoded: nonceB64),
              let ctWithTag = Data(base64Encoded: ctB64),
              let aadData = aad.data(using: .utf8),
              nonceData.count == 12,
              ctWithTag.count >= 16 else {
            call.reject("Envelope invalido para decifrar")
            return
        }
        guard validarUidComSessaoNativa(uid) else {
            call.reject("Sessao nativa ausente, expirada ou uid divergente")
            return
        }
        guard let sessaoAntes = validarSessaoNativaParaUid(uid, aad: aad) else {
            call.reject("Sessao nativa ausente, expirada ou uid/AAD divergente")
            return
        }
        let version = max(1, call.getInt("key_version") ?? 1)
        switch lerChaveKeychain(uid: uid, version: version) {
        case .failure(let st):
            call.reject("Chave indisponivel ou bloqueada (OSStatus \(st))")
        case .success(nil):
            call.reject("Chave ausente para conta/versao")
        case .success(let key?):
            do {
                let nonce = try AES.GCM.Nonce(data: nonceData)
                let ct = ctWithTag.prefix(ctWithTag.count - 16)
                let tag = ctWithTag.suffix(16)
                let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ct, tag: tag)
                let plain = try AES.GCM.open(box, using: key, authenticating: aadData)
                guard GuardiaoPonteNativa.shared.obterGeracaoAtual() == sessaoAntes.geracao else {
                    call.reject("Sessao alterada durante operacao")
                    return
                }
                guard let text = String(data: plain, encoding: .utf8) else {
                    call.reject("Conteudo decifrado invalido")
                    return
                }
                call.resolve(["plaintext": text])
            } catch {
                call.reject("Falha de autenticacao ou integridade AES-GCM")
            }
        }
    }

    @objc func rotacionarChave(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "rotacionarChave") else { return }
        guard let uid = call.getString("uid")?.trimmingCharacters(in: .whitespacesAndNewlines), !uid.isEmpty else {
            call.reject("uid obrigatorio")
            return
        }
        guard validarUidComSessaoNativa(uid) else {
            call.reject("Sessao nativa ausente, expirada ou uid divergente")
            return
        }
        var v = 1
        while v < 1000 {
            switch lerChaveKeychain(uid: uid, version: v) {
            case .success(nil):
                switch criarESalvarChave(uid: uid, version: v) {
                case .success:
                    call.resolve(["key_version": v])
                case .failure(let st):
                    call.reject("Falha ao rotacionar chave (OSStatus \(st))")
                }
                return
            case .success(.some):
                v += 1
            case .failure(let st):
                call.reject("Cofre indisponivel ao rotacionar (OSStatus \(st))")
                return
            }
        }
        call.reject("Limite de versoes de chave atingido")
    }

    @objc func verificarChave(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "verificarChave") else { return }
        guard let uid = call.getString("uid")?.trimmingCharacters(in: .whitespacesAndNewlines), !uid.isEmpty else {
            call.reject("uid obrigatorio")
            return
        }
        guard validarSessaoNativaParaUid(uid) != nil else {
            call.reject("Sessao nativa ausente, expirada ou uid divergente")
            return
        }
        let version = max(1, call.getInt("key_version") ?? 1)
        switch lerChaveKeychain(uid: uid, version: version) {
        case .success(.some):
            call.resolve(["estado": "presente", "key_version": version])
        case .success(nil):
            call.resolve(["estado": "ausente", "key_version": version])
        case .failure(let st):
            let bloqueada = (st.status == errSecInteractionNotAllowed)
            call.resolve(["estado": bloqueada ? "temporariamente_indisponivel" : "erro_cofre", "status": Int(st.status), "key_version": version])
        }
    }

    @objc func revogarChave(_ call: CAPPluginCall) {
        guard exigirChamadaAutorizada(call, metodo: "revogarChave") else { return }
        guard let uid = call.getString("uid")?.trimmingCharacters(in: .whitespacesAndNewlines), !uid.isEmpty else {
            call.reject("uid obrigatorio")
            return
        }
        guard validarUidComSessaoNativa(uid) else {
            call.reject("Sessao nativa ausente, expirada ou uid divergente")
            return
        }
        let version = max(1, call.getInt("key_version") ?? 1)
        let status = SecItemDelete(queryChave(account: contaChave(uid: uid, version: version)) as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve(["ok": true])
        } else {
            call.reject("Falha ao revogar chave (OSStatus \(status))")
        }
    }
}
