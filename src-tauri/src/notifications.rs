//! Notificação de mensagem com CLIQUE: abre o app na conversa. O plugin do Tauri mostra a
//! notificação mas não avisa o clique (no Windows clicar não fazia nada).
//! O `target` é opaco para o Rust: volta para a página no evento, que sabe qual conversa abrir.
use tauri::{AppHandle, Emitter};

use crate::{bring_to_front, taskbar};

const CLICK_EVENT: &str = "fagulha://notification-clicked";

/// Clicou: traz a janela (o clique do usuário libera o foco no Windows) e manda a página abrir a conversa.
fn on_click(app: &AppHandle, target: &str) {
    let _ = app.emit(CLICK_EVENT, target.to_string());
    let _ = bring_to_front::bring_to_front(app.clone());
}

#[cfg(windows)]
mod platform {
    use tauri::AppHandle;
    use tauri_winrt_notification::{Duration, Toast};

    pub fn show(app: &AppHandle, title: &str, body: &str, target: String) -> Result<(), String> {
        // Instalado, o atalho do menu Iniciar registra o identificador como AppUserModelID;
        // em desenvolvimento o Windows só aceita toast com o id do PowerShell.
        let app_id = if cfg!(debug_assertions) { Toast::POWERSHELL_APP_ID.to_string() } else { app.config().identifier.clone() };
        let handle = app.clone();
        // Mensagem chega sem corpo no Windows (só quem enviou): sem a linha vazia embaixo.
        let toast = Toast::new(&app_id).title(title);
        let toast = if body.is_empty() { toast } else { toast.text1(body) };
        toast
            .duration(Duration::Short)
            .on_activated(move |_| {
                super::on_click(&handle, &target);
                Ok(())
            })
            .show()
            .map_err(|e| format!("erro ao mostrar a notificação: {e}"))
    }
}

#[cfg(not(windows))]
mod platform {
    use notify_rust::Notification;
    use tauri::AppHandle;

    /// A ação "default" é o clique no corpo da notificação no GNOME/KDE.
    pub fn show(app: &AppHandle, title: &str, body: &str, target: String) -> Result<(), String> {
        let handle = Notification::new()
            .appname("Fagulha")
            .summary(title)
            .body(body)
            .action("default", "Abrir")
            .show()
            .map_err(|e| format!("erro ao mostrar a notificação: {e}"))?;
        let app = app.clone();
        std::thread::spawn(move || {
            handle.wait_for_action(|action| {
                if action == "default" {
                    super::on_click(&app, &target);
                }
            });
        });
        Ok(())
    }
}

#[tauri::command]
pub fn notify_message(app: AppHandle, title: String, body: String, target: String) -> Result<(), String> {
    taskbar::flash(&app);
    platform::show(&app, &title, &body, target)
}
