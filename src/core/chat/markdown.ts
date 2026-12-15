/**
 * Plugins do markdown das mensagens (GFM completo: tabela, tachado, tarefas, links soltos) com os
 * ajustes de chat: quebra de linha vale como quebra, recuo não vira bloco de código e `||texto||`
 * vira spoiler. HTML do remetente é aceito, mas passa pelo sanitizador: nada de script, `on*=`,
 * `javascript:` nem `style`. Puro, sem React.
 */
import type { Data, Parent, PhrasingContent, Root, Text } from "mdast";
import remarkBreaks from "remark-breaks";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type {} from "remark-parse";
import type { PluggableList, Processor } from "unified";
import { visit } from "unist-util-visit";

export interface Spoiler extends Parent {
  type: "spoiler";
  children: PhrasingContent[];
}

declare module "mdast" {
  interface PhrasingContentMap {
    spoiler: Spoiler;
  }
  interface RootContentMap {
    spoiler: Spoiler;
  }
}

/** Elemento HTML que o spoiler vira; a tela troca pelo componente que revela no clique. */
export const SPOILER_ELEMENT = "mark";
const SPOILER_MARKER = "||";
const MARK = Symbol("spoiler");
type Piece = PhrasingContent | typeof MARK;

interface Fold {
  out: PhrasingContent[];
  open?: PhrasingContent[];
}

const textOf = (value: string): Text => ({ type: "text", value });

const spoilerOf = (children: PhrasingContent[]): Spoiler => ({
  type: "spoiler",
  children,
  data: { hName: SPOILER_ELEMENT } as Data,
});

const markBefore = (i: number): Piece[] => (i > 0 ? [MARK] : []);

const splitText = (node: Text): Piece[] =>
  node.value
    .split(SPOILER_MARKER)
    .flatMap((value, i) => [...markBefore(i), ...(value ? [textOf(value)] : [])]);

const piecesOf = (node: PhrasingContent): Piece[] =>
  node.type === "text" ? splitText(node) : [node];

const toggleSpoiler = ({ out, open }: Fold): Fold =>
  open ? { out: [...out, spoilerOf(open)] } : { out, open: [] };

const append = ({ out, open }: Fold, node: PhrasingContent): Fold =>
  open ? { out, open: [...open, node] } : { out: [...out, node] };

const step = (fold: Fold, piece: Piece) =>
  piece === MARK ? toggleSpoiler(fold) : append(fold, piece);

/** Marcador sem par continua sendo texto. */
const finish = ({ out, open }: Fold) => (open ? [...out, textOf(SPOILER_MARKER), ...open] : out);

const wrapSpoilers = (children: PhrasingContent[]) =>
  finish(children.flatMap(piecesOf).reduce(step, { out: [] }));

/** Onde o texto é corrido; dentro de código o `||` fica como está. */
const PHRASING_PARENTS = new Set([
  "paragraph",
  "heading",
  "tableCell",
  "emphasis",
  "strong",
  "delete",
  "link",
]);

const hasSpoilerMarker = (node: Parent) =>
  PHRASING_PARENTS.has(node.type) &&
  node.children.some((child) => child.type === "text" && child.value.includes(SPOILER_MARKER));

export const remarkSpoiler = () => (tree: Root) => {
  visit(tree, (node) => {
    if (!("children" in node) || !hasSpoilerMarker(node)) return;
    node.children = wrapSpoilers(node.children as PhrasingContent[]);
  });
};

/** Texto colado com recuo continua texto: bloco de código só com crases, como no Dino. */
export function remarkWithoutIndentedCode(this: Processor) {
  const data = this.data();
  data.micromarkExtensions = [
    ...(data.micromarkExtensions ?? []),
    { disable: { null: ["codeIndented"] } },
  ];
}

export const MARKDOWN_PLUGINS: PluggableList = [
  // "~10 min" não pode riscar o texto: tachado só com "~~".
  [remarkGfm, { singleTilde: false }],
  remarkBreaks,
  remarkWithoutIndentedCode,
  remarkSpoiler,
];

/**
 * O esquema do GitHub (sem script, sem atributo de evento, link só http/https/mailto/xmpp) mais o
 * elemento do spoiler e o sublinhado. `style` sai com o conteúdo, senão o CSS apareceria como texto.
 */
const SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), SPOILER_ELEMENT, "u"],
  strip: [...(defaultSchema.strip ?? []), "style"],
};

/** O HTML vira elemento (`rehypeRaw`) e só então é limpo: a ordem importa. */
export const REHYPE_PLUGINS: PluggableList = [rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]];

const TABLE_ROW = /^\s*\|/;

/** Linha de alinhamento da tabela (`| :--- | ---: |`): só `|`, `:`, `-` e espaço, com `|`. */
const isTableDelimiter = (line: string) =>
  line.includes("|") && line.includes("-") && /^[\s|:-]+$/.test(line);

const startsTable = (lines: string[], i: number) =>
  TABLE_ROW.test(lines[i] ?? "") && isTableDelimiter(lines[i + 1] ?? "");

const needsGapBefore = (lines: string[], i: number) =>
  startsTable(lines, i) &&
  i > 0 &&
  (lines[i - 1] ?? "").trim() !== "" &&
  !TABLE_ROW.test(lines[i - 1] ?? "");

/**
 * Tabela colada na linha de cima (sem linha em branco) vira continuação do parágrafo ou do item
 * de lista e aparece como texto. No chat ninguém lembra da linha em branco: ela entra sozinha.
 */
const separateTables = (text: string) => {
  const lines = text.split("\n");
  return lines.map((line, i) => (needsGapBefore(lines, i) ? `\n${line}` : line)).join("\n");
};

/** Código inline (fica como está) ou `*` entre dois algarismos. */
const CODE_OR_DIGIT_ASTERISK = /(`+)[\s\S]*?\1|(?<=\d)\*(?=\d)/g;

/**
 * Conta como `2*3*4` é multiplicação, não itálico: o `*` entre algarismos sai escapado. Dentro de
 * código inline o texto não muda, senão a barra apareceria.
 */
export const escapeDigitAsterisks = (text: string) =>
  text.replace(CODE_OR_DIGIT_ASTERISK, (match, ticks?: string) => (ticks ? match : "\\*"));

/** Ajustes de chat aplicados ao texto antes do markdown. */
export const prepareMarkdown = (text: string) => escapeDigitAsterisks(separateTables(text));

/** Prévia (lista lateral, notificação) não pode entregar o spoiler. */
export const hideSpoilers = (text: string) => text.replace(/\|\|[^|\n]+\|\|/g, "[spoiler]");
