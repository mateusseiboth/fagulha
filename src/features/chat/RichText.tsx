import { Fragment } from "react";
import { URL_PATTERN } from "@core/chat/links";
import { platform } from "@lib/platform";
import { splitCodeBlocks, type TextSegment } from "@core/chat/textSegments";
import { CodeBlock } from "@features/chat/CodeBlock";

/** Texto com links clicáveis e `código inline`. Sem HTML do remetente: tudo vira texto. */
const InlineText = ({ text }: { text: string }) => (
  <span className="selectable break-words whitespace-pre-wrap">
    {text.split(URL_PATTERN).map((part, i) =>
      i % 2 === 1 ? (
        <a
          key={i}
          href={part}
          onClick={(event) => {
            event.preventDefault();
            void platform.openUrl(part);
          }}
          className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:decoration-sky-300"
        >
          {part}
        </a>
      ) : (
        <Fragment key={i}>
          {part.split(/(`[^`\n]+`)/g).map((chunk, j) =>
            /^`[^`\n]+`$/.test(chunk) ? (
              <code
                key={j}
                className="rounded-md bg-black/25 px-1.5 py-0.5 font-mono text-[0.85em]"
              >
                {chunk.slice(1, -1)}
              </code>
            ) : (
              chunk
            ),
          )}
        </Fragment>
      ),
    )}
  </span>
);

const SEGMENT_VIEWS: {
  [K in TextSegment["kind"]]: (
    s: Extract<TextSegment, { kind: K }>,
    key: number,
  ) => React.ReactNode;
} = {
  text: (s, key) => <InlineText key={key} text={s.text} />,
  code: (s, key) => <CodeBlock key={key} code={s.code} lang={s.lang} />,
};

const renderSegment = (segment: TextSegment, key: number) =>
  (SEGMENT_VIEWS[segment.kind] as (s: TextSegment, key: number) => React.ReactNode)(segment, key);

export const RichText = ({ text }: { text: string }) => (
  <>{splitCodeBlocks(text).map(renderSegment)}</>
);
