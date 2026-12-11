/**
 * O que depende de rodar dentro do Tauri (ociosidade do sistema, cofre de senhas, notificação,
 * trazer a janela para frente). No navegador (desenvolvimento) cada recurso tem um substituto.
 * A escolha é feita uma vez, pela factory, nunca com `if` espalhado pela UI.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

export interface Platform {
  readonly name: "tauri" | "browser";
  getIdleSeconds(): Promise<number | undefined>;
  savePassword(account: string, password: string): Promise<void>;
  loadPassword(account: string): Promise<string | undefined>;
  deletePassword(account: string): Promise<void>;
  notify(title: string, body: string): Promise<void>;
  bringToFront(): Promise<void>;
  isFocused(): Promise<boolean>;
}

const createTauriPlatform = (): Platform => ({
  name: "tauri",
  getIdleSeconds: async () => (await invoke<number | null>("get_idle_seconds")) ?? undefined,
  savePassword: (account, password) => invoke("save_password", { account, password }),
  loadPassword: async (account) =>
    (await invoke<string | null>("load_password", { account })) ?? undefined,
  deletePassword: (account) => invoke("delete_password", { account }),
  notify: async (title, body) => {
    const granted = (await isPermissionGranted()) || (await requestPermission()) === "granted";
    if (!granted) return;
    sendNotification({ title, body });
  },
  bringToFront: async () => {
    const window = getCurrentWindow();
    await window.unminimize();
    await window.show();
    await window.setFocus();
    await window.requestUserAttention(UserAttentionType.Critical);
  },
  isFocused: () => getCurrentWindow().isFocused(),
});

/** No navegador a ociosidade é a da aba: serve para desenvolver a tela, não para produção. */
const createBrowserPlatform = (): Platform => {
  let lastActivity = Date.now();
  const touch = () => void (lastActivity = Date.now());
  ["mousemove", "keydown", "pointerdown", "wheel"].forEach((event) =>
    window.addEventListener(event, touch, { passive: true }),
  );

  return {
    name: "browser",
    getIdleSeconds: async () => Math.floor((Date.now() - lastActivity) / 1000),
    savePassword: async () => {},
    loadPassword: async () => undefined,
    deletePassword: async () => {},
    notify: async (title, body) => {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      new Notification(title, { body });
    },
    bringToFront: async () => window.focus(),
    isFocused: async () => document.hasFocus(),
  };
};

export const platform: Platform = isTauri() ? createTauriPlatform() : createBrowserPlatform();
