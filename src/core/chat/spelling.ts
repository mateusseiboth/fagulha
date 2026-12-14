/**
 * Corretor do campo de mensagem: o que conferir, quando acentuar sozinho e o que sublinhar.
 * Quem diz se a palavra existe é o dicionário pt_BR no Rust; aqui só regra pura.
 */
export interface WordAt {
  word: string;
  start: number;
  end: number;
}

export interface SpellSegment {
  text: string;
  wrong: boolean;
  start: number;
}

/** Trechos que não são texto corrido: bloco e trecho de código, link, e-mail, menção, comando. */
const SKIPPED_ZONES: readonly RegExp[] = [
  /```[\s\S]*?(```|$)/g,
  /`[^`\n]*`/g,
  /\b(?:https?:\/\/|www\.)\S+/gi,
  /\S+@\S+\.\S+/g,
  /(^|\s)[@/]\S+/g,
];

const WORD = /\p{L}[\p{L}\p{M}'’-]*\p{L}|\p{L}/gu;

/** Em ordem: cada trecho achado vira espaço antes do próximo (crase de bloco não vira crase solta). */
const blankSkipped = (text: string) =>
  SKIPPED_ZONES.reduce(
    (current, zone) => current.replace(zone, (match) => " ".repeat(match.length)),
    text,
  );

export const wordsOf = (text: string): WordAt[] =>
  [...blankSkipped(text).matchAll(WORD)].map((m) => ({
    word: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));

/** Abreviações de conversa: ninguém quer ver "vc" sublinhado. */
const CHAT_WORDS = new Set([
  "vc",
  "vcs",
  "pq",
  "pqp",
  "tb",
  "tbm",
  "blz",
  "obg",
  "msg",
  "msgs",
  "td",
  "tds",
  "hj",
  "q",
  "cmg",
  "ctz",
  "flw",
  "vlw",
  "mt",
  "mto",
  "mta",
  "qdo",
  "qnd",
  "qto",
  "add",
  "pfv",
  "pfvr",
  "sdds",
  "sdd",
  "ok",
  "oks",
  "tmj",
  "bjs",
  "bj",
  "abs",
  "att",
  "dps",
  "agr",
  "nd",
  "ngm",
  "cel",
  "fds",
  "sqn",
  "tlgd",
  "aff",
  "ops",
  "opa",
  "eita",
  "uai",
  "oxe",
  "oxi",
  "vish",
]);

const LAUGHTER = /^(?:k{2,}|(?:ha)+h?|(?:he)+h?|(?:hi)+|(?:hu)+|(?:rs)+)$/i;

export const isCheckable = (word: string) =>
  word.length >= 2 &&
  !/\d/.test(word) &&
  word !== word.toLocaleUpperCase("pt-BR") &&
  !/\p{Ll}\p{Lu}/u.test(word) &&
  !CHAT_WORDS.has(word.toLocaleLowerCase("pt-BR")) &&
  !LAUGHTER.test(word);

const withoutAccents = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

const withCaseOf = (model: string, word: string) =>
  model[0] === model[0]?.toLocaleUpperCase("pt-BR")
    ? word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1)
    : word;

/**
 * Correção que pode entrar sozinha: a única sugestão que é a mesma palavra, só com acento
 * ("nao" vira "não"). Mais de uma ("ja": "já" ou "jã") fica para a pessoa escolher.
 */
export const accentFixOf = (word: string, suggestions: readonly string[]) => {
  const bare = withoutAccents(word);
  const same = [
    ...new Set(
      suggestions
        .filter((s) => s !== word && withoutAccents(s) === bare)
        .map((s) => s.toLowerCase()),
    ),
  ];
  const [only] = same;
  if (same.length !== 1 || !only) return undefined;
  return withCaseOf(word, only);
};

const BOUNDARY = /[\s.,;:!?)\]}"»]/u;

/** A palavra que acabou de terminar: um único caractere de pausa digitado logo depois dela. */
export const typedWordBefore = (
  previous: string,
  next: string,
  caret: number,
): WordAt | undefined => {
  if (next.length !== previous.length + 1 || caret < 1) return undefined;
  if (!BOUNDARY.test(next.charAt(caret - 1))) return undefined;
  if (next.slice(0, caret - 1) + next.slice(caret) !== previous) return undefined;
  return wordsOf(next.slice(0, caret - 1)).find((w) => w.end === caret - 1);
};

/** Pedaços do texto na ordem, com as palavras erradas marcadas (para o sublinhado). */
export const markMisspelled = (text: string, wrong: ReadonlySet<string>): SpellSegment[] => {
  const segments: SpellSegment[] = [];
  let cursor = 0;
  wordsOf(text)
    .filter((w) => wrong.has(w.word))
    .forEach((w) => {
      if (w.start > cursor)
        segments.push({ text: text.slice(cursor, w.start), wrong: false, start: cursor });
      segments.push({ text: w.word, wrong: true, start: w.start });
      cursor = w.end;
    });
  if (cursor < text.length)
    segments.push({ text: text.slice(cursor), wrong: false, start: cursor });
  return segments;
};
