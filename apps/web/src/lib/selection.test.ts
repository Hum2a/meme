import { describe, expect, it } from "vitest";
import {
  computeSnapGuides,
  getLayersInMarquee,
  hitTestLayers,
  toggleLayerSelection,
  type SelectableLayer,
} from "./selection";

const sampleLayers: SelectableLayer[] = [
  { id: "bottom", x: 0.5, y: 0.5 },
  { id: "top", x: 0.52, y: 0.51 },
  { id: "hidden-top", x: 0.5, y: 0.5, hidden: true },
  { id: "locked-top", x: 0.5, y: 0.5, locked: true },
  { id: "corner", x: 0.15, y: 0.2 },
];

describe("hitTestLayers", () => {
  it("returns the topmost unlocked, non-hidden layer within threshold", () => {
    expect(hitTestLayers(sampleLayers, { x: 0.5, y: 0.5 })).toBe("top");
  });

  it("ignores hidden and locked layers", () => {
    const layers: SelectableLayer[] = [
      { id: "visible", x: 0.5, y: 0.5 },
      { id: "hidden", x: 0.5, y: 0.5, hidden: true },
      { id: "locked", x: 0.5, y: 0.5, locked: true },
    ];
    expect(hitTestLayers(layers, { x: 0.5, y: 0.5 })).toBe("visible");
  });

  it("returns null when clicking empty space outside threshold", () => {
    expect(hitTestLayers(sampleLayers, { x: 0.9, y: 0.9 }, 0.15)).toBeNull();
  });
});

describe("toggleLayerSelection", () => {
  it("replaces selection on non-additive click", () => {
    expect(toggleLayerSelection(["a", "b"], "c", false)).toEqual(["c"]);
    expect(toggleLayerSelection(["a", "b"], "a", false)).toEqual(["a"]);
  });

  it("toggles membership on additive (Shift) click", () => {
    expect(toggleLayerSelection(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleLayerSelection(["a", "b"], "a", true)).toEqual(["b"]);
  });
});

describe("getLayersInMarquee", () => {
  it("selects unlocked, non-hidden layers intersecting the marquee rect", () => {
    const hits = getLayersInMarquee(sampleLayers, {
      x1: 0.1,
      y1: 0.1,
      x2: 0.6,
      y2: 0.6,
    });
    expect(hits).toEqual(["bottom", "top", "corner"]);
  });

  it("handles reversed drag directions (bottom-right to top-left)", () => {
    const hits = getLayersInMarquee(sampleLayers, {
      x1: 0.25,
      y1: 0.3,
      x2: 0.1,
      y2: 0.1,
    });
    expect(hits).toEqual(["corner"]);
  });

  it("returns empty array when marquee covers no selectable layers", () => {
    const hits = getLayersInMarquee(sampleLayers, {
      x1: 0.7,
      y1: 0.7,
      x2: 0.9,
      y2: 0.9,
    });
    expect(hits).toEqual([]);
  });
});

describe("computeSnapGuides", () => {
  it("snaps to canvas center and safe-area edges", () => {
    const centerSnap = computeSnapGuides(0.49, 0.51, [], "moving");
    expect(centerSnap.x).toBe(0.5);
    expect(centerSnap.y).toBe(0.5);
    expect(centerSnap.guides).toEqual([
      { axis: "x", pos: 0.5, label: "Center" },
      { axis: "y", pos: 0.5, label: "Center" },
    ]);

    const safeSnap = computeSnapGuides(0.09, 0.91, [], "moving");
    expect(safeSnap.x).toBe(0.08);
    expect(safeSnap.y).toBe(0.92);
    expect(safeSnap.guides).toHaveLength(2);
  });

  it("snaps to another unlocked, non-hidden layer's center", () => {
    const layers: SelectableLayer[] = [
      { id: "moving", x: 0.3, y: 0.3 },
      { id: "anchor", x: 0.32, y: 0.74 },
      { id: "hidden-anchor", x: 0.31, y: 0.31, hidden: true },
      { id: "locked-anchor", x: 0.31, y: 0.31, locked: true },
    ];
    const snap = computeSnapGuides(0.31, 0.75, layers, "moving");
    expect(snap.x).toBe(0.32);
    expect(snap.y).toBe(0.74);
    expect(snap.guides).toEqual([
      { axis: "x", pos: 0.32, label: "Align X" },
      { axis: "y", pos: 0.74, label: "Align Y" },
    ]);
  });

  it("does not snap when outside tolerance", () => {
    const snap = computeSnapGuides(0.25, 0.75, [], "moving");
    expect(snap.x).toBe(0.25);
    expect(snap.y).toBe(0.75);
    expect(snap.guides).toEqual([]);
  });
});
