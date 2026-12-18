//! Miniatura das imagens mostradas na conversa e na galeria.
//!
//! O webview decodifica a imagem no tamanho do ARQUIVO, não no da tela: um print de 1906×1001
//! mostrado com 288 px de largura ocupava 7,6 MB de memória. A miniatura (no máximo `MAX_SIDE`,
//! o dobro da largura do balão para tela de alta densidade) fica em ~0,7 MB. O visualizador
//! continua abrindo o original.
//!
//! Fica no cache do app, com nome pelo caminho, tamanho e data do original: arquivo trocado gera
//! miniatura nova. GIF e imagem pequena voltam como estão (GIF perderia a animação).
use std::fs;
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use image::{ImageFormat, ImageReader};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};

use crate::file_access::{check_access, SentFiles};

const MAX_SIDE: u32 = 576;
const JPEG_QUALITY: u8 = 85;
const THUMBNAIL_FORMATS: [ImageFormat; 3] = [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP];

fn thumbnail_name(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| format!("erro ao ler a imagem: {e}"))?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or_default();
    let mut hasher = Sha256::new();
    hasher.update(path.to_string_lossy().as_bytes());
    hasher.update(meta.len().to_le_bytes());
    hasher.update(modified.to_le_bytes());
    Ok(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

fn open(source: &Path) -> Result<ImageReader<BufReader<fs::File>>, String> {
    ImageReader::open(source)
        .and_then(|r| r.with_guessed_format())
        .map_err(|e| format!("erro ao ler a imagem: {e}"))
}

/// Imagem com transparência vira PNG; o resto, JPEG (bem menor no disco).
fn save_thumbnail(source: &Path, dir: &Path) -> Result<PathBuf, String> {
    let reader = open(source)?;
    let Some(format) = reader.format().filter(|f| THUMBNAIL_FORMATS.contains(f)) else {
        return Ok(source.to_path_buf());
    };
    // Só o cabeçalho: imagem pequena não é decodificada aqui.
    let (width, height) = open(source)?.into_dimensions().map_err(|e| format!("erro ao ler a imagem: {e}"))?;
    if width.max(height) <= MAX_SIDE {
        return Ok(source.to_path_buf());
    }
    let name = thumbnail_name(source)?;
    let image = reader.decode().map_err(|e| format!("erro ao abrir a imagem ({format:?}): {e}"))?;
    let thumb = image.thumbnail(MAX_SIDE, MAX_SIDE);
    let has_alpha = thumb.color().has_alpha();
    let target = dir.join(format!("{name}.{}", if has_alpha { "png" } else { "jpg" }));
    fs::create_dir_all(dir).map_err(|e| format!("erro ao criar a pasta de miniaturas: {e}"))?;
    let file = fs::File::create(&target).map_err(|e| format!("erro ao gravar a miniatura: {e}"))?;
    let mut writer = BufWriter::new(file);
    let written = match has_alpha {
        true => thumb.write_to(&mut writer, ImageFormat::Png),
        false => thumb
            .to_rgb8()
            .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, JPEG_QUALITY)),
    };
    written.map_err(|e| format!("erro ao gravar a miniatura: {e}"))?;
    Ok(target)
}

/// A imagem decodificada (7,6 MB num print grande) é liberada, mas o glibc guarda a memória na
/// arena da thread em vez de devolver ao sistema: sem isto o processo crescia ~45 MB.
fn release_decoded_memory() {
    #[cfg(target_os = "linux")]
    unsafe {
        libc::malloc_trim(0);
    }
}

/// Miniatura já gerada antes: não decodifica de novo.
fn cached(dir: &Path, source: &Path) -> Option<PathBuf> {
    let name = thumbnail_name(source).ok()?;
    ["jpg", "png"].iter().map(|ext| dir.join(format!("{name}.{ext}"))).find(|p| p.exists())
}

/// Caminho da miniatura (ou do original, quando não precisa). Liberado para o asset protocol.
#[tauri::command]
pub async fn image_thumbnail(app: AppHandle, sent: State<'_, SentFiles>, path: String) -> Result<String, String> {
    let source = check_access(&app, &sent, &path)?;
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("erro ao achar a pasta de cache: {e}"))?
        .join("miniaturas");
    let thumb = tauri::async_runtime::spawn_blocking(move || match cached(&dir, &source) {
        Some(found) => Ok(found),
        None => {
            let saved = save_thumbnail(&source, &dir);
            release_decoded_memory();
            saved
        }
    })
    .await
    .map_err(|e| format!("erro ao gerar a miniatura: {e}"))??;
    let _ = app.asset_protocol_scope().allow_file(&thumb);
    Ok(thumb.to_string_lossy().into_owned())
}
