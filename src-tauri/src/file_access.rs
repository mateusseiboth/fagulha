//! Quais arquivos a página pode abrir, mostrar ou copiar.
//!
//! Só dois lugares: a pasta `Downloads/Fagulha` (o que recebi, e o que colei e virou arquivo) e
//! os ORIGINAIS que eu enviei arrastando ou escolhendo no seletor. O que eu envio não é copiado,
//! para não dobrar o espaço em disco; o caminho original fica numa lista guardada aqui no Rust,
//! que a página não consegue editar.
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct SentFiles {
    paths: Mutex<HashSet<PathBuf>>,
    store: PathBuf,
}

impl SentFiles {
    /// Lista vazia se o arquivo não existe ou está ilegível: nunca impede o app de abrir.
    pub fn load(store: PathBuf) -> Self {
        let paths = fs::read_to_string(&store)
            .ok()
            .and_then(|text| serde_json::from_str::<Vec<PathBuf>>(&text).ok())
            .unwrap_or_default();
        Self { paths: Mutex::new(paths.into_iter().collect()), store }
    }

    pub fn remember(&self, path: &Path) {
        let Ok(mut paths) = self.paths.lock() else {
            return;
        };
        if !paths.insert(path.to_path_buf()) {
            return;
        }
        if let Some(parent) = self.store.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let list: Vec<&PathBuf> = paths.iter().collect();
        if let Ok(json) = serde_json::to_string(&list) {
            let _ = fs::write(&self.store, json);
        }
    }

    pub fn contains(&self, path: &Path) -> bool {
        self.paths.lock().map(|paths| paths.contains(path)).unwrap_or(false)
    }

    pub fn all(&self) -> Vec<PathBuf> {
        self.paths.lock().map(|paths| paths.iter().cloned().collect()).unwrap_or_default()
    }
}

/// `..` não escapa da pasta: compara o caminho já resolvido no disco.
fn inside(path: &Path, dir: &Path) -> bool {
    match (path.canonicalize(), dir.canonicalize()) {
        (Ok(file), Ok(base)) => file.starts_with(base),
        _ => false,
    }
}

pub fn is_accessible(path: &Path, allowed_dirs: &[PathBuf], sent: &SentFiles) -> bool {
    sent.contains(path) || allowed_dirs.iter().any(|dir| inside(path, dir))
}

#[cfg(test)]
mod tests {
    use super::{is_accessible, SentFiles};
    use std::fs;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("fagulha-teste-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn lista_de_enviados_sobrevive_ao_reinicio() {
        let dir = temp_dir("lista");
        let store = dir.join("sent-files.json");
        SentFiles::load(store.clone()).remember(&dir.join("relatorio.pdf"));
        assert!(SentFiles::load(store).contains(&dir.join("relatorio.pdf")));
    }

    #[test]
    fn so_pasta_do_fagulha_ou_enviado_por_mim() {
        let base = temp_dir("acesso");
        let fagulha = base.join("Fagulha");
        fs::create_dir_all(&fagulha).unwrap();
        fs::write(fagulha.join("recebido.png"), b"x").unwrap();
        fs::write(base.join("segredo.txt"), b"x").unwrap();
        fs::write(base.join("enviado.exe"), b"x").unwrap();
        let sent = SentFiles::load(base.join("sent.json"));
        sent.remember(&base.join("enviado.exe"));

        let dirs = [fagulha.clone()];
        assert!(is_accessible(&fagulha.join("recebido.png"), &dirs, &sent));
        assert!(is_accessible(&base.join("enviado.exe"), &dirs, &sent));
        assert!(!is_accessible(&base.join("segredo.txt"), &dirs, &sent));
        assert!(!is_accessible(&fagulha.join("../segredo.txt"), &dirs, &sent));
    }
}

// ── Comandos ──────────────────────────────────────────────────────────────────────

use tauri::{AppHandle, Manager, State};

const SENT_STORE: &str = "sent-files.json";

/// Pastas que o app mesmo preenche: o que recebi pelo XMPP e a mídia do WhatsApp/Telegram.
fn allowed_dirs(app: &AppHandle) -> Result<Vec<PathBuf>, String> {
    let downloads = app.path().download_dir().map_err(|e| format!("erro ao achar a pasta Downloads: {e}"))?;
    let data = app.path().app_data_dir().map_err(|e| format!("erro ao achar a pasta do app: {e}"))?;
    Ok(vec![downloads.join("Fagulha"), data.join("sidecar")])
}

/// Erro de tela: a página pediu um arquivo fora do que pode acessar.
fn require_access(app: &AppHandle, sent: &SentFiles, path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    if is_accessible(&path, &allowed_dirs(app)?, sent) {
        return Ok(path);
    }
    Err("Arquivo não permitido.".into())
}

/// Carrega a lista ao abrir o app e libera esses arquivos para o visualizador (asset protocol).
pub fn setup(app: &AppHandle) -> Result<SentFiles, String> {
    let store = app.path().app_data_dir().map_err(|e| format!("erro ao achar a pasta do app: {e}"))?.join(SENT_STORE);
    let sent = SentFiles::load(store);
    let scope = app.asset_protocol_scope();
    sent.all().iter().filter(|p| p.exists()).for_each(|p| {
        let _ = scope.allow_file(p);
    });
    Ok(sent)
}

/// Original que eu enviei: entra na lista e fica visível no visualizador.
pub fn remember_sent(app: &AppHandle, sent: &SentFiles, path: &Path) {
    sent.remember(path);
    let _ = app.asset_protocol_scope().allow_file(path);
}

#[tauri::command]
pub fn open_file(app: AppHandle, sent: State<'_, SentFiles>, path: String) -> Result<(), String> {
    let path = require_access(&app, &sent, &path)?;
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| format!("erro ao abrir o arquivo: {e}"))
}

#[tauri::command]
pub fn reveal_file(app: AppHandle, sent: State<'_, SentFiles>, path: String) -> Result<(), String> {
    let path = require_access(&app, &sent, &path)?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| format!("erro ao abrir a pasta: {e}"))
}

/// "Salvar como": copia um arquivo acessível para onde o usuário escolheu no diálogo.
#[tauri::command]
pub fn copy_file(app: AppHandle, sent: State<'_, SentFiles>, from: String, to: String) -> Result<(), String> {
    let from = require_access(&app, &sent, &from)?;
    fs::copy(from, to).map(|_| ()).map_err(|e| format!("erro ao salvar uma cópia: {e}"))
}

pub fn check_access(app: &AppHandle, sent: &SentFiles, path: &str) -> Result<PathBuf, String> {
    require_access(app, sent, path)
}
