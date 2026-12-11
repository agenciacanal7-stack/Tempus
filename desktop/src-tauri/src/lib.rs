// Tempus para Mac: abre o site do Tempus (sempre atualizado) e mantém um
// ícone na barra de menus com o timer do foco ou a próxima tarefa.
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    AppHandle, Emitter, Manager, WindowEvent,
    tray::TrayIconBuilder,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[tauri::command]
fn set_tray(app: AppHandle, title: String, tooltip: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let t = if title.is_empty() { None } else { Some(title) };
        let _ = tray.set_title(t);
        let _ = tray.set_tooltip(Some(tooltip));
    }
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
        .invoke_handler(tauri::generate_handler![set_tray])
        .setup(|app| {
            let abrir = MenuItem::with_id(app, "abrir", "Abrir Tempus", true, None::<&str>)?;
            let nova = MenuItem::with_id(app, "nova", "Anotar algo  (⌘⇧Espaço)", true, None::<&str>)?;
            let foco = MenuItem::with_id(app, "foco", "Foco / Pomodoro", true, None::<&str>)?;
            let hoje = MenuItem::with_id(app, "hoje", "Tarefas de hoje", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let sair = MenuItem::with_id(app, "sair", "Sair do Tempus", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&abrir, &nova, &foco, &hoje, &sep, &sair])?;

            TrayIconBuilder::with_id("main")
                .icon(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .icon_as_template(true)
                .tooltip("Tempus")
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
            // Fechar a janela só esconde: o Tempus continua na barra de menus.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Tempus");

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            show(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}
