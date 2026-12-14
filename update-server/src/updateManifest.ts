/**
 * `latest.json` do updater do Tauri. O app instalado procura primeiro a chave com o tipo do pacote
 * (`linux-x86_64-rpm`, `windows-x86_64-nsis`) e depois a genérica do sistema.
 */
export interface SignedArtifact {
  fileName: string;
  /** Conteúdo do `.sig` que o `tauri build` gera ao lado do instalador. */
  signature: string;
}

export interface UpdatePlatform {
  signature: string;
  url: string;
}

export interface UpdateManifest {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, UpdatePlatform>;
}

/** Sem `.deb` nem AppImage (decisão do dono): só rpm no Linux e NSIS no Windows. */
const PLATFORMS_BY_SUFFIX: ReadonlyArray<{ suffix: string; platforms: readonly string[] }> = [
  { suffix: ".x86_64.rpm", platforms: ["linux-x86_64-rpm"] },
  { suffix: "_x64-setup.exe", platforms: ["windows-x86_64-nsis", "windows-x86_64"] },
];

export const platformsOf = (fileName: string) =>
  PLATFORMS_BY_SUFFIX.find(({ suffix }) => fileName.endsWith(suffix))?.platforms ?? [];

export const baseUrlOf = (endpoint: string) => new URL(".", endpoint).href;

export const buildUpdateManifest = ({
  version,
  notes,
  pubDate,
  baseUrl,
  artifacts,
}: {
  version: string;
  notes: string;
  pubDate: string;
  baseUrl: string;
  artifacts: readonly SignedArtifact[];
}): UpdateManifest => {
  const platforms = Object.fromEntries(
    artifacts.flatMap(({ fileName, signature }) =>
      platformsOf(fileName).map((platform) => [
        platform,
        { signature, url: new URL(encodeURIComponent(fileName), baseUrl).href },
      ]),
    ),
  );
  if (Object.keys(platforms).length === 0)
    throw new Error("Nenhum instalador reconhecido para o latest.json.");
  return { version, notes, pub_date: pubDate, platforms };
};
