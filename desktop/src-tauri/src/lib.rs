// Dito para Mac: abre o site do Dito (sempre atualizado) e mantém um
// ícone na barra de menus com o timer do foco ou a próxima tarefa.
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    AppHandle, Emitter, Manager, WindowEvent,
    tray::TrayIconBuilder,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::UpdaterExt;
use std::{fs, path::PathBuf, sync::Mutex, thread, time::{Duration, SystemTime, UNIX_EPOCH}};

mod keychain;
mod cripto_local;

const SITE: &str = "https://tempus-mu-three.vercel.app";
const HOST_OFICIAL_APP: &str = "tempus-mu-three.vercel.app";
const MARGEM_RENOVACAO_SEG: u64 = 120;
const BACKOFF_INICIAL_SEG: u64 = 30;
const BACKOFF_MAXIMO_SEG: u64 = 300;
const ORIGEM_SUPABASE_COMPILADA: Option<&str> = option_env!("DITO_SUPABASE_ORIGIN");

// Estado guardado em disco: apenas preferências locais, identificador do aparelho e configuração pública do Auth.
// Tokens de sessão e chaves criptográficas nunca são serializados em estado.json (armazenamento exclusivo no Keychain).
#[derive(Default, serde::Serialize, serde::Deserialize, Clone)]
struct Estado {
    device: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    session: Option<String>,
    // Configuração pública do Supabase Auth (URL exata + anon key) para renovação oficial em segundo plano.
    #[serde(default)]
    supabase_url: Option<String>,
    #[serde(default)]
    supabase_anon_key: Option<String>,
    // Ajustes › Notificações: som do aviso ("nenhum" = sem som) e Dock pulando.
    #[serde(default)]
    som: Option<String>,
    #[serde(default)]
    pular: Option<bool>,
}
struct Guardado(Mutex<Estado>);

#[derive(Default)]
pub(crate) struct MetaSessao {
    pub(crate) generation: u64,
    pub(crate) active_uid: Option<String>,
    backoff_secs: u64,
    next_retry_at: u64,
}
pub(crate) struct CoordSessao {
    refresh_lock: Mutex<()>,
    pub(crate) meta: Mutex<MetaSessao>,
}
impl Default for CoordSessao {
    fn default() -> Self {
        Self {
            refresh_lock: Mutex::new(()),
            meta: Mutex::new(MetaSessao::default()),
        }
    }
}

#[derive(Clone, serde::Serialize)]
struct StatusCofreSessao {
    available: bool,
    backend: &'static str,
}

#[derive(Clone, serde::Serialize)]
struct RespostaRenovacao {
    status: &'static str,
    uid: Option<String>,
    expires_at: Option<u64>,
}

#[derive(Clone, serde::Serialize)]
struct EventoSessaoAtualizada {
    uid: Option<String>,
    expires_at: Option<u64>,
    generation: u64,
}

#[derive(Clone, serde::Serialize)]
struct EventoSessaoExpirada {
    uid: Option<String>,
    motivo: &'static str,
}

fn agora_seg() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(unix)]
fn aplicar_permissao_unix(path: &std::path::Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode));
}

#[cfg(not(unix))]
fn aplicar_permissao_unix(_path: &std::path::Path, _mode: u32) {}

fn validar_origem_supabase_autorizada(raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim().trim_end_matches('/');
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err("origem_supabase_invalida".into());
    }
    let lower = trimmed.to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("https://") else {
        return Err("origem_supabase_requer_https".into());
    };
    if rest.is_empty()
        || rest.contains('/')
        || rest.contains('?')
        || rest.contains('#')
        || rest.contains('@')
        || rest.contains('\\')
        || rest.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("origem_supabase_formato_invalido".into());
    }
    let host = if let Some(h) = rest.strip_suffix(":443") {
        h
    } else if rest.contains(':') {
        return Err("origem_supabase_porta_nao_autorizada".into());
    } else {
        rest
    };
    let normalizada = format!("https://{host}");
    if let Some(esperada) = ORIGEM_SUPABASE_COMPILADA
        .map(|s| s.trim().trim_end_matches('/').to_ascii_lowercase())
        .filter(|s| !s.is_empty())
    {
        if normalizada != esperada {
            return Err("origem_supabase_nao_autorizada".into());
        }
        return Ok(normalizada);
    }
    // Em builds de produção (release), nunca aceitar fallback permissivo para outros projetos *.supabase.co.
    // Exige DITO_SUPABASE_ORIGIN pinado no momento da compilação.
    #[cfg(not(debug_assertions))]
    {
        return Err("origem_supabase_nao_pinada_em_producao".into());
    }
    #[cfg(debug_assertions)]
    {
        let Some(project_ref) = host.strip_suffix(".supabase.co") else {
            return Err("origem_supabase_dominio_nao_autorizado".into());
        };
        let ref_valido = project_ref.len() >= 4
            && project_ref.len() <= 63
            && !project_ref.starts_with('-')
            && !project_ref.ends_with('-')
            && !project_ref.contains('.')
            && project_ref
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
        if !ref_valido {
            return Err("origem_supabase_project_ref_invalido".into());
        }
        Ok(normalizada)
    }
}

fn validar_anon_key(raw_key: &str) -> Result<String, String> {
    let k = raw_key.trim();
    if k.len() < 20
        || k.len() > 4096
        || k.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("anon_key_invalida".into());
    }
    Ok(k.to_string())
}

fn arquivo(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    let _ = fs::create_dir_all(&dir);
    aplicar_permissao_unix(&dir, 0o700);
    Some(dir.join("estado.json"))
}
// Formato antigo: apenas access_token e refresh_token. O sub do JWT é usado
// somente para identificar a sessão a revalidar pelo Auth oficial, não para conceder acesso.
fn normalizar_legada(raw: &str) -> Result<String, String> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
    let mut obj: serde_json::Value = serde_json::from_str(raw).map_err(|_| "sessao_legada_invalida")?;
    let token = obj.get("access_token").and_then(|v| v.as_str()).ok_or("sessao_legada_invalida")?;
    let claims_raw = token.split('.').nth(1).ok_or("jwt_legado_invalido")?;
    let claims: serde_json::Value = serde_json::from_slice(
        &URL_SAFE_NO_PAD.decode(claims_raw.trim_end_matches('=')).map_err(|_| "jwt_legado_invalido")?
    ).map_err(|_| "jwt_legado_invalido")?;
    let uid = claims.get("sub").and_then(|v| v.as_str()).filter(|x| !x.is_empty()).ok_or("uid_legado_invalido")?.to_owned();
    let issuer = claims.get("iss").and_then(|v| v.as_str()).ok_or("origem_legada_invalida")?;
    let expected = ORIGEM_SUPABASE_COMPILADA.ok_or("origem_supabase_nao_pinada")?;
    if issuer.trim_end_matches('/') != format!("{}/auth/v1", expected.trim_end_matches('/')) {
        return Err("origem_legada_invalida".into());
    }
    if let Some(ant) = obj.get("uid").and_then(|v| v.as_str()).filter(|x| !x.is_empty()) {
        if ant != uid { return Err("uid_legado_divergente".into()); }
    }
    obj["uid"] = serde_json::Value::String(uid);
    obj["v"] = serde_json::json!(2);
    if obj.get("expires_at").and_then(|v| v.as_u64()).is_none() {
        obj["expires_at"] = claims.get("exp").cloned().unwrap_or(serde_json::Value::Null);
    }
    // Não cria grant offline nem data de autenticação fictícia.
    let normalized = obj.to_string();
    cripto_local::validar_payload_sessao(&normalized)?;
    Ok(normalized)
}

fn migrar_legada(app: &AppHandle, e: &mut Estado) {
    let Some(raw) = e.session.as_deref() else { return; };
    // Se o Keychain já contém uma sessão, nunca a substitui pela cópia antiga.
    let ok = match keychain::ler_sessao_keychain() {
        Ok(Some(existing)) => cripto_local::validar_payload_sessao(&existing).is_ok(),
        Ok(None) => normalizar_legada(raw).and_then(|normalized| {
            keychain::salvar_sessao_keychain(&normalized)?;
            if keychain::ler_sessao_keychain()?.as_deref() == Some(normalized.as_str()) {
                Ok(())
            } else { Err("migracao_nao_confirmada".into()) }
        }).is_ok(),
        Err(_) => false,
    };
    if ok {
        let original = e.session.take();
        if !gravar(app, e) { e.session = original; }
    }
    // Se falhar, mantém apenas a cópia legada preexistente; nunca a entrega ao site
    // nem grava novas credenciais em estado.json. Nova tentativa ao ler o cofre.
}

fn ler(app: &AppHandle) -> Estado {
    let mut e: Estado = arquivo(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Some(u) = e.supabase_url.as_deref() {
        if validar_origem_supabase_autorizada(u).is_err() {
            e.supabase_url = None;
            gravar(app, &e);
        }
    }
    migrar_legada(app, &mut e);
    e
}
fn gravar(app: &AppHandle, e: &Estado) -> bool {
    use std::io::Write;
    let Some(p) = arquivo(app) else { return false; };
    let Ok(bytes) = serde_json::to_vec(e) else { return false; };
    let tmp = p.with_extension(format!("json.{}.{}.tmp", std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let Ok(mut file) = options.open(&tmp) else { return false; };
    let ok = file.write_all(&bytes).and_then(|_| file.sync_all()).is_ok();
    drop(file);
    if ok && fs::rename(&tmp, &p).is_ok() {
        aplicar_permissao_unix(&p, 0o600);
        true
    } else {
        let _ = fs::remove_file(&tmp);
        false
    }
}

#[tauri::command]
fn set_device(app: AppHandle, state: tauri::State<Guardado>, id: String) {
    let limpo = id.trim();
    if limpo.is_empty() || limpo.len() > 128 {
        return;
    }
    let mut e = state.0.lock().unwrap();
    e.device = Some(limpo.to_string());
    gravar(&app, &e);
}

#[tauri::command]
fn set_auth_config(
    app: AppHandle,
    state: tauri::State<Guardado>,
    url: String,
    anon_key: String,
) -> Result<(), String> {
    let u = validar_origem_supabase_autorizada(&url)?;
    let k = validar_anon_key(&anon_key)?;
    let mut e = state.0.lock().unwrap();
    if e.supabase_url.as_deref() == Some(u.as_str())
        && e.supabase_anon_key.as_deref() == Some(k.as_str())
    {
        return Ok(());
    }
    e.supabase_url = Some(u);
    e.supabase_anon_key = Some(k);
    gravar(&app, &e);
    Ok(())
}

#[tauri::command]
fn session_storage_status() -> StatusCofreSessao {
    StatusCofreSessao {
        available: keychain::keychain_disponivel(),
        backend: if cfg!(target_os = "macos") { "macos-keychain" } else { "unavailable" },
    }
}

#[tauri::command]
fn save_session(app: AppHandle, state: tauri::State<Guardado>, coord: tauri::State<CoordSessao>, data: Option<String>) -> Result<(), String> {
    match data {
        Some(raw) if !raw.trim().is_empty() => {
            let trimmed = raw.trim();
            let (uid, _) = cripto_local::validar_payload_sessao(trimmed)?;
            let mut m = coord.meta.lock().unwrap();
            keychain::salvar_sessao_keychain(trimmed)?;
            if keychain::ler_sessao_keychain()?.as_deref() != Some(trimmed) {
                return Err("gravacao_sessao_nao_confirmada".into());
            }
            let mut e = state.0.lock().unwrap();
            if e.session.is_some() {
                let previous = e.session.take();
                if !gravar(&app, &e) { e.session = previous; }
            }
            m.generation = m.generation.wrapping_add(1);
            m.active_uid = Some(uid);
            m.backoff_secs = 0;
            m.next_retry_at = 0;
            Ok(())
        }
        _ => {
            let mut m = coord.meta.lock().unwrap();
            m.generation = m.generation.wrapping_add(1);
            m.active_uid = None;
            m.backoff_secs = 0;
            m.next_retry_at = 0;
            keychain::apagar_sessao_keychain()?;
            let mut e = state.0.lock().unwrap();
            e.session = None;
            if !gravar(&app, &e) { return Err("nao_foi_possivel_limpar_sessao_legada".into()); }
            Ok(())
        }
    }
}

#[tauri::command]
fn content_crypto_status() -> cripto_local::StatusCriptoConteudo {
    cripto_local::status()
}

#[tauri::command]
fn content_crypto_check_key(
    coord: tauri::State<CoordSessao>,
    uid: String,
    key_version: Option<u32>,
) -> Result<cripto_local::StatusChaveConteudo, String> {
    cripto_local::check_key(&coord, &uid, key_version)
}

#[tauri::command]
fn content_crypto_encrypt(
    coord: tauri::State<CoordSessao>,
    uid: String,
    plaintext: String,
    aad: String,
    key_version: Option<u32>,
) -> Result<cripto_local::EnvelopeCifradoDesktop, String> {
    cripto_local::encrypt(&coord, &uid, &plaintext, &aad, key_version)
}

#[tauri::command]
fn content_crypto_decrypt(
    coord: tauri::State<CoordSessao>,
    uid: String,
    nonce_b64: String,
    ct_b64: String,
    aad: String,
    key_version: Option<u32>,
) -> Result<cripto_local::RespostaDecifragemDesktop, String> {
    cripto_local::decrypt(&coord, &uid, &nonce_b64, &ct_b64, &aad, key_version)
}

#[tauri::command]
fn content_crypto_rotate_key(
    coord: tauri::State<CoordSessao>,
    uid: String,
    next_version: Option<u32>,
) -> Result<cripto_local::RespostaRotacaoChave, String> {
    cripto_local::rotate_key(&coord, &uid, next_version)
}

#[tauri::command]
fn content_crypto_revoke_key(
    coord: tauri::State<CoordSessao>,
    uid: String,
    key_version: u32,
) -> Result<bool, String> {
    cripto_local::revoke_key(&coord, &uid, key_version)
}

#[tauri::command]
fn load_session(app: AppHandle, state: tauri::State<Guardado>, coord: tauri::State<CoordSessao>) -> Result<Option<String>, String> {
    let _meta = coord.meta.lock().unwrap();
    let mut e = state.0.lock().unwrap();
    migrar_legada(&app, &mut e);
    keychain::ler_sessao_keychain()
}

#[tauri::command]
fn clear_session(app: AppHandle, state: tauri::State<Guardado>, coord: tauri::State<CoordSessao>) -> Result<(), String> {
    let mut m = coord.meta.lock().unwrap();
    keychain::apagar_sessao_keychain()?;
    m.generation = m.generation.wrapping_add(1);
    m.active_uid = None;
    m.backoff_secs = 0;
    m.next_retry_at = 0;
    let mut e = state.0.lock().unwrap();
    e.device = None;
    e.session = None;
    if !gravar(&app, &e) { return Err("nao_foi_possivel_limpar_sessao_legada".into()); }
    Ok(())
}

#[tauri::command]
fn clear_device(app: AppHandle, state: tauri::State<Guardado>) {
    let mut e = state.0.lock().unwrap();
    e.device = None;
    gravar(&app, &e);
}

#[tauri::command]
fn get_device(state: tauri::State<Guardado>) -> Option<String> {
    state.0.lock().unwrap().device.clone()
}

// Renovação coordenada oficial via Supabase Auth (/auth/v1/token?grant_type=refresh_token).
// Serializada por mutex nativo: evita corrida entre primeiro plano e segundo plano,
// descarta resposta se houve logout/troca de conta em andamento, aplica backoff em falha de rede
// e limpa o Keychain se o refresh_token foi revogado ou expirou.
fn renovar_sessao_interno(app: &AppHandle, forcar: bool) -> RespostaRenovacao {
    let coord = app.state::<CoordSessao>();
    let _guard = coord.refresh_lock.lock().unwrap();

    if !keychain::keychain_disponivel() {
        return RespostaRenovacao { status: "storage_unavailable", uid: None, expires_at: None };
    }

    let mut meta_inicio = coord.meta.lock().unwrap();
    let raw = match keychain::ler_sessao_keychain() {
        Ok(Some(s)) if !s.trim().is_empty() => s,
        Ok(_) => return RespostaRenovacao { status: "no_session", uid: None, expires_at: None },
        Err(_) => return RespostaRenovacao { status: "storage_unavailable", uid: None, expires_at: None },
    };

    let parsed: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return RespostaRenovacao { status: "no_session", uid: None, expires_at: None },
    };

    let refresh_token = parsed
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if refresh_token.is_empty() {
        return RespostaRenovacao { status: "no_session", uid: None, expires_at: None };
    }
    let uid_sessao = parsed
        .get("uid")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let expires_at = parsed.get("expires_at").and_then(|v| v.as_u64());
    let agora = agora_seg();

    if !forcar {
        if let Some(exp) = expires_at {
            if exp > agora.saturating_add(MARGEM_RENOVACAO_SEG) {
                return RespostaRenovacao { status: "still_valid", uid: uid_sessao, expires_at: Some(exp) };
            }
        }
    }

    let (gen_antes, uid_antes, next_retry) = {
        if meta_inicio.active_uid.is_none() {
            meta_inicio.active_uid = uid_sessao.clone();
        }
        (meta_inicio.generation, meta_inicio.active_uid.clone(), meta_inicio.next_retry_at)
    };
    drop(meta_inicio);

    if !forcar && next_retry > agora {
        return RespostaRenovacao { status: "backoff", uid: uid_antes, expires_at };
    }

    let (supabase_url, anon_key) = {
        let guardado = app.state::<Guardado>();
        let st = guardado.0.lock().unwrap();
        (st.supabase_url.clone(), st.supabase_anon_key.clone())
    };
    let (Some(base_url_raw), Some(api_key)) = (supabase_url, anon_key) else {
        return RespostaRenovacao { status: "no_session", uid: uid_antes, expires_at };
    };
    let Ok(base_url) = validar_origem_supabase_autorizada(&base_url_raw) else {
        return RespostaRenovacao { status: "no_session", uid: uid_antes, expires_at };
    };

    let endpoint = format!("{base_url}/auth/v1/token?grant_type=refresh_token");
    let corpo = serde_json::json!({ "refresh_token": refresh_token }).to_string();
    let resp = ureq::post(&endpoint)
        .set("apikey", &api_key)
        .set("Content-Type", "application/json")
        .set("Accept", "application/json")
        .timeout(Duration::from_secs(20))
        .send_string(&corpo);

    match resp {
        Ok(r) => {
            let Ok(j) = r.into_json::<serde_json::Value>() else {
                let mut m = coord.meta.lock().unwrap();
                m.backoff_secs = if m.backoff_secs == 0 { BACKOFF_INICIAL_SEG } else { (m.backoff_secs * 2).min(BACKOFF_MAXIMO_SEG) };
                m.next_retry_at = agora_seg().saturating_add(m.backoff_secs);
                return RespostaRenovacao { status: "network_error", uid: uid_antes, expires_at };
            };
            let novo_access = j.get("access_token").and_then(|v| v.as_str()).map(|s| s.trim().to_string()).unwrap_or_default();
            let novo_refresh = j.get("refresh_token").and_then(|v| v.as_str()).map(|s| s.trim().to_string()).unwrap_or_default();
            if novo_access.is_empty() || novo_refresh.is_empty() {
                return RespostaRenovacao { status: "network_error", uid: uid_antes, expires_at };
            }
            let novo_uid = j
                .get("user")
                .and_then(|u| u.get("id"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .or_else(|| uid_sessao.clone());
            let novo_exp = j
                .get("expires_at")
                .and_then(|v| v.as_u64())
                .or_else(|| j.get("expires_in").and_then(|v| v.as_u64()).map(|d| agora_seg().saturating_add(d)));

            // Checa geração e titularidade antes de gravar no Keychain (impede ressurreição após logout ou troca de conta).
            let mut m = coord.meta.lock().unwrap();
            if m.generation != gen_antes || m.active_uid != uid_antes {
                return RespostaRenovacao { status: "discarded", uid: None, expires_at: None };
            }
            if let (Some(esp), Some(rec)) = (uid_antes.as_deref(), novo_uid.as_deref()) {
                if esp != rec {
                    return RespostaRenovacao { status: "discarded", uid: None, expires_at: None };
                }
            }

            let mut payload_val = serde_json::json!({
                "v": 2,
                "uid": novo_uid.clone().unwrap_or_default(),
                "access_token": novo_access,
                "refresh_token": novo_refresh,
                "expires_at": novo_exp,
                "saved_at": agora_seg().saturating_mul(1000),
            });
            if let Some(grant) = parsed.get("grant_offline") {
                if !grant.is_null() {
                    payload_val["grant_offline"] = grant.clone();
                }
            }
            let payload = payload_val.to_string();

            if keychain::salvar_sessao_keychain(&payload).is_err() {
                return RespostaRenovacao { status: "storage_unavailable", uid: novo_uid, expires_at: novo_exp };
            }
            m.generation = m.generation.wrapping_add(1);
            m.active_uid = novo_uid.clone();
            m.backoff_secs = 0;
            m.next_retry_at = 0;
            let nova_gen = m.generation;
            drop(m);

            // Emite apenas metadados (zero tokens no barramento de eventos); WebView lê do Keychain.
            let _ = app.emit("session-refreshed", EventoSessaoAtualizada {
                uid: novo_uid.clone(),
                expires_at: novo_exp,
                generation: nova_gen,
            });
            RespostaRenovacao { status: "refreshed", uid: novo_uid, expires_at: novo_exp }
        }
        Err(ureq::Error::Status(code, r)) => {
            let body = r.into_json::<serde_json::Value>().unwrap_or_default();
            let error = body.get("error_code").and_then(|v| v.as_str()).unwrap_or("");
            let revogada = matches!(code, 400 | 401 | 403)
                && matches!(error, "refresh_token_not_found" | "session_not_found" | "session_expired" | "user_banned" | "user_not_found");
            if revogada {
                let mut m = coord.meta.lock().unwrap();
                if m.generation != gen_antes || m.active_uid != uid_antes {
                    return RespostaRenovacao { status: "discarded", uid: None, expires_at: None };
                }
                if keychain::apagar_sessao_keychain().is_err() {
                    return RespostaRenovacao { status: "storage_unavailable", uid: uid_antes, expires_at };
                }
                m.generation = m.generation.wrapping_add(1);
                m.active_uid = None;
                m.backoff_secs = 0;
                m.next_retry_at = 0;
                drop(m);
                let _ = app.emit("session-expired", EventoSessaoExpirada {
                    uid: uid_antes,
                    motivo: "revogada",
                });
                return RespostaRenovacao { status: "revoked", uid: None, expires_at: None };
            }
            let mut m = coord.meta.lock().unwrap();
            m.backoff_secs = if m.backoff_secs == 0 { BACKOFF_INICIAL_SEG } else { (m.backoff_secs * 2).min(BACKOFF_MAXIMO_SEG) };
            m.next_retry_at = agora_seg().saturating_add(m.backoff_secs);
            RespostaRenovacao { status: "network_error", uid: uid_antes, expires_at }
        }
        Err(ureq::Error::Transport(_)) => {
            let mut m = coord.meta.lock().unwrap();
            m.backoff_secs = if m.backoff_secs == 0 { BACKOFF_INICIAL_SEG } else { (m.backoff_secs * 2).min(BACKOFF_MAXIMO_SEG) };
            m.next_retry_at = agora_seg().saturating_add(m.backoff_secs);
            RespostaRenovacao { status: "network_error", uid: uid_antes, expires_at }
        }
    }
}

#[tauri::command]
fn refresh_session_coordinated(app: AppHandle, force: Option<bool>) -> RespostaRenovacao {
    renovar_sessao_interno(&app, force.unwrap_or(false))
}

fn ler_access_token_keychain() -> Option<String> {
    keychain::ler_sessao_keychain()
        .ok()
        .flatten()
        .as_deref()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
        .and_then(|v| v.get("access_token").and_then(|t| t.as_str()).map(|s| s.trim().to_string()))
        .filter(|t| !t.is_empty())
}

fn buscar_avisos_http(d: &str, jwt: &str) -> Result<Vec<(String, String)>, u16> {
    let url = format!("{SITE}/api/avisos");
    let pedido = ureq::get(&url)
        .set("Authorization", &format!("Bearer {jwt}"))
        .set("X-Dito-Device", d)
        .set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 TempusDesktop")
        .set("Accept", "application/json")
        .timeout(Duration::from_secs(20));
    match pedido.call() {
        Ok(resp) => {
            let mut out = Vec::new();
            if let Ok(j) = resp.into_json::<serde_json::Value>() {
                if let Some(lista) = j.get("avisos").and_then(|v| v.as_array()) {
                    for a in lista {
                        let t = a.get("title").and_then(|v| v.as_str()).unwrap_or("Dito").to_string();
                        let b = a.get("body").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        out.push((t, b));
                    }
                }
            }
            Ok(out)
        }
        Err(ureq::Error::Status(code, _)) => Err(code),
        Err(ureq::Error::Transport(_)) => Err(0),
    }
}

// Sanitiza texto de notificação no Desktop: remove caracteres de controle (NUL, ESC, etc.),
// normaliza quebras de linha em espaço e preserva integralmente acentos, pontuação e emojis legítimos.
fn sanitizar_texto_notificacao(s: &str, max_chars: usize) -> String {
    let mut limpo = String::with_capacity(s.len().min(max_chars));
    let mut prev_espaco = false;
    for ch in s.chars() {
        let mapped = if ch == '\n' || ch == '\r' || ch == '\t' {
            Some(' ')
        } else if ch.is_control() {
            None
        } else {
            Some(ch)
        };
        if let Some(c) = mapped {
            if c == ' ' {
                if !prev_espaco && !limpo.is_empty() {
                    limpo.push(' ');
                    prev_espaco = true;
                }
            } else {
                limpo.push(c);
                prev_espaco = false;
            }
            if limpo.chars().count() >= max_chars {
                break;
            }
        }
    }
    limpo.trim().to_string()
}

fn conta_ativa_desktop(app: &AppHandle) -> (u64, Option<String>) {
    let coord = app.state::<CoordSessao>();
    let m = coord.meta.lock().unwrap();
    (m.generation, m.active_uid.clone())
}

// Busca os avisos no servidor a cada 30 segundos, mesmo com a janela fechada.
// Renova proativamente a sessão via Keychain + Supabase oficial quando próxima do vencimento ou em HTTP 401.
// Descarta qualquer aviso atrasado se houve logout ou troca de conta durante a requisição.
fn vigia(app: AppHandle) {
    thread::spawn(move || loop {
        let device = {
            let guardado = app.state::<Guardado>();
            let st = guardado.0.lock().unwrap();
            st.device.clone()
        };
        if let Some(d) = device {
            let _ = renovar_sessao_interno(&app, false);
            let (_gen_antes, uid_antes) = conta_ativa_desktop(&app);
            if uid_antes.is_some() {
                if let Some(jwt) = ler_access_token_keychain() {
                    let entregaveis = match buscar_avisos_http(&d, &jwt) {
                        Ok(lista) => Some(lista),
                        Err(401) => {
                            let r = renovar_sessao_interno(&app, true);
                            if r.status == "refreshed" {
                                ler_access_token_keychain()
                                    .and_then(|novo_jwt| buscar_avisos_http(&d, &novo_jwt).ok())
                            } else {
                                None
                            }
                        }
                        Err(_) => None,
                    };
                    if let Some(lista) = entregaveis {
                        let (_gen_depois, uid_depois) = conta_ativa_desktop(&app);
                        if uid_depois.is_some() && uid_depois == uid_antes {
                            for (t, b) in lista {
                                alertar_interno(&app, &t, &b);
                            }
                        }
                    }
                }
            }
        }
        thread::sleep(Duration::from_secs(30));
    });
}

// Aviso com destaque: notificação do Mac no canto, com som forte, e o ícone do Dock
// pulando até a pessoa abrir o Dito.
fn alertar_interno(app: &AppHandle, titulo: &str, corpo: &str) {
    let titulo_seguro = sanitizar_texto_notificacao(titulo, 120);
    let corpo_seguro = sanitizar_texto_notificacao(corpo, 280);
    let titulo_final = if titulo_seguro.is_empty() { "Dito".to_string() } else { titulo_seguro };
    let (som, pular) = {
        let e = app.state::<Guardado>().0.lock().unwrap().clone();
        (e.som.unwrap_or_else(|| "Glass".into()), e.pular.unwrap_or(true))
    };
    let perm_ok = matches!(app.notification().permission_state(), Ok(s) if format!("{:?}", s).contains("Granted"));
    let mut mostrou = false;
    if perm_ok {
        mostrou = app.notification().builder().title(&titulo_final).body(&corpo_seguro).show().is_ok();
    }
    if !mostrou {
        // Passa título e corpo exclusivamente via argv (nunca interpolados no código AppleScript),
        // impedindo qualquer interpretação de caracteres especiais como comandos.
        let script = "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run";
        let _ = std::process::Command::new("osascript")
            .args(["-e", script, "--", &titulo_final, &corpo_seguro])
            .spawn();
    }
    extras(app, &som, pular);
}

fn extras(app: &AppHandle, som: &str, pular: bool) {
    if som != "nenhum" {
        tocar_som_interno(app, som);
    }
    if pular {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
        }
    }
}

#[tauri::command]
fn set_alerta(app: AppHandle, state: tauri::State<Guardado>, som: String, pular: bool) {
    let mut e = state.0.lock().unwrap();
    e.som = Some(som);
    e.pular = Some(pular);
    gravar(&app, &e);
}

fn diretorio_cache_sons(app: &AppHandle) -> Option<PathBuf> {
    let base = app
        .path()
        .app_cache_dir()
        .or_else(|_| app.path().app_data_dir())
        .ok()?;
    let dir = base.join("sons");
    if fs::symlink_metadata(&dir)
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(false)
    {
        return None;
    }
    fs::create_dir_all(&dir).ok()?;
    aplicar_permissao_unix(&dir, 0o700);
    Some(dir)
}

fn tocar_som_interno(app: &AppHandle, som: &str) {
    let bytes: Option<&[u8]> = match som {
        "dito-01" => Some(include_bytes!("../../../public/sons/dito-01.mp3")),
        "dito-02" => Some(include_bytes!("../../../public/sons/dito-02.mp3")),
        "dito-03" => Some(include_bytes!("../../../public/sons/dito-03.mp3")),
        "dito-04" => Some(include_bytes!("../../../public/sons/dito-04.mp3")),
        _ => None,
    };
    if let Some(b) = bytes {
        let Some(dir) = diretorio_cache_sons(app) else {
            return;
        };
        let p = dir.join(format!("{som}.mp3"));
        if fs::symlink_metadata(&p)
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false)
        {
            return;
        }
        if !p.exists() {
            let tmp = dir.join(format!(".{som}.tmp"));
            if fs::write(&tmp, b).is_ok() {
                aplicar_permissao_unix(&tmp, 0o600);
                if fs::rename(&tmp, &p).is_err() {
                    let _ = fs::remove_file(&tmp);
                    return;
                }
                aplicar_permissao_unix(&p, 0o600);
            } else {
                return;
            }
        }
        let _ = std::process::Command::new("afplay").arg(p).spawn();
        return;
    }
    if !som.is_empty() && som.len() <= 32 && som.chars().all(|c| c.is_ascii_alphanumeric()) {
        let _ = std::process::Command::new("afplay").arg(format!("/System/Library/Sounds/{som}.aiff")).spawn();
    }
}

// Toca o som escolhido (Dito Sounds ou som do sistema) exclusivamente em cache privado do aplicativo.
#[tauri::command]
fn tocar_som(app: AppHandle, som: String) {
    tocar_som_interno(&app, &som);
}

#[tauri::command]
fn alertar(app: AppHandle, title: String, body: String) {
    alertar_interno(&app, &title, &body);
}

// Só o som e o Dock pulando (a notificação em si é mostrada pelo site).
#[tauri::command]
fn alertar_extras(app: AppHandle) {
    let (som, pular) = {
        let e = app.state::<Guardado>().0.lock().unwrap().clone();
        (e.som.unwrap_or_else(|| "Glass".into()), e.pular.unwrap_or(true))
    };
    extras(&app, &som, pular);
}

#[tauri::command]
fn set_tray(app: AppHandle, title: String, tooltip: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let t = if title.is_empty() { None } else { Some(title) };
        let _ = tray.set_title(t);
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[tauri::command]
fn set_badge(app: AppHandle, count: u32) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if count == 0 { None } else { Some(count as i64) });
    }
}

// Janelinha flutuante da contagem regressiva: fica por cima de tudo, no canto de cima à direita.
#[tauri::command]
fn janela_contagem(app: AppHandle, abrir: bool) {
    if !abrir {
        if let Some(w) = app.get_webview_window("contagem") {
            let _ = w.close();
        }
        return;
    }
    if let Some(w) = app.get_webview_window("contagem") {
        let _ = w.show();
        return;
    }
    let url = match format!("{}/#contagem-mini", SITE).parse() {
        Ok(u) => u,
        Err(_) => return,
    };
    let (largura, altura) = (340.0, 118.0);
    let mut b = tauri::WebviewWindowBuilder::new(&app, "contagem", tauri::WebviewUrl::External(url))
        .title("Contagem")
        .inner_size(largura, altura)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .on_navigation(|destino| {
            destino.scheme() == "https" && destino.host_str() == Some(HOST_OFICIAL_APP)
        })
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 TempusDesktop");
    if let Ok(Some(m)) = app.primary_monitor() {
        let esc = m.scale_factor();
        let tam = m.size().to_logical::<f64>(esc);
        b = b.position(tam.width - largura - 16.0, 40.0);
    }
    let _ = b.build();
}

// ===== Atualização automática do app de Mac =====
// O site já se atualiza sozinho; isto cuida do pacote nativo (Dito.app).
// Procura versão nova no GitHub, avisa no site e no menu da barra e instala com 1 clique.
#[derive(Default)]
struct Atualizacao {
    versao: Option<String>,
    instalando: bool,
    reiniciando: bool,
    item: Option<MenuItem<tauri::Wry>>,
}
struct Atualiza(Mutex<Atualizacao>);

#[derive(Clone, serde::Serialize)]
struct InfoAtualizacao {
    atual: String,
    nova: Option<String>,
    instalando: bool,
}

fn info(app: &AppHandle) -> InfoAtualizacao {
    let st = app.state::<Atualiza>();
    let a = st.0.lock().unwrap();
    InfoAtualizacao {
        atual: app.package_info().version.to_string(),
        nova: a.versao.clone(),
        instalando: a.instalando,
    }
}

fn texto_menu(app: &AppHandle, texto: &str) {
    let item = app.state::<Atualiza>().0.lock().unwrap().item.clone();
    if let Some(i) = item {
        let _ = i.set_text(texto);
    }
}

// Validação estrita SemVer anti-downgrade (rejeita versões iguais, inferiores ou pré-releases não oficiais)
// e verificação de procedência HTTPS do canal oficial GitHub Releases.
fn parsear_semver_estrito(raw: &str) -> Option<(u64, u64, u64)> {
    let limpa = raw.trim().trim_start_matches('v');
    if limpa.is_empty() || limpa.contains('-') || limpa.contains('+') {
        return None;
    }
    let mut partes = limpa.split('.');
    let major = partes.next()?.parse::<u64>().ok()?;
    let minor = partes.next()?.parse::<u64>().ok()?;
    let patch = partes.next()?.parse::<u64>().ok()?;
    if partes.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn versao_estritamente_maior(candidata: &str, atual: &str) -> bool {
    match (parsear_semver_estrito(candidata), parsear_semver_estrito(atual)) {
        (Some(c), Some(a)) => c > a,
        _ => false,
    }
}

fn validar_origem_download_atualizacao(url: &str) -> Result<(), String> {
    let lower = url.trim().to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("https://") else {
        return Err("atualizacao_origem_requer_https".into());
    };
    let host = rest.split('/').next().unwrap_or("");
    let permitido = host == "github.com"
        || host == "objects.githubusercontent.com"
        || host == "release-assets.githubusercontent.com";
    if !permitido {
        return Err("atualizacao_origem_nao_autorizada".into());
    }
    Ok(())
}

async fn procurar(app: &AppHandle) -> Result<Option<String>, String> {
    let atual = app.package_info().version.to_string();
    let achou = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let nova = match achou {
        Some(u) => {
            if !versao_estritamente_maior(&u.version, &atual) {
                return Err("atualizacao_rejeitada_downgrade".into());
            }
            validar_origem_download_atualizacao(u.download_url.as_str())?;
            Some(u.version)
        }
        None => None,
    };
    let antes = {
        let st = app.state::<Atualiza>();
        let mut a = st.0.lock().unwrap();
        std::mem::replace(&mut a.versao, nova.clone())
    };
    match &nova {
        Some(v) => {
            texto_menu(app, &format!("⬇︎ Instalar atualização (v{v})"));
            let _ = app.emit("atualizacao", info(app));
            if antes.as_deref() != Some(v.as_str()) {
                let _ = app
                    .notification()
                    .builder()
                    .title("Atualização disponível")
                    .body(&format!("Dito {v} está pronto. Clique em Atualizar no app ou no menu da barra."))
                    .show();
            }
        }
        None => {
            texto_menu(app, "Buscar atualizações");
            let _ = app.emit("atualizacao", info(app));
        }
    }
    Ok(nova)
}

async fn instalar(app: AppHandle) -> Result<(), String> {
    {
        let st = app.state::<Atualiza>();
        let mut a = st.0.lock().unwrap();
        if a.instalando {
            return Ok(());
        }
        a.instalando = true;
    }
    texto_menu(&app, "Baixando atualização");
    let _ = app.emit("atualizacao", info(&app));
    let atual = app.package_info().version.to_string();
    let resultado = async {
        let update = app
            .updater()
            .map_err(|e| e.to_string())?
            .check()
            .await
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Você já está na versão mais nova.".to_string())?;
        if !versao_estritamente_maior(&update.version, &atual) {
            return Err("atualizacao_rejeitada_downgrade".to_string());
        }
        validar_origem_download_atualizacao(update.download_url.as_str())?;
        let mut baixado: u64 = 0;
        let app2 = app.clone();
        update
            .download_and_install(
                move |pedaco, total| {
                    baixado += pedaco as u64;
                    if let Some(t) = total.filter(|t| *t > 0) {
                        let pct = (baixado * 100 / t).min(100);
                        let _ = app2.emit("atualizacao-progresso", pct);
                    }
                },
                || {},
            )
            .await
            .map_err(|e| e.to_string())
    }
    .await;
    match resultado {
        Ok(()) => {
            texto_menu(&app, "Reiniciando o Dito");
            app.state::<Atualiza>().0.lock().unwrap().reiniciando = true;
            app.restart();
        }
        Err(e) => {
            app.state::<Atualiza>().0.lock().unwrap().instalando = false;
            let _ = procurar(&app).await;
            let _ = app.emit("atualizacao", info(&app));
            Err(e)
        }
    }
}

#[tauri::command]
fn info_atualizacao(app: AppHandle) -> InfoAtualizacao {
    info(&app)
}

#[tauri::command]
async fn checar_atualizacao(app: AppHandle) -> Result<InfoAtualizacao, String> {
    procurar(&app).await?;
    Ok(info(&app))
}

#[tauri::command]
async fn instalar_atualizacao(app: AppHandle) -> Result<(), String> {
    instalar(app).await
}

// Procura sozinho 20 s depois de abrir e depois a cada 3 horas.
fn vigia_atualizacao(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            let _ = procurar(&app).await;
            tokio::time::sleep(Duration::from_secs(3 * 60 * 60)).await;
        }
    });
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn action(app: &AppHandle, name: &str) {
    show(app);
    let _ = app.emit("tray-action", name.to_string());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        action(app, "nova");
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![info_atualizacao, checar_atualizacao, instalar_atualizacao, alertar, alertar_extras, set_alerta, tocar_som, set_tray, set_badge, set_device, clear_device, set_auth_config, get_device, save_session, load_session, clear_session, session_storage_status, refresh_session_coordinated, content_crypto_status, content_crypto_check_key, content_crypto_encrypt, content_crypto_decrypt, content_crypto_rotate_key, content_crypto_revoke_key, janela_contagem])
        .setup(|app| {
            let estado = ler(app.handle());
            app.manage(Guardado(Mutex::new(estado)));
            app.manage(CoordSessao::default());
            app.manage(Atualiza(Mutex::new(Atualizacao::default())));
            vigia(app.handle().clone());
            let abrir = MenuItem::with_id(app, "abrir", "Abrir Dito", true, None::<&str>)?;
            let nova = MenuItem::with_id(app, "nova", "Anotar algo  (⌘⇧Espaço)", true, None::<&str>)?;
            let foco = MenuItem::with_id(app, "foco", "Foco / Pomodoro", true, None::<&str>)?;
            let hoje = MenuItem::with_id(app, "hoje", "Tarefas de hoje", true, None::<&str>)?;
            let travei = MenuItem::with_id(app, "agora", "Travei: me ajuda a começar", true, None::<&str>)?;
            let ansiedade = MenuItem::with_id(app, "ansiedade", "Estou com ansiedade", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let atualizar = MenuItem::with_id(app, "atualizar", "Buscar atualizações", true, None::<&str>)?;
            app.state::<Atualiza>().0.lock().unwrap().item = Some(atualizar.clone());
            let sair = MenuItem::with_id(app, "sair", "Sair do Dito", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&abrir, &nova, &foco, &hoje, &travei, &ansiedade, &sep, &atualizar, &sair])?;

            TrayIconBuilder::with_id("main")
                .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .icon_as_template(true) // ok
                .tooltip("Dito")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "sair" => app.exit(0),
                    "abrir" => show(app),
                    "atualizar" => {
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let tem = app.state::<Atualiza>().0.lock().unwrap().versao.is_some();
                            if tem {
                                let _ = instalar(app).await;
                            } else {
                                match procurar(&app).await {
                                    Ok(None) => {
                                        let v = app.package_info().version.to_string();
                                        let _ = app.notification().builder().title("Dito está em dia").body(&format!("Você já está na versão mais nova ({v}).")).show();
                                    }
                                    Err(_) => texto_menu(&app, "Buscar atualizações (sem conexão)"),
                                    _ => {}
                                }
                            }
                        });
                    }
                    other => action(app, other),
                })
                .build(app)?;

            vigia_atualizacao(app.handle().clone());

            // Atalho global: ⌘⇧Espaço abre "Anotar algo" de qualquer lugar.
            let _ = app
                .global_shortcut()
                .register(Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space));

            // Abre junto com o Mac.
            let auto = app.autolaunch();
            if !auto.is_enabled().unwrap_or(false) {
                let _ = auto.enable();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Fechar a janela só esconde: o Dito continua na barra de menus.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Dito");

    app.run(|app, event| {
        // ⌘Q só esconde: o Dito continua cuidando dos avisos. Para sair de vez, use "Sair do Dito" no menu.
        // Exceção: quando o atualizador reinicia o app após instalar versão nova.
        if let tauri::RunEvent::ExitRequested { code, api, .. } = &event {
            let reiniciando = app.state::<Atualiza>().0.lock().unwrap().reiniciando;
            if code.is_none() && !reiniciando {
                api.prevent_exit();
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
                return;
            }
        }
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}

#[cfg(test)]
mod testes_migracao_legada {
    use super::*;
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
    fn legado(issuer: &str, claimed_uid: Option<&str>) -> String {
        let claims = serde_json::json!({"sub":"uid-ficticio", "iss":issuer, "exp":1234567890});
        let access = format!("e30.{}.assinatura-ficticia", URL_SAFE_NO_PAD.encode(claims.to_string()));
        let mut val = serde_json::json!({"access_token":access,"refresh_token":"refresh-ficticio"});
        if let Some(uid) = claimed_uid {val["uid"]=serde_json::json!(uid);}
        val.to_string()
    }

    #[test]
    fn normaliza_sessao_antiga_sem_inventar_grant() {
        let issuer = format!("{}/auth/v1", ORIGEM_SUPABASE_COMPILADA.unwrap());
        let raw = legado(&issuer, None);
        let normalized = normalizar_legada(&raw).unwrap();
        let json: serde_json::Value = serde_json::from_str(&normalized).unwrap();
        assert_eq!(json["uid"], "uid-ficticio");
        assert_eq!(json["expires_at"], 1234567890);
        assert_eq!(json["refresh_token"],"refresh-ficticio");
        assert!(json.get("grant_offline").is_none());
    }
    #[test]
    fn rejeita_uid_e_origem_divergentes() {
        assert!(normalizar_legada(&legado("https://fake.invalid/auth/v1", None)).is_err());
        let issuer = format!("{}/auth/v1", ORIGEM_SUPABASE_COMPILADA.unwrap());
        assert!(normalizar_legada(&legado(&issuer, Some("outra-conta"))).is_err());
        assert!(normalizar_legada("{}").is_err());
    }
}
