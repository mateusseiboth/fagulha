//! "Abrir com…": o seletor de aplicativos do próprio sistema.
//! Linux: portal do freedesktop (`OpenFile` com `ask`), que mostra o diálogo do GNOME/KDE.
//! Windows: o "Abrir com" do shell (`OpenAs_RunDLL`).

#[cfg(target_os = "linux")]
mod platform {
    use std::collections::HashMap;
    use std::fs::File;
    use std::os::fd::AsFd;
    use zbus::blocking::Connection;
    use zbus::zvariant::{Fd, Value};

    pub fn open_with(path: &str) -> Result<(), String> {
        let file = File::open(path).map_err(|e| format!("erro ao abrir o arquivo: {e}"))?;
        let connection = Connection::session().map_err(|e| format!("erro ao falar com o sistema: {e}"))?;
        let mut options: HashMap<&str, Value> = HashMap::new();
        options.insert("ask", Value::from(true));
        connection
            .call_method(
                Some("org.freedesktop.portal.Desktop"),
                "/org/freedesktop/portal/desktop",
                Some("org.freedesktop.portal.OpenURI"),
                "OpenFile",
                &("", Fd::from(file.as_fd()), options),
            )
            .map(|_| ())
            .map_err(|e| format!("erro ao mostrar os aplicativos: {e}"))
    }
}

#[cfg(windows)]
mod platform {
    pub fn open_with(path: &str) -> Result<(), String> {
        std::process::Command::new("rundll32.exe")
            .args(["shell32.dll,OpenAs_RunDLL", path])
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("erro ao mostrar os aplicativos: {e}"))
    }
}

#[cfg(not(any(target_os = "linux", windows)))]
mod platform {
    pub fn open_with(_path: &str) -> Result<(), String> {
        Err("Não disponível neste sistema.".into())
    }
}

#[tauri::command]
pub fn open_with(app: tauri::AppHandle, sent: tauri::State<'_, crate::file_access::SentFiles>, path: String) -> Result<(), String> {
    let path = crate::file_access::check_access(&app, &sent, &path)?;
    platform::open_with(&path.to_string_lossy())
}
