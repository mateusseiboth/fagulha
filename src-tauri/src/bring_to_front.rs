//! "/attention": trazer a janela para frente de verdade, mesmo com outro app em foco.
//!
//! O Windows bloqueia app em segundo plano roubando o foco (`SetForegroundWindow` é recusado).
//! O truque que o Spark e outros usam: anexar a entrada do teclado à thread da janela em foco,
//! aí o pedido é aceito; sobe para "sempre no topo" por um instante e pisca o ícone na barra.
use tauri::{Manager, WebviewWindow};

use crate::MAIN_WINDOW;


/// Linux continua em Wayland (pedido do usuário). O GNOME no Wayland não deixa app em segundo plano
/// tomar o foco: fica o pedido de atenção normal, que o GNOME mostra como "está pronto".
#[cfg(target_os = "linux")]
mod platform {
    use tauri::{UserAttentionType, WebviewWindow};

    pub fn raise(window: &WebviewWindow) -> Result<(), String> {
        let _ = window.unminimize();
        let _ = window.set_focus();
        window.request_user_attention(Some(UserAttentionType::Critical)).map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
mod platform {
    use std::ptr::null_mut;
    use tauri::WebviewWindow;
    use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, FlashWindowEx, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow, SetWindowPos, ShowWindow, FLASHWINFO, FLASHW_ALL,
        FLASHW_TIMERNOFG, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SW_RESTORE,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::SetFocus;

    pub fn raise(window: &WebviewWindow) -> Result<(), String> {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as windows_sys::Win32::Foundation::HWND;
        // SAFETY: chamadas Win32 sobre a janela do próprio processo; os ponteiros vêm do Tauri.
        unsafe {
            ShowWindow(hwnd, SW_RESTORE);
            let foreground_thread = GetWindowThreadProcessId(GetForegroundWindow(), null_mut());
            let current_thread = GetCurrentThreadId();
            AttachThreadInput(current_thread, foreground_thread, 1);
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
            SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
            BringWindowToTop(hwnd);
            SetForegroundWindow(hwnd);
            SetFocus(hwnd);
            AttachThreadInput(current_thread, foreground_thread, 0);
            let flash = FLASHWINFO {
                cbSize: std::mem::size_of::<FLASHWINFO>() as u32,
                hwnd,
                dwFlags: FLASHW_ALL | FLASHW_TIMERNOFG,
                uCount: 3,
                dwTimeout: 0,
            };
            FlashWindowEx(&flash);
        }
        Ok(())
    }
}

#[cfg(not(any(target_os = "linux", windows)))]
mod platform {
    use tauri::WebviewWindow;

    pub fn raise(window: &WebviewWindow) -> Result<(), String> {
        let _ = window.unminimize();
        let _ = window.show();
        window.set_focus().map_err(|e| e.to_string())
    }
}

fn raise_main(window: WebviewWindow) {
    let _ = window.show();
    if let Err(e) = platform::raise(&window) {
        eprintln!("[ERROR] trazer a janela para frente: {e}");
    }
}

/// GTK e Win32 só aceitam mexer na janela pela thread principal.
#[tauri::command]
pub fn bring_to_front(app: tauri::AppHandle) -> Result<(), String> {
    let window = app.get_webview_window(MAIN_WINDOW).ok_or("Janela não encontrada.")?;
    let target = window.clone();
    window.run_on_main_thread(move || raise_main(target)).map_err(|e| e.to_string())
}
