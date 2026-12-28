import { useCallback, useEffect, useRef, useState } from "react";
import type { MemeDocument, TextLayer } from "@meme/shared";
import { renderMemeToCanvas } from "../lib/canvas-renderer";
import {
  computeSnapGuides,
  getLayersInMarquee,
  hitTestLayers,
  toggleLayerSelection,
  type NormalizedRect,
  type SnapGuide,
} from "../lib/selection";

interface MemeCanvasProps {
  doc: MemeDocument;
  selectedLayerId: string | null;
  showSafeArea: boolean;
  onSelectLayer: (id: string) => void;
  onMoveLayer: (id: string, x: number, y: number) => void;
  selectedLayerIds?: string[];
  onSelectLayers?: (ids: string[]) => void;
}

const MIN_MARQUEE_DRAG = 0.015;

function getOverlayBoxStyle(layer: TextLayer): React.CSSProperties {
  const widthPct = Math.min(92, Math.max(18, (layer.maxWidth ?? 0.5) * 60));
  const lines = Math.max(1, layer.text.split("\n").length);
  const heightPct = Math.min(
    45,
    Math.max(8, (layer.fontSize ?? 0.075) * 100 * 1.45 * lines),
  );
  const rotation = layer.rotation ?? 0;

  return {
    left: `${layer.x * 100}%`,
    top: `${layer.y * 100}%`,
    width: `${widthPct}%`,
    height: `${heightPct}%`,
    transform: `translate(-50%, -50%)${rotation ? ` rotate(${rotation}deg)` : ""}`,
  };
}

export function MemeCanvas({
  doc,
  selectedLayerId,
  showSafeArea,
  onSelectLayer,
  onMoveLayer,
  selectedLayerIds,
  onSelectLayers,
}: MemeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<NormalizedRect | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [internalSelectedIds, setInternalSelectedIds] = useState<string[]>(
    selectedLayerId ? [selectedLayerId] : [],
  );

  const isControlled = selectedLayerIds !== undefined;
  const activeSelectedIds = isControlled
    ? selectedLayerIds
    : internalSelectedIds;

  useEffect(() => {
    if (isControlled) return;
    setInternalSelectedIds((prev) => {
      if (!selectedLayerId) return [];
      if (prev.includes(selectedLayerId)) return prev;
      return [selectedLayerId];
    });
  }, [selectedLayerId, isControlled]);

  const applySelection = useCallback(
    (ids: string[]) => {
      if (!isControlled) {
        setInternalSelectedIds(ids);
      }
      onSelectLayers?.(ids);
    },
    [isControlled, onSelectLayers],
  );

  useEffect(() => {
    if (!canvasRef.current) return;
    void renderMemeToCanvas(canvasRef.current, doc);
  }, [doc]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      applySelection([]);
      setMarquee(null);
      setGuides([]);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [applySelection]);

  const toNormalized = (
    e: React.PointerEvent<HTMLCanvasElement>,
    clampMin = 0.05,
    clampMax = 0.95,
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(
      clampMax,
      Math.max(clampMin, (e.clientX - rect.left) / rect.width),
    );
    const y = Math.min(
      clampMax,
      Math.max(clampMin, (e.clientY - rect.top) / rect.height),
    );
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toNormalized(e, 0, 1);
    const hitId = hitTestLayers(doc.layers, pt);

    if (hitId) {
      const nextIds = toggleLayerSelection(
        activeSelectedIds,
        hitId,
        e.shiftKey,
      );
      applySelection(nextIds);
      if (!e.shiftKey || nextIds.includes(hitId)) {
        onSelectLayer(hitId);
        setDraggingId(hitId);
        setMarquee(null);
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    if (!e.shiftKey) {
      applySelection([]);
    }
    setMarquee({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingId) {
      const pt = toNormalized(e, 0.05, 0.95);
      const snapped = computeSnapGuides(pt.x, pt.y, doc.layers, draggingId);
      setGuides(snapped.guides);
      onMoveLayer(
        draggingId,
        Number(snapped.x.toFixed(3)),
        Number(snapped.y.toFixed(3)),
      );
      return;
    }

    if (marquee) {
      const pt = toNormalized(e, 0, 1);
      setMarquee((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingId) {
      setDraggingId(null);
      setGuides([]);
      return;
    }

    if (marquee) {
      const dragDist = Math.hypot(
        marquee.x2 - marquee.x1,
        marquee.y2 - marquee.y1,
      );
      if (dragDist >= MIN_MARQUEE_DRAG) {
        const hits = getLayersInMarquee(doc.layers, marquee);
        const nextIds = e.shiftKey
          ? Array.from(new Set([...activeSelectedIds, ...hits]))
          : hits;
        applySelection(nextIds);
        if (hits.length > 0) {
          onSelectLayer(hits[hits.length - 1]);
        }
      }
      setMarquee(null);
    }
  };

  const selectedLayers = doc.layers.filter(
    (layer) =>
      activeSelectedIds.includes(layer.id) && !layer.hidden && !layer.locked,
  );

  const marqueeStyle: React.CSSProperties | null = marquee
    ? {
        left: `${Math.min(marquee.x1, marquee.x2) * 100}%`,
        top: `${Math.min(marquee.y1, marquee.y2) * 100}%`,
        width: `${Math.abs(marquee.x2 - marquee.x1) * 100}%`,
        height: `${Math.abs(marquee.y2 - marquee.y1) * 100}%`,
      }
    : null;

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

      {/* Export-excluded selection & transform handle overlay */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
        aria-hidden="true"
      >
        {selectedLayers.map((layer) => (
          <div
            key={layer.id}
            style={getOverlayBoxStyle(layer)}
            className="absolute rounded-md border border-indigo-400/80 ring-1 ring-indigo-300/30"
          >
            <span className="absolute -left-1 -top-1 h-2 w-2 rounded-[2px] border border-indigo-500 bg-white shadow-sm" />
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-[2px] border border-indigo-500 bg-white shadow-sm" />
            <span className="absolute -bottom-1 -left-1 h-2 w-2 rounded-[2px] border border-indigo-500 bg-white shadow-sm" />
            <span className="absolute -bottom-1 -right-1 h-2 w-2 rounded-[2px] border border-indigo-500 bg-white shadow-sm" />
          </div>
        ))}

        {/* Snap guide lines */}
        {guides.map((guide, index) =>
          guide.axis === "x" ? (
            <div
              key={`x-${guide.pos}-${index}`}
              style={{ left: `${guide.pos * 100}%` }}
              className="absolute inset-y-0 -translate-x-1/2 border-l border-dashed border-cyan-400/90"
            >
              <span className="absolute top-2 left-1 whitespace-nowrap rounded bg-cyan-500/90 px-1 py-0.5 font-mono text-[9px] font-medium text-zinc-950">
                {guide.label}
              </span>
            </div>
          ) : (
            <div
              key={`y-${guide.pos}-${index}`}
              style={{ top: `${guide.pos * 100}%` }}
              className="absolute inset-x-0 -translate-y-1/2 border-t border-dashed border-cyan-400/90"
            >
              <span className="absolute left-2 top-1 whitespace-nowrap rounded bg-cyan-500/90 px-1 py-0.5 font-mono text-[9px] font-medium text-zinc-950">
                {guide.label}
              </span>
            </div>
          ),
        )}

        {/* Marquee drag selection box */}
        {marqueeStyle && (
          <div
            style={marqueeStyle}
            className="absolute rounded-sm border border-dashed border-indigo-400 bg-indigo-500/15"
          />
        )}
      </div>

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
