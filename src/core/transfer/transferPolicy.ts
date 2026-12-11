/** Regras de arquivo: aceite automático, a quem oferecer primeiro e tamanho legível. */
import { detectClientFamily, type ClientFamily } from "@core/encryption/encryptionPolicy";
import type { ResourcePresence } from "@core/chat/contacts";

/**
 * Todo arquivo entra sem perguntar. O teto existe porque o IBB monta o arquivo inteiro na
 * memória antes de gravar: acima disso o app inteiro ficaria em risco.
 */
export const AUTO_ACCEPT_MAX_BYTES = 2 * 1024 * 1024 * 1024;

export const shouldAutoAccept = ({ size }: { size: number }) => size <= AUTO_ACCEPT_MAX_BYTES;

/** Quem com certeza fala SI + IBB vem primeiro; cliente desconhecido fica por último. */
const FAMILY_ORDER: Record<ClientFamily, number> = { fagulha: 0, dino: 1, spark: 2, other: 3 };

export const orderResourcesForFiles = (jid: string, resources: Record<string, ResourcePresence>) =>
  Object.entries(resources)
    .filter(([, p]) => p.show !== "offline")
    .toSorted(
      ([, a], [, b]) => FAMILY_ORDER[detectClientFamily(a)] - FAMILY_ORDER[detectClientFamily(b)],
    )
    .map(([resource]) => `${jid}/${resource}`);

const UNITS = ["B", "KB", "MB", "GB"] as const;
const numberFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const formatBytes = (bytes: number) => {
  const exponent = Math.min(
    Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)),
    UNITS.length - 1,
  );
  return `${numberFormat.format(bytes / 1024 ** exponent)} ${UNITS[exponent]}`;
};

/**
 * O que eu envio NÃO é copiado: arquivo que já existe no disco fica registrado pelo caminho
 * original. Só o que foi colado da área de transferência (print, imagem copiada) não tem
 * arquivo, e aí ele é criado em Downloads/Fagulha/Enviados.
 */
export const whereToKeepSent = ({ path }: { path?: string }): "original" | "copy" =>
  path ? "original" : "copy";
