/** Sobe o servidor de atualização. Configuração só por variável de ambiente (ver README da pasta). */
import { mkdirSync } from "node:fs";
import { createUpdateServer } from "@update-server/updateServer";

const dataDir = process.env.DATA_DIR ?? "/data";
const port = Number(process.env.PORT ?? 8080);
const uploadKey = process.env.UPLOAD_KEY ?? "";

mkdirSync(dataDir, { recursive: true });
const { fetch } = createUpdateServer({ dataDir, uploadKey });

// Instalador do Windows passa de 10 MB, com folga para o que vier.
Bun.serve({ port, fetch, maxRequestBodySize: 512 * 1024 * 1024 });
console.log(
  `fagulha-updates em :${port}, pasta ${dataDir}, upload ${uploadKey ? "ligado" : "DESLIGADO"}`,
);
