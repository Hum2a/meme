import { describe, expect, it, vi } from "vitest";
import {
  CHANGELOG_ENTRIES,
  DRAFT_STORAGE_KEY,
  ONBOARDING_STEPS,
  clearDraftFromStorage,
  getOnboardingProgress,
  loadDraftFromStorage,
  retryWithBackoff,
  saveDraftToStorage,
  type EditorDraft,
  type StorageLike,
} from "./resilience";

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe("draft storage helpers", () => {
  it("round-trips save, load, and clear using DRAFT_STORAGE_KEY", () => {
    const storage = createMemoryStorage();
    const draft: EditorDraft = {
      templateId: "drake-hotline-bling",
      savedAt: 1700000000000,
      layers: [{ id: "top", text: "Hello" }],
    };

    expect(saveDraftToStorage(storage, draft)).toBe(true);
    expect(storage.store.has(DRAFT_STORAGE_KEY)).toBe(true);
    expect(loadDraftFromStorage(storage)).toEqual(draft);
    expect(clearDraftFromStorage(storage)).toBe(true);
    expect(loadDraftFromStorage(storage)).toBeNull();
  });

  it("returns null for corrupted JSON or drafts missing required fields", () => {
    const storage = createMemoryStorage();

    storage.setItem(DRAFT_STORAGE_KEY, "{not-valid-json");
    expect(loadDraftFromStorage(storage)).toBeNull();

    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ savedAt: 123 }));
    expect(loadDraftFromStorage(storage)).toBeNull();

    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ templateId: " ", savedAt: 123 }));
    expect(loadDraftFromStorage(storage)).toBeNull();

    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ templateId: "valid", savedAt: -1 }));
    expect(loadDraftFromStorage(storage)).toBeNull();

    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ templateId: "valid", savedAt: "now" }));
    expect(loadDraftFromStorage(storage)).toBeNull();
  });

  it("survives quota errors and throwing storage without throwing", () => {
    const quotaStorage: StorageLike = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };

    expect(
      saveDraftToStorage(quotaStorage, { templateId: "drake", savedAt: Date.now() }),
    ).toBe(false);
    expect(loadDraftFromStorage(quotaStorage)).toBeNull();
    expect(clearDraftFromStorage(quotaStorage)).toBe(false);
  });
});

describe("retryWithBackoff", () => {
  it("succeeds on the 2nd attempt after one transient failure with exponential delay", async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce("ok");
    const sleep = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);

    const result = await retryWithBackoff(fn, { attempts: 3, baseDelayMs: 50, sleep });

    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(50);
  });

  it("throws the last error after exhausting max attempts", async () => {
    const finalError = new Error("final failure");
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("attempt 1"))
      .mockRejectedValueOnce(new Error("attempt 2"))
      .mockRejectedValueOnce(finalError);
    const sleep = vi.fn<(ms: number) => Promise<void>>().mockResolvedValue(undefined);

    await expect(
      retryWithBackoff(fn, { attempts: 3, baseDelayMs: 100, sleep }),
    ).rejects.toBe(finalError);

    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 100);
    expect(sleep).toHaveBeenNthCalledWith(2, 200);
  });
});

describe("onboarding helpers", () => {
  it("clamps duplicate and unknown IDs and reports completion accurately", () => {
    const empty = getOnboardingProgress([]);
    expect(empty.completed).toBe(0);
    expect(empty.total).toBe(ONBOARDING_STEPS.length);
    expect(empty.percent).toBe(0);
    expect(empty.isComplete).toBe(false);
    expect(empty.nextStep?.id).toBe("pick-template");

    const partial = getOnboardingProgress([
      "pick-template",
      "pick-template",
      "unknown-step",
      "edit-text",
    ]);
    expect(partial.completed).toBe(2);
    expect(partial.percent).toBe(40);
    expect(partial.isComplete).toBe(false);
    expect(partial.nextStep?.id).toBe("try-lore-mode");

    const complete = getOnboardingProgress([
      ...ONBOARDING_STEPS.map((step) => step.id),
      "extra-unknown",
      "export-png",
    ]);
    expect(complete.completed).toBe(ONBOARDING_STEPS.length);
    expect(complete.percent).toBe(100);
    expect(complete.isComplete).toBe(true);
    expect(complete.nextStep).toBeNull();
  });
});

describe("CHANGELOG_ENTRIES", () => {
  it("contains non-empty user-facing entries labeled by date and milestone", () => {
    expect(CHANGELOG_ENTRIES.length).toBeGreaterThan(0);
    for (const entry of CHANGELOG_ENTRIES) {
      expect(entry.id.trim().length).toBeGreaterThan(0);
      expect(entry.milestone.trim().length).toBeGreaterThan(0);
      expect(entry.date.trim().length).toBeGreaterThan(0);
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.highlights.length).toBeGreaterThan(0);
    }
  });
});
