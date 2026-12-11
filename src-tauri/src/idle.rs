//! Tempo sem teclado e mouse no SISTEMA inteiro (não só na janela): é o que deixa o Fagulha
//! marcar "ausente" mesmo minimizado. Cada plataforma tem uma ou mais fontes; a primeira que
//! responder vence (strategy).

trait IdleSource: Send + Sync {
    fn idle_millis(&self) -> Option<u64>;
}

#[cfg(target_os = "linux")]
mod platform {
    use super::IdleSource;
    use std::sync::OnceLock;
    use zbus::blocking::Connection;

    fn session() -> Option<&'static Connection> {
        static SESSION: OnceLock<Option<Connection>> = OnceLock::new();
        SESSION.get_or_init(|| Connection::session().ok()).as_ref()
    }

    /// GNOME (X11 e Wayland).
    struct MutterIdleMonitor;

    impl IdleSource for MutterIdleMonitor {
        fn idle_millis(&self) -> Option<u64> {
            let reply = session()?
                .call_method(
                    Some("org.gnome.Mutter.IdleMonitor"),
                    "/org/gnome/Mutter/IdleMonitor/Core",
                    Some("org.gnome.Mutter.IdleMonitor"),
                    "GetIdletime",
                    &(),
                )
                .ok()?;
            reply.body().deserialize::<u64>().ok()
        }
    }

    /// KDE e outros que implementam o ScreenSaver do freedesktop (responde em milissegundos).
    struct FreedesktopScreenSaver;

    impl IdleSource for FreedesktopScreenSaver {
        fn idle_millis(&self) -> Option<u64> {
            let reply = session()?
                .call_method(
                    Some("org.freedesktop.ScreenSaver"),
                    "/org/freedesktop/ScreenSaver",
                    Some("org.freedesktop.ScreenSaver"),
                    "GetSessionIdleTime",
                    &(),
                )
                .ok()?;
            reply.body().deserialize::<u32>().ok().map(u64::from)
        }
    }

    pub fn sources() -> Vec<Box<dyn IdleSource>> {
        vec![Box::new(MutterIdleMonitor), Box::new(FreedesktopScreenSaver)]
    }
}

#[cfg(windows)]
mod platform {
    use super::IdleSource;
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    struct LastInputInfo;

    impl IdleSource for LastInputInfo {
        fn idle_millis(&self) -> Option<u64> {
            let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
            // SAFETY: estrutura inicializada com o tamanho certo, como a API exige.
            let ok = unsafe { GetLastInputInfo(&mut info) };
            if ok == 0 {
                return None;
            }
            // SAFETY: sem parâmetros.
            let now = unsafe { GetTickCount() };
            Some(u64::from(now.wrapping_sub(info.dwTime)))
        }
    }

    pub fn sources() -> Vec<Box<dyn IdleSource>> {
        vec![Box::new(LastInputInfo)]
    }
}

#[cfg(not(any(target_os = "linux", windows)))]
mod platform {
    use super::IdleSource;

    pub fn sources() -> Vec<Box<dyn IdleSource>> {
        Vec::new()
    }
}

/// Segundos sem atividade. `None` quando a plataforma não informa: a UI então nunca marca ausente.
#[tauri::command]
pub fn get_idle_seconds() -> Option<u64> {
    platform::sources().iter().find_map(|s| s.idle_millis()).map(|ms| ms / 1000)
}
