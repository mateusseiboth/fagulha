/** Avatar sem foto: iniciais e cor estável por pessoa. */
import { describe, expect, test } from "bun:test";
import { AVATAR_COLORS, avatarColorOf, initialsOf } from "@core/chat/avatar";

describe("initialsOf", () => {
  test.each([
    ["Marcos Souza", "MS"],
    ["ana", "A"],
    ["  joão da silva  ", "JS"],
    ["", "?"],
  ])("%s → %s", (name, initials) => expect(initialsOf(name)).toBe(initials));
});

describe("avatarColorOf", () => {
  test("mesma pessoa, mesma cor; sempre da paleta", () => {
    expect(avatarColorOf("ana@q")).toBe(avatarColorOf("ana@q"));
    expect(AVATAR_COLORS).toContain(avatarColorOf("bia@q"));
  });
});
