import { useState } from "react";
import { hasPreviewContent, previewUrlOf, type LinkPreview } from "@core/chat/linkPreview";
import { platform } from "@lib/platform";
import { useLinkPreview } from "@features/chat/useLinkPreview";

/** Imagem que não carrega some do cartão; o texto continua. */
const PreviewImage = ({ src }: { src: string }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="max-h-44 w-full bg-well object-cover"
    />
  );
};

const Card = ({ preview }: { preview: LinkPreview }) => (
  <button
    type="button"
    onClick={() => void platform.openUrl(preview.url)}
    title={preview.url}
    className="mt-2 flex w-full max-w-sm flex-col overflow-hidden rounded-xl border border-current/20 text-left transition-opacity hover:opacity-90"
  >
    {preview.image ? <PreviewImage src={preview.image} /> : null}
    <span className="flex flex-col gap-0.5 bg-well px-3 py-2">
      {preview.siteName ? (
        <span className="truncate text-[11px] opacity-70">{preview.siteName}</span>
      ) : null}
      {preview.title ? (
        <span className="line-clamp-2 text-[13.5px] leading-snug font-semibold">
          {preview.title}
        </span>
      ) : null}
      {preview.description ? (
        <span className="line-clamp-2 text-xs leading-snug opacity-80">{preview.description}</span>
      ) : null}
    </span>
  </button>
);

/** Cartão do primeiro link da mensagem. Sem título nem imagem, não aparece nada. */
export const LinkPreviewCard = ({ text }: { text: string }) => {
  const { data } = useLinkPreview(previewUrlOf(text));
  return hasPreviewContent(data) ? <Card preview={data} /> : null;
};
