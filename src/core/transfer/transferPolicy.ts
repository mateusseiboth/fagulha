/** Regras de arquivo: aceite automático, a quem oferecer primeiro e tamanho legível. */
import { detectClientFamily, type ClientFamily } from "@core/encryption/encryptionPolicy";
import type { ResourcePresence } from "@core/chat/contacts";

/**
 * Todo arquivo entra sem perguntar. O recebido vai direto para o disco (pelo Rust), então o teto
 * é só uma trava contra tamanho absurdo anunciado na oferta (1 TB).
 */
export const AUTO_ACCEPT_MAX_BYTES = 1024 ** 4;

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

/** Acima disso o caminho lento (IBB, uns poucos MB por minuto) pede confirmação antes. */
export const SLOW_PATH_WARN_BYTES = 20 * 1024 * 1024;

export const isSlowPathTooLarge = ({ size }: { size: number }) => size > SLOW_PATH_WARN_BYTES;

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
