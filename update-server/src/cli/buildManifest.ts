/**
 * Monta o `latest.json` pelos `.sig` da pasta (CI, depois do `tauri build`).
 * Versão vem do package.json; o endereço, do endpoint do updater no tauri.release.conf.json.
 *
 *   bun update-server/src/cli/buildManifest.ts <pasta>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { baseUrlOf, buildUpdateManifest, platformsOf } from "@update-server/updateManifest";

const dir = process.argv[2];
if (!dir) throw new Error("Informe a pasta com os .sig dos instaladores.");

const version: string = JSON.parse(readFileSync("package.json", "utf8")).version;
const tauriConf = JSON.parse(readFileSync("src-tauri/tauri.release.conf.json", "utf8"));
const endpoint: string = tauriConf.plugins.updater.endpoints[0];

const artifacts = readdirSync(dir)
  .filter((fileName) => fileName.endsWith(".sig"))
  .map((fileName) => fileName.slice(0, -".sig".length))
  .filter((fileName) => platformsOf(fileName).length > 0)
  .map((fileName) => ({
    fileName,
    signature: readFileSync(join(dir, `${fileName}.sig`), "utf8").trim(),
  }));

const manifest = buildUpdateManifest({
  version,
  notes: process.env.RELEASE_NOTES ?? "",
  pubDate: new Date().toISOString(),
  baseUrl: baseUrlOf(endpoint),
  artifacts,
});

writeFileSync(join(dir, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`latest.json ${version}: ${Object.keys(manifest.platforms).join(", ")}`);
