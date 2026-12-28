import { describe, expect, it } from "vitest";
import {
  PROVIDER_COST_TABLE,
  PROVIDER_COST_TABLE_VERSION,
  PROVIDER_TERMS_REGISTRY,
  computeRetryBackoffMs,
  createMockAiProvider,
  type ProviderId,
} from "./providers";
import type { AiGenerationKind } from "./schemas";

const ALL_KINDS: readonly AiGenerationKind[] = [
  "deterministic-caption",
  "ai-caption",
  "ai-image-draft",
  "ai-image-hd",
];

describe("@meme/shared providers", () => {
  describe("PROVIDER_COST_TABLE", () => {
    it("is versioned and covers deterministic, mock, and placeholder providers", () => {
      expect(PROVIDER_COST_TABLE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.v\d+$/);

      const ids = Object.keys(PROVIDER_COST_TABLE) as ProviderId[];
      expect(ids).toContain("deterministic");
      expect(ids).toContain("mock-sandbox");
      expect(ids).toContain("openai-placeholder");
      expect(ids).toContain("anthropic-placeholder");
      expect(ids).toContain("stability-placeholder");

      for (const id of ids) {
        const entry = PROVIDER_COST_TABLE[id];
        expect(entry.providerId).toBe(id);
        expect(entry.version).toBe(PROVIDER_COST_TABLE_VERSION);
        expect(entry.currency).toBe("USD");
        expect(entry.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        for (const kind of ALL_KINDS) {
          const cost = entry.kindCostsUsd[kind];
          expect(Number.isFinite(cost)).toBe(true);
          expect(cost).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it("guarantees $0 costs for deterministic and mock-sandbox providers", () => {
      for (const id of ["deterministic", "mock-sandbox"] as const) {
        const entry = PROVIDER_COST_TABLE[id];
        expect(entry.requiresApiKey).toBe(false);
        for (const kind of ALL_KINDS) {
          expect(entry.kindCostsUsd[kind]).toBe(0);
        }
      }
    });
  });

  describe("PROVIDER_TERMS_REGISTRY", () => {
    it("matches cost table providers and enforces trainsOnUserUploads: false", () => {
      expect(Object.keys(PROVIDER_TERMS_REGISTRY).sort()).toEqual(
        Object.keys(PROVIDER_COST_TABLE).sort()
      );

      for (const [id, terms] of Object.entries(PROVIDER_TERMS_REGISTRY)) {
        expect(terms.providerId).toBe(id);
        expect(terms.trainsOnUserUploads).toBe(false);
        expect(terms.dataRetentionNotes.trim().length).toBeGreaterThan(0);
        expect(["active", "disabled-no-key", "mock"]).toContain(terms.status);
        expect(terms.lastReviewedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }

      expect(PROVIDER_TERMS_REGISTRY.deterministic.status).toBe("active");
      expect(PROVIDER_TERMS_REGISTRY["mock-sandbox"].status).toBe("mock");
      expect(PROVIDER_TERMS_REGISTRY["openai-placeholder"].status).toBe(
        "disabled-no-key"
      );
    });
  });

  describe("computeRetryBackoffMs", () => {
    it("computes exponential backoff with default base and cap", () => {
      expect(computeRetryBackoffMs(0)).toBe(500);
      expect(computeRetryBackoffMs(1)).toBe(1000);
      expect(computeRetryBackoffMs(2)).toBe(2000);
      expect(computeRetryBackoffMs(10)).toBe(30_000);
    });

    it("applies stricter quota backoff on 429 and still respects maxMs cap", () => {
      expect(computeRetryBackoffMs(0, { baseMs: 400, status: 429 })).toBe(800);
      expect(computeRetryBackoffMs(1, { baseMs: 400, status: 429 })).toBe(1600);
      expect(
        computeRetryBackoffMs(5, { baseMs: 400, maxMs: 5000, status: 429 })
      ).toBe(5000);
    });

    it("handles negative, fractional, and huge attempts safely", () => {
      expect(computeRetryBackoffMs(-3, { baseMs: 250 })).toBe(250);
      expect(computeRetryBackoffMs(1.9, { baseMs: 250 })).toBe(500);
      expect(
        computeRetryBackoffMs(10_000, { baseMs: 250, maxMs: 12_000 })
      ).toBe(12_000);
    });
  });

  describe("createMockAiProvider", () => {
    it("returns deterministic $0 sandbox outputs for identical inputs", () => {
      const provider = createMockAiProvider();
      expect(provider.id).toBe("mock-sandbox");
      expect(provider.status).toBe("mock");
      expect(provider.costUsd).toBe(0);
      expect(provider.trainsOnUserUploads).toBe(false);

      const first = provider.generate({
        kind: "ai-caption",
        prompt: "  monday morning deploy  ",
        seed: 7,
      });
      const second = provider.generate({
        kind: "ai-caption",
        prompt: "monday morning deploy",
        seed: 7,
      });

      expect(first).toEqual(second);
      expect(first.costUsd).toBe(0);
      expect(first.isMock).toBe(true);
      expect(first.providerId).toBe("mock-sandbox");
      expect(first.status).toBe("mock");
      expect(first.trainsOnUserUploads).toBe(false);
      expect(first.outputText).toContain("monday morning deploy");
    });

    it("produces distinct deterministic outputs for different kinds or seeds", () => {
      const provider = createMockAiProvider();
      const caption = provider.generate({
        kind: "ai-caption",
        prompt: "coffee at 2am",
        seed: 1,
      });
      const imageDraft = provider.generate({
        kind: "ai-image-draft",
        prompt: "coffee at 2am",
        seed: 1,
      });
      const otherSeed = provider.generate({
        kind: "ai-caption",
        prompt: "coffee at 2am",
        seed: 2,
      });

      expect(caption.requestId).not.toBe(imageDraft.requestId);
      expect(caption.requestId).not.toBe(otherSeed.requestId);
      expect(imageDraft.outputText).toContain("Placeholder render");
    });
  });
});
