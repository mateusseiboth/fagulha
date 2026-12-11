//! Modo nativo Fagulha ↔ Fagulha (estilo LocalSend), HTTP/1.1 mínimo feito à mão sobre `std::net`
//! (uma requisição por conexão, sem dependência nova).
//!
//! Quem envia: servidor numa porta aleatória, só com os arquivos da oferta, protegido por um token
//! (`Authorization: Bearer`), com `Range`. Fecha quando a página pede (fim, cancelamento) ou
//! depois de 15 min sem nenhuma requisição.
//!   - `GET /ping`: a URL funciona (quem recebe testa antes de aceitar);
//!   - `GET /files/<id>`: o arquivo, inteiro ou a faixa do `Range` (206);
//!   - `GET /files/<id>/sha256`: o hash, calculado em streaming desde a abertura do servidor. A
//!     resposta espera o cálculo terminar: o download começa na hora e o hash só é pedido no fim
//!     (arquivo de 4 GB leva dezenas de segundos para calcular; esperar antes atrasaria tudo).
//!
//! Quem recebe: pedaços de 8 MB baixados em paralelo direto para `<id>.part` em
//! `Downloads/Fagulha/.parciais`, com o progresso em `<id>.json` ao lado. Conexão que cai repete o
//! pedaço; app fechado retoma do JSON. No fim confere o sha256 e só então renomeia.
use std::collections::{HashMap, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::socks5::{first_in_order, tcp_connect, Ticker};

const IDLE_LIMIT: Duration = Duration::from_secs(15 * 60);
const IO_TIMEOUT: Duration = Duration::from_secs(30);
const BUFFER: usize = 256 * 1024;
pub const CHUNK_SIZE: u64 = 8 * 1024 * 1024;
const WORKERS: usize = 4;
const RETRIES: u32 = 6;

// ── Servidor ─────────────────────────────────────────────────────────────────────

struct Served {
    path: PathBuf,
    size: u64,
    sha256: Arc<Mutex<Option<String>>>,
    sent: AtomicU64,
}

pub type FileProgress = Arc<dyn Fn(&str, u64) + Send + Sync>;

fn hash_file(path: &Path, stop: &AtomicBool) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelado"));
        }
        let read = file.read(&mut buffer)?;
        if read == 0 {
            return Ok(hex(&hasher.finalize()));
        }
        hasher.update(&buffer[..read]);
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Comparação sem atalho: o tempo da resposta não revela quantos caracteres do token bateram.
fn same_token(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

struct Request {
    path: String,
    headers: HashMap<String, String>,
}

fn read_request(stream: &TcpStream) -> io::Result<Request> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let path = line.split_whitespace().nth(1).unwrap_or("/").to_string();
    let mut headers = HashMap::new();
    for _ in 0..64 {
        line.clear();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    Ok(Request { path, headers })
}

fn respond(stream: &mut TcpStream, status: &str, body: &[u8]) -> io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len())?;
    stream.write_all(body)
}

/// `bytes=a-b` (fim opcional, inclusive). Faixa inválida vira o arquivo inteiro.
fn parse_range(value: Option<&String>, size: u64) -> (u64, u64) {
    let parsed = value.and_then(|v| v.strip_prefix("bytes=")).and_then(|r| {
        let (start, end) = r.split_once('-')?;
        let start: u64 = start.trim().parse().ok()?;
        let end = end.trim().parse::<u64>().map(|e| e + 1).unwrap_or(size).min(size);
        (start < end).then_some((start, end))
    });
    parsed.unwrap_or((0, size))
}

fn serve_file(stream: &mut TcpStream, file: &Served, id: &str, req: &Request, stop: &AtomicBool, progress: &FileProgress) -> io::Result<()> {
    let range = req.headers.get("range");
    let (start, end) = parse_range(range, file.size);
    let status = if range.is_some() { "206 Partial Content" } else { "200 OK" };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nContent-Range: bytes {start}-{}/{}\r\nConnection: close\r\n\r\n",
        end - start,
        end.saturating_sub(1),
        file.size
    )?;
    let mut source = File::open(&file.path)?;
    source.seek(SeekFrom::Start(start))?;
    let mut buffer = vec![0u8; BUFFER];
    let mut left = end - start;
    let mut ticker = Ticker::new();
    while left > 0 {
        if stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        let read = source.read(&mut buffer[..(left as usize).min(BUFFER)])?;
        if read == 0 {
            break;
        }
        stream.write_all(&buffer[..read])?;
        left -= read as u64;
        // Pedaço repetido conta de novo: o total é limitado ao tamanho do arquivo.
        let sent = (file.sent.fetch_add(read as u64, Ordering::Relaxed) + read as u64).min(file.size);
        if ticker.due(sent >= file.size) {
            progress(id, sent);
        }
    }
    Ok(())
}

fn wait_hash(file: &Served, stop: &AtomicBool) -> Option<String> {
    loop {
        if let Some(hash) = file.sha256.lock().ok()?.clone() {
            return Some(hash);
        }
        if stop.load(Ordering::Relaxed) {
            return None;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

fn handle(mut stream: TcpStream, files: &HashMap<String, Served>, token: &str, stop: &AtomicBool, progress: &FileProgress) -> io::Result<()> {
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let req = read_request(&stream)?;
    let bearer = req.headers.get("authorization").and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
    if !same_token(bearer, token) {
        return respond(&mut stream, "403 Forbidden", b"");
    }
    let parts: Vec<&str> = req.path.trim_start_matches('/').split('/').collect();
    match parts.as_slice() {
        ["ping"] => respond(&mut stream, "200 OK", b"fagulha"),
        ["files", id] => match files.get(*id) {
            Some(file) => serve_file(&mut stream, file, id, &req, stop, progress),
            None => respond(&mut stream, "404 Not Found", b""),
        },
        ["files", id, "sha256"] => match files.get(*id).and_then(|f| wait_hash(f, stop)) {
            Some(hash) => respond(&mut stream, "200 OK", hash.as_bytes()),
            None => respond(&mut stream, "404 Not Found", b""),
        },
        _ => respond(&mut stream, "404 Not Found", b""),
    }
}

/// Abre o servidor da oferta. Devolve a porta; `stop` fecha tudo.
pub fn serve(files: Vec<(String, PathBuf)>, token: String, stop: Arc<AtomicBool>, progress: FileProgress) -> io::Result<u16> {
    let listener = TcpListener::bind("0.0.0.0:0")?;
    let port = listener.local_addr()?.port();
    listener.set_nonblocking(true)?;
    let mut served = HashMap::new();
    for (id, path) in files {
        let size = fs::metadata(&path)?.len();
        let sha256 = Arc::new(Mutex::new(None));
        let (slot, hash_path, hash_stop) = (sha256.clone(), path.clone(), stop.clone());
        std::thread::spawn(move || {
            if let (Ok(hash), Ok(mut slot)) = (hash_file(&hash_path, &hash_stop), slot.lock()) {
                *slot = Some(hash);
            }
        });
        served.insert(id, Served { path, size, sha256, sent: AtomicU64::new(0) });
    }
    let served = Arc::new(served);
    let token = Arc::new(token);
    std::thread::spawn(move || {
        let mut last_activity = Instant::now();
        while !stop.load(Ordering::Relaxed) && last_activity.elapsed() < IDLE_LIMIT {
            let Ok((stream, _)) = listener.accept() else {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            };
            last_activity = Instant::now();
            let _ = stream.set_nonblocking(false);
            let (served, token, stop, progress) = (served.clone(), token.clone(), stop.clone(), progress.clone());
            std::thread::spawn(move || {
                let _ = handle(stream, &served, &token, &stop, &progress);
            });
        }
        stop.store(true, Ordering::Relaxed);
    });
    Ok(port)
}

// ── Cliente ──────────────────────────────────────────────────────────────────────

fn host_port(url: &str) -> Option<(String, u16)> {
    let rest = url.strip_prefix("http://")?.trim_end_matches('/');
    let (host, port) = rest.rsplit_once(':')?;
    Some((host.to_string(), port.parse().ok()?))
}

struct Response {
    status: u16,
    length: u64,
    body: BufReader<TcpStream>,
}

fn get(url: &str, path: &str, token: &str, range: Option<(u64, u64)>, read_timeout: Duration) -> io::Result<Response> {
    let (host, port) = host_port(url).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "URL inválida"))?;
    let mut stream = tcp_connect(&host, port, Duration::from_secs(5))
        .ok_or_else(|| io::Error::new(io::ErrorKind::ConnectionRefused, "sem conexão"))?;
    stream.set_read_timeout(Some(read_timeout))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let range = range.map(|(a, b)| format!("Range: bytes={a}-{}\r\n", b - 1)).unwrap_or_default();
    write!(stream, "GET {path} HTTP/1.1\r\nHost: {host}:{port}\r\nAuthorization: Bearer {token}\r\n{range}Connection: close\r\n\r\n")?;
    let mut body = BufReader::new(stream);
    let mut line = String::new();
    body.read_line(&mut line)?;
    let status = line.split_whitespace().nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    let mut length = 0;
    loop {
        line.clear();
        if body.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().unwrap_or(0);
            }
        }
    }
    Ok(Response { status, length, body })
}

/// Primeira URL (na ordem, com carência) que respondeu ao `/ping` com o token.
pub fn probe(urls: &[String], token: &str) -> Option<String> {
    let tasks: Vec<Box<dyn FnOnce() -> Option<String> + Send>> = urls
        .iter()
        .cloned()
        .map(|url| {
            let token = token.to_string();
            Box::new(move || {
                let response = get(&url, "/ping", &token, None, Duration::from_secs(3)).ok()?;
                (response.status == 200).then_some(url)
            }) as Box<dyn FnOnce() -> Option<String> + Send>
        })
        .collect();
    first_in_order(tasks, Duration::from_secs(4), Duration::from_millis(300), |_, url| Some(url)).map(|(_, url)| url)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadSpec {
    pub id: String,
    pub offer_id: String,
    pub from: String,
    pub name: String,
    pub size: u64,
    pub mime: String,
    pub url: String,
    pub token: String,
}

#[derive(Serialize, Deserialize)]
struct ProgressFile {
    spec: DownloadSpec,
    chunk_size: u64,
    done: Vec<u64>,
}

pub fn partial_paths(dir: &Path, id: &str) -> (PathBuf, PathBuf) {
    let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    (dir.join(format!("{safe}.part")), dir.join(format!("{safe}.json")))
}

fn chunk_count(size: u64) -> u64 {
    size.div_ceil(CHUNK_SIZE)
}

fn load_progress(json: &Path, spec: &DownloadSpec) -> ProgressFile {
    let saved = fs::read_to_string(json).ok().and_then(|t| serde_json::from_str::<ProgressFile>(&t).ok());
    match saved {
        Some(p) if p.spec.id == spec.id && p.spec.size == spec.size && p.chunk_size == CHUNK_SIZE => {
            ProgressFile { spec: spec.clone(), ..p }
        }
        _ => ProgressFile { spec: spec.clone(), chunk_size: CHUNK_SIZE, done: Vec::new() },
    }
}

fn save_progress(json: &Path, progress: &ProgressFile) {
    if let Ok(text) = serde_json::to_string(progress) {
        let tmp = json.with_extension("json.tmp");
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, json);
        }
    }
}

/// Downloads que ficaram pela metade (o app fechou no meio).
pub fn pending(dir: &Path) -> Vec<DownloadSpec> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().is_some_and(|x| x == "json"))
        .filter_map(|e| fs::read_to_string(e.path()).ok())
        .filter_map(|t| serde_json::from_str::<ProgressFile>(&t).ok())
        .map(|p| p.spec)
        .collect()
}

fn download_chunk(spec: &DownloadSpec, part: &Path, index: u64, stop: &AtomicBool, received: &AtomicU64) -> io::Result<()> {
    let start = index * CHUNK_SIZE;
    let end = (start + CHUNK_SIZE).min(spec.size);
    let mut response = get(&spec.url, &format!("/files/{}", spec.id), &spec.token, Some((start, end)), IO_TIMEOUT)?;
    if response.status != 206 && response.status != 200 || response.length != end - start {
        return Err(io::Error::other(format!("resposta inesperada ({})", response.status)));
    }
    let mut file = OpenOptions::new().write(true).open(part)?;
    file.seek(SeekFrom::Start(start))?;
    let mut buffer = vec![0u8; BUFFER];
    let mut written = 0u64;
    while written < end - start {
        if stop.load(Ordering::Relaxed) {
            received.fetch_sub(written, Ordering::Relaxed);
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelado"));
        }
        let want = ((end - start - written) as usize).min(BUFFER);
        let read = response.body.read(&mut buffer[..want]).inspect_err(|_| {
            received.fetch_sub(written, Ordering::Relaxed);
        })?;
        if read == 0 {
            received.fetch_sub(written, Ordering::Relaxed);
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "conexão caiu"));
        }
        file.write_all(&buffer[..read])?;
        written += read as u64;
        received.fetch_add(read as u64, Ordering::Relaxed);
    }
    file.flush()
}

/// Repete o pedaço com espera crescente (1, 2, 4… s): queda curta de rede não perde o download.
fn download_with_retry(spec: &DownloadSpec, part: &Path, index: u64, stop: &AtomicBool, received: &AtomicU64) -> io::Result<()> {
    let mut last = io::Error::other("sem tentativa");
    for attempt in 0..RETRIES {
        if stop.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelado"));
        }
        match download_chunk(spec, part, index, stop, received) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == io::ErrorKind::Interrupted => return Err(e),
            Err(e) => last = e,
        }
        std::thread::sleep(Duration::from_secs(1 << attempt.min(4)));
    }
    Err(last)
}

pub enum DownloadError {
    Cancelled,
    Corrupted,
    Failed(String),
}

/// Baixa (ou retoma) para `<dir>/<id>.part` e devolve o parcial já conferido pelo sha256.
pub fn download(spec: &DownloadSpec, dir: &Path, stop: Arc<AtomicBool>, progress: impl Fn(u64) + Send + Sync) -> Result<PathBuf, DownloadError> {
    let failed = |e: io::Error| DownloadError::Failed(e.to_string());
    fs::create_dir_all(dir).map_err(failed)?;
    let (part, json) = partial_paths(dir, &spec.id);
    let state = load_progress(&json, spec);
    let file = OpenOptions::new().create(true).truncate(false).write(true).open(&part).map_err(failed)?;
    file.set_len(spec.size).map_err(failed)?;
    drop(file);
    save_progress(&json, &state);

    let done_bytes: u64 = state.done.iter().map(|i| (spec.size - i * CHUNK_SIZE).min(CHUNK_SIZE)).sum();
    let received = AtomicU64::new(done_bytes);
    let queue: Mutex<VecDeque<u64>> = Mutex::new((0..chunk_count(spec.size)).filter(|i| !state.done.contains(i)).collect());
    let state = Mutex::new(state);
    let error: Mutex<Option<io::Error>> = Mutex::new(None);
    let finished = AtomicBool::new(false);

    std::thread::scope(|scope| {
        let ticker = scope.spawn(|| {
            while !finished.load(Ordering::Relaxed) {
                progress(received.load(Ordering::Relaxed));
                std::thread::sleep(Duration::from_millis(100));
            }
        });
        let workers: Vec<_> = (0..WORKERS)
            .map(|_| {
                scope.spawn(|| loop {
                    let Some(index) = queue.lock().ok().and_then(|mut q| q.pop_front()) else {
                        return;
                    };
                    if let Err(e) = download_with_retry(spec, &part, index, &stop, &received) {
                        if let Ok(mut slot) = error.lock() {
                            slot.get_or_insert(e);
                        }
                        stop.store(true, Ordering::Relaxed);
                        return;
                    }
                    if let Ok(mut s) = state.lock() {
                        s.done.push(index);
                        save_progress(&json, &s);
                    }
                })
            })
            .collect();
        workers.into_iter().for_each(|w| {
            let _ = w.join();
        });
        // O relógio de progresso para depois dos trabalhadores.
        finished.store(true, Ordering::Relaxed);
        let _ = ticker.join();
    });
    let missing = state.lock().map(|s| s.done.len() as u64 != chunk_count(spec.size)).unwrap_or(true);
    if let Some(e) = error.lock().ok().and_then(|mut e| e.take()) {
        return Err(if e.kind() == io::ErrorKind::Interrupted { DownloadError::Cancelled } else { failed(e) });
    }
    if stop.load(Ordering::Relaxed) || missing {
        return Err(DownloadError::Cancelled);
    }
    progress(spec.size);

    let mut expected = String::new();
    let mut response = get(&spec.url, &format!("/files/{}/sha256", spec.id), &spec.token, None, Duration::from_secs(30 * 60)).map_err(failed)?;
    response.body.read_to_string(&mut expected).map_err(failed)?;
    let actual = hash_file(&part, &stop).map_err(failed)?;
    if response.status != 200 || !same_token(expected.trim(), &actual) {
        return Err(DownloadError::Corrupted);
    }
    let _ = fs::remove_file(&json);
    Ok(part)
}
