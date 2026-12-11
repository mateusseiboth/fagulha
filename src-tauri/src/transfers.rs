//! Comandos de transferência de arquivo. A página negocia por XMPP; todo socket, leitura do
//! arquivo e gravação no destino ficam aqui. Cada transferência é uma sessão pelo id (o `sid` do
//! SI, o id da oferta nativa ou o id do arquivo baixado), com um `stop` que cancela tudo dela.
//!
//! - SOCKS5 (XEP-0065): `transfer_listen` (servidor da conexão direta), `transfer_connect`
//!   (cliente para o proxy ou para o outro lado), `transfer_send` e `transfer_receive`.
//! - Modo nativo (HTTP, `http_transfer`): `transfer_serve`, `transfer_probe`, `transfer_download`,
//!   `transfer_pending`.
//! - IBB: `read_file_chunk` (quem envia) e `incoming_*` (quem recebe grava aos pedaços).
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::net::{Shutdown, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

use crate::downloads::{fagulha_dir, reserve_path, sanitize};
use crate::file_access::{check_access, SentFiles};
use crate::http_transfer::{self, DownloadError, DownloadSpec};
use crate::socks5::{connect_first, copy_with_progress, server_handshake};

/// Quanto a porta da conexão direta fica aberta esperando o outro lado.
const LISTEN_LIMIT: Duration = Duration::from_secs(120);
/// Quanto `transfer_send` espera o socket aceito na porta (o alvo já disse que conectou).
const STREAM_WAIT: Duration = Duration::from_secs(10);
/// Transferência parada por mais que isto é queda: falha em vez de ficar pendurada.
const STALL_TIMEOUT: Duration = Duration::from_secs(60);
/// Leitura do IBB: a página pede 256 KB por vez; acima disto é erro de quem chamou.
const MAX_CHUNK: u64 = 4 * 1024 * 1024;
const PARTIAL_FOLDER: &str = ".parciais";

#[derive(Default)]
struct Session {
    path: Option<PathBuf>,
    stream: Option<TcpStream>,
    /// Cópia do socket em uso, para o cancelamento desbloquear leitura e escrita.
    active: Option<TcpStream>,
    /// Arquivo sendo recebido (apagado se cancelar).
    partial: Option<PathBuf>,
    /// Recebimento por IBB gravando aos pedaços.
    incoming: Option<File>,
    stop: Arc<AtomicBool>,
}

#[derive(Default, Clone)]
pub struct Transfers(Arc<Mutex<HashMap<String, Session>>>);

impl Transfers {
    fn with<R>(&self, id: &str, f: impl FnOnce(&mut Session) -> R) -> Result<R, String> {
        let mut map = self.0.lock().map_err(|_| "estado da transferência corrompido".to_string())?;
        Ok(f(map.entry(id.to_string()).or_default()))
    }

    /// Como `with`, mas não recria a sessão que já foi encerrada.
    fn peek<R>(&self, id: &str, f: impl FnOnce(&mut Session) -> R) -> Option<R> {
        self.0.lock().ok()?.get_mut(id).map(f)
    }

    fn stop_of(&self, id: &str) -> Result<Arc<AtomicBool>, String> {
        self.with(id, |s| s.stop.clone())
    }

    fn remove(&self, id: &str) -> Option<Session> {
        self.0.lock().ok().and_then(|mut map| map.remove(id))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoint {
    port: u16,
    addresses: Vec<String>,
    preferred: Option<String>,
}

/// IPv4 de todas as interfaces, menos loopback.
fn local_addresses() -> Vec<String> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback())
        .map(|i| i.ip())
        .filter(|ip| ip.is_ipv4())
        .map(|ip| ip.to_string())
        .collect()
}

/// O IP que a máquina usaria para chegar ao servidor XMPP (UDP `connect` não manda nada).
fn route_to(host: &str) -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect((host, 9)).ok()?;
    Some(socket.local_addr().ok()?.ip().to_string())
}

fn endpoint(port: u16, route_hint: Option<String>) -> Endpoint {
    Endpoint { port, addresses: local_addresses(), preferred: route_hint.as_deref().and_then(route_to) }
}

fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> impl std::future::Future<Output = Result<T, String>> {
    async move { tauri::async_runtime::spawn_blocking(f).await.map_err(|e| format!("erro interno: {e}"))? }
}

// ── SOCKS5 ───────────────────────────────────────────────────────────────────────

/// Quem envia: escuta numa porta aleatória e guarda o primeiro socket com o DST.ADDR certo.
#[tauri::command]
pub fn transfer_listen(
    app: AppHandle,
    sent: State<'_, SentFiles>,
    transfers: State<'_, Transfers>,
    id: String,
    path: String,
    hash: String,
    route_hint: Option<String>,
) -> Result<Endpoint, String> {
    let path = check_access(&app, &sent, &path)?;
    let listener = TcpListener::bind("0.0.0.0:0").map_err(|e| format!("erro ao abrir a porta: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let stop = transfers.with(&id, |s| {
        s.path = Some(path);
        s.stop.clone()
    })?;
    let transfers = transfers.inner().clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        while !stop.load(Ordering::Relaxed) && started.elapsed() < LISTEN_LIMIT {
            if transfers.peek(&id, |s| s.stream.is_some()) != Some(false) {
                return;
            }
            let Ok((mut stream, _)) = listener.accept() else {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            };
            let _ = stream.set_nonblocking(false);
            let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
            if server_handshake(&mut stream, &hash).is_ok() {
                let _ = stream.set_read_timeout(None);
                transfers.peek(&id, |s| {
                    s.stream.get_or_insert(stream);
                });
            }
        }
    });
    Ok(endpoint(port, route_hint))
}

#[derive(Deserialize)]
pub struct Host {
    host: String,
    port: u16,
}

/// Cliente SOCKS5: o primeiro streamhost que responder, na ordem. Devolve o índice.
#[tauri::command]
pub async fn transfer_connect(transfers: State<'_, Transfers>, id: String, hosts: Vec<Host>, hash: String) -> Result<usize, String> {
    let transfers = transfers.inner().clone();
    blocking(move || {
        let list: Vec<(String, u16)> = hosts.into_iter().map(|h| (h.host, h.port)).collect();
        let (index, stream) = connect_first(&list, &hash).ok_or("Nenhum caminho direto respondeu.")?;
        transfers.with(&id, |s| s.stream = Some(stream))?;
        Ok(index)
    })
    .await
}

fn take_stream(transfers: &Transfers, id: &str, wait: Duration) -> Result<TcpStream, String> {
    let started = Instant::now();
    loop {
        let stream = transfers
            .peek(id, |s| {
                let stream = s.stream.take()?;
                s.active = stream.try_clone().ok();
                Some(stream)
            })
            .ok_or("Transferência cancelada.")?;
        if let Some(stream) = stream {
            let _ = stream.set_read_timeout(Some(STALL_TIMEOUT));
            let _ = stream.set_write_timeout(Some(STALL_TIMEOUT));
            return Ok(stream);
        }
        if started.elapsed() >= wait {
            return Err("O contato não conectou.".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Manda o arquivo da sessão pelo socket (aceito na porta ou conectado no proxy).
#[tauri::command]
pub async fn transfer_send(transfers: State<'_, Transfers>, id: String, on_progress: Channel<u64>) -> Result<(), String> {
    let transfers = transfers.inner().clone();
    blocking(move || {
        let result = (|| {
            let mut stream = take_stream(&transfers, &id, STREAM_WAIT)?;
            let path = transfers.with(&id, |s| s.path.clone())?.ok_or("Arquivo não permitido.")?;
            let stop = transfers.stop_of(&id)?;
            let mut file = File::open(&path).map_err(|e| format!("erro ao ler o arquivo: {e}"))?;
            let size = file.metadata().map_err(|e| e.to_string())?.len();
            let sent = copy_with_progress(&mut file, &mut stream, size, &stop, |b| {
                let _ = on_progress.send(b);
            })
            .map_err(|_| "A transferência foi interrompida.".to_string())?;
            let _ = stream.shutdown(Shutdown::Write);
            if sent < size {
                return Err("A transferência foi interrompida.".to_string());
            }
            Ok(())
        })();
        transfers.remove(&id);
        result
    })
    .await
}

/// Recebe pelo socket da sessão direto para `Downloads/Fagulha`. Devolve o caminho.
#[tauri::command]
pub async fn transfer_receive(app: AppHandle, transfers: State<'_, Transfers>, id: String, name: String, size: u64, on_progress: Channel<u64>) -> Result<String, String> {
    let transfers = transfers.inner().clone();
    blocking(move || {
        let path = reserve_path(&fagulha_dir(&app)?, &sanitize(&name))?;
        let result = (|| {
            let mut stream = take_stream(&transfers, &id, Duration::ZERO)?;
            let mut file = File::create(&path).map_err(|e| format!("erro ao criar o arquivo: {e}"))?;
            transfers.with(&id, |s| s.partial = Some(path.clone()))?;
            let stop = transfers.stop_of(&id)?;
            let received = copy_with_progress(&mut stream, &mut file, size, &stop, |b| {
                let _ = on_progress.send(b);
            })
            .map_err(|_| "A transferência foi interrompida.".to_string())?;
            if received < size {
                return Err("A transferência foi interrompida.".to_string());
            }
            Ok(path.to_string_lossy().into_owned())
        })();
        transfers.remove(&id);
        if result.is_err() {
            let _ = fs::remove_file(&path);
        }
        result
    })
    .await
}

/// Cancela tudo da sessão: porta, sockets, servidor HTTP, download. Apaga o que estava recebendo.
#[tauri::command]
pub fn transfer_cancel(transfers: State<'_, Transfers>, id: String) {
    let Some(session) = transfers.remove(&id) else {
        return;
    };
    session.stop.store(true, Ordering::Relaxed);
    [session.active, session.stream].into_iter().flatten().for_each(|s| {
        let _ = s.shutdown(Shutdown::Both);
    });
    drop(session.incoming);
    if let Some(partial) = session.partial {
        let _ = fs::remove_file(partial);
    }
}

// ── Modo nativo (HTTP) ───────────────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct OfferFile {
    id: String,
    path: String,
}

#[derive(Serialize, Clone)]
pub struct FileProgress {
    id: String,
    bytes: u64,
}

#[tauri::command]
pub fn transfer_serve(
    app: AppHandle,
    sent: State<'_, SentFiles>,
    transfers: State<'_, Transfers>,
    offer_id: String,
    token: String,
    files: Vec<OfferFile>,
    route_hint: Option<String>,
    on_progress: Channel<FileProgress>,
) -> Result<Endpoint, String> {
    let files = files
        .into_iter()
        .map(|f| Ok((f.id, check_access(&app, &sent, &f.path)?)))
        .collect::<Result<Vec<_>, String>>()?;
    let stop = transfers.stop_of(&offer_id)?;
    let progress: http_transfer::FileProgress = Arc::new(move |id: &str, bytes| {
        let _ = on_progress.send(FileProgress { id: id.to_string(), bytes });
    });
    let port = http_transfer::serve(files, token, stop, progress).map_err(|e| format!("erro ao abrir a porta: {e}"))?;
    Ok(endpoint(port, route_hint))
}

#[tauri::command]
pub async fn transfer_probe(urls: Vec<String>, token: String) -> Result<String, String> {
    blocking(move || http_transfer::probe(&urls, &token).ok_or_else(|| "Sem conexão direta na rede local.".to_string())).await
}

fn partial_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(fagulha_dir(app)?.join(PARTIAL_FOLDER))
}

#[tauri::command]
pub async fn transfer_download(app: AppHandle, transfers: State<'_, Transfers>, spec: DownloadSpec, on_progress: Channel<u64>) -> Result<String, String> {
    let transfers = transfers.inner().clone();
    blocking(move || {
        let dir = partial_dir(&app)?;
        let stop = transfers.stop_of(&spec.id)?;
        let result = http_transfer::download(&spec, &dir, stop, |b| {
            let _ = on_progress.send(b);
        });
        transfers.remove(&spec.id);
        let (part, json) = http_transfer::partial_paths(&dir, &spec.id);
        let discard = || {
            let _ = fs::remove_file(&part);
            let _ = fs::remove_file(&json);
        };
        match result {
            Ok(part) => {
                let target = reserve_path(&fagulha_dir(&app)?, &sanitize(&spec.name))?;
                fs::rename(&part, &target).map_err(|e| {
                    // Não deixa para trás o arquivo vazio que só guardava o nome.
                    let _ = fs::remove_file(&target);
                    format!("erro ao salvar o arquivo: {e}")
                })?;
                Ok(target.to_string_lossy().into_owned())
            }
            Err(DownloadError::Cancelled) => {
                discard();
                Err("Transferência cancelada.".into())
            }
            Err(DownloadError::Corrupted) => {
                discard();
                Err("O arquivo chegou corrompido. Peça para enviar de novo.".into())
            }
            Err(DownloadError::Failed(reason)) => {
                eprintln!("[transferência] download {} falhou: {reason}", spec.id);
                discard();
                Err("A transferência foi interrompida.".into())
            }
        }
    })
    .await
}

/// Downloads que ficaram pela metade quando o app fechou.
#[tauri::command]
pub fn transfer_pending(app: AppHandle) -> Result<Vec<DownloadSpec>, String> {
    Ok(http_transfer::pending(&partial_dir(&app)?))
}

// ── IBB ──────────────────────────────────────────────────────────────────────────

/// Pedaço do arquivo a enviar por IBB (só arquivo que a página pode acessar).
#[tauri::command]
pub async fn read_file_chunk(app: AppHandle, path: String, offset: u64, length: u64) -> Result<Response, String> {
    blocking(move || {
        use std::io::{Read, Seek, SeekFrom};
        let sent = app.state::<SentFiles>();
        let path = check_access(&app, &sent, &path)?;
        let mut file = File::open(path).map_err(|e| format!("erro ao ler o arquivo: {e}"))?;
        file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        file.take(length.min(MAX_CHUNK)).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        Ok(Response::new(bytes))
    })
    .await
}

#[tauri::command]
pub fn incoming_create(app: AppHandle, transfers: State<'_, Transfers>, id: String, name: String) -> Result<(), String> {
    let path = reserve_path(&fagulha_dir(&app)?, &sanitize(&name))?;
    let file = File::create(&path).map_err(|e| format!("erro ao criar o arquivo: {e}"))?;
    transfers.with(&id, |s| {
        s.incoming = Some(file);
        s.partial = Some(path);
    })
}

/// Bytes crus no corpo; o id vem no header `x-transfer-id`.
#[tauri::command]
pub fn incoming_append(transfers: State<'_, Transfers>, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Pedaço inválido.".into());
    };
    let id = request.headers().get("x-transfer-id").and_then(|v| v.to_str().ok()).unwrap_or_default();
    let id = percent_decode_str(id).decode_utf8_lossy().into_owned();
    transfers.with(&id, |s| match s.incoming.as_mut() {
        Some(file) => file.write_all(bytes).map_err(|e| format!("erro ao gravar o arquivo: {e}")),
        None => Err("Transferência não encontrada.".into()),
    })?
}

#[tauri::command]
pub fn incoming_finish(transfers: State<'_, Transfers>, id: String) -> Result<String, String> {
    let session = transfers.remove(&id).ok_or("Transferência não encontrada.")?;
    let mut file = session.incoming.ok_or("Transferência não encontrada.")?;
    file.flush().map_err(|e| format!("erro ao gravar o arquivo: {e}"))?;
    let path = session.partial.ok_or("Transferência não encontrada.")?;
    Ok(path.to_string_lossy().into_owned())
}
