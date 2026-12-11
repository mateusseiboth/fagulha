/**
 * Efeitos do /party, /space e /attention, com a mesma física do Dino custom
 * (main/src/ui/effects_overlay.vala). Puro, com sorteio determinístico.
 */
import { describe, expect, test } from "bun:test";
import { createParticles, EFFECT_DURATION_MS, stepParticles } from "@core/effects/effectsPhysics";

const fixo = () => 0.5;

describe("space", () => {
  test("10 foguetes nascem abaixo da tela e sobem acelerando", () => {
    const naves = createParticles("space", { width: 800, height: 600, random: fixo });
    expect(naves).toHaveLength(10);
    expect(naves.every((n) => n.y > 600)).toBe(true);
    const depois = stepParticles("space", stepParticles("space", naves));
    expect(depois[0]!.y).toBeLessThan(naves[0]!.y);
    expect(depois[0]!.vy).toBeLessThan(naves[0]!.vy);
  });
});

describe("party", () => {
  test("200 confetes nascem acima da tela e caem com gravidade", () => {
    const confete = createParticles("party", { width: 800, height: 600, random: fixo });
    expect(confete).toHaveLength(200);
    expect(confete.every((c) => c.y < 0)).toBe(true);
    const depois = stepParticles("party", confete);
    expect(depois[0]!.y).toBeGreaterThan(confete[0]!.y);
    expect(depois[0]!.vy).toBeGreaterThan(confete[0]!.vy);
  });
});

describe("durações iguais às do Dino", () => {
  test("party 4 s, space 3,5 s, attention 2 s", () => {
    expect(EFFECT_DURATION_MS).toEqual({ party: 4000, space: 3500, attention: 2000 });
  });
});
