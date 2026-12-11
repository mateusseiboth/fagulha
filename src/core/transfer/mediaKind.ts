/**
 * Qual visualizador interno abre o arquivo. Pelo tipo e, quando o tipo é genérico
 * (`application/octet-stream`, comum no Spark), pela extensão.
 */
export type MediaKind = "image" | "video" | "audio" | "pdf" | "text" | "other";

const BY_EXTENSION: Record<string, MediaKind> = {
  ...Object.fromEntries(
    ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"].map((e) => [e, "image"]),
  ),
  ...Object.fromEntries(["mp4", "webm", "mov", "mkv", "m4v", "ogv"].map((e) => [e, "video"])),
  ...Object.fromEntries(
    ["mp3", "ogg", "oga", "opus", "wav", "m4a", "aac", "flac"].map((e) => [e, "audio"]),
  ),
  pdf: "pdf",
  ...Object.fromEntries(
    [
      "txt",
      "log",
      "md",
      "csv",
      "json",
      "xml",
      "yml",
      "yaml",
      "ini",
      "conf",
      "sql",
      "ts",
      "tsx",
      "js",
      "jsx",
      "go",
      "rs",
      "py",
      "java",
      "cs",
      "php",
      "sh",
      "html",
      "css",
      "vala",
    ].map((e) => [e, "text"]),
  ),
};

const BY_MIME_PREFIX: ReadonlyArray<readonly [string, MediaKind]> = [
  ["image/", "image"],
  ["video/", "video"],
  ["audio/", "audio"],
  ["application/pdf", "pdf"],
  ["text/", "text"],
  ["application/json", "text"],
  ["application/xml", "text"],
];

const extensionOf = (name: string) => name.split(".").at(-1)?.toLowerCase() ?? "";

export const mediaKindOf = ({ mime, name }: { mime: string; name: string }): MediaKind =>
  BY_MIME_PREFIX.find(([prefix]) => mime.startsWith(prefix))?.[1] ??
  BY_EXTENSION[extensionOf(name)] ??
  "other";
