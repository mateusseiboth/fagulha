/** Divide o texto em trechos comuns e blocos de código, com a MESMA regra do Dino custom (```lang\n...```). */
export type TextSegment =
  | { kind: "text"; text: string }
  | { kind: "code"; lang: string; code: string };

const CODE_BLOCK = /```(\w*)\n([\s\S]*?)```/g;

export const splitCodeBlocks = (text: string): TextSegment[] => {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(CODE_BLOCK)) {
    segments.push({ kind: "text", text: text.slice(cursor, match.index) });
    segments.push({ kind: "code", lang: match[1] ?? "", code: match[2] ?? "" });
    cursor = match.index + match[0].length;
  }
  segments.push({ kind: "text", text: text.slice(cursor) });
  return segments.filter((s) => s.kind === "code" || s.text.length > 0);
};
