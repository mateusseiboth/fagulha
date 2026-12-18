//! Importar o histórico do Spark: o usuário escolhe a pasta e o Rust devolve o texto de cada
//! transcript. A página não lê caminho nenhum do disco: só o que veio da pasta escolhida aqui.
//!
//! O Spark grava em `<home>/user/<conta>/transcripts/<contato>.xml`, com `<home>` = `%APPDATA%\Spark`
//! no Windows, `~/.Spark` no Linux e `~/Library/Application Support/Spark` no macOS. O seletor
//! abre nessa pasta quando ela existe.
use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// Pasta escolhida acima de `transcripts` (a do Spark inteira) ainda chega aos arquivos.
const MAX_DEPTH: usize = 5;
/// Transcript de anos com um contato fica em poucos MB; acima disso não é transcript.
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
const TRANSCRIPT_MARK: &str = "<transcript>";

#[derive(Serialize)]
pub struct SparkTranscript {
    name: String,
    text: String,
}

fn spark_home() -> Option<PathBuf> {
    if cfg!(target_os = "windows") {
        return std::env::var_os("APPDATA").map(|dir| PathBuf::from(dir).join("Spark"));
    }
    let home = PathBuf::from(std::env::var_os("HOME")?);
    if cfg!(target_os = "macos") {
        return Some(home.join("Library/Application Support/Spark"));
    }
    Some(home.join(".Spark"))
}

/// `user/<conta>/transcripts` da conta logada; sem ela, a pasta `user` (o usuário escolhe).
fn starting_dir(account: &str) -> Option<PathBuf> {
    let users = spark_home()?.join("user");
    let own = fs::read_dir(&users)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| {
            path.file_name()
                .is_some_and(|name| name.to_string_lossy().eq_ignore_ascii_case(account))
        })
        .map(|path| path.join("transcripts"));
    own.filter(|dir| dir.is_dir()).or(Some(users)).filter(|dir| dir.is_dir())
}

/// `_current.xml` são só as últimas 20 do mesmo contato: repetiria o que o `.xml` já tem.
fn is_candidate(path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    name.ends_with(".xml") && !name.ends_with("_current.xml")
}

fn collect(dir: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        if path.is_dir() && depth < MAX_DEPTH {
            collect(&path, depth + 1, found);
        } else if path.is_file() && is_candidate(&path) {
            found.push(path);
        }
    }
}

fn read_transcript(path: &Path) -> Option<SparkTranscript> {
    let size = fs::metadata(path).ok()?.len();
    if size > MAX_FILE_BYTES {
        return None;
    }
    let text = String::from_utf8_lossy(&fs::read(path).ok()?).into_owned();
    if !text.contains(TRANSCRIPT_MARK) {
        return None;
    }
    let name = path.file_name()?.to_string_lossy().into_owned();
    Some(SparkTranscript { name, text })
}

/// Seletor de pasta; devolve os transcripts achados nela. `None` se o usuário cancelou.
#[tauri::command]
pub async fn pick_spark_transcripts(app: AppHandle, account: String) -> Result<Option<Vec<SparkTranscript>>, String> {
    let dialog = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let builder = dialog.dialog().file().set_title("Pasta do histórico do Spark");
        let builder = match starting_dir(&account) {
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
    tauri::async_runtime::spawn_blocking(move || {
        let mut paths = Vec::new();
        collect(&folder, 0, &mut paths);
        Some(paths.iter().filter_map(|path| read_transcript(path)).collect())
    })
    .await
    .map_err(|e| format!("erro ao ler a pasta: {e}"))
}

