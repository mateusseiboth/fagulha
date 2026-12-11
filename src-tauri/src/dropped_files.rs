//! Arquivo solto na janela. O evento nativo do Tauri entrega só os CAMINHOS; a página pede os
//! bytes por aqui. Só lê o que acabou de ser solto, uma vez: a página não consegue ler um
//! caminho qualquer do disco.
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::ipc::Response;
use tauri::State;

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

#[tauri::command]
pub fn read_dropped_file(path: String, dropped: State<'_, DroppedFiles>) -> Result<Response, String> {
    if !dropped.take(&path) {
        return Err("Arquivo não permitido.".into());
    }
    std::fs::read(&path).map(Response::new).map_err(|e| format!("erro ao ler o arquivo: {e}"))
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
