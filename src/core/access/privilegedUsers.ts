/**
 * Quem usa os recursos restritos: criptografia, WhatsApp e Telegram. A lista vem do build.
 * Lista única: o cadeado e as abas leem daqui.
 */
import { buildConfig } from "@core/build/buildConfig";
import type { ExternalProvider } from "@core/sidecar/sidecarTypes";

const PRIVILEGED_USERS = new Set(buildConfig.restrictedUsers);

export const isPrivilegedUser = (jid: string) =>
  PRIVILEGED_USERS.has((jid.split("/")[0] ?? "").toLowerCase());

const PROVIDER_ACCESS: Record<ExternalProvider, (me: string) => boolean> = {
  whatsapp: isPrivilegedUser,
  telegram: isPrivilegedUser,
};

export const canUseProvider = (provider: ExternalProvider, me: string) =>
  PROVIDER_ACCESS[provider](me);
