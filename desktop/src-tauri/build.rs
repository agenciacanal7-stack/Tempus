// O site do Tempus é remoto: o Tauri só deixa ele chamar os comandos do app
// listados aqui e liberados em capabilities/default.json.
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "info_atualizacao",
            "checar_atualizacao",
            "instalar_atualizacao",
            "alertar",
            "alertar_extras",
            "set_alerta",
            "tocar_som",
            "set_tray",
            "set_badge",
            "set_device",
            "get_device",
            "clear_device",
            "save_session",
            "load_session",
            "clear_session",
            "set_auth_config",
            "session_storage_status",
            "refresh_session_coordinated",
            "content_crypto_status",
            "content_crypto_check_key",
            "content_crypto_encrypt",
            "content_crypto_decrypt",
            "content_crypto_rotate_key",
            "content_crypto_revoke_key",
            "janela_contagem",
        ]),
    ))
    .expect("falha no tauri-build");
}
