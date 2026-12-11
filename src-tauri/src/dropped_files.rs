//! Arquivo solto na janela. O evento nativo do Tauri entrega só os CAMINHOS; a página pede os
//! bytes por aqui. Só lê o que acabou de ser solto, uma vez: a página não consegue ler um
//! caminho qualquer do disco.
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::file_access::{remember_sent, SentFiles};

#[derive(Default)]
pub struct DroppedFiles(Mutex<HashSet<PathBuf>>);

impl DroppedFiles {
    pub fn allow(&self, paths: &[PathBuf]) {
        let Ok(mut allowed) = self.0.lock() else {
            return;
        };
        allowed.extend(paths.iter().cloned());
    }

    /// Consome a permissão: cada arquivo solto pode ser lido uma vez.
    fn take(&self, path: &str) -> bool {
        self.0.lock().map(|mut allowed| allowed.remove(&PathBuf::from(path))).unwrap_or(false)
    }
}

#[derive(Serialize)]
pub struct DroppedFile {
    name: String,
    size: u64,
}

/// Arquivo solto ou escolhido para ENVIAR: devolve só nome e tamanho, os bytes ficam no disco (o
/// envio lê pelo Rust, aos pedaços). O original entra na lista de enviados: não se copia nada, o
/// caminho dele é que fica registrado e pode ser lido pelo envio.
#[tauri::command]
pub fn stat_dropped_file(
    app: AppHandle,
    path: String,
    dropped: State<'_, DroppedFiles>,
    sent: State<'_, SentFiles>,
) -> Result<DroppedFile, String> {
    if !dropped.take(&path) {
        return Err("Arquivo não permitido.".into());
    }
    let path = PathBuf::from(&path);
    let meta = std::fs::metadata(&path).map_err(|e| format!("erro ao ler o arquivo: {e}"))?;
    if !meta.is_file() {
        return Err("Só dá para enviar arquivo, não pasta.".into());
    }
    remember_sent(&app, &sent, &path);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(DroppedFile { name, size: meta.len() })
}

/// Seletor de arquivos do sistema (o do HTML não revela o caminho). Os escolhidos podem ser lidos.
#[tauri::command]
pub async fn pick_files(app: AppHandle, dropped: State<'_, DroppedFiles>) -> Result<Vec<String>, String> {
    let dialog = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.dialog().file().blocking_pick_files())
        .await
        .map_err(|e| format!("erro ao abrir o seletor: {e}"))?
        .unwrap_or_default();
    let paths: Vec<PathBuf> = picked.into_iter().filter_map(|f| f.into_path().ok()).collect();
    dropped.allow(&paths);
    Ok(paths.iter().map(|p| p.to_string_lossy().into_owned()).collect())
}

#[cfg(test)]
mod tests {
    use super::DroppedFiles;
    use std::path::PathBuf;

    #[test]
    fn so_le_o_que_foi_solto_e_uma_vez() {
        let dropped = DroppedFiles::default();
        dropped.allow(&[PathBuf::from("/tmp/a.exe")]);
        assert!(!dropped.take("/etc/shadow"));
        assert!(dropped.take("/tmp/a.exe"));
        assert!(!dropped.take("/tmp/a.exe"));
    }
}
