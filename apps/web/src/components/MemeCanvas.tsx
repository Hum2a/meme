import { useEffect, useRef, useState } from "react";
import type { MemeDocument } from "@meme/shared";
import { renderMemeToCanvas } from "../lib/canvas-renderer";

interface MemeCanvasProps {
  doc: MemeDocument;
  selectedLayerId: string | null;
  showSafeArea: boolean;
  onSelectLayer: (id: string) => void;
  onMoveLayer: (id: string, x: number, y: number) => void;
}

export function MemeCanvas({
  doc,
  selectedLayerId,
  showSafeArea,
  onSelectLayer,
  onMoveLayer,
}: MemeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    void renderMemeToCanvas(canvasRef.current, doc);
  }, [doc]);

  const toNormalized = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width));
    const y = Math.min(0.95, Math.max(0.05, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toNormalized(e);
    // Pick nearest layer center within threshold
    let bestId: string | null = selectedLayerId;
    let bestDist = Infinity;
    for (const layer of doc.layers) {
      if (layer.hidden || layer.locked) continue;
      const dist = Math.hypot(layer.x - pt.x, layer.y - pt.y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = layer.id;
      }
    }
    if (bestId && bestDist < 0.28) {
      const target = doc.layers.find((l) => l.id === bestId);
      if (!target || target.hidden || target.locked) return;
      onSelectLayer(bestId);
      setDraggingId(bestId);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingId) return;
    const pt = toNormalized(e);
    onMoveLayer(draggingId, Number(pt.x.toFixed(3)), Number(pt.y.toFixed(3)));
  };

  const handlePointerUp = () => {
    setDraggingId(null);
  };

  return (
    <div className="relative select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="w-full h-auto max-h-[640px] object-contain rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/50 cursor-grab active:cursor-grabbing touch-none"
        aria-label="Interactive meme canvas preview — drag to reposition text layers"
      />
      {showSafeArea && (
        <div className="pointer-events-none absolute inset-[8%] rounded-xl border-2 border-dashed border-amber-400/60 flex items-start justify-end p-2">
          <span className="text-[10px] font-mono bg-amber-500/20 text-amber-200 px-1.5 py-0.5 rounded">
            SAFE AREA
          </span>
        </div>
      )}
    </div>
  );
}
