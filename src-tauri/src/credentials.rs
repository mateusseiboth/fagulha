//! Senha da conta no cofre do sistema (Secret Service no Linux, Credential Manager no Windows).
//! O usuário e o servidor ficam na UI; só a senha vem para cá.
use keyring::Entry;

const SERVICE: &str = "fagulha";

fn entry(account: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, account).map_err(|e| format!("erro ao abrir o cofre de senhas: {e}"))
}

#[tauri::command]
pub fn save_password(account: String, password: String) -> Result<(), String> {
    entry(&account)?.set_password(&password).map_err(|e| format!("erro ao salvar a senha: {e}"))
}

#[tauri::command]
pub fn load_password(account: String) -> Result<Option<String>, String> {
    match entry(&account)?.get_password() {
        Ok(password) => Ok(Some(password)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("erro ao ler a senha: {e}")),
    }
}

#[tauri::command]
pub fn delete_password(account: String) -> Result<(), String> {
    match entry(&account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("erro ao apagar a senha: {e}")),
    }
}
