/** Configuração de build dos testes: fixa, para não depender do `.env` de quem roda. */
Object.assign(process.env, {
  VITE_FAGULHA_SERVICE: "",
  VITE_FAGULHA_DOMAIN: "",
  VITE_FAGULHA_RESTRICTED_USERS: "marcos@example.com, Veronica@example.com,camila@example.com",
  VITE_FAGULHA_DINO_V2_KEY: "",
  VITE_FAGULHA_DINO_V1_KEY: "",
});
