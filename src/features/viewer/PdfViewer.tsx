import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const RENDER_SCALE = 1.5;

/**
 * PDF dentro do app com o pdf.js (o leitor do Firefox). A biblioteca só é baixada na primeira vez
 * que alguém abre um PDF: não pesa a inicialização do mensageiro.
 */
export const PdfViewer = ({ url }: { url: string }) => {
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ pages: number; error?: string }>({ pages: 0 });

  useEffect(() => {
    const node = container.current;
    let cancelled = false;
    const render = async () => {
      const pdfjs = await import("pdfjs-dist");
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const pdf = await pdfjs.getDocument({ url }).promise;
      if (cancelled) return;
      setState({ pages: pdf.numPages });
      for (let number = 1; number <= pdf.numPages && !cancelled; number += 1) {
        const page = await pdf.getPage(number);
        const viewport = page.getViewport({ scale: RENDER_SCALE });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.className = "mx-auto mb-4 w-full max-w-4xl rounded-lg bg-white shadow-2xl";
        node?.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
      }
    };
    void render().catch(
      () => !cancelled && setState({ pages: 0, error: "Não foi possível abrir este PDF." }),
    );
    return () => {
      cancelled = true;
      node?.replaceChildren();
    };
  }, [url]);

  return (
    <div className="h-full w-full overflow-y-auto px-6 py-4">
      {state.pages === 0 && !state.error ? (
        <Loader2 className="mx-auto mt-24 size-8 animate-spin text-white/60" />
      ) : null}
      {state.error ? <p className="mt-24 text-center text-sm text-red-300">{state.error}</p> : null}
      <div ref={container} />
    </div>
  );
};
