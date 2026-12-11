/**
 * Cadeado da conversa: decide se o envio sai em `dinoenc:v2` ou aberto.
 *
 * Só Dino custom e Fagulha decifram. Mensagem para o JID sem recurso chega em TODAS as sessões
 * do contato, então basta uma sessão em outro cliente (Spark) para o envio ir aberto.
 * A escolha manual do usuário vence a automática.
 */
export const ClientFamily = {
  DINO: "dino",
  FAGULHA: "fagulha",
  SPARK: "spark",
  OTHER: "other",
} as const;
export type ClientFamily = (typeof ClientFamily)[keyof typeof ClientFamily];

export const LockSetting = { AUTO: "auto", ENCRYPTED: "encrypted", PLAIN: "plain" } as const;
export type LockSetting = (typeof LockSetting)[keyof typeof LockSetting];

export type ConversationKind = "direct" | "group";

export const FAGULHA_CAPS_NODE = "https://github.com/mateusseiboth/fagulha";

const FAMILY_MARKERS: ReadonlyArray<readonly [ClientFamily, readonly string[]]> = [
  [ClientFamily.FAGULHA, ["fagulha"]],
  [ClientFamily.DINO, ["dino"]],
  [ClientFamily.SPARK, ["spark", "smack"]],
];

const DECRYPTING_FAMILIES = new Set<ClientFamily>([ClientFamily.DINO, ClientFamily.FAGULHA]);

export const detectClientFamily = (info: {
  capsNode?: string;
  versionName?: string;
}): ClientFamily => {
  const haystack = `${info.capsNode ?? ""} ${info.versionName ?? ""}`.toLowerCase();
  const match = FAMILY_MARKERS.find(([, markers]) => markers.some((m) => haystack.includes(m)));
  return match?.[0] ?? ClientFamily.OTHER;
};

const canAllDecrypt = (clients: readonly ClientFamily[]) =>
  clients.length > 0 && clients.every((c) => DECRYPTING_FAMILIES.has(c));

type AutoRule = (clients: readonly ClientFamily[]) => boolean;

const AUTO_RULES: Record<ConversationKind, AutoRule> = {
  direct: canAllDecrypt,
  // Na sala não dá para saber quem vai ler (entra gente depois e lê pelo histórico).
  group: () => false,
};

const LOCK_RULES: Record<
  LockSetting,
  (kind: ConversationKind, clients: readonly ClientFamily[]) => boolean
> = {
  encrypted: () => true,
  plain: () => false,
  auto: (kind, clients) => AUTO_RULES[kind](clients),
};

export const resolveEncryption = (input: {
  lock: LockSetting;
  kind: ConversationKind;
  clients: readonly ClientFamily[];
}) => LOCK_RULES[input.lock](input.kind, input.clients);

export const groupRecipientsByEncryption = (
  recipients: ReadonlyArray<{ jid: string; clients: readonly ClientFamily[] }>,
) => ({
  encrypted: recipients.filter((r) => canAllDecrypt(r.clients)).map((r) => r.jid),
  plain: recipients.filter((r) => !canAllDecrypt(r.clients)).map((r) => r.jid),
});

/** Ordem do selo na foto: o cliente mais completo que a pessoa está usando. */
const BADGE_ORDER = [ClientFamily.FAGULHA, ClientFamily.DINO, ClientFamily.SPARK] as const;

/** Programa que aparece no selo da foto. Cliente desconhecido não ganha selo. */
export const primaryClient = (clients: readonly ClientFamily[]) =>
  BADGE_ORDER.find((family) => clients.includes(family));
