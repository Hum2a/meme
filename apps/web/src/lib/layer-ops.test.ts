import { describe, expect, it } from "vitest";
import {
  applyBulkLayerAction,
  computeLayerBounds,
  groupLayers,
  planFlattenLayers,
  ungroupLayers,
  type LayerLike,
} from "./layer-ops";

function makeSampleLayers(): LayerLike[] {
  return [
    { id: "a", x: 0.2, y: 0.25, text: "Top", maxWidth: 0.6, fontSize: 0.08 },
    { id: "b", x: 0.8, y: 0.75, text: "Bottom", maxWidth: 0.5, fontSize: 0.06 },
    { id: "c", x: 0.5, y: 0.5, text: "Hidden", hidden: true },
    { id: "d", x: 0.4, y: 0.6, text: "Locked", locked: true },
  ];
}

describe("groupLayers / ungroupLayers", () => {
  it("assigns groupId only to selected layers without mutating inputs", () => {
    const input = makeSampleLayers();
    const snapshot = structuredClone(input);

    const grouped = groupLayers(input, ["a", "b"], "grp-1");

    expect(grouped[0].groupId).toBe("grp-1");
    expect(grouped[1].groupId).toBe("grp-1");
    expect(grouped[2].groupId).toBeUndefined();
    expect(grouped[3].groupId).toBeUndefined();
    expect(input).toEqual(snapshot);
    expect(grouped).not.toBe(input);
    expect(grouped[0]).not.toBe(input[0]);
  });

  it("trims groupId and leaves layers unchanged when groupId or selection is empty", () => {
    const input = makeSampleLayers();

    const trimmed = groupLayers(input, ["a"], "  grp-trim  ");
    expect(trimmed[0].groupId).toBe("grp-trim");

    const emptyGroup = groupLayers(input, ["a"], "   ");
    expect(emptyGroup[0].groupId).toBeUndefined();

    const emptySelection = groupLayers(input, [], "grp-1");
    expect(emptySelection[0].groupId).toBeUndefined();
  });

  it("ungroups only layers matching the target groupId without mutating inputs", () => {
    const input: LayerLike[] = [
      { id: "a", x: 0.2, y: 0.2, groupId: "grp-1" },
      { id: "b", x: 0.4, y: 0.4, groupId: "grp-1" },
      { id: "c", x: 0.6, y: 0.6, groupId: "grp-2" },
    ];
    const snapshot = structuredClone(input);

    const ungrouped = ungroupLayers(input, "grp-1");

    expect("groupId" in ungrouped[0]).toBe(false);
    expect("groupId" in ungrouped[1]).toBe(false);
    expect(ungrouped[2].groupId).toBe("grp-2");
    expect(input).toEqual(snapshot);
  });
});

describe("applyBulkLayerAction", () => {
  it("handles hide and show actions immutably", () => {
    const input = makeSampleLayers();
    const snapshot = structuredClone(input);

    const hidden = applyBulkLayerAction(input, ["a", "b"], "hide");
    expect(hidden[0].hidden).toBe(true);
    expect(hidden[1].hidden).toBe(true);
    expect(hidden[2].hidden).toBe(true);
    expect(hidden[3].hidden).toBeUndefined();
    expect(input).toEqual(snapshot);

    const shown = applyBulkLayerAction(hidden, ["b", "c"], "show");
    expect(shown[0].hidden).toBe(true);
    expect(shown[1].hidden).toBe(false);
    expect(shown[2].hidden).toBe(false);
  });

  it("handles lock and unlock actions immutably", () => {
    const input = makeSampleLayers();

    const locked = applyBulkLayerAction(input, ["a"], "lock");
    expect(locked[0].locked).toBe(true);
    expect(input[0].locked).toBeUndefined();

    const unlocked = applyBulkLayerAction(locked, ["a", "d"], "unlock");
    expect(unlocked[0].locked).toBe(false);
    expect(unlocked[3].locked).toBe(false);
  });

  it("handles delete action immutably including deleting all layers", () => {
    const input = makeSampleLayers();

    const afterDelete = applyBulkLayerAction(input, ["b", "c"], "delete");
    expect(afterDelete.map((l) => l.id)).toEqual(["a", "d"]);
    expect(input).toHaveLength(4);

    const deletedAll = applyBulkLayerAction(
      input,
      input.map((l) => l.id),
      "delete",
    );
    expect(deletedAll).toEqual([]);
  });

  it("handles align-center-x and align-center-y without affecting the other axis", () => {
    const input = makeSampleLayers();

    const centeredX = applyBulkLayerAction(input, ["a", "b"], "align-center-x");
    expect(centeredX[0]).toMatchObject({ id: "a", x: 0.5, y: 0.25 });
    expect(centeredX[1]).toMatchObject({ id: "b", x: 0.5, y: 0.75 });
    expect(centeredX[3]).toMatchObject({ id: "d", x: 0.4, y: 0.6 });

    const centeredY = applyBulkLayerAction(input, ["a", "b"], "align-center-y");
    expect(centeredY[0]).toMatchObject({ id: "a", x: 0.2, y: 0.5 });
    expect(centeredY[1]).toMatchObject({ id: "b", x: 0.8, y: 0.5 });
    expect(centeredY[3]).toMatchObject({ id: "d", x: 0.4, y: 0.6 });
  });
});

describe("computeLayerBounds", () => {
  it("computes normalized bounds from center, maxWidth, fontSize, and line count", () => {
    const bounds = computeLayerBounds({
      id: "t1",
      x: 0.5,
      y: 0.5,
      maxWidth: 0.6,
      fontSize: 0.08,
      text: "Line 1\nLine 2",
    });

    expect(bounds.left).toBeCloseTo(0.2);
    expect(bounds.right).toBeCloseTo(0.8);
    expect(bounds.width).toBeCloseTo(0.6);
    expect(bounds.height).toBeCloseTo(0.2);
    expect(bounds.top).toBeCloseTo(0.4);
    expect(bounds.bottom).toBeCloseTo(0.6);
    expect(bounds.centerX).toBeCloseTo(0.5);
    expect(bounds.centerY).toBeCloseTo(0.5);
  });

  it("clamps bounds cleanly within the [0, 1] canvas range", () => {
    const bounds = computeLayerBounds({
      id: "edge",
      x: 0.05,
      y: 0.98,
      maxWidth: 0.5,
      fontSize: 0.1,
    });

    expect(bounds.left).toBe(0);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(1);
    expect(bounds.bottom).toBe(1);
    expect(bounds.x).toBe(bounds.left);
    expect(bounds.y).toBe(bounds.top);
    expect(bounds.width).toBeCloseTo(bounds.right - bounds.left);
    expect(bounds.height).toBeCloseTo(bounds.bottom - bounds.top);
  });
});

describe("planFlattenLayers", () => {
  it("returns ok: true with flattenedCount, keptLayers, and mergedLayerIds", () => {
    const input = makeSampleLayers();
    const snapshot = structuredClone(input);

    const plan = planFlattenLayers(input, ["a", "b", "c", "d"]);

    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    expect(plan.flattenedCount).toBe(2);
    expect(plan.mergedLayerIds).toEqual(["a", "b"]);
    expect(plan.keptLayers.map((l) => l.id)).toEqual(["c", "d"]);
    expect(input).toEqual(snapshot);
  });

  it("rejects when fewer than 2 unlocked, non-hidden layers are selected", () => {
    const input = makeSampleLayers();

    const noneSelected = planFlattenLayers(input, []);
    expect(noneSelected).toEqual({
      ok: false,
      reason: "Select at least 2 unlocked, non-hidden layers to flatten.",
      eligibleCount: 0,
    });

    const onlyOneEligible = planFlattenLayers(input, ["a", "c", "d"]);
    expect(onlyOneEligible).toEqual({
      ok: false,
      reason: "Select at least 2 unlocked, non-hidden layers to flatten.",
      eligibleCount: 1,
    });
  });
});
