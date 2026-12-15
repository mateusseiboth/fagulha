//! Log do app em `<app_log_dir>/fagulha.log` (Linux: ~/.local/share/dev.fagulha.desktop/logs,
//! Windows: %LOCALAPPDATA%\dev.fagulha.desktop\logs). Erro que não aparece na tela fica aqui para
//! dar para investigar. Passou de 2 MB, vira `fagulha.log.old` e começa de novo.
//!
//! Também ficam aqui a abertura do app (com a versão), a segunda instância e qualquer panic: no
//! Windows o app não tem console, e com `panic = "abort"` ele sumia sem deixar rastro.
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const MAX_BYTES: u64 = 2 * 1024 * 1024;
/// O `identifier` do `tauri.conf.json`: é o nome da pasta que o Tauri usa.
const IDENTIFIER: &str = "dev.fagulha.desktop";

fn append_to(dir: &Path, tag: &str, message: &str) {
    let _ = std::fs::create_dir_all(dir);
    let path = dir.join("fagulha.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > MAX_BYTES) {
        let _ = std::fs::rename(&path, dir.join("fagulha.log.old"));
    }
    let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(&path) else {
        return;
    };
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let _ = writeln!(file, "{now} [{tag}] {message}");
}

pub fn append(app: &AppHandle, tag: &str, message: &str) {
    let Ok(dir) = app.path().app_log_dir() else { return };
    append_to(&dir, tag, message);
}

/// A mesma pasta do `app_log_dir`, sem precisar do Tauri: o panic pode vir antes de ele subir.
fn early_log_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    #[cfg(not(windows))]
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")));
    base.map(|dir| dir.join(IDENTIFIER).join("logs"))
}

/// Panic vai para o log (mensagem, arquivo e linha) e segue para o tratamento padrão.
pub fn install_panic_hook() {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(dir) = early_log_dir() {
            let thread = std::thread::current();
            let name = thread.name().unwrap_or("sem nome");
            append_to(&dir, "PANIC", &format!("thread {name}: {info}"));
        }
        default_hook(info);
    }));
}

/// Diagnóstico que vem da página (transferência de arquivo).
#[tauri::command]
pub fn write_log(app: AppHandle, tag: String, line: String) {
    append(&app, &tag, &line);
}
