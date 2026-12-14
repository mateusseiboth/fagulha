/**
 * Corretor do campo de mensagem: quais palavras conferir, acentuação automática no espaço e os
 * pedaços sublinhados. O dicionário fica no Rust; aqui só regra pura.
 */
import { describe, expect, test } from "bun:test";
import {
  accentFixOf,
  isCheckable,
  markMisspelled,
  typedWordBefore,
  wordsOf,
} from "@core/chat/spelling";

describe("wordsOf", () => {
  test("acha palavras com acento, hífen e posição", () => {
    expect(wordsOf("Não sei, fala-se assim")).toEqual([
      { word: "Não", start: 0, end: 3 },
      { word: "sei", start: 4, end: 7 },
      { word: "fala-se", start: 9, end: 16 },
      { word: "assim", start: 17, end: 22 },
    ]);
  });

  test("pula código, link, e-mail, menção e comando", () => {
    const text =
      "olha ```\nconst x\n``` e `npm i` em https://site.com.br ana@q.com @joao /party fim";
    expect(wordsOf(text).map((w) => w.word)).toEqual(["olha", "e", "em", "fim"]);
  });
});

describe("isCheckable", () => {
  test("confere palavra comum", () => {
    expect(isCheckable("nao")).toBe(true);
  });

  test.each(["a", "CNPJ", "WhatsApp", "abc123", "vc", "pq", "blz", "kkkk", "hahaha", "rsrs"])(
    "não confere %s",
    (word) => expect(isCheckable(word)).toBe(false),
  );
});

describe("accentFixOf", () => {
  test("só a sugestão que é a mesma palavra com acento", () => {
    expect(accentFixOf("nao", ["não", "na o", "nano"])).toBe("não");
    expect(accentFixOf("configuracao", ["configuração"])).toBe("configuração");
  });

  test("mantém a maiúscula do começo", () => {
    expect(accentFixOf("Nao", ["não"])).toBe("Não");
  });

  test("duas opções acentuadas ou nenhuma: não corrige sozinho", () => {
    expect(accentFixOf("ja", ["já", "jã"])).toBeUndefined();
    expect(accentFixOf("vc", ["vs", "você"])).toBeUndefined();
  });
});

describe("typedWordBefore", () => {
  test("espaço digitado logo depois de uma palavra", () => {
    expect(typedWordBefore("eu nao", "eu nao ", 7)).toEqual({ word: "nao", start: 3, end: 6 });
    expect(typedWordBefore("nao", "nao,", 4)).toEqual({ word: "nao", start: 0, end: 3 });
  });

  test("letra, colar ou apagar não disparam", () => {
    expect(typedWordBefore("eu na", "eu nao", 6)).toBeUndefined();
    expect(typedWordBefore("", "eu nao ", 7)).toBeUndefined();
    expect(typedWordBefore("eu nao ", "eu nao", 6)).toBeUndefined();
  });
});

describe("markMisspelled", () => {
  test("separa o texto em pedaços, marcando os errados", () => {
    expect(markMisspelled("eu nao sei nao", new Set(["nao"]))).toEqual([
      { text: "eu ", wrong: false, start: 0 },
      { text: "nao", wrong: true, start: 3 },
      { text: " sei ", wrong: false, start: 6 },
      { text: "nao", wrong: true, start: 11 },
    ]);
  });
});
