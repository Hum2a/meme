import { useEffect, useRef } from "react";
import type { MemeDocument } from "@meme/shared";
import { renderMemeToCanvas } from "../lib/canvas-renderer";

interface MemeCanvasProps {
  doc: MemeDocument;
}

export function MemeCanvas({ doc }: MemeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    void renderMemeToCanvas(canvasRef.current, doc);
  }, [doc]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-auto max-h-[640px] object-contain rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/50"
      aria-label="Live meme canvas preview"
    />
  );
}
