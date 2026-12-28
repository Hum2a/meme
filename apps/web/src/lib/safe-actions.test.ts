import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDebouncedAutosave,
  deserializeHistoryEntries,
  runUndoableDestructiveAction,
  serializeHistoryEntries,
} from "./safe-actions";

interface EditorSnapshot {
  templateId: string;
  layers: Array<{ id: string; text: string }>;
}

describe("runUndoableDestructiveAction", () => {
  it("captures an isolated deep-cloned snapshot before applying the action", () => {
    const state: EditorSnapshot = {
      templateId: "drake",
      layers: [
        { id: "top", text: "Manual backups" },
        { id: "bottom", text: "Undo-safe actions" },
      ],
    };

    const recorded: Array<{ label: string; snapshot: EditorSnapshot }> = [];

    const outcome = runUndoableDestructiveAction({
      label: "Clear all layers",
      snapshotBefore: state,
      apply: () => {
        const removedCount = state.layers.length;
        state.layers.length = 0;
        return removedCount;
      },
      onRecordUndo: (entry) => {
        recorded.push(entry);
      },
    });

    expect(outcome.label).toBe("Clear all layers");
    expect(outcome.result).toBe(2);
    expect(state.layers).toEqual([]);

    expect(recorded).toHaveLength(1);
    expect(recorded[0].label).toBe("Clear all layers");
    expect(recorded[0].snapshot.layers).toHaveLength(2);

    // Mutating the recorded entry must not affect undo().
    recorded[0].snapshot.layers[0].text = "corrupted recorded";

    const restored = outcome.undo();
    expect(restored).toEqual({
      templateId: "drake",
      layers: [
        { id: "top", text: "Manual backups" },
        { id: "bottom", text: "Undo-safe actions" },
      ],
    });

    // Mutating the returned undo snapshot must not affect subsequent undo() calls.
    restored.layers[1].text = "corrupted restored";
    expect(outcome.undo().layers[1].text).toBe("Undo-safe actions");
  });

  it("works without onRecordUndo callback", () => {
    const original = { items: ["a", "b"] };
    const { undo } = runUndoableDestructiveAction({
      label: "Delete item",
      snapshotBefore: original,
      apply: () => {
        original.items.pop();
      },
    });

    expect(original.items).toEqual(["a"]);
    expect(undo()).toEqual({ items: ["a", "b"] });
  });
});

describe("serializeHistoryEntries / deserializeHistoryEntries", () => {
  it("round-trips valid history entries", () => {
    const entries = [
      { label: "Initial", timestampMs: 1000, state: { count: 0 } },
      { label: "Increment", timestampMs: 2000, state: { count: 1 } },
    ];

    const serialized = serializeHistoryEntries(entries);
    expect(deserializeHistoryEntries<typeof entries[number]>(serialized)).toEqual(entries);
  });

  it("retains only the most recent maxEntries (default 20)", () => {
    const entries = Array.from({ length: 25 }, (_, i) => ({
      label: `step-${i}`,
      index: i,
    }));

    const defaultSerialized = serializeHistoryEntries(entries);
    const defaultParsed = deserializeHistoryEntries<{ label: string; index: number }>(
      defaultSerialized,
    );
    expect(defaultParsed).toHaveLength(20);
    expect(defaultParsed[0].index).toBe(5);
    expect(defaultParsed[19].index).toBe(24);

    const customSerialized = serializeHistoryEntries(entries, 3);
    const customParsed = deserializeHistoryEntries<{ label: string; index: number }>(
      customSerialized,
    );
    expect(customParsed.map((e) => e.index)).toEqual([22, 23, 24]);

    expect(serializeHistoryEntries(entries, 0)).toBe("[]");
    expect(serializeHistoryEntries([], 10)).toBe("[]");
  });

  it("recovers safely by returning [] on corrupted or non-array input", () => {
    expect(deserializeHistoryEntries(null)).toEqual([]);
    expect(deserializeHistoryEntries(undefined)).toEqual([]);
    expect(deserializeHistoryEntries("")).toEqual([]);
    expect(deserializeHistoryEntries("   ")).toEqual([]);
    expect(deserializeHistoryEntries("{not valid json")).toEqual([]);
    expect(deserializeHistoryEntries('{"not":"an array"}')).toEqual([]);
    expect(deserializeHistoryEntries("42")).toEqual([]);
    expect(deserializeHistoryEntries('"hello"')).toEqual([]);
    expect(deserializeHistoryEntries("null")).toEqual([]);
  });
});

describe("createDebouncedAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces rapid calls and saves only the latest value after delayMs", () => {
    const saveFn = vi.fn<(value: string) => void>();
    const autosave = createDebouncedAutosave(saveFn, 400);

    autosave.schedule("v1");
    vi.advanceTimersByTime(200);
    autosave.schedule("v2");
    vi.advanceTimersByTime(200);
    autosave.schedule("v3");

    expect(autosave.isPending()).toBe(true);
    expect(saveFn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(399);
    expect(saveFn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith("v3");
    expect(autosave.isPending()).toBe(false);
  });

  it("uses default delayMs of 400", () => {
    const saveFn = vi.fn<(value: number) => void>();
    const autosave = createDebouncedAutosave(saveFn);

    autosave.schedule(1);
    vi.advanceTimersByTime(399);
    expect(saveFn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith(1);
  });

  it("supports flush() to save immediately and clear pending timer", () => {
    const saveFn = vi.fn<(value: string) => void>();
    const autosave = createDebouncedAutosave(saveFn, 400);

    autosave.flush();
    expect(saveFn).not.toHaveBeenCalled();

    autosave.schedule("draft-a");
    autosave.schedule("draft-b");
    expect(autosave.isPending()).toBe(true);

    autosave.flush();
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledWith("draft-b");
    expect(autosave.isPending()).toBe(false);

    vi.advanceTimersByTime(1000);
    expect(saveFn).toHaveBeenCalledTimes(1);
  });

  it("supports cancel() to drop pending save and clear timer", () => {
    const saveFn = vi.fn<(value: string) => void>();
    const autosave = createDebouncedAutosave(saveFn, 400);

    autosave.schedule("unsaved");
    expect(autosave.isPending()).toBe(true);

    autosave.cancel();
    expect(autosave.isPending()).toBe(false);

    vi.advanceTimersByTime(1000);
    expect(saveFn).not.toHaveBeenCalled();

    autosave.flush();
    expect(saveFn).not.toHaveBeenCalled();
  });
});
