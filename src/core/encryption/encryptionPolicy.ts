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

/**
 * Só estes usam e oferecem o cadeado (decisão do dono). Os demais mandam tudo aberto e nem veem a
 * opção; continuam DECIFRANDO o que recebem, senão não leriam o que estes mandam.
 */
const CRYPTO_USERS = new Set([
  "marcos@example.com",
  "veronica@example.com",
  "camila@example.com",
]);

export const isCryptoUser = (jid: string) =>
  CRYPTO_USERS.has((jid.split("/")[0] ?? "").toLowerCase());

const canAllDecrypt = (clients: readonly ClientFamily[]) =>
  clients.length > 0 && clients.every((c) => DECRYPTING_FAMILIES.has(c));

type AutoRule = (clients: readonly ClientFamily[], peer: string) => boolean;

const AUTO_RULES: Record<ConversationKind, AutoRule> = {
  // Automático cifra só entre quem usa criptografia.
  direct: (clients, peer) => isCryptoUser(peer) && canAllDecrypt(clients),
  // Na sala não dá para saber quem vai ler (entra gente depois e lê pelo histórico).
  group: () => false,
};

const LOCK_RULES: Record<
  LockSetting,
  (kind: ConversationKind, clients: readonly ClientFamily[], peer: string) => boolean
> = {
  encrypted: () => true,
  plain: () => false,
  auto: (kind, clients, peer) => AUTO_RULES[kind](clients, peer),
};

export const resolveEncryption = (input: {
  lock: LockSetting;
  kind: ConversationKind;
  clients: readonly ClientFamily[];
  /** Eu: quem não usa criptografia manda sempre aberto, mesmo com cadeado guardado. */
  me: string;
  peer: string;
}) => isCryptoUser(input.me) && LOCK_RULES[input.lock](input.kind, input.clients, input.peer);

export const groupRecipientsByEncryption = (
  recipients: ReadonlyArray<{ jid: string; clients: readonly ClientFamily[] }>,
  me: string,
) => {
  const isEncrypted = (r: { jid: string; clients: readonly ClientFamily[] }) =>
    isCryptoUser(me) && isCryptoUser(r.jid) && canAllDecrypt(r.clients);
  return {
    encrypted: recipients.filter(isEncrypted).map((r) => r.jid),
    plain: recipients.filter((r) => !isEncrypted(r)).map((r) => r.jid),
  };
};

/** Ordem do selo na foto: o cliente mais completo que a pessoa está usando. */
const BADGE_ORDER = [ClientFamily.FAGULHA, ClientFamily.DINO, ClientFamily.SPARK] as const;

/** Programa que aparece no selo da foto. Cliente desconhecido não ganha selo. */
export const primaryClient = (clients: readonly ClientFamily[]) =>
  BADGE_ORDER.find((family) => clients.includes(family));
