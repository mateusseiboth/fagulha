import { Minus, Plus, Scan } from "lucide-react";
import { useRef, useState, type PointerEvent, type WheelEvent } from "react";

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const WHEEL_STEP = 0.0015;

const clamp = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

/** Imagem com zoom na roda do mouse (no ponto do cursor), duplo clique e arrastar para mover. */
export const ZoomableImage = ({ src, alt }: { src: string; alt: string }) => {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  const [dragging, setDragging] = useState(false);

  const zoomAt = (next: number, origin = { x: 0, y: 0 }) => {
    const target = clamp(next);
    const ratio = target / zoom;
    setOffset((o) =>
      target === 1
        ? { x: 0, y: 0 }
        : { x: origin.x - (origin.x - o.x) * ratio, y: origin.y - (origin.y - o.y) * ratio },
    );
    setZoom(target);
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const origin = {
      x: event.clientX - box.left - box.width / 2,
      y: event.clientY - box.top - box.height / 2,
    };
    zoomAt(zoom * (1 - event.deltaY * WHEEL_STEP * 2), origin);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (zoom === 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX - offset.x, y: event.clientY - offset.y };
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setOffset({ x: event.clientX - drag.current.x, y: event.clientY - drag.current.y });
  };

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div
        onWheel={onWheel}
        onDoubleClick={() => zoomAt(zoom > 1 ? 1 : 2.5)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => {
          drag.current = undefined;
          setDragging(false);
        }}
        className="flex h-full w-full items-center justify-center"
        style={{ cursor: zoom > 1 ? "grab" : "zoom-in" }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="max-h-full max-w-full object-contain select-none"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
            transition: dragging ? "none" : "transform 120ms ease-out",
          }}
        />
      </div>
      <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-black/60 p-1 backdrop-blur">
        <button
          onClick={() => zoomAt(zoom / 1.5)}
          className="flex size-8 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          title="Diminuir"
        >
          <Minus className="size-4" />
        </button>
        <span className="w-12 text-center text-xs text-white/80 tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          onClick={() => zoomAt(zoom * 1.5)}
          className="flex size-8 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          title="Aumentar"
        >
          <Plus className="size-4" />
        </button>
        <button
          onClick={() => zoomAt(1)}
          className="flex size-8 items-center justify-center rounded-full text-white/80 hover:bg-white/10"
          title="Tamanho original"
        >
          <Scan className="size-4" />
        </button>
      </div>
    </div>
  );
};
