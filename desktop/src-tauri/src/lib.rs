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
use std::{fs, path::PathBuf, sync::Mutex, thread, time::Duration};

const SITE: &str = "https://tempus-mu-three.vercel.app";

// Estado guardado em disco: aparelho (para os avisos) e login.
#[derive(Default, serde::Serialize, serde::Deserialize, Clone)]
struct Estado {
    device: Option<String>,
    session: Option<String>,
    // Ajustes › Notificações: som do aviso ("nenhum" = sem som) e Dock pulando.
    #[serde(default)]
    som: Option<String>,
    #[serde(default)]
    pular: Option<bool>,
}
struct Guardado(Mutex<Estado>);

fn arquivo(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_data_dir().ok()?;
    let _ = fs::create_dir_all(&dir);
    Some(dir.join("estado.json"))
}
fn ler(app: &AppHandle) -> Estado {
    arquivo(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}
fn gravar(app: &AppHandle, e: &Estado) {
    if let Some(p) = arquivo(app) {
        let _ = fs::write(p, serde_json::to_string(e).unwrap_or_default());
    }
}

#[tauri::command]
fn set_device(app: AppHandle, state: tauri::State<Guardado>, id: String) {
    let mut e = state.0.lock().unwrap();
    e.device = Some(id);
    gravar(&app, &e);
}

#[tauri::command]
fn save_session(app: AppHandle, state: tauri::State<Guardado>, data: Option<String>) {
    let mut e = state.0.lock().unwrap();
    e.session = data;
    gravar(&app, &e);
}

#[tauri::command]
fn load_session(state: tauri::State<Guardado>) -> Option<String> {
    state.0.lock().unwrap().session.clone()
}

#[tauri::command]
fn get_device(state: tauri::State<Guardado>) -> Option<String> {
    state.0.lock().unwrap().device.clone()
}

// Busca os avisos no servidor a cada 30 segundos, mesmo com a janela fechada.
fn vigia(app: AppHandle) {
    thread::spawn(move || loop {
        let device = app.state::<Guardado>().0.lock().unwrap().device.clone();
        if let Some(d) = device {
            let url = format!("{SITE}/api/avisos?d={d}");
            let pedido = ureq::get(&url)
                .set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 TempusDesktop")
                .set("Accept", "application/json")
                .timeout(Duration::from_secs(20));
            if let Ok(resp) = pedido.call() {
                if let Ok(j) = resp.into_json::<serde_json::Value>() {
                    if let Some(lista) = j.get("avisos").and_then(|v| v.as_array()) {
                        for a in lista {
                            let t = a.get("title").and_then(|v| v.as_str()).unwrap_or("Dito");
                            let b = a.get("body").and_then(|v| v.as_str()).unwrap_or("");
                            alertar_interno(&app, t, b);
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
    let (som, pular) = {
        let e = app.state::<Guardado>().0.lock().unwrap().clone();
        (e.som.unwrap_or_else(|| "Glass".into()), e.pular.unwrap_or(true))
    };
    // A notificação vai sem som próprio (como na 1.2.1, que aparecia no canto);
    // o som escolhido toca à parte, pelo afplay.
    let _ = app.notification().builder().title(titulo).body(corpo).show();
    extras(app, &som, pular);
}

fn extras(app: &AppHandle, som: &str, pular: bool) {
    if som != "nenhum" {
        tocar_som(som.to_string());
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

// Toca o som escolhido (Dito Sounds ou som do sistema).
#[tauri::command]
fn tocar_som(som: String) {
    let bytes: Option<&[u8]> = match som.as_str() {
        "dito-01" => Some(include_bytes!("../../../public/sons/dito-01.mp3")),
        "dito-02" => Some(include_bytes!("../../../public/sons/dito-02.mp3")),
        "dito-03" => Some(include_bytes!("../../../public/sons/dito-03.mp3")),
        "dito-04" => Some(include_bytes!("../../../public/sons/dito-04.mp3")),
        _ => None,
    };
    if let Some(b) = bytes {
        let p = std::env::temp_dir().join(format!("{som}.mp3"));
        if !p.exists() {
            let _ = std::fs::write(&p, b);
        }
        let _ = std::process::Command::new("afplay").arg(p).spawn();
        return;
    }
    if som.chars().all(|c| c.is_ascii_alphanumeric()) {
        let _ = std::process::Command::new("afplay").arg(format!("/System/Library/Sounds/{som}.aiff")).spawn();
    }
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
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 TempusDesktop");
    if let Ok(Some(m)) = app.primary_monitor() {
        let esc = m.scale_factor();
        let tam = m.size().to_logical::<f64>(esc);
        b = b.position(tam.width - largura - 16.0, 40.0);
    }
    let _ = b.build();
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
        .invoke_handler(tauri::generate_handler![alertar, alertar_extras, set_alerta, tocar_som, set_tray, set_device, get_device, save_session, load_session, janela_contagem])
        .setup(|app| {
            let estado = ler(app.handle());
            app.manage(Guardado(Mutex::new(estado)));
            vigia(app.handle().clone());
            let abrir = MenuItem::with_id(app, "abrir", "Abrir Dito", true, None::<&str>)?;
            let nova = MenuItem::with_id(app, "nova", "Anotar algo  (⌘⇧Espaço)", true, None::<&str>)?;
            let foco = MenuItem::with_id(app, "foco", "Foco / Pomodoro", true, None::<&str>)?;
            let hoje = MenuItem::with_id(app, "hoje", "Tarefas de hoje", true, None::<&str>)?;
            let travei = MenuItem::with_id(app, "agora", "Travei: me ajuda a começar", true, None::<&str>)?;
            let ansiedade = MenuItem::with_id(app, "ansiedade", "Estou com ansiedade", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let sair = MenuItem::with_id(app, "sair", "Sair do Dito", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&abrir, &nova, &foco, &hoje, &travei, &ansiedade, &sep, &sair])?;

            TrayIconBuilder::with_id("main")
                .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .icon_as_template(true) // ok
                .tooltip("Dito")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "sair" => app.exit(0),
                    "abrir" => show(app),
                    other => action(app, other),
                })
                .build(app)?;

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
        if let tauri::RunEvent::ExitRequested { code, api, .. } = &event {
            if code.is_none() {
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
