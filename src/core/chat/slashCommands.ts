/**
 * Menu do "/" no campo de mensagem: cada comando insere um trecho de markdown e deixa selecionado
 * o texto de exemplo, para sair digitando por cima. Puro, sem React.
 */

/** Bloco (título, lista, tabela) começa em linha própria; inline entra onde o "/" estava. */
type Placement = "inline" | "block";

export interface SlashCommand {
  id: string;
  label: string;
  /** Como fica no texto, mostrado ao lado do nome no menu. */
  hint: string;
  keywords: string[];
  placement: Placement;
  before: string;
  placeholder: string;
  after: string;
}

export interface SlashQuery {
  /** Posição do "/" no texto. */
  start: number;
  query: string;
}

export interface TextEdit {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

const TABLE_REST = " | Coluna 2 |\n| --- | --- |\n|  |  |";

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: "h1",
    label: "Título",
    hint: "# Título",
    keywords: ["h1", "heading", "cabecalho"],
    placement: "block",
    before: "# ",
    placeholder: "Título",
    after: "",
  },
  {
    id: "h2",
    label: "Subtítulo",
    hint: "## Subtítulo",
    keywords: ["h2", "heading"],
    placement: "block",
    before: "## ",
    placeholder: "Subtítulo",
    after: "",
  },
  {
    id: "h3",
    label: "Seção",
    hint: "### Seção",
    keywords: ["h3", "heading", "topico"],
    placement: "block",
    before: "### ",
    placeholder: "Seção",
    after: "",
  },
  {
    id: "bold",
    label: "Negrito",
    hint: "**texto**",
    keywords: ["bold", "forte", "b"],
    placement: "inline",
    before: "**",
    placeholder: "texto",
    after: "**",
  },
  {
    id: "italic",
    label: "Itálico",
    hint: "*texto*",
    keywords: ["italic", "enfase", "i"],
    placement: "inline",
    before: "*",
    placeholder: "texto",
    after: "*",
  },
  {
    id: "strike",
    label: "Tachado",
    hint: "~~texto~~",
    keywords: ["riscado", "strike", "strikethrough"],
    placement: "inline",
    before: "~~",
    placeholder: "texto",
    after: "~~",
  },
  {
    id: "spoiler",
    label: "Spoiler",
    hint: "||segredo||",
    keywords: ["oculto", "esconder", "segredo"],
    placement: "inline",
    before: "||",
    placeholder: "segredo",
    after: "||",
  },
  {
    id: "code",
    label: "Código",
    hint: "`código`",
    keywords: ["code", "inline", "mono"],
    placement: "inline",
    before: "`",
    placeholder: "código",
    after: "`",
  },
  {
    id: "codeblock",
    label: "Bloco de código",
    hint: "```",
    keywords: ["code", "codeblock", "pre"],
    placement: "block",
    before: "```\n",
    placeholder: "código",
    after: "\n```",
  },
  {
    id: "link",
    label: "Link",
    hint: "[texto](url)",
    keywords: ["url", "endereco", "href"],
    placement: "inline",
    before: "[",
    placeholder: "texto",
    after: "](https://)",
  },
  {
    id: "quote",
    label: "Citação",
    hint: "> citação",
    keywords: ["quote", "blockquote", "citar"],
    placement: "block",
    before: "> ",
    placeholder: "citação",
    after: "",
  },
  {
    id: "list",
    label: "Lista",
    hint: "- item",
    keywords: ["bullet", "marcadores", "ul"],
    placement: "block",
    before: "- ",
    placeholder: "item",
    after: "",
  },
  {
    id: "ordered",
    label: "Lista numerada",
    hint: "1. item",
    keywords: ["numeros", "ordenada", "ol"],
    placement: "block",
    before: "1. ",
    placeholder: "item",
    after: "",
  },
  {
    id: "tasks",
    label: "Lista de tarefas",
    hint: "- [ ] tarefa",
    keywords: ["checklist", "todo", "tarefas", "check"],
    placement: "block",
    before: "- [ ] ",
    placeholder: "tarefa",
    after: "",
  },
  {
    id: "table",
    label: "Tabela",
    hint: "| a | b |",
    keywords: ["table", "grade", "colunas"],
    placement: "block",
    before: "| ",
    placeholder: "Coluna 1",
    after: TABLE_REST,
  },
  {
    id: "divider",
    label: "Linha divisória",
    hint: "---",
    keywords: ["hr", "separador", "divisoria"],
    placement: "block",
    before: "---\n",
    placeholder: "",
    after: "",
  },
  {
    id: "attention",
    label: "Chamar atenção",
    hint: "/attention",
    keywords: ["attention", "atencao", "tremer", "efeito"],
    placement: "inline",
    before: "/attention",
    placeholder: "",
    after: "",
  },
  {
    id: "party",
    label: "Festa",
    hint: "/party",
    keywords: ["party", "efeito"],
    placement: "inline",
    before: "/party",
    placeholder: "",
    after: "",
  },
  {
    id: "space",
    label: "Viagem espacial",
    hint: "/space",
    keywords: ["space", "espaco", "efeito"],
    placement: "inline",
    before: "/space",
    placeholder: "",
    after: "",
  },
];

/** "/" no começo da linha ou depois de espaço, seguido só de letras e números até o cursor. */
const SLASH_TOKEN = /(^|\s)\/([\p{L}\d]*)$/u;

export const findSlashQuery = (text: string, caret: number): SlashQuery | undefined => {
  const match = SLASH_TOKEN.exec(text.slice(0, caret));
  if (!match) return undefined;
  return { start: match.index + (match[1]?.length ?? 0), query: match[2] ?? "" };
};

const normalizeBusca = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const termsOf = (command: SlashCommand) => [command.label, ...command.keywords].map(normalizeBusca);

/** Quem começa com o que foi digitado vem antes de quem só contém. */
const rankOf = (command: SlashCommand, query: string) =>
  termsOf(command).some((term) => term.startsWith(query)) ? 0 : 1;

export const filterSlashCommands = (query: string) => {
  const wanted = normalizeBusca(query);
  return SLASH_COMMANDS.filter((command) =>
    termsOf(command).some((term) => term.includes(wanted)),
  ).toSorted((a, b) => rankOf(a, wanted) - rankOf(b, wanted));
};

/** Texto antes do comando: bloco fora do começo da linha ganha uma quebra (sem espaço sobrando). */
const LEAD_BY_PLACEMENT: Record<Placement, (head: string) => string> = {
  inline: (head) => head,
  block: (head) => (head === "" || head.endsWith("\n") ? head : `${head.replace(/[ \t]+$/, "")}\n`),
};

export const applySlashCommand = (
  text: string,
  { start, query }: SlashQuery,
  command: SlashCommand,
): TextEdit => {
  const head = LEAD_BY_PLACEMENT[command.placement](text.slice(0, start)) + command.before;
  const tail = text.slice(start + 1 + query.length);
  // Sem texto de exemplo (divisória, efeito) não há o que selecionar: o cursor vai para o fim.
  const selectionStart = command.placeholder ? head.length : head.length + command.after.length;
  return {
    text: head + command.placeholder + command.after + tail,
    selectionStart,
    selectionEnd: selectionStart + command.placeholder.length,
  };
};

/**
 * Ctrl+B / Ctrl+I: envolve a seleção com o marcador; sem seleção, entra o texto de exemplo já
 * selecionado.
 */
export const wrapSelection = (
  text: string,
  start: number,
  end: number,
  marker: string,
  placeholder = "texto",
): TextEdit => {
  const inner = text.slice(start, end) || placeholder;
  const selectionStart = start + marker.length;
  return {
    text: text.slice(0, start) + marker + inner + marker + text.slice(end),
    selectionStart,
    selectionEnd: selectionStart + inner.length,
  };
};
