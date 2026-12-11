//! SOCKS5 do XEP-0065 (só o que o protocolo usa: sem autenticação, CONNECT com DST.ADDR de domínio
//! = SHA-1 hex de SID + iniciador + alvo, porta 0) e a conexão "primeiro que responder, na ordem".
//!
//! O Smack (Spark) compara a resposta do servidor byte a byte com o pedido (só o status muda), então
//! o servidor daqui ecoa o endereço recebido.
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

const VERSION: u8 = 5;
const NO_AUTH: u8 = 0;
const CONNECT: u8 = 1;
const DOMAIN: u8 = 3;
const SUCCEEDED: u8 = 0;
const NOT_ALLOWED: u8 = 2;

fn fail(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.to_string())
}

fn read_bytes(stream: &mut impl Read, len: usize) -> io::Result<Vec<u8>> {
    let mut buf = vec![0u8; len];
    stream.read_exact(&mut buf)?;
    Ok(buf)
}

fn address_message(status_or_cmd: u8, hash: &[u8]) -> Vec<u8> {
    let mut message = vec![VERSION, status_or_cmd, 0, DOMAIN, hash.len() as u8];
    message.extend_from_slice(hash);
    message.extend_from_slice(&[0, 0]);
    message
}

/// Cliente: quem recebe conectando num streamhost, ou quem envia conectando no proxy.
pub fn client_handshake(stream: &mut (impl Read + Write), hash: &str) -> io::Result<()> {
    stream.write_all(&[VERSION, 1, NO_AUTH])?;
    let choice = read_bytes(stream, 2)?;
    if choice != [VERSION, NO_AUTH] {
        return Err(fail("o streamhost exige autenticação"));
    }
    stream.write_all(&address_message(CONNECT, hash.as_bytes()))?;
    let header = read_bytes(stream, 4)?;
    if header[0] != VERSION || header[1] != SUCCEEDED {
        return Err(fail("o streamhost recusou a conexão"));
    }
    let rest = match header[3] {
        1 => 4 + 2,
        4 => 16 + 2,
        _ => read_bytes(stream, 1)?[0] as usize + 2,
    };
    read_bytes(stream, rest).map(|_| ())
}

/// Servidor: quem envia, na conexão direta. Só aceita o DST.ADDR esperado.
pub fn server_handshake(stream: &mut (impl Read + Write), expected: &str) -> io::Result<()> {
    let greeting = read_bytes(stream, 2)?;
    if greeting[0] != VERSION {
        return Err(fail("não é SOCKS5"));
    }
    let methods = read_bytes(stream, greeting[1] as usize)?;
    if !methods.contains(&NO_AUTH) {
        stream.write_all(&[VERSION, 0xFF])?;
        return Err(fail("sem método aceitável"));
    }
    stream.write_all(&[VERSION, NO_AUTH])?;
    let header = read_bytes(stream, 5)?;
    if header[0] != VERSION || header[1] != CONNECT || header[3] != DOMAIN {
        return Err(fail("pedido SOCKS5 inesperado"));
    }
    let address = read_bytes(stream, header[4] as usize)?;
    read_bytes(stream, 2)?;
    if address != expected.as_bytes() {
        stream.write_all(&address_message(NOT_ALLOWED, &address))?;
        return Err(fail("DST.ADDR diferente do esperado"));
    }
    stream.write_all(&address_message(SUCCEEDED, &address))
}

enum Slot<T> {
    Pending,
    Failed,
    Ready(T),
}

enum Pick {
    Take(usize),
    Wait,
    Nothing,
}

/// O melhor da ordem que já respondeu. Os anteriores a ele precisam ter falhado, a não ser que a
/// carência depois do primeiro sucesso já tenha passado (IP morto não segura o proxy vivo).
fn pick<T>(slots: &[Slot<T>], grace_over: bool) -> Pick {
    let Some(first) = slots.iter().position(|s| !matches!(s, Slot::Failed)) else {
        return Pick::Nothing;
    };
    if matches!(slots[first], Slot::Ready(_)) {
        return Pick::Take(first);
    }
    if !grace_over {
        return Pick::Wait;
    }
    slots.iter().position(|s| matches!(s, Slot::Ready(_))).map(Pick::Take).unwrap_or(Pick::Wait)
}

/// Roda as tentativas em paralelo e devolve a primeira, na ordem, que `accept` aprovar.
pub fn first_in_order<T: Send + 'static, R>(
    tasks: Vec<Box<dyn FnOnce() -> Option<T> + Send>>,
    budget: Duration,
    grace: Duration,
    mut accept: impl FnMut(usize, T) -> Option<R>,
) -> Option<(usize, R)> {
    let (tx, rx) = mpsc::channel();
    let mut slots: Vec<Slot<T>> = tasks.iter().map(|_| Slot::Pending).collect();
    for (index, task) in tasks.into_iter().enumerate() {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let _ = tx.send((index, task()));
        });
    }
    drop(tx);
    let start = Instant::now();
    let mut first_ready: Option<Instant> = None;
    loop {
        if start.elapsed() >= budget {
            slots.iter_mut().filter(|s| matches!(s, Slot::Pending)).for_each(|s| *s = Slot::Failed);
        }
        let grace_over = first_ready.is_some_and(|t| t.elapsed() >= grace) || start.elapsed() >= budget;
        match pick(&slots, grace_over) {
            Pick::Nothing => return None,
            Pick::Take(index) => {
                let Slot::Ready(value) = std::mem::replace(&mut slots[index], Slot::Failed) else {
                    continue;
                };
                if let Some(result) = accept(index, value) {
                    return Some((index, result));
                }
            }
            Pick::Wait => {
                let limit = first_ready.map(|t| grace.saturating_sub(t.elapsed())).unwrap_or(budget);
                let wait = limit.min(budget.saturating_sub(start.elapsed())).max(Duration::from_millis(10));
                match rx.recv_timeout(wait) {
                    Ok((index, Some(value))) => {
                        slots[index] = Slot::Ready(value);
                        first_ready.get_or_insert_with(Instant::now);
                    }
                    Ok((index, None)) => slots[index] = Slot::Failed,
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => slots
                        .iter_mut()
                        .filter(|s| matches!(s, Slot::Pending))
                        .for_each(|s| *s = Slot::Failed),
                }
            }
        }
    }
}

fn resolve(host: &str, port: u16) -> Vec<SocketAddr> {
    (host, port).to_socket_addrs().map(|a| a.collect()).unwrap_or_default()
}

/// TCP para o host, qualquer endereço que ele resolver.
pub fn tcp_connect(host: &str, port: u16, timeout: Duration) -> Option<TcpStream> {
    resolve(host, port).into_iter().find_map(|addr| TcpStream::connect_timeout(&addr, timeout).ok())
}

/// Quanto espera os streamhosts. O Smack (Spark) dá 10 s para o alvo responder `streamhost-used`.
pub const CONNECT_BUDGET: Duration = Duration::from_secs(6);
const GRACE: Duration = Duration::from_millis(400);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(5);

/// Conecta (TCP em paralelo, SOCKS5 só no escolhido) ao primeiro streamhost que responder, na ordem.
pub fn connect_first(hosts: &[(String, u16)], hash: &str) -> Option<(usize, TcpStream)> {
    let tasks: Vec<Box<dyn FnOnce() -> Option<TcpStream> + Send>> = hosts
        .iter()
        .cloned()
        .map(|(host, port)| {
            Box::new(move || tcp_connect(&host, port, CONNECT_BUDGET)) as Box<dyn FnOnce() -> Option<TcpStream> + Send>
        })
        .collect();
    first_in_order(tasks, CONNECT_BUDGET, GRACE, |_, mut stream| {
        stream.set_read_timeout(Some(HANDSHAKE_TIMEOUT)).ok()?;
        stream.set_write_timeout(Some(HANDSHAKE_TIMEOUT)).ok()?;
        client_handshake(&mut stream, hash).ok()?;
        stream.set_read_timeout(None).ok()?;
        stream.set_write_timeout(None).ok()?;
        Some(stream)
    })
}

/// Progresso no máximo a cada 100 ms (e sempre o final).
pub struct Ticker {
    last: Option<Instant>,
}

impl Ticker {
    pub fn new() -> Self {
        Self { last: None }
    }

    pub fn due(&mut self, done: bool) -> bool {
        let due = done || self.last.is_none_or(|t| t.elapsed() >= Duration::from_millis(100));
        if due {
            self.last = Some(Instant::now());
        }
        due
    }
}

const COPY_BUFFER: usize = 256 * 1024;

/// Copia até `limit` bytes (ou o fim), parando se `stop` virar. Devolve quanto copiou.
pub fn copy_with_progress(
    reader: &mut impl Read,
    writer: &mut impl Write,
    limit: u64,
    stop: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> io::Result<u64> {
    let mut buffer = vec![0u8; COPY_BUFFER];
    let mut copied = 0u64;
    let mut ticker = Ticker::new();
    while copied < limit {
        if stop.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelado"));
        }
        let want = ((limit - copied) as usize).min(COPY_BUFFER);
        let read = reader.read(&mut buffer[..want])?;
        if read == 0 {
            break;
        }
        writer.write_all(&buffer[..read])?;
        copied += read as u64;
        if ticker.due(copied >= limit) {
            progress(copied);
        }
    }
    writer.flush()?;
    progress(copied);
    Ok(copied)
}
