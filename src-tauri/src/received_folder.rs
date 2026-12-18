//! Pasta onde fica o que eu recebo. Padrão: `Downloads/Fagulha`. A escolha é feita AQUI, pelo
//! diálogo nativo, e guardada em `download-folder.json` na configuração do app: a página nunca manda
//! um caminho, então não consegue liberar para si uma pasta qualquer do computador.
//!
//! As pastas escolhidas antes continuam liberadas (visualizador, abrir, "salvar como"): o que já
//! chegou lá segue aparecendo na conversa.
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const FOLDER: &str = "Fagulha";
const STORE: &str = "download-folder.json";

#[derive(Default, Clone, Serialize, Deserialize)]
struct Choice {
    current: Option<PathBuf>,
    #[serde(default)]
    previous: Vec<PathBuf>,
}

#[derive(Default)]
pub struct ReceivedFolder(Mutex<Choice>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    path: String,
    custom: bool,
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| format!("erro ao achar a pasta do app: {e}"))?.join(STORE))
}

fn default_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().download_dir().map_err(|e| format!("erro ao achar a pasta Downloads: {e}"))?.join(FOLDER))
}

fn choice_of(app: &AppHandle) -> Choice {
    app.state::<ReceivedFolder>().0.lock().map(|c| c.clone()).unwrap_or_default()
}

fn save(app: &AppHandle, choice: Choice) -> Result<(), String> {
    let path = store_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("erro ao criar a pasta: {e}"))?;
    }
    let json = serde_json::to_vec(&choice).map_err(|e| format!("erro ao gravar a escolha: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("erro ao gravar a escolha: {e}"))?;
    let state = app.state::<ReceivedFolder>();
    let mut current = state.0.lock().map_err(|_| "Configuração indisponível.".to_string())?;
    *current = choice;
    Ok(())
}

/// Onde gravar agora (criada se faltar).
pub(crate) fn current_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = choice_of(app).current.map(Ok).unwrap_or_else(|| default_dir(app))?;
    fs::create_dir_all(&dir).map_err(|e| format!("erro ao criar a pasta: {e}"))?;
    Ok(dir)
}

/// A padrão, a atual e as de antes: o que chegou em qualquer uma continua acessível.
pub(crate) fn all_dirs(app: &AppHandle) -> Result<Vec<PathBuf>, String> {
    let choice = choice_of(app);
    Ok(std::iter::once(default_dir(app)?).chain(choice.current).chain(choice.previous).collect())
}

fn info(app: &AppHandle) -> Result<FolderInfo, String> {
    let custom = choice_of(app).current.is_some();
    Ok(FolderInfo { path: current_dir(app)?.to_string_lossy().into_owned(), custom })
}

/// A atual vai para a lista das de antes (sem repetir).
fn with_current(choice: Choice, next: Option<PathBuf>) -> Choice {
    let mut previous: Vec<PathBuf> = choice.previous.into_iter().chain(choice.current).collect();
    previous.retain(|p| Some(p) != next.as_ref());
    previous.dedup();
    Choice { current: next, previous }
}

/// Lê a escolha guardada e libera as pastas escolhidas para o visualizador (asset protocol).
pub fn setup(app: &AppHandle) -> ReceivedFolder {
    let choice: Choice = store_path(app)
        .ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let scope = app.asset_protocol_scope();
    choice.current.iter().chain(choice.previous.iter()).for_each(|dir| {
        let _ = scope.allow_directory(dir, true);
    });
    ReceivedFolder(Mutex::new(choice))
}

#[tauri::command]
pub fn download_folder(app: AppHandle) -> Result<FolderInfo, String> {
    info(&app)
}

/// Diálogo de pasta. `None` se cancelou.
#[tauri::command]
pub async fn pick_download_folder(app: AppHandle) -> Result<Option<FolderInfo>, String> {
    let dialog = app.clone();
    let start = current_dir(&app).ok();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let builder = dialog.dialog().file().set_title("Pasta para os arquivos recebidos");
        let builder = match start {
            Some(dir) => builder.set_directory(dir),
            None => builder,
        };
        builder.blocking_pick_folder()
    })
    .await
    .map_err(|e| format!("erro ao abrir o seletor: {e}"))?;
    let Some(folder) = picked.and_then(|f| f.into_path().ok()) else {
        return Ok(None);
    };
    let _ = app.asset_protocol_scope().allow_directory(&folder, true);
    save(&app, with_current(choice_of(&app), Some(folder)))?;
    info(&app).map(Some)
}

#[tauri::command]
pub fn reset_download_folder(app: AppHandle) -> Result<FolderInfo, String> {
    save(&app, with_current(choice_of(&app), None))?;
    info(&app)
}
