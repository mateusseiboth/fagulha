import { useEffect, useMemo } from "react";
import type { DinoEvent } from "@core/dino/dinoContent";
import { useEffectsStore } from "@stores/useEffectsStore";

const DURATION_MS: Record<DinoEvent, number> = { party: 3200, space: 2600, attention: 900 };
const CONFETTI_COLORS = ["#ff5a0a", "#ff9f1c", "#ffd166", "#7dd3fc", "#f472b6", "#a3e635"];

/** Posições sorteadas uma vez por efeito; CSS faz a animação (sem canvas, sem lib). */
const Confetti = ({ seed }: { seed: number }) => {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: `${(i * 37 + seed) % 100}%`,
        delay: `${((i * 53) % 900) / 1000}s`,
        duration: `${2 + ((i * 29) % 12) / 10}s`,
        drift: `${((i * 71) % 200) - 100}px`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: 6 + (i % 4) * 2,
      })),
    [seed],
  );
  return (
    <>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="absolute top-0 rounded-sm"
          style={{
            left: p.left,
            width: p.size,
            height: p.size * 1.6,
            background: p.color,
            animation: `confetti-fall ${p.duration} ${p.delay} ease-in forwards`,
            ["--drift" as string]: p.drift,
          }}
        />
      ))}
    </>
  );
};

const Stars = ({ seed }: { seed: number }) => {
  const stars = useMemo(
    () =>
      Array.from({ length: 90 }, (_, i) => {
        const angle = ((i * 137.5 + seed) % 360) * (Math.PI / 180);
        const distance = 40 + ((i * 47) % 60);
        return {
          dx: `${Math.cos(angle) * distance}vw`,
          dy: `${Math.sin(angle) * distance}vh`,
          delay: `${((i * 31) % 1200) / 1000}s`,
        };
      }),
    [seed],
  );
  return (
    <div className="absolute inset-0 bg-indigo-950/40">
      {stars.map((s, i) => (
        <span
          key={i}
          className="absolute top-1/2 left-1/2 size-1.5 rounded-full bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.7)]"
          style={{
            animation: `star-zoom 1.4s ${s.delay} ease-in forwards`,
            ["--dx" as string]: s.dx,
            ["--dy" as string]: s.dy,
          }}
        />
      ))}
    </div>
  );
};

const VIEWS: Record<DinoEvent, (seed: number) => React.ReactNode> = {
  party: (seed) => <Confetti seed={seed} />,
  space: (seed) => <Stars seed={seed} />,
  attention: () => (
    <div className="absolute inset-0 animate-pulse ring-8 ring-inset ring-brand-500/70" />
  ),
};

export const EffectsOverlay = () => {
  const current = useEffectsStore((s) => s.current);
  const clear = useEffectsStore((s) => s.clear);

  useEffect(() => {
    if (!current) return;
    const timer = window.setTimeout(clear, DURATION_MS[current.event]);
    return () => window.clearTimeout(timer);
  }, [current, clear]);

  if (!current) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {VIEWS[current.event](current.id % 100)}
    </div>
  );
};
