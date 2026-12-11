import { useEffect, useRef } from "react";
import {
  createParticles,
  EFFECT_DURATION_MS,
  stepParticles,
  type Particle,
} from "@core/effects/effectsPhysics";
import type { DinoEvent } from "@core/dino/dinoContent";
import { useEffectsStore } from "@stores/useEffectsStore";

/** Desenho copiado do Cairo do Dino custom (main/src/ui/effects_overlay.vala). */
type Draw = (
  ctx: CanvasRenderingContext2D,
  particles: readonly Particle[],
  w: number,
  h: number,
  elapsed: number,
) => void;

const rgba = (r: number, g: number, b: number, a: number) =>
  `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;

const CONFETTI_SHAPES: ReadonlyArray<(ctx: CanvasRenderingContext2D, size: number) => void> = [
  (ctx, s) => ctx.rect(-s / 2, -s / 4, s, s / 2),
  (ctx, s) => ctx.arc(0, 0, s / 3, 0, Math.PI * 2),
  (ctx, s) => {
    ctx.moveTo(0, -s / 2);
    ctx.lineTo(-s / 3, s / 3);
    ctx.lineTo(s / 3, s / 3);
    ctx.closePath();
  },
];

const drawConfetti: Draw = (ctx, particles, _w, h) =>
  particles.forEach((p, i) => {
    if (p.y > h + 20) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.fillStyle = rgba(p.r, p.g, p.b, 0.9);
    ctx.beginPath();
    CONFETTI_SHAPES[i % 3]!(ctx, p.size);
    ctx.fill();
    ctx.restore();
  });

const triangle = (ctx: CanvasRenderingContext2D, points: Array<[number, number]>, fill: string) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
};

const drawRocket = (
  ctx: CanvasRenderingContext2D,
  p: Particle,
  index: number,
  elapsedUs: number,
) => {
  const s = p.size;
  ctx.save();
  ctx.translate(p.x, p.y);
  triangle(
    ctx,
    [
      [0, -s * 1.2],
      [-s * 0.3, -s * 0.4],
      [s * 0.3, -s * 0.4],
    ],
    rgba(p.r, p.g, p.b, 1),
  );
  ctx.fillStyle = rgba(p.r * 0.8, p.g * 0.8, p.b * 0.8, 1);
  ctx.fillRect(-s * 0.3, -s * 0.4, s * 0.6, s * 0.8);
  triangle(
    ctx,
    [
      [-s * 0.3, s * 0.2],
      [-s * 0.55, s * 0.5],
      [-s * 0.3, s * 0.4],
    ],
    rgba(0.8, 0.2, 0.1, 1),
  );
  triangle(
    ctx,
    [
      [s * 0.3, s * 0.2],
      [s * 0.55, s * 0.5],
      [s * 0.3, s * 0.4],
    ],
    rgba(0.8, 0.2, 0.1, 1),
  );
  ctx.fillStyle = rgba(0.5, 0.8, 1, 1);
  ctx.beginPath();
  ctx.arc(0, -s * 0.1, s * 0.12, 0, Math.PI * 2);
  ctx.fill();
  const flicker = Math.sin(elapsedUs / 40000 + index * 1.5) * 0.4 + 0.7;
  const flame = s * 0.6 * flicker;
  triangle(
    ctx,
    [
      [-s * 0.25, s * 0.4],
      [0, s * 0.4 + flame],
      [s * 0.25, s * 0.4],
    ],
    rgba(1, 0.5, 0, 0.9 * flicker),
  );
  triangle(
    ctx,
    [
      [-s * 0.12, s * 0.4],
      [0, s * 0.4 + flame * 0.6],
      [s * 0.12, s * 0.4],
    ],
    rgba(1, 1, 0.2, 0.9 * flicker),
  );
  let smoke = 0.15;
  for (let j = 1; j <= 5; j += 1) {
    ctx.fillStyle = rgba(0.7, 0.7, 0.7, smoke);
    ctx.beginPath();
    ctx.arc(
      Math.sin(elapsedUs / 80000 + j) * 3,
      s * 0.4 + flame + j * s * 0.25,
      s * 0.1 + j * s * 0.08,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    smoke *= 0.6;
  }
  ctx.restore();
};

const drawRockets: Draw = (ctx, particles, _w, _h, elapsed) =>
  particles.forEach((p, i) => p.y >= -100 && drawRocket(ctx, p, i, elapsed * 1000));

const drawAttention: Draw = (ctx, _particles, w, h, elapsed) => {
  const t = Math.min(elapsed / EFFECT_DURATION_MS.attention, 1);
  const fade = 1 - t;
  const border = 5 + Math.sin(t * Math.PI * 8) * 3;
  ctx.strokeStyle = rgba(
    1,
    0.15,
    0.15,
    Math.max(0, (0.4 + Math.sin(t * Math.PI * 10) * 0.3) * fade),
  );
  ctx.lineWidth = border;
  ctx.strokeRect(border / 2, border / 2, w - border, h - border);
  const flash = Math.sin(t * Math.PI * 6) * 0.12 * fade;
  if (flash > 0) {
    ctx.fillStyle = rgba(1, 0.3, 0.1, flash);
    ctx.fillRect(0, 0, w, h);
  }
  const scale = Math.sin(t * Math.PI * 5) * 0.15 + 1;
  const alpha = Math.max(0, (0.6 + Math.sin(t * Math.PI * 8) * 0.4) * fade);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, scale);
  ctx.fillStyle = rgba(1, 0.2, 0.1, alpha * 0.3);
  ctx.beginPath();
  ctx.arc(0, 0, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(1, 0.25, 0.15, alpha);
  ctx.fillStyle = rgba(1, 0.25, 0.15, alpha);
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.lineTo(0, 8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 20, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

const DRAWERS: Record<DinoEvent, Draw> = {
  party: drawConfetti,
  space: drawRockets,
  attention: drawAttention,
};

/** /party, /space e /attention desenhados por cima de tudo, iguais aos do Dino. */
export const EffectsOverlay = () => {
  const current = useEffectsStore((s) => s.current);
  const clear = useEffectsStore((s) => s.clear);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!current || !canvas || !ctx) return;
    const { event } = current;
    const ratio = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.scale(ratio, ratio);
    let particles = createParticles(event, { width: w, height: h });
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      if (elapsed > EFFECT_DURATION_MS[event]) return clear();
      particles = stepParticles(event, particles);
      ctx.clearRect(0, 0, w, h);
      DRAWERS[event](ctx, particles, w, h, elapsed);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [current, clear]);

  if (!current) return null;
  return (
    <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-50 h-full w-full" />
  );
};
