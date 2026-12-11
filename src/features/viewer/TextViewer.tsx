import hljs from "highlight.js/lib/core";
import { Loader2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import "@features/chat/CodeBlock";

/** Arquivo grande demais vira tela travada: acima disso, só pelo sistema. */
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

const languageOf = (name: string) => {
  const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
  return hljs.getLanguage(ext) ? ext : undefined;
};

export const TextViewer = ({ url, name, size }: { url: string; name: string; size: number }) => {
  const tooBig = size > MAX_TEXT_BYTES;
  const { data, isLoading, error } = useQuery({
    queryKey: ["viewer-text", url],
    enabled: !tooBig,
    queryFn: async () => {
      const text = await (await fetch(url)).text();
      const lang = languageOf(name);
      return lang ? hljs.highlight(text, { language: lang }).value : hljs.highlightAuto(text).value;
    },
  });

  if (tooBig)
    return (
      <p className="mt-24 text-center text-sm text-white/70">
        Arquivo grande demais para mostrar aqui. Use Abrir com.
      </p>
    );
  if (isLoading) return <Loader2 className="mx-auto mt-24 size-8 animate-spin text-white/60" />;
  if (error)
    return (
      <p className="mt-24 text-center text-sm text-red-300">Não foi possível ler este arquivo.</p>
    );
  return (
    <div className="h-full w-full overflow-auto px-6 py-4">
      <pre className="hljs selectable mx-auto max-w-5xl rounded-xl bg-ink-950/90 p-5 font-mono text-[13px] leading-relaxed">
        <code dangerouslySetInnerHTML={{ __html: data ?? "" }} />
      </pre>
    </div>
  );
};
