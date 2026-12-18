mod app_log;
mod bring_to_front;
mod credentials;
mod downloads;
mod received_folder;
mod dropped_files;
mod file_access;
mod http_transfer;
mod notifications;
mod open_with;
mod spelling;
mod idle;
mod link_preview;
mod socks5;
mod spark;
mod taskbar;
mod thumbnails;
mod transfers;
mod tray;
mod webview_memory;

use tauri::{DragDropEvent, Manager, WebviewWindowBuilder, WindowEvent};

pub(crate) const MAIN_WINDOW: &str = "main";

/// Argumento do início automático: abre direto na bandeja, sem mostrar a janela.
const HIDDEN_ARG: &str = "--hidden";

/// Traz a janela principal de volta (bandeja, segunda instância, `/attention`).
pub fn show_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    webview_memory::set_hidden(&window, false);
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/// Linux: o renderizador DMABUF do WebKitGTK faz a janela inteira piscar em alguns drivers de
/// vídeo (problema conhecido de apps Tauri). Continua em Wayland; só muda como o WebKit entrega a
/// imagem. Quem já definiu a variável manda.
fn configure_webkit() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

/// Como a janela nasce, na ordem: escondida (o normal: a página aparece já pronta, sem o clarão
/// branco) e, se o WebView2 recusar, visível.
const WINDOW_VISIBILITY: [bool; 2] = [false, true];

/// Cria a janela principal (`"create": false` no tauri.conf.json) e diz se ela nasceu visível.
///
/// Numa sessão do Windows que ficou muito tempo aberta (máquina de um usuário, 2026-12-15), o WebView2 passou a
/// recusar janela-mãe escondida com "identificador da janela inválido" (0x80070578) e o app fechava;
/// a mesma janela visível funciona, e reiniciar o Windows resolve. Programas Java da máquina tinham o
/// mesmo erro. Cada recusa vai para o log com [JANELA].
fn create_main_window(app: &tauri::App) -> Result<bool, Box<dyn std::error::Error>> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_WINDOW)
        .cloned()
        .ok_or("janela principal fora do tauri.conf.json")?;
    let mut last_error = String::new();
    for visible in WINDOW_VISIBILITY {
        let built = WebviewWindowBuilder::from_config(app.handle(), &config)?
            .visible(visible)
            .build();
        match built {
            Ok(window) => {
                webview_memory::configure(&window);
                webview_memory::set_hidden(&window, !visible);
                app_log::append(app.handle(), "JANELA", &format!("criada (visível: {visible})"));
                return Ok(visible);
            }
            Err(error) => {
                last_error = error.to_string();
                let line = format!("recusada (visível: {visible}): {last_error}");
                app_log::append(app.handle(), "JANELA", &line);
                if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
                    let _ = window.destroy();
                }
            }
        }
    }
    Err(format!("o WebView2 recusou a janela escondida e a visível: {last_error}").into())
}

/// Esconde a janela principal (início automático, que fica só na bandeja).
fn hide_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.hide();
        webview_memory::set_hidden(&window, true);
    }
}

/// Abrir de novo com o app já rodando só pede à cópia aberta que mostre a janela. Se ela estiver
/// travada nada aparece: a linha no log é o que mostra que foi isso.
fn on_second_instance(app: &tauri::AppHandle) {
    app_log::append(app, "INICIO", "aberto de novo: mostrando a janela da cópia que já roda");
    show_main_window(app);
}

fn is_out_of_view(window: &tauri::Window) -> bool {
    window.is_minimized().unwrap_or(false) || !window.is_visible().unwrap_or(true)
}

/// Só a janela principal tem webview a ajustar.
fn on_visibility(window: &tauri::Window, hidden: bool) {
    if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
        webview_memory::set_hidden(&webview, hidden);
    }
}

pub fn run() {
    app_log::install_panic_hook();
    configure_webkit();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| on_second_instance(app)))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .invoke_handler(tauri::generate_handler![
            idle::get_idle_seconds,
            credentials::save_password,
            credentials::load_password,
            credentials::delete_password,
            exit_app,
            bring_to_front::bring_to_front,
            notifications::notify_message,
            taskbar::set_unread_badge,
            spelling::spell_check,
            downloads::save_download,
            downloads::write_temp_file,
            received_folder::download_folder,
            received_folder::pick_download_folder,
            received_folder::reset_download_folder,
            dropped_files::stat_dropped_file,
            transfers::transfer_listen,
            transfers::transfer_connect,
            transfers::transfer_send,
            transfers::transfer_receive,
            transfers::transfer_cancel,
            transfers::transfer_serve,
            transfers::transfer_probe,
            transfers::transfer_download,
            transfers::transfer_pending,
            transfers::read_file_chunk,
            transfers::incoming_create,
            transfers::incoming_append,
            transfers::incoming_finish,
            dropped_files::pick_files,
            file_access::open_file,
            file_access::reveal_file,
            file_access::copy_file,
            open_with::open_with,
            app_log::write_log,
            link_preview::link_preview,
            thumbnails::image_thumbnail,
            spark::pick_spark_transcripts,
        ])
        .setup(|app| {
            let hidden = std::env::args().any(|arg| arg == HIDDEN_ARG);
            let version = app.package_info().version.to_string();
            let how = if hidden { "na bandeja (início automático)" } else { "com a janela" };
            app_log::append(app.handle(), "INICIO", &format!("Fagulha {version} abrindo {how}"));
            let created_visible = create_main_window(app)?;
            tray::setup(app.handle())?;
            spelling::setup();
            // Aparece só fora do início automático. Se teve de nascer visível, o início automático
            // a esconde logo em seguida.
            match (hidden, created_visible) {
                (false, _) => show_main_window(app.handle()),
                (true, true) => hide_main_window(app.handle()),
                (true, false) => {}
            }
            taskbar::setup(app.handle());
            app.manage(received_folder::setup(app.handle()));
            let sent = file_access::setup(app.handle()).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            app.manage(sent);
            Ok(())
        })
        .manage(dropped_files::DroppedFiles::default())
        .manage(transfers::Transfers::default())
        .on_window_event(|window, event| match event {
            // Fechar a janela só esconde: o chat continua conectado na bandeja, como o Spark e o Dino.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
                on_visibility(window, true);
            }
            // Minimizar também tira de vista; restaurar volta ao normal.
            WindowEvent::Resized(_) => on_visibility(window, is_out_of_view(window)),
            // Arquivo solto na janela: libera a leitura desses caminhos para a página.
            WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                window.state::<dropped_files::DroppedFiles>().allow(paths);
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Fagulha");
}
