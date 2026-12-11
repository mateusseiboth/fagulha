use tauri::menu::{Menu, MenuEvent, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

use crate::show_main_window;

/// Evento que pede para a interface sair do XMPP antes de fechar o processo.
pub const QUIT_EVENT: &str = "fagulha://quit";
/// Tempo máximo esperando a interface: depois disso fecha mesmo assim.
const QUIT_GRACE: Duration = Duration::from_secs(2);

/// Sair sem fechar o stream deixa uma sessão "fantasma" no Openfire esperando retomada, e ela
/// continua recebendo mensagens por alguns minutos. A interface fecha o stream e chama `exit_app`.
fn request_quit(app: &AppHandle) {
    if app.emit(QUIT_EVENT, ()).is_err() {
        app.exit(0);
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_GRACE);
        handle.exit(0);
    });
}

const MENU_OPEN: &str = "open";
const MENU_QUIT: &str = "quit";

fn on_menu(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        MENU_OPEN => show_main_window(app),
        MENU_QUIT => request_quit(app),
        _ => {}
    }
}

fn on_tray(tray: &tauri::tray::TrayIcon, event: TrayIconEvent) {
    let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event else {
        return;
    };
    show_main_window(tray.app_handle());
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, MENU_OPEN, "Abrir Fagulha", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;

    let mut builder = TrayIconBuilder::with_id("fagulha")
        .tooltip("Fagulha")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu)
        .on_tray_icon_event(on_tray);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
