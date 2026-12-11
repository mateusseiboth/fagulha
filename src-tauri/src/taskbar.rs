//! Ícone na barra de tarefas do Windows, como o Spark: pisca quando chega mensagem e mostra o número
//! de não lidas no canto. No Linux não faz nada (o GNOME já avisa pela notificação).
use tauri::AppHandle;

#[cfg(windows)]
mod platform {
    use std::sync::Mutex;

    use tauri::{AppHandle, Manager, WebviewWindow};
    use windows_sys::core::w;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FlashWindowEx, GetForegroundWindow, IsIconic, RegisterWindowMessageW, ShowWindow, FLASHWINFO, FLASHW_TIMERNOFG, FLASHW_TRAY, SW_SHOWMINNOACTIVE,
    };

    use crate::MAIN_WINDOW;

    const SUBCLASS_ID: usize = 1;

    /// PNG do último número: o Windows esquece quando recria o botão da barra.
    #[derive(Default)]
    struct Badge(Mutex<Option<Vec<u8>>>);

    fn hwnd_of(window: &WebviewWindow) -> Option<HWND> {
        window.hwnd().ok().map(|h| h.0 as HWND)
    }

    /// Sem `HrInit` o Windows ignora o número calado. É o que o `set_overlay_icon` do Tauri faz
    /// (pisca, mas o contador nunca aparecia); por isso a chamada é feita aqui.
    mod overlay {
        use windows::core::{HSTRING, PCWSTR};
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
        use windows::Win32::UI::Shell::{ITaskbarList3, TaskbarList};
        use windows::Win32::UI::WindowsAndMessaging::{CreateIconFromResourceEx, DestroyIcon, HICON, LR_DEFAULTCOLOR};

        /// Versão de recurso de ícone que aceita PNG direto.
        const ICON_RESOURCE_VERSION: u32 = 0x0003_0000;

        pub fn set(hwnd: isize, png: Option<&[u8]>) -> windows::core::Result<()> {
            let hwnd = HWND(hwnd as _);
            // SAFETY: chamado na thread principal, que já tem COM iniciado (o tao inicia o OLE).
            unsafe {
                let taskbar: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_ALL)?;
                taskbar.HrInit()?;
                let Some(png) = png else {
                    return taskbar.SetOverlayIcon(hwnd, HICON::default(), PCWSTR::null());
                };
                let icon = CreateIconFromResourceEx(png, true, ICON_RESOURCE_VERSION, 0, 0, LR_DEFAULTCOLOR)?;
                let result = taskbar.SetOverlayIcon(hwnd, icon, &HSTRING::from("Mensagens não lidas"));
                // A barra guarda a própria cópia.
                let _ = DestroyIcon(icon);
                result
            }
        }
    }

    /// Erro aqui não aparece na tela: fica no log do app para dar para investigar no Windows.
    fn log_error(app: &AppHandle, message: &str) {
        use std::io::Write;
        let Ok(dir) = app.path().app_log_dir() else { return };
        let _ = std::fs::create_dir_all(&dir);
        let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("fagulha.log")) else {
            return;
        };
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let _ = writeln!(file, "{now} [ÍCONE] {message}");
    }

    fn apply_badge(app: &AppHandle) {
        let Some(window) = app.get_webview_window(MAIN_WINDOW) else { return };
        let Some(hwnd) = hwnd_of(&window) else { return };
        let hwnd = hwnd as isize;
        let png = app.state::<Badge>().0.lock().ok().and_then(|badge| badge.clone());
        let handle = app.clone();
        let result = window.run_on_main_thread(move || {
            if let Err(e) = overlay::set(hwnd, png.as_deref()) {
                log_error(&handle, &format!("número na barra de tarefas: {e}"));
            }
        });
        if let Err(e) = result {
            log_error(app, &format!("número na barra de tarefas: {e}"));
        }
    }

    /// O botão da barra nasce de novo quando a janela volta da bandeja ou o Explorer reinicia, sem o
    /// número. O Windows avisa por esta mensagem. Em outra thread: aqui dentro o Tauri pode estar no
    /// meio de uma operação na mesma janela.
    unsafe extern "system" fn on_window_message(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, data: usize) -> LRESULT {
        // SAFETY: `data` é o par criado em `setup`, que nunca é liberado.
        let (button_created, app) = unsafe { &*(data as *const (u32, AppHandle)) };
        if message == *button_created {
            let app = app.clone();
            std::thread::spawn(move || apply_badge(&app));
        }
        unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
    }

    pub fn setup(app: &AppHandle) {
        app.manage(Badge::default());
        let Some(hwnd) = app.get_webview_window(MAIN_WINDOW).as_ref().and_then(hwnd_of) else {
            return;
        };
        // SAFETY: chamado na thread principal, dona da janela. O par vive enquanto o processo viver.
        unsafe {
            let button_created = RegisterWindowMessageW(w!("TaskbarButtonCreated"));
            let data = Box::into_raw(Box::new((button_created, app.clone())));
            SetWindowSubclass(hwnd, Some(on_window_message), SUBCLASS_ID, data as usize);
        }
    }

    /// Fechada para a bandeja não tem botão na barra para piscar: volta minimizada, sem tirar o foco
    /// de quem está em outro programa (o Spark faz igual).
    fn show_minimized(window: &WebviewWindow, hwnd: HWND) {
        if window.is_visible().unwrap_or(true) {
            return;
        }
        // SAFETY: janela do próprio processo.
        unsafe { ShowWindow(hwnd, SW_SHOWMINNOACTIVE) };
        // O Tauri guarda o próprio estado da janela: sem isto o "fechar" seguinte não a esconderia.
        let _ = window.minimize();
        let _ = window.show();
    }

    fn flash_window(window: &WebviewWindow) {
        let Some(hwnd) = hwnd_of(window) else { return };
        // SAFETY: janela do próprio processo; `info` vive até o fim da chamada.
        unsafe {
            // Minimizada sem outra janela aberta, o Windows ainda pode dizer que ela é a da frente.
            if GetForegroundWindow() == hwnd && IsIconic(hwnd) == 0 {
                return;
            }
            show_minimized(window, hwnd);
            // TIMERNOFG: pisca até a janela vir para frente.
            let info = FLASHWINFO {
                cbSize: std::mem::size_of::<FLASHWINFO>() as u32,
                hwnd,
                dwFlags: FLASHW_TRAY | FLASHW_TIMERNOFG,
                uCount: u32::MAX,
                dwTimeout: 0,
            };
            FlashWindowEx(&info);
        }
    }

    pub fn flash(app: &AppHandle) {
        let Some(window) = app.get_webview_window(MAIN_WINDOW) else { return };
        let target = window.clone();
        if let Err(e) = window.run_on_main_thread(move || flash_window(&target)) {
            eprintln!("[ERROR] piscar o ícone na barra de tarefas: {e}");
        }
    }

    pub fn set_badge(app: &AppHandle, icon: Option<Vec<u8>>) -> Result<(), String> {
        *app.state::<Badge>().0.lock().map_err(|e| e.to_string())? = icon;
        apply_badge(app);
        Ok(())
    }
}

#[cfg(not(windows))]
mod platform {
    use tauri::AppHandle;

    pub fn setup(_app: &AppHandle) {}

    pub fn flash(_app: &AppHandle) {}

    pub fn set_badge(_app: &AppHandle, _icon: Option<Vec<u8>>) -> Result<(), String> {
        Ok(())
    }
}

pub fn setup(app: &AppHandle) {
    platform::setup(app);
}

/// Pisca o ícone até a pessoa abrir a janela. Com a janela em foco não faz nada.
pub fn flash(app: &AppHandle) {
    platform::flash(app);
}

/// `icon`: PNG do número, desenhado pela página. `None` tira.
#[tauri::command]
pub fn set_unread_badge(app: AppHandle, icon: Option<Vec<u8>>) -> Result<(), String> {
    platform::set_badge(&app, icon)
}
