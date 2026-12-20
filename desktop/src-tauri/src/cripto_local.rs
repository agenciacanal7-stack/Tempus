// Opção C — Proteção Criptográfica Local Desktop/macOS (Keychain + AES-256-GCM em Rust).
// Chaves de 256 bits por conta/versão vivem exclusivamente no serviço separado
// `app.dito.desktop.content-key` do Keychain e nunca são exportadas para o WebView ou disco.

use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64_STD, Engine as _};
use rand::RngCore;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::keychain::{self, EstadoChaveCofre};
use crate::CoordSessao;

pub const VERSAO_CRIPTO_CONTEUDO_DESKTOP: &str = "1.4.0";
pub const LIMITE_BYTES_CONTEUDO_LOCAL: usize = 4 * 1024 * 1024;
const JANELA_OFFLINE_MAX_SEG: u64 = 72 * 60 * 60;

#[derive(Clone, serde::Serialize)]
pub struct StatusCriptoConteudo {
    pub available: bool,
    pub backend: &'static str,
    pub version: &'static str,
}

#[derive(Clone, serde::Serialize)]
pub struct StatusChaveConteudo {
    pub estado: &'static str,
    pub key_version: u32,
}

#[derive(Clone, serde::Serialize)]
pub struct EnvelopeCifradoDesktop {
    pub v: u32,
    pub alg: &'static str,
    pub kv: u32,
    pub nonce_b64: String,
    pub ct_b64: String,
}

#[derive(Clone, serde::Serialize)]
pub struct RespostaDecifragemDesktop {
    pub plaintext: String,
}

#[derive(Clone, serde::Serialize)]
pub struct RespostaRotacaoChave {
    pub ok: bool,
    pub key_version: u32,
}

fn agora_seg() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn decodificar_sub_jwt(jwt: &str) -> Option<String> {
    let parts: Vec<&str> = jwt.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let mut padded = parts[1].replace('-', "+").replace('_', "/");
    while padded.len() % 4 != 0 {
        padded.push('=');
    }
    let decoded = B64_STD.decode(padded.as_bytes()).ok()?;
    let json: serde_json::Value = serde_json::from_slice(&decoded).ok()?;
    json.get("sub")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn validar_payload_sessao(raw: &str) -> Result<(String, serde_json::Value), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 65_536 {
        return Err("sessao_invalida".into());
    }
    let parsed: serde_json::Value =
        serde_json::from_str(trimmed).map_err(|_| "sessao_json_invalido".to_string())?;
    let access = parsed
        .get("access_token")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .unwrap_or("");
    let refresh = parsed
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .unwrap_or("");
    let uid = parsed
        .get("uid")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .unwrap_or("");
    if access.is_empty() || refresh.is_empty() || uid.is_empty() {
        return Err("sessao_campos_obrigatorios_ausentes".into());
    }
    if let Some(sub) = decodificar_sub_jwt(access) {
        if sub != uid {
            return Err("sessao_uid_divergente_do_jwt".into());
        }
    }
    Ok((uid.to_string(), parsed))
}

fn validar_uid_conta(uid: &str) -> Result<String, String> {
    let limpo = uid.trim();
    let ok = !limpo.is_empty()
        && limpo.len() <= 128
        && limpo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !ok {
        return Err("uid_invalido".into());
    }
    Ok(limpo.to_string())
}

fn validar_aad_canonico(aad: &str, uid: &str) -> Result<(), String> {
    let limpo = aad.trim();
    if limpo.is_empty() || limpo.len() > 512 {
        return Err("aad_invalido".into());
    }
    let marcador = format!("|uid={uid}|");
    if !limpo.contains(&marcador) {
        return Err("aad_sem_vinculo_uid".into());
    }
    Ok(())
}

fn conta_chave_conteudo(uid: &str, key_version: u32) -> String {
    format!("content_key::{uid}::v{key_version}")
}

fn validar_sessao_ativa_para_uid(coord: &CoordSessao, uid_esperado: &str) -> Result<u64, String> {
    let uid_norm = validar_uid_conta(uid_esperado)?;
    let raw = match keychain::ler_sessao_keychain() {
        Ok(Some(s)) if !s.trim().is_empty() => s,
        Ok(_) => return Err("sessao_ausente".into()),
        Err(e) if e == "chave_temporariamente_indisponivel" => {
            return Err("chave_temporariamente_indisponivel".into())
        }
        Err(_) => return Err("cofre_indisponivel".into()),
    };
    let (uid_sessao, parsed) = validar_payload_sessao(&raw)?;
    if uid_sessao != uid_norm {
        return Err("sessao_outra_conta".into());
    }
    let agora = agora_seg();
    if let Some(exp) = parsed.get("expires_at").and_then(|v| v.as_u64()) {
        if exp < agora {
            let tem_grant_valido = parsed
                .get("grant_offline")
                .and_then(|g| g.get("exp").or_else(|| g.get("expires_at")))
                .and_then(|v| v.as_u64())
                .map(|g_exp| g_exp >= agora && g_exp <= agora.saturating_add(JANELA_OFFLINE_MAX_SEG + 300))
                .unwrap_or(false);
            let dentro_janela_salva = parsed
                .get("saved_at")
                .and_then(|v| v.as_u64())
                .map(|ms| (ms / 1000).saturating_add(JANELA_OFFLINE_MAX_SEG) >= agora)
                .unwrap_or(false);
            if !tem_grant_valido && !dentro_janela_salva {
                return Err("sessao_expirada".into());
            }
        }
    }
    let mut m = coord.meta.lock().unwrap();
    match m.active_uid.as_deref() {
        Some(ativo) if ativo != uid_norm => return Err("sessao_outra_conta".into()),
        None => {
            m.active_uid = Some(uid_norm);
        }
        _ => {}
    }
    Ok(m.generation)
}

fn conferir_geracao_e_uid(coord: &CoordSessao, gen_esperada: u64, uid_esperado: &str) -> Result<(), String> {
    let m = coord.meta.lock().unwrap();
    if m.generation != gen_esperada || m.active_uid.as_deref() != Some(uid_esperado) {
        return Err("sessao_invalidada_em_voo".into());
    }
    Ok(())
}

fn obter_ou_criar_chave_conteudo(uid: &str, key_version: u32, criar_se_ausente: bool) -> Result<[u8; 32], String> {
    let account = conta_chave_conteudo(uid, key_version);
    match keychain::ler_chave_conteudo_keychain(&account) {
        Ok(Some(bytes)) if bytes.len() == 32 => {
            let mut key = [0u8; 32];
            key.copy_from_slice(&bytes);
            Ok(key)
        }
        Ok(Some(_)) => Err("chave_invalida".into()),
        Ok(None) => {
            if !criar_se_ausente {
                return Err("chave_ausente_ou_bloqueada".into());
            }
            let mut key = [0u8; 32];
            rand::rngs::OsRng.fill_bytes(&mut key);
            keychain::salvar_chave_conteudo_keychain(&account, &key)?;
            Ok(key)
        }
        Err(e) if e == "chave_temporariamente_indisponivel" => {
            Err("chave_temporariamente_indisponivel".into())
        }
        Err(_) => Err("cofre_indisponivel".into()),
    }
}

pub fn status() -> StatusCriptoConteudo {
    StatusCriptoConteudo {
        available: keychain::content_keychain_disponivel(),
        backend: if cfg!(target_os = "macos") {
            "macos-keychain-aesgcm"
        } else {
            "unavailable"
        },
        version: VERSAO_CRIPTO_CONTEUDO_DESKTOP,
    }
}

pub fn check_key(coord: &CoordSessao, uid: &str, key_version: Option<u32>) -> Result<StatusChaveConteudo, String> {
    let uid_norm = validar_uid_conta(uid)?;
    let kv = key_version.unwrap_or(1).max(1);
    let _gen = validar_sessao_ativa_para_uid(coord, &uid_norm)?;
    let estado = keychain::verificar_chave_conteudo_keychain(&conta_chave_conteudo(&uid_norm, kv));
    Ok(StatusChaveConteudo {
        estado: estado.as_str(),
        key_version: kv,
    })
}

pub fn encrypt(
    coord: &CoordSessao,
    uid: &str,
    plaintext: &str,
    aad: &str,
    key_version: Option<u32>,
) -> Result<EnvelopeCifradoDesktop, String> {
    let uid_norm = validar_uid_conta(uid)?;
    validar_aad_canonico(aad, &uid_norm)?;
    if plaintext.len() > LIMITE_BYTES_CONTEUDO_LOCAL {
        return Err("conteudo_excede_limite".into());
    }
    let kv = key_version.unwrap_or(1).max(1);
    let gen_antes = validar_sessao_ativa_para_uid(coord, &uid_norm)?;
    let key = obter_ou_criar_chave_conteudo(&uid_norm, kv, true)?;

    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "erro_inicializar_cifra".to_string())?;
    let mut nonce_bytes = [0u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut nonce_bytes);
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plaintext.as_bytes(),
                aad: aad.trim().as_bytes(),
            },
        )
        .map_err(|_| "falha_cifragem_local".to_string())?;

    conferir_geracao_e_uid(coord, gen_antes, &uid_norm)?;
    Ok(EnvelopeCifradoDesktop {
        v: 1,
        alg: "AES-256-GCM",
        kv,
        nonce_b64: B64_STD.encode(nonce_bytes),
        ct_b64: B64_STD.encode(ciphertext),
    })
}

pub fn decrypt(
    coord: &CoordSessao,
    uid: &str,
    nonce_b64: &str,
    ct_b64: &str,
    aad: &str,
    key_version: Option<u32>,
) -> Result<RespostaDecifragemDesktop, String> {
    let uid_norm = validar_uid_conta(uid)?;
    validar_aad_canonico(aad, &uid_norm)?;
    let kv = key_version.unwrap_or(1).max(1);
    let gen_antes = validar_sessao_ativa_para_uid(coord, &uid_norm)?;
    let key = obter_ou_criar_chave_conteudo(&uid_norm, kv, false)?;

    let nonce_bytes = B64_STD
        .decode(nonce_b64.trim().as_bytes())
        .map_err(|_| "nonce_invalido".to_string())?;
    if nonce_bytes.len() != 12 {
        return Err("nonce_tamanho_invalido".into());
    }
    let ct_bytes = B64_STD
        .decode(ct_b64.trim().as_bytes())
        .map_err(|_| "ciphertext_invalido".to_string())?;
    if ct_bytes.len() > LIMITE_BYTES_CONTEUDO_LOCAL + 64 {
        return Err("conteudo_excede_limite".into());
    }

    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "erro_inicializar_cifra".to_string())?;
    let plain_bytes = cipher
        .decrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: &ct_bytes,
                aad: aad.trim().as_bytes(),
            },
        )
        .map_err(|_| "falha_autenticacao_ou_aad".to_string())?;

    conferir_geracao_e_uid(coord, gen_antes, &uid_norm)?;
    let plaintext = String::from_utf8(plain_bytes).map_err(|_| "utf8_invalido".to_string())?;
    Ok(RespostaDecifragemDesktop { plaintext })
}

pub fn rotate_key(coord: &CoordSessao, uid: &str, next_version: Option<u32>) -> Result<RespostaRotacaoChave, String> {
    let uid_norm = validar_uid_conta(uid)?;
    let gen_antes = validar_sessao_ativa_para_uid(coord, &uid_norm)?;
    let mut kv = next_version.unwrap_or(2).max(2);
    while keychain::verificar_chave_conteudo_keychain(&conta_chave_conteudo(&uid_norm, kv))
        == EstadoChaveCofre::Presente
        && kv < 10_000
    {
        kv += 1;
    }
    let mut key = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut key);
    keychain::salvar_chave_conteudo_keychain(&conta_chave_conteudo(&uid_norm, kv), &key)?;
    conferir_geracao_e_uid(coord, gen_antes, &uid_norm)?;
    Ok(RespostaRotacaoChave {
        ok: true,
        key_version: kv,
    })
}

pub fn revoke_key(coord: &CoordSessao, uid: &str, key_version: u32) -> Result<bool, String> {
    let uid_norm = validar_uid_conta(uid)?;
    let kv = key_version.max(1);
    let _gen = validar_sessao_ativa_para_uid(coord, &uid_norm)?;
    keychain::apagar_chave_conteudo_keychain(&conta_chave_conteudo(&uid_norm, kv))?;
    Ok(true)
}
