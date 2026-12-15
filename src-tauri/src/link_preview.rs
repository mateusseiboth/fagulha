//! Prévia de link: busca a página e lê título, descrição, imagem e nome do site (Open Graph, com
//! `<title>` e `description` de reserva). Pelo Rust porque o webview esbarraria no CORS.
//!
//! Lê no máximo 512 KB do HTML (as tags ficam no `<head>`) e desiste em 8 s. Link direto para
//! imagem volta como prévia só com a imagem.
use std::collections::HashMap;
use std::sync::{LazyLock, OnceLock};
use std::time::Duration;

use regex::{Captures, Regex};
use reqwest::header::CONTENT_TYPE;
use reqwest::{Client, Url};
use serde::Serialize;

const MAX_HTML: usize = 512 * 1024;
const TIMEOUT: Duration = Duration::from_secs(8);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_TITLE: usize = 200;
const MAX_DESCRIPTION: usize = 300;
/// Vários sites só entregam as tags Open Graph para robôs de prévia conhecidos.
const USER_AGENT: &str = "Mozilla/5.0 (compatible; Fagulha; facebookexternalhit/1.1)";
/// Página antiga brasileira ainda vem em Latin-1; o resto sai como UTF-8.
const LATIN1_CHARSETS: [&str; 4] = ["iso-8859-1", "latin1", "windows-1252", "cp1252"];

static META_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?is)<meta\b[^>]*>").unwrap());
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?is)([a-z][a-z0-9:_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))"#).unwrap()
});
static TITLE_TAG: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap());
static CHARSET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)charset\s*=\s*["']?([a-z0-9_-]+)"#).unwrap());
static ENTITY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)&(#x[0-9a-f]+|#[0-9]+|[a-z]+);").unwrap());
static SPACES: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s+").unwrap());

type BoxError = Box<dyn std::error::Error + Send + Sync>;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LinkPreview {
    url: String,
    title: Option<String>,
    description: Option<String>,
    image: Option<String>,
    site_name: Option<String>,
}

#[tauri::command]
pub async fn link_preview(url: String) -> Result<LinkPreview, String> {
    fetch(&url).await.map_err(|e| e.to_string())
}

/// Um cliente só para o app inteiro (reaproveita as conexões). O provedor de criptografia é o
/// mesmo `ring` que o plugin de atualização instala (o `aws-lc-rs` pediria cmake no build do
/// Windows só para uma prévia de link).
#[allow(deprecated)]
fn client() -> Result<&'static Client, BoxError> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            if rustls::crypto::CryptoProvider::get_default().is_none() {
                let _ = rustls::crypto::ring::default_provider().install_default();
            }
            Client::builder()
                .user_agent(USER_AGENT)
                .timeout(TIMEOUT)
                .connect_timeout(CONNECT_TIMEOUT)
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| e.clone().into())
}

async fn fetch(url: &str) -> Result<LinkPreview, BoxError> {
    let target = Url::parse(url)?;
    if !is_web(&target) {
        return Err("só http e https".into());
    }
    let mut response = client()?.get(target).send().await?.error_for_status()?;
    let page = response.url().clone();
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let empty = LinkPreview {
        url: url.to_string(),
        ..LinkPreview::default()
    };

    if content_type.starts_with("image/") {
        return Ok(LinkPreview {
            image: Some(page.to_string()),
            site_name: site_of(&page),
            ..empty
        });
    }
    if !content_type.contains("html") {
        return Ok(empty);
    }

    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        body.extend_from_slice(&chunk);
        if body.len() >= MAX_HTML {
            break;
        }
    }
    Ok(parse(&decode(&body, &content_type), &page, empty))
}

fn is_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

fn site_of(page: &Url) -> Option<String> {
    page.host_str()
        .map(|host| host.trim_start_matches("www.").to_string())
}

/// Charset do cabeçalho; sem ele, o do `<meta charset>` no começo da página.
fn decode(body: &[u8], content_type: &str) -> String {
    let head = String::from_utf8_lossy(&body[..body.len().min(2048)]);
    let charset = CHARSET
        .captures(content_type)
        .or_else(|| CHARSET.captures(&head))
        .map(|c| c[1].to_ascii_lowercase())
        .unwrap_or_default();
    if LATIN1_CHARSETS.contains(&charset.as_str()) {
        return body.iter().map(|&byte| byte as char).collect();
    }
    String::from_utf8_lossy(body).into_owned()
}

/// `property`/`name` → `content`, da primeira vez que cada chave aparece.
fn metas_of(html: &str) -> HashMap<String, String> {
    let mut metas = HashMap::new();
    for tag in META_TAG.find_iter(html) {
        let attributes: HashMap<String, String> = ATTRIBUTE
            .captures_iter(tag.as_str())
            .map(|c| (c[1].to_ascii_lowercase(), attribute_value(&c)))
            .collect();
        let key = attributes
            .get("property")
            .or_else(|| attributes.get("name"));
        if let (Some(key), Some(content)) = (key, attributes.get("content")) {
            metas
                .entry(key.to_ascii_lowercase())
                .or_insert_with(|| content.clone());
        }
    }
    metas
}

fn attribute_value(c: &Captures) -> String {
    [2, 3, 4]
        .iter()
        .find_map(|&i| c.get(i))
        .map(|m| m.as_str().to_string())
        .unwrap_or_default()
}

fn first_of(metas: &HashMap<String, String>, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|key| metas.get(*key)).cloned()
}

fn parse(html: &str, page: &Url, empty: LinkPreview) -> LinkPreview {
    let metas = metas_of(html);
    let title_tag = TITLE_TAG.captures(html).map(|c| c[1].to_string());
    let title = first_of(&metas, &["og:title", "twitter:title"]).or(title_tag);
    let description = first_of(
        &metas,
        &["og:description", "twitter:description", "description"],
    );
    let image = first_of(
        &metas,
        &[
            "og:image:secure_url",
            "og:image",
            "og:image:url",
            "twitter:image",
            "twitter:image:src",
        ],
    )
    .and_then(|src| page.join(&decode_entities(src.trim())).ok())
    .filter(is_web);
    let site_name = first_of(&metas, &["og:site_name"]).or_else(|| site_of(page));

    LinkPreview {
        title: title.and_then(|t| clean(&t, MAX_TITLE)),
        description: description.and_then(|d| clean(&d, MAX_DESCRIPTION)),
        image: image.map(|url| url.to_string()),
        site_name: site_name.and_then(|s| clean(&s, MAX_TITLE)),
        ..empty
    }
}

/// Entidades, espaços repetidos e tamanho máximo. Vazio vira `None`.
fn clean(text: &str, max: usize) -> Option<String> {
    let decoded = decode_entities(text);
    let collapsed = SPACES.replace_all(decoded.trim(), " ");
    let mut chars = collapsed.chars();
    let short: String = chars.by_ref().take(max).collect();
    let cut = if chars.next().is_some() {
        format!("{}…", short.trim_end())
    } else {
        short
    };
    Some(cut).filter(|t| !t.is_empty())
}

fn decode_entities(text: &str) -> String {
    ENTITY
        .replace_all(text, |c: &Captures| {
            entity(&c[1]).unwrap_or_else(|| c[0].to_string())
        })
        .into_owned()
}

fn entity(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    let code = match lower.as_str() {
        "amp" => Some('&' as u32),
        "lt" => Some('<' as u32),
        "gt" => Some('>' as u32),
        "quot" => Some('"' as u32),
        "apos" => Some('\'' as u32),
        "nbsp" => Some(' ' as u32),
        hex if hex.starts_with("#x") => u32::from_str_radix(&hex[2..], 16).ok(),
        dec if dec.starts_with('#') => dec[1..].parse().ok(),
        _ => None,
    }?;
    char::from_u32(code).map(String::from)
}
