/**
 * Compila o sidecar Go para Linux e Windows com o nome que o Tauri exige no `externalBin`
 * (`fagulha-sidecar-<target-triple>`). Sem CGO: o mesmo Linux compila os dois.
 * No Windows sai como app de janela (-H=windowsgui): sem console piscando ao abrir o Fagulha.
 */
import { $ } from "bun";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const GO = process.env.GO ?? "/usr/local/go/bin/go";
const OUT = resolve("src-tauri/binaries");
const SIDECAR = resolve("sidecar");

const TARGETS = [
  { goos: "linux", triple: "x86_64-unknown-linux-gnu", ext: "", ldflags: "-s -w" },
  {
    goos: "windows",
    triple: "x86_64-pc-windows-msvc",
    ext: ".exe",
    ldflags: "-s -w -H=windowsgui",
  },
] as const;

mkdirSync(OUT, { recursive: true });

for (const t of TARGETS) {
  const output = `${OUT}/fagulha-sidecar-${t.triple}${t.ext}`;
  await $`${GO} build -trimpath -ldflags=${t.ldflags} -o ${output} ./cmd/fagulha-sidecar`
    .cwd(SIDECAR)
    .env({ ...process.env, CGO_ENABLED: "0", GOOS: t.goos, GOARCH: "amd64" });
  console.log(`sidecar ${t.goos}: ${output}`);
}
