import { describe, expect, it } from "vitest";
import {
  InMemoryDraftsLibrary,
  enforceDraftQuota,
  recoverCorruptedDraft,
  type DraftRecord,
} from "./drafts-library";

interface SampleDraftData {
  captions: string[];
  meta?: { font: string };
}

function createClock(start = 1_000, step = 100): () => number {
  let current = start;
  return () => {
    const value = current;
    current += step;
    return value;
  };
}

describe("InMemoryDraftsLibrary", () => {
  it("supports create, get, list sorted by updatedAtMs desc, rename, and delete", () => {
    const library = new InMemoryDraftsLibrary<SampleDraftData>({
      now: createClock(100, 10),
    });

    const first = library.create({
      title: "First",
      templateId: "drake",
      data: { captions: ["A", "B"] },
    });
    const second = library.create({
      title: "Second",
      templateId: "distracted-bf",
      data: { captions: ["C", "D"] },
    });

    expect(library.size).toBe(2);
    expect(library.get(first.id)).toEqual(first);
    expect(library.list().map((d) => d.id)).toEqual([second.id, first.id]);

    const renamed = library.rename(first.id, "  First Renamed  ");
    expect(renamed?.title).toBe("First Renamed");
    expect(library.list().map((d) => d.id)).toEqual([first.id, second.id]);

    expect(library.rename("missing-id", "Nope")).toBeNull();
    expect(library.delete(second.id)).toBe(true);
    expect(library.delete(second.id)).toBe(false);
    expect(library.get(second.id)).toBeNull();
    expect(library.size).toBe(1);
  });

  it("isolates duplicated drafts and their versions from the original", () => {
    const library = new InMemoryDraftsLibrary<SampleDraftData>({
      now: createClock(1_000, 50),
    });

    const original = library.create({
      title: "Launch Meme",
      templateId: "drake",
      data: { captions: ["Old"], meta: { font: "Impact" } },
    });
    const snapshot = library.saveNamedSnapshot(original.id, "v1");
    expect(snapshot).not.toBeNull();
    library.pinVersion(original.id, snapshot!.id);

    const copy = library.duplicate(original.id);
    expect(copy).not.toBeNull();
    expect(copy!.id).not.toBe(original.id);
    expect(copy!.title).toBe("Launch Meme (Copy)");
    expect(copy!.pinned).toBe(false);
    expect(copy!.versions).toHaveLength(1);
    expect(copy!.versions[0].id).not.toBe(snapshot!.id);
    expect(copy!.versions[0].pinned).toBe(false);

    // Mutate returned copy and ensure stored records are completely unaffected.
    copy!.data.captions.push("Mutated");
    copy!.data.meta!.font = "Arial";
    copy!.versions[0].data.captions.push("Mutated Snapshot");

    const reloadedOriginal = library.get(original.id)!;
    const reloadedCopy = library.get(copy!.id)!;
    expect(reloadedOriginal.data.captions).toEqual(["Old"]);
    expect(reloadedOriginal.data.meta?.font).toBe("Impact");
    expect(reloadedOriginal.versions[0].data.captions).toEqual(["Old"]);
    expect(reloadedCopy.data.captions).toEqual(["Old"]);

    expect(library.duplicate("missing")).toBeNull();
  });

  it("saves named snapshots and pins versions safely", () => {
    const library = new InMemoryDraftsLibrary<SampleDraftData>({
      now: createClock(500, 25),
    });

    const draft = library.create({
      title: "Pinned Test",
      templateId: "two-buttons",
      data: { captions: ["Left", "Right"] },
    });

    const snap = library.saveNamedSnapshot(draft.id, "Final review");
    expect(snap).not.toBeNull();
    expect(snap?.label).toBe("Final review");
    expect(snap?.pinned).toBe(false);

    expect(library.saveNamedSnapshot("missing", "x")).toBeNull();
    expect(library.pinVersion("missing", snap!.id)).toBeNull();
    expect(library.pinVersion(draft.id, "missing-version")).toBeNull();

    const pinnedDraft = library.pinVersion(draft.id, snap!.id);
    expect(pinnedDraft?.pinned).toBe(true);
    expect(pinnedDraft?.versions[0].pinned).toBe(true);
  });
});

describe("enforceDraftQuota", () => {
  it("evicts oldest non-pinned drafts when exceeding maxCount while preserving pinned drafts", () => {
    const makeDraft = (
      id: string,
      updatedAtMs: number,
      pinned = false,
      versionPinned = false,
    ): DraftRecord<{ text: string }> => ({
      id,
      title: id,
      templateId: "drake",
      data: { text: "hi" },
      createdAtMs: updatedAtMs,
      updatedAtMs,
      pinned,
      versions: versionPinned
        ? [{ id: `${id}-v1`, label: "v1", createdAtMs: updatedAtMs, pinned: true, data: { text: "hi" } }]
        : [],
      recovered: false,
    });

    const drafts = [
      makeDraft("oldest-pinned", 100, true),
      makeDraft("oldest-free", 200, false),
      makeDraft("mid-version-pinned", 300, false, true),
      makeDraft("mid-free", 400, false),
      makeDraft("newest-free", 500, false),
    ];

    const result = enforceDraftQuota(drafts, 3, 4_000_000);
    expect(result.evicted.map((d) => d.id)).toEqual(["oldest-free", "mid-free"]);
    expect(result.kept.map((d) => d.id)).toEqual([
      "newest-free",
      "mid-version-pinned",
      "oldest-pinned",
    ]);
  });

  it("evicts oldest non-pinned drafts when exceeding maxTotalBytes", () => {
    const drafts = [
      { id: "d1", updatedAtMs: 100, pinned: true, payload: "a".repeat(200) },
      { id: "d2", updatedAtMs: 200, pinned: false, payload: "b".repeat(200) },
      { id: "d3", updatedAtMs: 300, pinned: false, payload: "c".repeat(200) },
    ];

    const result = enforceDraftQuota(drafts, 25, 550);
    expect(result.evicted.map((d) => d.id)).toEqual(["d2"]);
    expect(result.kept.map((d) => d.id)).toEqual(["d3", "d1"]);
    expect(result.totalBytes).toBeLessThanOrEqual(550);
  });
});

describe("recoverCorruptedDraft", () => {
  it("parses valid draft JSON cleanly with recovered: false", () => {
    const raw = JSON.stringify({
      id: "draft-42",
      title: "Saved Meme",
      templateId: "drake",
      data: { captions: ["Yes"] },
      createdAtMs: 1000,
      updatedAtMs: 2000,
      pinned: true,
      versions: [],
    });

    const draft = recoverCorruptedDraft<SampleDraftData>(raw, "fallback-template", () => 9999);
    expect(draft.recovered).toBe(false);
    expect(draft.id).toBe("draft-42");
    expect(draft.title).toBe("Saved Meme");
    expect(draft.templateId).toBe("drake");
    expect(draft.data.captions).toEqual(["Yes"]);
    expect(draft.pinned).toBe(true);
  });

  it("returns a clean recovery stub for malformed, empty, or invalid JSON", () => {
    const cases: (string | null | undefined)[] = [
      null,
      undefined,
      "",
      "   ",
      "{not-valid-json",
      "[]",
      JSON.stringify({ title: "No template" }),
      JSON.stringify({ templateId: "   " }),
    ];

    for (const raw of cases) {
      const recovered = recoverCorruptedDraft(raw, "fallback-tpl", () => 5000);
      expect(recovered.recovered).toBe(true);
      expect(recovered.templateId).toBe("fallback-tpl");
      expect(recovered.title).toBe("Recovered Draft");
      expect(recovered.pinned).toBe(false);
      expect(recovered.versions).toEqual([]);
      expect(recovered.updatedAtMs).toBe(5000);
    }
  });
});
