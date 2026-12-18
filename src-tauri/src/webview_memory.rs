//! Memória do webview.
//!
//! Linux: o WebKitGTK nasce com o cache de navegador (pensado para muitas páginas e voltar/avançar).
//! O Fagulha é uma página só: o cache de documento guarda bem menos recurso morto.
//!
//! Windows: com a janela escondida na bandeja ou minimizada, o WebView2 é avisado para gastar pouca
//! memória (`MemoryUsageTargetLevel`). A página continua rodando: mensagem e notificação chegam
//! igual. Volta ao normal quando a janela aparece.
use tauri::WebviewWindow;

/// Ajustes que valem a vida toda da janela. Chamado logo depois de criar a janela principal.
pub fn configure(window: &WebviewWindow) {
    #[cfg(target_os = "linux")]
    {
        let _ = window.with_webview(|webview| {
            use webkit2gtk::{CacheModel, WebContextExt, WebViewExt};
            if let Some(context) = webview.inner().context() {
                context.set_cache_model(CacheModel::DocumentBrowser);
            }
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = window;
}

/// A janela saiu de vista (escondida ou minimizada) ou voltou.
pub fn set_hidden(window: &WebviewWindow, hidden: bool) {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use tauri::Manager;
        use windows::core::Interface;

        let level = match hidden {
            true => COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            false => COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        let app = window.app_handle().clone();
        let _ = window.with_webview(move |webview| {
            // WebView2 antigo (sem a interface 19) só fica sem o ajuste.
            let result = unsafe {
                webview
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_19>())
                    .and_then(|core| core.SetMemoryUsageTargetLevel(level))
            };
            if let Err(error) = result {
                crate::app_log::append(&app, "MEMORIA", &format!("nível de memória do WebView2: {error}"));
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (window, hidden);
}
