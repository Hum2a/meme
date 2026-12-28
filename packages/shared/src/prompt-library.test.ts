import { describe, expect, it } from "vitest";
import {
  FEW_SHOT_BANK,
  FORMAT_PROMPT_TEMPLATES,
  PROMPT_LIBRARY_VERSION,
  SYSTEM_PROMPT_LIBRARY,
  normalizeProviderError,
  routeToCheapestModel,
  type MemeFormatMechanic,
  type SystemPromptId,
} from "./prompt-library";

describe("SYSTEM_PROMPT_LIBRARY (PRJ-4740)", () => {
  const requiredIds: SystemPromptId[] = [
    "caption_lore_drop",
    "caption_deadpan",
    "alt_text_a11y",
    "meme_line_punchup",
  ];

  it("exposes a library version and all required versioned prompts", () => {
    expect(PROMPT_LIBRARY_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.v\d+$/);

    for (const id of requiredIds) {
      const entry = SYSTEM_PROMPT_LIBRARY[id];
      expect(entry).toBeDefined();
      expect(entry.id).toBe(id);
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(entry.systemPrompt.length).toBeGreaterThan(20);
      expect(entry.outputConstraints.length).toBeGreaterThan(0);
      expect(entry.maxTokens).toBeGreaterThan(0);
    }
  });
});

describe("FORMAT_PROMPT_TEMPLATES (PRJ-4741)", () => {
  const requiredMechanics: MemeFormatMechanic[] = [
    "comparison",
    "escalation",
    "choice",
    "statement",
    "classic",
  ];

  it("provides templates with slots and instructions for every meme mechanic", () => {
    for (const mechanic of requiredMechanics) {
      const template = FORMAT_PROMPT_TEMPLATES[mechanic];
      expect(template).toBeDefined();
      expect(template.mechanic).toBe(mechanic);
      expect(template.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(template.slots.length).toBeGreaterThan(0);
      expect(template.promptTemplate).toContain("{{topic}}");
      for (const slot of template.slots) {
        expect(template.promptTemplate).toContain(`{{${slot}}}`);
      }
    }
  });
});

describe("FEW_SHOT_BANK (PRJ-4744)", () => {
  it("provides non-empty safe, original examples for every tone", () => {
    const tones = Object.keys(FEW_SHOT_BANK) as Array<keyof typeof FEW_SHOT_BANK>;
    expect(tones.length).toBeGreaterThanOrEqual(4);

    for (const tone of tones) {
      const examples = FEW_SHOT_BANK[tone];
      expect(examples.length).toBeGreaterThan(0);
      for (const example of examples) {
        expect(example.tone).toBe(tone);
        expect(example.input.trim().length).toBeGreaterThan(0);
        expect(example.output.trim().length).toBeGreaterThan(0);
        expect(FORMAT_PROMPT_TEMPLATES[example.mechanic]).toBeDefined();
      }
    }
  });
});

describe("routeToCheapestModel (PRJ-4714)", () => {
  it("always selects $0 deterministic/local route when allowPaid is false", () => {
    const decision = routeToCheapestModel({
      task: "caption",
      allowPaid: false,
      maxCostUsd: 1.0,
    });
    expect(decision.estimatedCostUsd).toBe(0);
    expect(decision.isDeterministic).toBe(true);
    expect(["deterministic", "local"]).toContain(decision.tier);
    expect(decision.providerId).toBe("deterministic");
  });

  it("always selects $0 deterministic/local route when maxCostUsd is 0", () => {
    const decision = routeToCheapestModel({
      task: "image_hd",
      allowPaid: true,
      maxCostUsd: 0,
    });
    expect(decision.estimatedCostUsd).toBe(0);
    expect(decision.isDeterministic).toBe(true);
    expect(decision.providerId).toBe("deterministic");
  });

  it("handles negative or non-finite maxCostUsd safely with $0 route", () => {
    expect(
      routeToCheapestModel({
        task: "punchup",
        allowPaid: true,
        maxCostUsd: -0.05,
      }).estimatedCostUsd
    ).toBe(0);

    expect(
      routeToCheapestModel({
        task: "alt_text",
        allowPaid: true,
        maxCostUsd: Number.NaN,
      }).estimatedCostUsd
    ).toBe(0);
  });

  it("picks the cheapest eligible route when paid models are allowed", () => {
    const decision = routeToCheapestModel({
      task: "caption",
      allowPaid: true,
      maxCostUsd: 0.05,
    });
    expect(decision.estimatedCostUsd).toBe(0);
    expect(decision.estimatedCostUsd).toBeLessThanOrEqual(0.05);
  });
});

describe("normalizeProviderError (PRJ-4716)", () => {
  it("maps 429 / rate limit errors to retryable rate_limited", () => {
    expect(normalizeProviderError({ status: 429 })).toEqual(
      expect.objectContaining({ code: "rate_limited", retryable: true })
    );
    expect(normalizeProviderError("429 Too Many Requests")).toEqual(
      expect.objectContaining({ code: "rate_limited", retryable: true })
    );
  });

  it("maps 401 / unauthorized errors to non-retryable auth_failed", () => {
    expect(normalizeProviderError({ status: 401 })).toEqual(
      expect.objectContaining({ code: "auth_failed", retryable: false })
    );
    expect(normalizeProviderError("invalid_api_key")).toEqual(
      expect.objectContaining({ code: "auth_failed", retryable: false })
    );
  });

  it("maps timeout errors to retryable timeout", () => {
    expect(normalizeProviderError("timeout")).toEqual(
      expect.objectContaining({ code: "timeout", retryable: true })
    );
    expect(normalizeProviderError(new Error("Request ETIMEDOUT"))).toEqual(
      expect.objectContaining({ code: "timeout", retryable: true })
    );
    expect(normalizeProviderError({ status: 504 })).toEqual(
      expect.objectContaining({ code: "timeout", retryable: true })
    );
  });

  it("maps safety_blocked errors to non-retryable safety_blocked", () => {
    expect(normalizeProviderError("safety_blocked")).toEqual(
      expect.objectContaining({ code: "safety_blocked", retryable: false })
    );
    expect(
      normalizeProviderError({ code: "content_filter", message: "blocked" })
    ).toEqual(
      expect.objectContaining({ code: "safety_blocked", retryable: false })
    );
  });

  it("maps unavailable errors to retryable unavailable", () => {
    expect(normalizeProviderError("unavailable")).toEqual(
      expect.objectContaining({ code: "unavailable", retryable: true })
    );
    expect(normalizeProviderError({ status: 503 })).toEqual(
      expect.objectContaining({ code: "unavailable", retryable: true })
    );
  });

  it("maps unknown errors safely with a userMessage", () => {
    const result = normalizeProviderError("something mysterious");
    expect(result.code).toBe("unknown");
    expect(result.retryable).toBe(false);
    expect(result.userMessage.length).toBeGreaterThan(0);
  });
});
