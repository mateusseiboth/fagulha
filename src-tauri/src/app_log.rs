//! Log do app em `<app_log_dir>/fagulha.log` (Linux: ~/.local/share/dev.fagulha.desktop/logs,
//! Windows: %LOCALAPPDATA%\dev.fagulha.desktop\logs). Erro que não aparece na tela fica aqui para
//! dar para investigar. Passou de 2 MB, vira `fagulha.log.old` e começa de novo.
use std::io::Write;
use tauri::{AppHandle, Manager};

const MAX_BYTES: u64 = 2 * 1024 * 1024;

pub fn append(app: &AppHandle, tag: &str, message: &str) {
    let Ok(dir) = app.path().app_log_dir() else { return };
    let _ = std::fs::create_dir_all(&dir);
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

/// Diagnóstico que vem da página (transferência de arquivo).
#[tauri::command]
pub fn write_log(app: AppHandle, tag: String, line: String) {
    append(&app, &tag, &line);
}
