/**
 * Histórico gravado pelo Spark (`<home>/user/<conta>/transcripts/<contato>.xml`). Formato do
 * `ChatTranscripts.java`: `<message>` com `<to>`, `<from>`, `<body>` (escapado) e `<date>` no
 * `yyyy-MM-dd HH:mm:ss.S z` ("2022-12-12 16:11:19.488 BRT"; o `S` não completa com zero).
 *
 * Lido por expressão e não por parser de XML: o Spark acrescenta no fim do arquivo reescrevendo o
 * fechamento, e um arquivo interrompido no meio não pode perder o resto.
 *
 * O nome do arquivo é o CONTATO, não o dono: um arquivo copiado da máquina de outra pessoa
 * (`marcos@….xml` vindo do Spark de outra pessoa) é a conversa com o dono do Spark.
 */
import { decodeIncomingBody } from "@core/dino/dinoContent";
import { bareJid } from "@core/xmpp/jid";
import type { ChatMessage, Direction } from "@core/xmpp/stanzas/message";

export interface SparkTranscriptFile {
  name: string;
  text: string;
}

interface SparkEntry {
  to: string;
  from: string;
  body: string;
  date: string;
}

const ENTRY_PATTERN =
  /<message>\s*<to>([\s\S]*?)<\/to>\s*<from>([\s\S]*?)<\/from>\s*<body>([\s\S]*?)<\/body>\s*<date>([\s\S]*?)<\/date>\s*<\/message>/g;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const decodeEntity = (whole: string, name: string) => {
  if (name.startsWith("#x")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
  if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
  return ENTITIES[name] ?? whole;
};

const unescapeXml = (text: string) => text.replaceAll(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, decodeEntity);

const readEntries = (text: string): SparkEntry[] =>
  [...text.matchAll(ENTRY_PATTERN)].map(([, to = "", from = "", body = "", date = ""]) => ({
    to: unescapeXml(to.trim()),
    from: unescapeXml(from.trim()),
    body: unescapeXml(body),
    date: date.trim(),
  }));

/** Fusos que o Java escreve por sigla, em minutos. Sigla desconhecida: hora local. */
const ZONE_OFFSETS: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  BRT: -180,
  BRST: -120,
  AMT: -240,
  AMST: -180,
  ACT: -300,
  FNT: -120,
};

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d+))? ?(.*)$/;
const GMT_OFFSET_PATTERN = /^(?:GMT|UTC)([+-])(\d{1,2}):?(\d{2})?$/;

const offsetOfZone = (zone: string): number | undefined => {
  const named = ZONE_OFFSETS[zone];
  if (named !== undefined) return named;
  const [, sign, hours = "0", minutes = "0"] = GMT_OFFSET_PATTERN.exec(zone) ?? [];
  if (!sign) return undefined;
  const total = Number(hours) * 60 + Number(minutes);
  return sign === "-" ? -total : total;
};

export const parseSparkDate = (date: string): number | undefined => {
  const match = DATE_PATTERN.exec(date);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, millis = "0", zone = ""] = match;
  const parts = [year, month, day, hour, minute, second].map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [y, mo, d, h, mi, s] = parts;
  const ms = Number(millis);
  const offset = offsetOfZone(zone.trim());
  if (offset === undefined) return new Date(y, mo - 1, d, h, mi, s, ms).getTime();
  return Date.UTC(y, mo - 1, d, h, mi, s, ms) - offset * 60_000;
};

/** Aviso que o Spark grava para si mesmo (transferência de arquivo): `<to>` é um nome, não JID. */
const isJid = (value: string) => value.includes("@") && !value.includes(" ");

/** `marcos%40dominio.xml` e o `_current.xml` (só as últimas 20) apontam para o mesmo contato. */
export const contactOfFileName = (name: string) => {
  const base = name.replace(/^.*[\\/]/, "").replace(/(_current)?\.xml$/i, "");
  try {
    return bareJid(decodeURIComponent(base)).toLowerCase();
  } catch {
    return bareJid(base).toLowerCase();
  }
};

const bareOf = (jid: string) => bareJid(jid).toLowerCase();

/** O mais frequente entre os participantes que não sou eu: o dono do Spark de onde veio o arquivo. */
const mostFrequentPeer = (entries: readonly SparkEntry[], me: string) => {
  const counts = new Map<string, number>();
  entries
    .flatMap((e) => [e.to, e.from])
    .filter(isJid)
    .map(bareOf)
    .filter((jid) => jid !== me)
    .forEach((jid) => counts.set(jid, (counts.get(jid) ?? 0) + 1));
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
};

const resolvePeer = (fileName: string, entries: readonly SparkEntry[], me: string) => {
  const contact = contactOfFileName(fileName);
  return contact === me ? mostFrequentPeer(entries, me) : contact;
};

interface Placement {
  direction: Direction;
  mass: boolean;
}

/**
 * Quem mandou para quem. Mensagem em massa do Spark grava no `<from>` um texto ("Fulano - envio
 * de mensagem em massa"), sem JID: vale o `<to>`.
 */
const placeEntry = (entry: SparkEntry, me: string, peer: string): Placement | undefined => {
  if (!isJid(entry.to)) return undefined;
  const to = bareOf(entry.to);
  const participants = new Set([me, peer]);
  if (!participants.has(to)) return undefined;
  if (!isJid(entry.from)) return { direction: to === me ? "in" : "out", mass: true };
  const from = bareOf(entry.from);
  if (!participants.has(from) || from === to) return undefined;
  return { direction: from === me ? "out" : "in", mass: false };
};

/** FNV-1a: o mesmo registro importado de novo cai no mesmo id e não duplica. */
const hashOf = (text: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

const toMessage = async (
  entry: SparkEntry,
  placement: Placement,
  { me, peer, timestamp }: { me: string; peer: string; timestamp: number },
): Promise<ChatMessage> => {
  const decoded = await decodeIncomingBody(entry.body);
  const key = `${peer}|${timestamp}|${placement.direction}|${entry.body}`;
  return {
    id: `spark-${hashOf(key)}-${timestamp.toString(36)}`,
    conversationId: peer,
    from: placement.direction === "out" ? me : peer,
    direction: placement.direction,
    type: "chat",
    timestamp,
    content: decoded.content,
    encrypted: decoded.encrypted,
    importedFrom: "spark",
    ...(placement.mass ? { mass: true } : {}),
  };
};

/** Mensagens do arquivo que são conversa minha com o contato, já decifradas. */
export const parseSparkTranscript = async (
  file: SparkTranscriptFile,
  account: string,
): Promise<ChatMessage[]> => {
  const me = bareOf(account);
  const entries = readEntries(file.text).filter((e) => e.body.trim());
  const peer = resolvePeer(file.name, entries, me);
  if (!peer || peer === me) return [];
  const messages = await Promise.all(
    entries.map((entry) => {
      const placement = placeEntry(entry, me, peer);
      const timestamp = parseSparkDate(entry.date);
      if (!placement || timestamp === undefined) return undefined;
      return toMessage(entry, placement, { me, peer, timestamp });
    }),
  );
  return messages.filter((m): m is ChatMessage => !!m);
};
