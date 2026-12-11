/**
 * Quem usa os recursos restritos (decisão do dono): criptografia, WhatsApp e Telegram.
 * Lista única: o cadeado e as abas leem daqui.
 */
import type { ExternalProvider } from "@core/sidecar/sidecarTypes";

const PRIVILEGED_USERS = new Set([
  "marcos@example.com",
  "veronica@example.com",
  "camila@example.com",
]);

export const isPrivilegedUser = (jid: string) =>
  PRIVILEGED_USERS.has((jid.split("/")[0] ?? "").toLowerCase());

const PROVIDER_ACCESS: Record<ExternalProvider, (me: string) => boolean> = {
  whatsapp: isPrivilegedUser,
  telegram: isPrivilegedUser,
};

export const canUseProvider = (provider: ExternalProvider, me: string) =>
  PROVIDER_ACCESS[provider](me);
