/**
 * Física dos efeitos, copiada do Dino custom (main/src/ui/effects_overlay.vala) para os dois
 * apps mostrarem a mesma coisa: confete com gravidade, foguetes subindo e acelerando.
 * Valores por quadro (~60 fps), como no `add_tick_callback` do GTK.
 */
import type { DinoEvent } from "@core/dino/dinoContent";

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  r: number;
  g: number;
  b: number;
  rotation: number;
  rotSpeed: number;
}

export const EFFECT_DURATION_MS: Record<DinoEvent, number> = {
  party: 4000,
  space: 3500,
  attention: 2000,
};

type Random = () => number;

const range = (random: Random, min: number, max: number) => min + random() * (max - min);

const CREATORS: Record<DinoEvent, (w: number, h: number, random: Random) => Particle[]> = {
  party: (w, h, random) =>
    Array.from({ length: 200 }, () => ({
      x: range(random, 0, w),
      y: -range(random, 10, h * 0.5),
      vx: range(random, -3, 3),
      vy: range(random, 2, 7),
      size: range(random, 4, 12),
      r: range(random, 0.1, 1),
      g: range(random, 0.1, 1),
      b: range(random, 0.1, 1),
      rotation: range(random, 0, Math.PI * 2),
      rotSpeed: range(random, -0.15, 0.15),
    })),
  space: (w, h, random) =>
    Array.from({ length: 10 }, () => ({
      x: range(random, w * 0.1, w * 0.9),
      y: h + range(random, 20, 80),
      vx: range(random, -0.5, 0.5),
      vy: range(random, -9, -5),
      size: range(random, 18, 35),
      r: range(random, 0.6, 1),
      g: range(random, 0.6, 1),
      b: range(random, 0.6, 1),
      rotation: 0,
      rotSpeed: 0,
    })),
  attention: () => [],
};

const STEPS: Record<DinoEvent, (p: Particle) => Particle> = {
  party: (p) => ({
    ...p,
    x: p.x + p.vx,
    y: p.y + p.vy,
    vy: p.vy + 0.12,
    vx: p.vx * 0.995,
    rotation: p.rotation + p.rotSpeed,
  }),
  space: (p) => ({ ...p, x: p.x + p.vx, y: p.y + p.vy, vy: p.vy - 0.08 }),
  attention: (p) => p,
};

export const createParticles = (
  effect: DinoEvent,
  { width, height, random = Math.random }: { width: number; height: number; random?: Random },
) => CREATORS[effect](width, height, random);

export const stepParticles = (effect: DinoEvent, particles: readonly Particle[]) =>
  particles.map(STEPS[effect]);
