/**
 * O processo do sidecar (WhatsApp e Telegram). Sobe junto com o app, com os dois providers
 * ligados; cada um só conecta quando o usuário pede. As credenciais do Telegram vão por variável
 * de ambiente, então trocá-las reinicia o processo.
 */
import { isTauri } from "@tauri-apps/api/core";
import { appDataDir, join } from "@tauri-apps/api/path";
import { Command, type Child } from "@tauri-apps/plugin-shell";
import { createSidecarClient, type SidecarClient } from "@core/sidecar/sidecarClient";

export interface TelegramApi {
  apiId: string;
  apiHash: string;
}

let child: Child | undefined;
let client: SidecarClient | undefined;

export const getSidecar = () => client;

const SIDECAR_MEMORY_LIMIT = "48MiB";

const STOPPED_MESSAGE = "O serviço de WhatsApp e Telegram parou. Abra o app de novo.";

export const startSidecar = async ({
  telegram,
  onClose,
}: {
  telegram?: TelegramApi;
  onClose: () => void;
}) => {
  if (!isTauri()) return undefined;
  await stopSidecar();
  const dataDir = await join(await appDataDir(), "sidecar");
  const env: Record<string, string> = {
    // O Go segura memória livre por padrão; o teto faz ele devolver ao sistema (eram ~43 MB alocados).
    GOMEMLIMIT: SIDECAR_MEMORY_LIMIT,
    ...(telegram ? { TELEGRAM_API_ID: telegram.apiId, TELEGRAM_API_HASH: telegram.apiHash } : {}),
  };
  const command = Command.sidecar(
    "binaries/fagulha-sidecar",
    ["--data-dir", dataDir, "--whatsapp", "--telegram"],
    { env },
  );

  let deliver: (chunk: string) => void = () => {};
  // O plugin entrega o stdout linha a linha SEM a quebra: devolvemos a quebra para o cliente montar as linhas.
  command.stdout.on("data", (line) => deliver(`${line}\n`));
  command.stderr.on("data", (line) => console.debug("[SIDECAR]", line));
  command.on("close", () => {
    client?.failAll(STOPPED_MESSAGE);
    child = undefined;
    client = undefined;
    onClose();
  });

  child = await command.spawn();
  const spawned = child;
  client = createSidecarClient({
    write: (line) => spawned.write(line),
    onOutput: (callback) => void (deliver = callback),
  });
  return client;
};

export const stopSidecar = async () => {
  const current = child;
  child = undefined;
  client = undefined;
  await current?.kill().catch(() => undefined);
};
