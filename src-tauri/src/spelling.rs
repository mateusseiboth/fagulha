//! Corretor ortográfico em português, igual no Linux e no Windows: o dicionário pt_BR vai dentro
//! do app (o corretor do WebKitGTK usa o do sistema, que no Fedora vem quebrado). Ver
//! `dictionaries/README.md`.
use spellbook::Dictionary;
use std::collections::HashMap;
use std::sync::OnceLock;

const AFF: &str = include_str!("../dictionaries/pt_BR.aff");
const DIC: &str = include_str!("../dictionaries/pt_BR.dic");
const MAX_SUGGESTIONS: usize = 5;

static DICTIONARY: OnceLock<Option<Dictionary>> = OnceLock::new();

fn dictionary() -> Option<&'static Dictionary> {
    DICTIONARY.get_or_init(|| Dictionary::new(AFF, DIC).ok()).as_ref()
}

/// Carrega o dicionário (~80 ms) fora da thread da janela, antes da primeira palavra.
pub fn setup() {
    std::thread::spawn(|| {
        dictionary();
    });
}

/// "Nao" no começo da frase: o dicionário sugere mal com maiúscula ("Ao", "Tao"). A sugestão sai
/// da palavra em minúscula e volta com a maiúscula.
fn capitalized(word: &str) -> Option<String> {
    let mut chars = word.chars();
    let first = chars.next()?;
    let rest: String = chars.collect();
    let is_title = first.is_uppercase() && rest.chars().all(|c| !c.is_uppercase());
    is_title.then(|| first.to_lowercase().chain(rest.chars()).collect())
}

fn with_capital(word: &str) -> String {
    let mut chars = word.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}

fn suggestions_for(dictionary: &Dictionary, word: &str) -> Vec<String> {
    let mut found = Vec::new();
    match capitalized(word) {
        Some(lower) => {
            dictionary.suggest(&lower, &mut found);
            found = found.iter().map(|s| with_capital(s)).collect();
        }
        None => dictionary.suggest(word, &mut found),
    }
    // "na o" e afins: separar a palavra nunca é o que a pessoa quis.
    found.retain(|s| !s.contains(' '));
    found.truncate(MAX_SUGGESTIONS);
    found
}

/// Só as palavras erradas, cada uma com as sugestões.
#[tauri::command]
pub async fn spell_check(words: Vec<String>) -> HashMap<String, Vec<String>> {
    let Some(dictionary) = dictionary() else {
        return HashMap::new();
    };
    words
        .into_iter()
        .filter(|word| !dictionary.check(word))
        .map(|word| {
            let suggestions = suggestions_for(dictionary, &word);
            (word, suggestions)
        })
        .collect()
}
