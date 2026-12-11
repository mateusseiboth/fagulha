mod credentials;
mod downloads;
mod dropped_files;
mod file_access;
mod open_with;
mod idle;
mod tray;

use tauri::{DragDropEvent, Manager, WindowEvent};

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
            downloads::write_temp_file,
            dropped_files::read_dropped_file,
            dropped_files::pick_files,
            file_access::open_file,
            file_access::reveal_file,
            file_access::copy_file,
            open_with::open_with,
        ])
        .setup(|app| {
            tray::setup(app.handle())?;
            let sent = file_access::setup(app.handle()).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            app.manage(sent);
            Ok(())
        })
        .manage(dropped_files::DroppedFiles::default())
        .on_window_event(|window, event| match event {
            // Fechar a janela só esconde: o chat continua conectado na bandeja, como o Spark e o Dino.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            // Arquivo solto na janela: libera a leitura desses caminhos para a página.
            WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                window.state::<dropped_files::DroppedFiles>().allow(paths);
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Fagulha");
}
