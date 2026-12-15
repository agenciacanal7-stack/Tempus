// O site do Tempus é remoto: o Tauri só deixa ele chamar os comandos do app
// listados aqui e liberados em capabilities/default.json.
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "info_atualizacao", "checar_atualizacao", "instalar_atualizacao", "alertar", "alertar_extras", "set_alerta", "tocar_som", "set_tray", "set_badge", "set_device", "get_device", "save_session", "load_session", "janela_contagem",
        ]),
    ))
    .expect("falha no tauri-build");
}
