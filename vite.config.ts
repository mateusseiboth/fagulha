import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

type TsconfigPaths = { compilerOptions: { paths: Record<string, string[]> } };

// Os aliases do Vite saem do tsconfig.json: uma fonte só, sem lista repetida aqui.
const readAliases = () => {
  const tsconfig = JSON.parse(readFileSync("./tsconfig.json", "utf8")) as TsconfigPaths;
  return Object.entries(tsconfig.compilerOptions.paths).map(([alias, [target = ""]]) => ({
    find: alias.replace("/*", ""),
    replacement: resolve(target.replace("/*", "")),
  }));
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: readAliases() },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2022",
    // O tema depende do `light-dark()` nativo. Com alvo mais antigo o build reescreve a função e o
    // botão de tema para de funcionar (só no app instalado). WebView2 e WebKitGTK atuais têm.
    cssTarget: ["chrome123", "safari17.5"],
    chunkSizeWarningLimit: 800,
  },
});
