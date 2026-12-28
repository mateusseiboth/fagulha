/**
 * O que muda de uma instalação para outra e por isso fica fora do código: vem das variáveis
 * `VITE_FAGULHA_*` na hora do build (`.env.local`, modelo em `.env.example`). Sem elas o build sai
 * com servidor local, ninguém na lista restrita e a chave PÚBLICA de exemplo, que não protege nada.
 */
const EXAMPLE_DINO_V2_KEY = "fagulha-chave-publica-de-exemplo";
const EXAMPLE_DINO_V1_KEY = "fagulha-exemplo-v1";

const parseUsers = (list: string | undefined) =>
  (list ?? "")
    .split(",")
    .map((jid) => jid.trim().toLowerCase())
    .filter(Boolean);

export const buildConfig = {
  service: import.meta.env.VITE_FAGULHA_SERVICE || "ws://localhost:7070/ws/",
  domain: import.meta.env.VITE_FAGULHA_DOMAIN || "localhost",
  restrictedUsers: parseUsers(import.meta.env.VITE_FAGULHA_RESTRICTED_USERS),
  dinoV2Key: import.meta.env.VITE_FAGULHA_DINO_V2_KEY || EXAMPLE_DINO_V2_KEY,
  dinoV1Key: import.meta.env.VITE_FAGULHA_DINO_V1_KEY || EXAMPLE_DINO_V1_KEY,
};
