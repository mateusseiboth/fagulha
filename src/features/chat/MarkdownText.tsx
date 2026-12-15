import { useState, type KeyboardEvent, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import type { Element, ElementContent } from "hast";
import {
  MARKDOWN_PLUGINS,
  REHYPE_PLUGINS,
  prepareMarkdown,
  SPOILER_ELEMENT,
} from "@core/chat/markdown";
import { cn } from "@lib/cn";
import { platform } from "@lib/platform";
import { CodeBlock } from "@features/chat/CodeBlock";

const LINK_CLASS =
  "text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:decoration-sky-300";

/** Escondido até o clique, como no Discord. Revelado, fica revelado. */
const Spoiler = ({ children }: { children?: ReactNode }) => {
  const [revealed, setRevealed] = useState(false);
  const reveal = () => setRevealed(true);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    reveal();
  };

  if (revealed) return <span className="rounded bg-well px-0.5">{children}</span>;
  return (
    <span
      role="button"
      tabIndex={0}
      title="Clique para revelar"
      aria-label="Spoiler. Clique para revelar."
      onClick={reveal}
      onKeyDown={onKeyDown}
      className="cursor-pointer rounded bg-ink-500 px-0.5 text-transparent select-none [&_*]:pointer-events-none [&_*]:border-transparent [&_*]:bg-transparent [&_*]:text-transparent [&_*]:decoration-transparent"
    >
      {children}
    </span>
  );
};

const textOfHast = (node: ElementContent): string =>
  node.type === "text"
    ? node.value
    : "children" in node
      ? node.children.map(textOfHast).join("")
      : "";

/** Bloco ``` que o markdown reconheceu (o do Dino já saiu antes): mesmo visual com realce. */
const PreBlock = ({ node }: { node?: Element }) => {
  const code = node?.children.find((child) => child.type === "element" && child.tagName === "code");
  const classes = code?.type === "element" ? [code.properties.className ?? []].flat() : [];
  const lang = String(classes.find((c) => String(c).startsWith("language-")) ?? "").slice(9);
  return <CodeBlock code={code ? textOfHast(code) : ""} lang={lang} />;
};

const COMPONENTS: Components = {
  h1: ({ children }) => <h1 className="mt-1 text-lg leading-snug font-bold">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-1 text-base leading-snug font-bold">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-1 text-[15px] leading-snug font-semibold">{children}</h3>,
  h4: ({ children }) => <h4 className="mt-1 font-semibold">{children}</h4>,
  h5: ({ children }) => <h5 className="mt-1 font-semibold">{children}</h5>,
  h6: ({ children }) => <h6 className="mt-1 font-semibold opacity-80">{children}</h6>,
  p: ({ children }) => <p className="break-words">{children}</p>,
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        if (href) void platform.openUrl(href);
      }}
      className={LINK_CLASS}
    >
      {children}
    </a>
  ),
  code: ({ children }) => (
    <code className="rounded-md bg-well px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>
  ),
  pre: PreBlock,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-current/40 pl-3 opacity-90">{children}</blockquote>
  ),
  ul: ({ children, className }) => (
    <ul
      className={cn(
        "list-disc pl-5",
        className?.includes("contains-task-list") && "list-none pl-1",
      )}
    >
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="list-decimal pl-5">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="my-0.5 [&>p]:inline">{children}</li>,
  input: ({ checked }) => (
    <input
      type="checkbox"
      checked={!!checked}
      readOnly
      disabled
      className="mr-1.5 size-3.5 translate-y-0.5 accent-brand-500"
    />
  ),
  hr: () => <hr className="my-2 border-current/25" />,
  table: ({ children }) => (
    <div className="my-1 overflow-x-auto rounded-lg border border-current/20">
      <table className="w-full border-collapse text-[13.5px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-well">{children}</thead>,
  th: ({ children, style }) => (
    <th style={style} className="border-b border-current/20 px-2.5 py-1.5 text-left font-semibold">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border-t border-current/10 px-2.5 py-1.5 align-top">
      {children}
    </td>
  ),
  // Só http/https chegam aqui (o sanitizador corta o resto). Clique abre no navegador.
  img: ({ src, alt, width, height }) => (
    <img
      src={src}
      alt={alt ?? ""}
      width={width}
      height={height}
      loading="lazy"
      referrerPolicy="no-referrer"
      onClick={() => src && void platform.openUrl(String(src))}
      className="max-h-80 max-w-full cursor-pointer rounded-lg"
    />
  ),
  [SPOILER_ELEMENT]: Spoiler,
};

/**
 * Markdown completo (GFM) de um trecho sem bloco de código do Dino. HTML do remetente é aceito já
 * limpo pelo sanitizador (`REHYPE_PLUGINS`): script e evento nunca chegam aqui.
 */
export const MarkdownText = ({ text }: { text: string }) => (
  <div className="selectable min-w-0 break-words [&>*+*]:mt-1.5">
    <Markdown
      remarkPlugins={MARKDOWN_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      components={COMPONENTS}
    >
      {prepareMarkdown(text)}
    </Markdown>
  </div>
);
