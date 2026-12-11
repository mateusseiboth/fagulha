//! Arquivos recebidos vão para `Downloads/Fagulha`. Os bytes chegam crus pelo IPC (sem JSON) e
//! o nome vem no header `x-file-name`, codificado com `encodeURIComponent`.
use std::fs;
use std::path::{Path, PathBuf};

use percent_encoding::percent_decode_str;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager};

const FOLDER: &str = "Fagulha";
const NAME_HEADER: &str = "x-file-name";
const SUBFOLDER_HEADER: &str = "x-subfolder";
/** Única subpasta aceita: o que eu envio fica separado do que recebo. */
const SENT_FOLDER: &str = "Enviados";
const FALLBACK_NAME: &str = "arquivo";

/// Nome que veio da rede não pode escapar da pasta: tira separador, `..` e caractere proibido no Windows.
pub(crate) fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if "/\\:*?\"<>|".contains(c) || c.is_control() { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').to_string();
    if trimmed.is_empty() {
        return FALLBACK_NAME.to_string();
    }
    trimmed
}

/// `foto.png`, `foto (1).png`, `foto (2).png`... sem sobrescrever o que já existe.
pub(crate) fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(FALLBACK_NAME);
    let ext = path.extension().and_then(|s| s.to_str()).map(|e| format!(".{e}")).unwrap_or_default();
    (1..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .unwrap_or(candidate)
}

/// `Downloads/Fagulha`, criada se faltar: onde fica todo arquivo recebido.
pub(crate) fn fagulha_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().download_dir().map_err(|e| format!("erro ao achar a pasta Downloads: {e}"))?.join(FOLDER);
    fs::create_dir_all(&dir).map_err(|e| format!("erro ao criar a pasta: {e}"))?;
    Ok(dir)
}

fn file_name(request: &Request<'_>) -> String {
    let raw = request.headers().get(NAME_HEADER).and_then(|v| v.to_str().ok()).unwrap_or(FALLBACK_NAME);
    sanitize(&percent_decode_str(raw).decode_utf8_lossy())
}

#[tauri::command]
pub fn save_download(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Arquivo inválido.".into());
    };
    let mut dir = app.path().download_dir().map_err(|e| format!("erro ao achar a pasta Downloads: {e}"))?.join(FOLDER);
    // Subpasta vem da interface, mas só o nome fixo passa: nada de caminho vindo de fora.
    if request.headers().get(SUBFOLDER_HEADER).and_then(|v| v.to_str().ok()) == Some(SENT_FOLDER) {
        dir = dir.join(SENT_FOLDER);
    }
    fs::create_dir_all(&dir).map_err(|e| format!("erro ao criar a pasta: {e}"))?;
    let path = unique_path(&dir, &file_name(&request));
    fs::write(&path, bytes).map_err(|e| format!("erro ao salvar o arquivo: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Arquivo temporário para o sidecar enviar (colado, figurinha, áudio gravado): ele envia a partir
/// de um caminho. Fica na pasta de cache do app, que o sistema pode limpar.
#[tauri::command]
pub fn write_temp_file(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Arquivo inválido.".into());
    };
    let dir = app.path().app_cache_dir().map_err(|e| format!("erro ao achar a pasta de cache: {e}"))?.join("envio");
    fs::create_dir_all(&dir).map_err(|e| format!("erro ao criar a pasta: {e}"))?;
    let path = unique_path(&dir, &file_name(&request));
    fs::write(&path, bytes).map_err(|e| format!("erro ao gravar o arquivo: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::sanitize;

    #[test]
    fn nome_da_rede_nao_escapa_da_pasta() {
        assert_eq!(sanitize("../../etc/passwd"), "_.._etc_passwd");
        assert_eq!(sanitize("C:\\Windows\\x.exe"), "C__Windows_x.exe");
        assert_eq!(sanitize("   "), "arquivo");
        assert_eq!(sanitize("foto.png"), "foto.png");
    }
}
