/**
 * O que depende de rodar dentro do Tauri (ociosidade do sistema, cofre de senhas, notificação,
 * trazer a janela para frente). No navegador (desenvolvimento) cada recurso tem um substituto.
 * A escolha é feita uma vez, pela factory, nunca com `if` espalhado pela UI.
 */
import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { desktopOsOf, type DesktopOs } from "@core/chat/notificationText";
import { drawBadgeIcon } from "@lib/badgeIcon";
import type { Theme } from "@core/theme/theme";
import { acceptsDrop, DROP_ZONE_ATTRIBUTE } from "@core/transfer/dropZone";
import { fileNameOf, mimeByName } from "@core/transfer/mimeByName";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { getVersion } from "@tauri-apps/api/app";
import type { DownloadEvent } from "@core/update/updateProgress";
import type { LinkPreview } from "@core/chat/linkPreview";
import type { SparkTranscriptFile } from "@core/chat/sparkTranscript";
const QUIT_EVENT = "fagulha://quit";
const NOTIFICATION_CLICK_EVENT = "fagulha://notification-clicked";

/**
 * Arquivo escolhido para enviar. Em memória (`file`: colado, ou no navegador) ou no disco (só
 * caminho, nome e tamanho: os bytes ficam no disco e o Rust lê aos pedaços, nunca o arquivo
 * inteiro na página).
 */
export type PickedFile =
  | { file: File; path?: string }
  | { path: string; name: string; size: number; mime: string; file?: undefined };

/**
 * Nome e tamanho do arquivo solto. O Rust só libera o caminho quando recebe o evento de soltar; se
 * a página pedir antes dele, tenta de novo um instante depois.
 */
const statDroppedFile = async (path: string): Promise<PickedFile | undefined> => {
  const stat = () => invoke<{ name: string; size: number }>("stat_dropped_file", { path });
  const retry = async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return stat().catch(() => undefined);
  };
  const info = await stat().catch(retry);
  if (!info) return undefined;
  const name = info.name || fileNameOf(path);
  return { path, name, size: info.size, mime: mimeByName(name) };
};

/** Nome, tamanho e tipo, venha de onde vier. */
export const describePicked = (picked: PickedFile) =>
  picked.file
    ? {
        name: picked.file.name,
        size: picked.file.size,
        mime: picked.file.type || "application/octet-stream",
      }
    : { name: picked.name, size: picked.size, mime: picked.mime };

const READ_CHUNK = 1024 * 1024;

/**
 * Bytes inteiros do arquivo, para quem precisa dele na memória (figurinha, até 10 MB). Arquivo no
 * disco é lido pelo Rust aos pedaços.
 */
export const readPickedFile = async (picked: PickedFile): Promise<File> => {
  if (picked.file) return picked.file;
  const parts: BlobPart[] = [];
  for (let offset = 0; offset < picked.size; offset += READ_CHUNK) {
    const chunk = await invoke<ArrayBuffer>("read_file_chunk", {
      path: picked.path,
      offset,
      length: READ_CHUNK,
    });
    if (chunk.byteLength === 0) break;
    parts.push(chunk);
  }
  return new File(parts, picked.name, { type: picked.mime });
};

/** O evento nativo dá a posição em pixels físicos; a página trabalha em pixels CSS. */
const zoneAt = ({ x, y }: { x: number; y: number }) => {
  const ratio = window.devicePixelRatio || 1;
  const element = document.elementFromPoint(x / ratio, y / ratio);
  return (
    element?.closest(`[${DROP_ZONE_ATTRIBUTE}]`)?.getAttribute(DROP_ZONE_ATTRIBUTE) ?? undefined
  );
};

/** Versão nova publicada no servidor de atualização, já com a assinatura conferida ao instalar. */
export interface AvailableUpdate {
  version: string;
  notes?: string;
  downloadAndInstall(onEvent: (event: DownloadEvent) => void): Promise<void>;
}

export interface Platform {
  readonly name: "tauri" | "browser";
  readonly os: DesktopOs;
  getIdleSeconds(): Promise<number | undefined>;
  savePassword(account: string, password: string): Promise<void>;
  loadPassword(account: string): Promise<string | undefined>;
  deletePassword(account: string): Promise<void>;
  /** `target` volta em `onNotificationClick` quando a pessoa clica (ver `@core/chat/notificationTarget`). */
  notify(title: string, body: string, target?: string): Promise<void>;
  onNotificationClick(handler: (target: string) => void): void;
  bringToFront(): Promise<void>;
  /** Número no ícone da barra de tarefas (só Windows). Sem texto: tira. */
  setUnreadBadge(label?: string): Promise<void>;
  /** Barra de título da janela no mesmo tema da interface. */
  setWindowTheme(theme: Theme): Promise<void>;
  isFocused(): Promise<boolean>;
  /** Chamado quando o usuário pede para sair (menu da bandeja). */
  onQuitRequested(handler: () => Promise<void>): void;
  /** Grava o arquivo recebido na pasta dos recebidos e devolve o caminho. */
  saveDownload(
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
    options?: { sent?: boolean },
  ): Promise<string>;
  /** Arquivo temporário para o sidecar enviar (colado, figurinha, áudio gravado). Devolve o caminho. */
  writeTempFile(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string>;
  /** URL que o webview consegue carregar para um arquivo salvo (imagem, vídeo, PDF). */
  fileUrl(path: string): string;
  /** URL da miniatura de uma imagem salva (o original, quando ela já é pequena). */
  thumbnailUrl(path: string): Promise<string>;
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
  /** `zone`: só recebe o que cair sobre um elemento com `data-drop-zone` igual (sem zona: o resto). */
  onFileDrop(handlers: {
    zone?: string;
    onHover(active: boolean): void;
    onDrop(files: PickedFile[]): void;
  }): () => void;
  /** Seletor de arquivos do sistema, com o caminho de cada um. `undefined` no navegador (usa o input). */
  pickFiles(): Promise<PickedFile[]> | undefined;
  /** Pergunta onde salvar e grava uma cópia. `false` se o usuário cancelou. */
  saveAs(path: string, name: string): Promise<boolean>;
  /** Só as palavras erradas, com sugestões (dicionário pt_BR do app). No navegador: nenhuma. */
  spellCheck(words: string[]): Promise<Record<string, string[]>>;
  /** Abrir o Fagulha (na bandeja) ao entrar no sistema. */
  isAutostartEnabled(): Promise<boolean>;
  setAutostart(enabled: boolean): Promise<void>;
  appVersion(): Promise<string | undefined>;
  /** Consulta o `latest.json`. `undefined`: já está na versão mais nova (ou no navegador). */
  checkUpdate(): Promise<AvailableUpdate | undefined>;
  relaunch(): Promise<void>;
  /** Diagnóstico no `fagulha.log` do app (no navegador: console). */
  writeLog(tag: string, line: string): Promise<void>;
  /** Título, descrição e imagem da página (buscados pelo Rust). No navegador: nenhuma. */
  linkPreview(url: string): Promise<LinkPreview | undefined>;
  /**
   * Pergunta a pasta do histórico do Spark e devolve cada transcript `.xml` dela (e das subpastas).
   * `undefined` se cancelou. Abre na pasta do Spark da conta, quando ela existe.
   */
  pickSparkTranscripts(account: string): Promise<SparkTranscriptFile[] | undefined>;
  /** Pasta onde o recebido é gravado (padrão `Downloads/Fagulha`). */
  downloadFolder(): Promise<DownloadFolder | undefined>;
  /** Diálogo do sistema para escolher a pasta. `undefined` se cancelou. */
  pickDownloadFolder(): Promise<DownloadFolder | undefined>;
  resetDownloadFolder(): Promise<DownloadFolder | undefined>;
}

export interface DownloadFolder {
  path: string;
  /** Escolhida pela pessoa (não é a padrão). */
  custom: boolean;
}

const currentOs = desktopOsOf(navigator.userAgent);

const BADGE_BY_OS: Record<DesktopOs, (label?: string) => Promise<void>> = {
  windows: async (label) =>
    invoke("set_unread_badge", { icon: label ? await drawBadgeIcon(label) : null }),
  linux: async () => {},
};

const createTauriPlatform = (): Platform => ({
  name: "tauri",
  os: currentOs,
  getIdleSeconds: async () => (await invoke<number | null>("get_idle_seconds")) ?? undefined,
  savePassword: (account, password) => invoke("save_password", { account, password }),
  loadPassword: async (account) =>
    (await invoke<string | null>("load_password", { account })) ?? undefined,
  deletePassword: (account) => invoke("delete_password", { account }),
  // Notificação pelo Rust: a do plugin do Tauri não avisa o clique (no Windows clicar não fazia nada).
  notify: (title, body, target = "") => invoke("notify_message", { title, body, target }),
  onNotificationClick: (handler) =>
    void listen<string>(NOTIFICATION_CLICK_EVENT, (event) => handler(event.payload)),
  // Windows: truque do AttachThreadInput no Rust (o SetForegroundWindow comum é bloqueado).
  // Linux (Wayland): o GNOME só deixa pedir atenção; o Rust faz o melhor possível.
  bringToFront: () => invoke("bring_to_front"),
  setUnreadBadge: (label) => BADGE_BY_OS[currentOs](label),
  setWindowTheme: (theme) => getCurrentWindow().setTheme(theme),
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
  thumbnailUrl: async (path) => convertFileSrc(await invoke<string>("image_thumbnail", { path })),
  writeTempFile: (name, bytes) =>
    invoke<string>("write_temp_file", bytes, {
      headers: { "x-file-name": encodeURIComponent(name) },
    }),
  openPath: (path) => invoke("open_file", { path }),
  revealPath: (path) => invoke("reveal_file", { path }),
  pickFiles: async () => {
    const paths = await invoke<string[]>("pick_files");
    return (await Promise.all(paths.map(statDroppedFile))).filter((f): f is PickedFile => !!f);
  },
  openWith: (path) => invoke("open_with", { path }),
  onFileDrop: (handlers) => {
    const stop = getCurrentWebview().onDragDropEvent(({ payload }) => {
      const mine = () =>
        "position" in payload && acceptsDrop(handlers.zone, zoneAt(payload.position));
      const DRAG: Record<string, () => void> = {
        enter: () => handlers.onHover(mine()),
        over: () => handlers.onHover(mine()),
        leave: () => handlers.onHover(false),
        drop: () => {
          handlers.onHover(false);
          // Cada arquivo solto só pode ser lido uma vez: quem não é o destino nem lê.
          if (!mine()) return;
          const paths = "paths" in payload ? payload.paths : [];
          void Promise.all(paths.map(statDroppedFile)).then((files) =>
            handlers.onDrop(files.filter((f): f is PickedFile => !!f)),
          );
        },
      };
      DRAG[payload.type]?.();
    });
    return () => void stop.then((unlisten) => unlisten());
  },
  // Recusa do escopo (capabilities) ou falha do sistema vão para o log: antes o clique sumia calado.
  openUrl: (url) =>
    openUrl(url).catch((error: unknown) =>
      invoke("write_log", { tag: "LINK", line: `não abriu ${url}: ${String(error)}` }),
    ),
  saveAs: async (path, name) => {
    const to = await save({ defaultPath: name });
    if (!to) return false;
    await invoke("copy_file", { from: path, to });
    return true;
  },
  spellCheck: (words) => invoke<Record<string, string[]>>("spell_check", { words }),
  isAutostartEnabled: () => isEnabled(),
  setAutostart: (enabled) => (enabled ? enable() : disable()),
  appVersion: () => getVersion(),
  checkUpdate: async () => {
    const update = await check();
    if (!update) return undefined;
    return {
      version: update.version,
      ...(update.body ? { notes: update.body } : {}),
      downloadAndInstall: (onEvent) => update.downloadAndInstall(onEvent),
    };
  },
  relaunch: () => relaunch(),
  writeLog: (tag, line) => invoke("write_log", { tag, line }),
  linkPreview: (url) => invoke<LinkPreview>("link_preview", { url }),
  pickSparkTranscripts: async (account) =>
    (await invoke<SparkTranscriptFile[] | null>("pick_spark_transcripts", { account })) ??
    undefined,
  downloadFolder: () => invoke<DownloadFolder>("download_folder"),
  pickDownloadFolder: async () =>
    (await invoke<DownloadFolder | null>("pick_download_folder")) ?? undefined,
  resetDownloadFolder: () => invoke<DownloadFolder>("reset_download_folder"),
});

const isSparkCandidate = (file: File) =>
  /\.xml$/i.test(file.name) && !/_current\.xml$/i.test(file.name);

/** No navegador: o seletor de pasta do HTML (`webkitdirectory`), lido na própria página. */
const pickFolderInBrowser = () =>
  new Promise<SparkTranscriptFile[] | undefined>((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: true });
    input.setAttribute("webkitdirectory", "");
    input.addEventListener("cancel", () => resolve(undefined));
    input.addEventListener("change", () => {
      const files = [...(input.files ?? [])].filter(isSparkCandidate);
      void Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))).then(
        resolve,
      );
    });
    input.click();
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
    os: currentOs,
    getIdleSeconds: async () => Math.floor((Date.now() - lastActivity) / 1000),
    savePassword: async () => {},
    loadPassword: async () => undefined,
    deletePassword: async () => {},
    notify: async (title, body, target = "") => {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const notification = new Notification(title, { body });
      notification.onclick = () => {
        window.focus();
        window.dispatchEvent(new CustomEvent(NOTIFICATION_CLICK_EVENT, { detail: target }));
      };
    },
    onNotificationClick: (handler) =>
      window.addEventListener(NOTIFICATION_CLICK_EVENT, (event) =>
        handler((event as CustomEvent<string>).detail),
      ),
    bringToFront: async () => window.focus(),
    setUnreadBadge: async () => {},
    setWindowTheme: async () => {},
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
    thumbnailUrl: async (path) => path,
    writeTempFile: async (name) => name,
    openPath: async () => {},
    revealPath: async () => {},
    openWith: async () => {},
    pickFiles: () => undefined,
    // No navegador o arrastar chega pelo HTML (tratado na própria tela).
    onFileDrop: () => () => {},
    openUrl: async (url) => void window.open(url, "_blank", "noopener"),
    saveAs: async () => false,
    spellCheck: async () => ({}),
    isAutostartEnabled: async () => false,
    setAutostart: async () => {},
    appVersion: async () => undefined,
    checkUpdate: async () => undefined,
    relaunch: async () => window.location.reload(),
    writeLog: async (tag, line) => console.info(`[${tag}] ${line}`),
    linkPreview: async () => undefined,
    pickSparkTranscripts: pickFolderInBrowser,
    // No navegador quem decide é o próprio navegador.
    downloadFolder: async () => undefined,
    pickDownloadFolder: async () => undefined,
    resetDownloadFolder: async () => undefined,
  };
};

export const platform: Platform = isTauri() ? createTauriPlatform() : createBrowserPlatform();
