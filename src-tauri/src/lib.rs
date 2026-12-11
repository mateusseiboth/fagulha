mod credentials;
mod downloads;
mod open_with;
mod idle;
mod tray;

use tauri::{Manager, WindowEvent};

const MAIN_WINDOW: &str = "main";

/// Traz a janela principal de volta (bandeja, segunda instância, `/attention`).
pub fn show_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window(app)))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            idle::get_idle_seconds,
            credentials::save_password,
            credentials::load_password,
            credentials::delete_password,
            exit_app,
            downloads::save_download,
            downloads::copy_download,
            open_with::open_with,
        ])
        .setup(|app| {
            tray::setup(app.handle())?;
            Ok(())
        })
        // Fechar a janela só esconde: o chat continua conectado na bandeja, como o Spark e o Dino.
        .on_window_event(|window, event| {
            let WindowEvent::CloseRequested { api, .. } = event else {
                return;
            };
            api.prevent_close();
            let _ = window.hide();
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Fagulha");
}
