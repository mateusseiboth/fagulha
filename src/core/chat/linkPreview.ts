/** Prévia de link: qual link da mensagem ganha o cartão e quando há o que mostrar. Puro. */
import { URL_PATTERN } from "@core/chat/links";
import { hideSpoilers } from "@core/chat/markdown";
import { splitCodeBlocks } from "@core/chat/textSegments";

export interface LinkPreview {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
}

const INLINE_CODE = /`[^`\n]*`/g;

/** Texto corrido, sem bloco de código, código inline nem spoiler (o cartão não pode revelar). */
const proseOf = (text: string) =>
  splitCodeBlocks(text)
    .map((segment) => (segment.kind === "text" ? segment.text : ""))
    .map((prose) => hideSpoilers(prose).replace(INLINE_CODE, ""))
    .join("\n");

/** O primeiro link da mensagem, como no WhatsApp. */
export const previewUrlOf = (text: string) => proseOf(text).match(URL_PATTERN)?.[0];

export const hasPreviewContent = (preview: LinkPreview | undefined): preview is LinkPreview =>
  !!preview && !!(preview.title || preview.image);
