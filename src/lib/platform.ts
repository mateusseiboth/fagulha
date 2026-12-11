/**
 * O que depende de rodar dentro do Tauri (ociosidade do sistema, cofre de senhas, notificação,
 * trazer a janela para frente). No navegador (desenvolvimento) cada recurso tem um substituto.
 * A escolha é feita uma vez, pela factory, nunca com `if` espalhado pela UI.
 */
import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { fileNameOf, mimeByName } from "@core/transfer/mimeByName";
import { save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

const QUIT_EVENT = "fagulha://quit";

/**
 * Bytes do arquivo solto. O Rust só libera o caminho quando recebe o evento de soltar; se a página
 * pedir antes dele, tenta de novo um instante depois.
 */
/** Arquivo que existe no disco: o caminho vai junto para o envio registrar o original sem copiar. */
export interface PickedFile {
  file: File;
  path?: string;
}

const readDroppedFile = async (path: string): Promise<PickedFile | undefined> => {
  const read = () => invoke<ArrayBuffer>("read_dropped_file", { path });
  const retry = async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return read().catch(() => undefined);
  };
  const bytes = await read().catch(retry);
  if (!bytes) return undefined;
  const name = fileNameOf(path);
  return { file: new File([bytes], name, { type: mimeByName(name) }), path };
};

export interface Platform {
  readonly name: "tauri" | "browser";
  getIdleSeconds(): Promise<number | undefined>;
  savePassword(account: string, password: string): Promise<void>;
  loadPassword(account: string): Promise<string | undefined>;
  deletePassword(account: string): Promise<void>;
  notify(title: string, body: string): Promise<void>;
  bringToFront(): Promise<void>;
  isFocused(): Promise<boolean>;
  /** Chamado quando o usuário pede para sair (menu da bandeja). */
  onQuitRequested(handler: () => Promise<void>): void;
  /** Grava o arquivo recebido em Downloads/Fagulha e devolve o caminho. */
  saveDownload(
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
    options?: { sent?: boolean },
  ): Promise<string>;
  /** Arquivo temporário para o sidecar enviar (colado, figurinha, áudio gravado). Devolve o caminho. */
  writeTempFile(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string>;
  /** URL que o webview consegue carregar para um arquivo salvo (imagem, vídeo, PDF). */
  fileUrl(path: string): string;
  openPath(path: string): Promise<void>;
  revealPath(path: string): Promise<void>;
  /** Seletor de aplicativos do sistema para abrir o arquivo. */
  openWith(path: string): Promise<void>;
  /** Link de mensagem abre no navegador do sistema, nunca dentro do app. */
  openUrl(url: string): Promise<void>;
  /**
   * Arquivo arrastado do sistema para a janela. No app instalado o HTML NÃO recebe o arquivo
   * (o WebKitGTK não entrega): vem pelo evento nativo, só com o caminho. Devolve o "desligar".
   */
  onFileDrop(handlers: {
    onHover(active: boolean): void;
    onDrop(files: PickedFile[]): void;
  }): () => void;
  /** Seletor de arquivos do sistema, com o caminho de cada um. `undefined` no navegador (usa o input). */
  pickFiles(): Promise<PickedFile[]> | undefined;
  /** Pergunta onde salvar e grava uma cópia. `false` se o usuário cancelou. */
  saveAs(path: string, name: string): Promise<boolean>;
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
  onQuitRequested: (handler) =>
    void listen(QUIT_EVENT, async () => {
      await handler().catch(() => undefined);
      await invoke("exit_app");
    }),
  saveDownload: (name, bytes, options) =>
    invoke<string>("save_download", bytes, {
      headers: {
        "x-file-name": encodeURIComponent(name),
        ...(options?.sent ? { "x-subfolder": "Enviados" } : {}),
      },
    }),
  fileUrl: (path) => convertFileSrc(path),
  writeTempFile: (name, bytes) =>
    invoke<string>("write_temp_file", bytes, {
      headers: { "x-file-name": encodeURIComponent(name) },
    }),
  openPath: (path) => invoke("open_file", { path }),
  revealPath: (path) => invoke("reveal_file", { path }),
  pickFiles: async () => {
    const paths = await invoke<string[]>("pick_files");
    return (await Promise.all(paths.map(readDroppedFile))).filter((f): f is PickedFile => !!f);
  },
  openWith: (path) => invoke("open_with", { path }),
  onFileDrop: (handlers) => {
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      const DRAG: Record<string, () => void> = {
        enter: () => handlers.onHover(true),
        over: () => handlers.onHover(true),
        leave: () => handlers.onHover(false),
        drop: () => {
          handlers.onHover(false);
          const paths = "paths" in payload ? payload.paths : [];
          void Promise.all(paths.map(readDroppedFile)).then((files) =>
            handlers.onDrop(files.filter((f): f is PickedFile => !!f)),
          );
        },
      };
      DRAG[payload.type]?.();
    });
    return () => void stop.then((unlisten) => unlisten());
  },
  openUrl: (url) => openUrl(url),
  saveAs: async (path, name) => {
    const to = await save({ defaultPath: name });
    if (!to) return false;
    await invoke("copy_file", { from: path, to });
    return true;
  },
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
    onQuitRequested: (handler) => window.addEventListener("pagehide", () => void handler()),
    saveDownload: async (name, bytes) => {
      const link = Object.assign(document.createElement("a"), {
        href: URL.createObjectURL(new Blob([bytes])),
        download: name,
      });
      link.click();
      URL.revokeObjectURL(link.href);
      return name;
    },
    fileUrl: (path) => path,
    writeTempFile: async (name) => name,
    openPath: async () => {},
    revealPath: async () => {},
    openWith: async () => {},
    pickFiles: () => undefined,
    // No navegador o arrastar chega pelo HTML (tratado na própria tela).
    onFileDrop: () => () => {},
    openUrl: async (url) => void window.open(url, "_blank", "noopener"),
    saveAs: async () => false,
  };
};

export const platform: Platform = isTauri() ? createTauriPlatform() : createBrowserPlatform();
