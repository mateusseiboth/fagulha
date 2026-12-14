/**
 * Arquitetura: aliases iguais no tsconfig.json e no bunfig.toml, e nenhum import relativo em
 * código de produção. Lê os arquivos do repositório, sem rodar nada.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";

const tsconfigAliases = () => {
  const paths = JSON.parse(readFileSync("tsconfig.json", "utf8")).compilerOptions.paths as Record<
    string,
    string[]
  >;
  return Object.fromEntries(Object.entries(paths).map(([alias, [target]]) => [alias, target]));
};

const bunfigAliases = () => {
  const section = readFileSync("bunfig.toml", "utf8").split("[alias]")[1]?.split(/^\[/m)[0] ?? "";
  return Object.fromEntries(
    [...section.matchAll(/^"([^"]+)"\s*=\s*"([^"]+)"/gm)].map((m) => [m[1], m[2]]),
  );
};

describe("aliases", () => {
  test("tsconfig.json e bunfig.toml declaram os mesmos aliases", () => {
    expect(bunfigAliases()).toEqual(tsconfigAliases());
  });

  test("código de produção não usa import relativo", () => {
    const offenders = [...new Glob("{src,update-server/src}/**/*.{ts,tsx}").scanSync(".")]
      .filter((file) => !file.includes("__tests__"))
      .filter((file) => /from\s+["']\.\.?\//.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
