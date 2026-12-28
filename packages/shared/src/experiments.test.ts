import { describe, expect, it } from "vitest";
import {
  EXPERIMENT_REGISTRY,
  assignExperimentVariant,
  fnv1a32,
  isLikelyBotUserAgent,
  parseUtmAttribution,
} from "./experiments";

describe("@meme/shared experiments", () => {
  describe("fnv1a32", () => {
    it("is deterministic and returns unsigned 32-bit integers", () => {
      const a = fnv1a32("onboarding_mode:user-123");
      const b = fnv1a32("onboarding_mode:user-123");
      const c = fnv1a32("onboarding_mode:user-124");

      expect(a).toBe(b);
      expect(a).not.toBe(c);
      expect(Number.isInteger(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(0xffffffff);
    });
  });

  describe("assignExperimentVariant", () => {
    it("assigns sticky deterministic variants for the same experiment and subject", () => {
      const variants = ["control", "treatment"] as const;
      const first = assignExperimentVariant("onboarding_mode", "anon-abc", variants);
      const second = assignExperimentVariant("onboarding_mode", "anon-abc", variants);

      expect(first).toBe(second);
      expect(variants).toContain(first);
    });

    it("distributes 500 IDs roughly uniformly across equal-weight variants", () => {
      const variants = ["a", "b"] as const;
      const counts: Record<(typeof variants)[number], number> = { a: 0, b: 0 };

      for (let i = 0; i < 500; i += 1) {
        const assigned = assignExperimentVariant("uniform_check", `subject-${i}`, variants);
        counts[assigned] += 1;
      }

      expect(counts.a + counts.b).toBe(500);
      // Expect roughly 250 each (+/- 20% tolerance -> [200, 300])
      expect(counts.a).toBeGreaterThanOrEqual(200);
      expect(counts.a).toBeLessThanOrEqual(300);
      expect(counts.b).toBeGreaterThanOrEqual(200);
      expect(counts.b).toBeLessThanOrEqual(300);
    });

    it("rejects empty variants and invalid weights", () => {
      expect(() => assignExperimentVariant("exp", "sub", [])).toThrow(/at least one variant/i);
      expect(() =>
        assignExperimentVariant("exp", "sub", ["a", "b"], [1])
      ).toThrow(/weights length/i);
      expect(() =>
        assignExperimentVariant("exp", "sub", ["a", "b"], [0, 0])
      ).toThrow(/total weight/i);
      expect(() =>
        assignExperimentVariant("exp", "sub", ["a", "b"], [-1, 2])
      ).toThrow(/non-negative/i);
    });

    it("respects zero-weight variants", () => {
      for (let i = 0; i < 50; i += 1) {
        expect(
          assignExperimentVariant("watermark_default", `user-${i}`, ["off", "optional_on"], [100, 0])
        ).toBe("off");
      }
    });
  });

  describe("parseUtmAttribution", () => {
    it("extracts UTM/ref params and sanitizes referrer to hostname only", () => {
      const result = parseUtmAttribution(
        "?utm_source=instagram&utm_medium=social&utm_campaign=launch&utm_term=meme&utm_content=bio_link&ref=friend42&unrelated=secret",
        "https://Sub.Example.COM:8443/private/path?token=supersecret#frag"
      );

      expect(result).toEqual({
        utm_source: "instagram",
        utm_medium: "social",
        utm_campaign: "launch",
        utm_term: "meme",
        utm_content: "bio_link",
        ref: "friend42",
        referrerHost: "sub.example.com",
      });
      expect(JSON.stringify(result)).not.toContain("supersecret");
      expect(JSON.stringify(result)).not.toContain("/private/path");
      expect(JSON.stringify(result)).not.toContain("unrelated");
    });

    it("handles missing search params, invalid referrers, and non-http schemes", () => {
      expect(parseUtmAttribution("", "javascript:alert(1)")).toEqual({});
      expect(parseUtmAttribution("?utm_source=  &ref=ok", "not-a-url")).toEqual({
        ref: "ok",
      });
    });
  });

  describe("isLikelyBotUserAgent", () => {
    it("detects common bot, crawler, and headless user agents", () => {
      const bots = [
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
        "DuckDuckBot/1.0; (+http://duckduckgo.com/duckduckbot.html)",
        "Mozilla/5.0 (compatible; Yahoo! Slurp; http://help.yahoo.com/help/us/ysearch/slurp)",
        "curl/8.4.0",
        "python-requests/2.31.0",
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/122.0.0.0 Safari/537.36",
        "Chrome-Lighthouse",
        "UptimeRobot/2.0",
        "SomeCustomCrawler/1.0",
        "MySpider/0.1",
      ];

      for (const ua of bots) {
        expect(isLikelyBotUserAgent(ua)).toBe(true);
      }
    });

    it("allows regular Chrome and Safari user agents and empty values", () => {
      const humans = [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
        "",
        "   ",
        null,
        undefined,
      ];

      for (const ua of humans) {
        expect(isLikelyBotUserAgent(ua)).toBe(false);
      }
    });
  });

  describe("EXPERIMENT_REGISTRY", () => {
    it("contains required experiments with valid invariants and watermark OFF by default", () => {
      const ids = EXPERIMENT_REGISTRY.map((e) => e.id);
      expect(ids).toContain("onboarding_mode");
      expect(ids).toContain("remix_cta_copy");
      expect(ids).toContain("watermark_default");
      expect(new Set(ids).size).toBe(EXPERIMENT_REGISTRY.length);

      for (const exp of EXPERIMENT_REGISTRY) {
        expect(exp.variants.length).toBeGreaterThanOrEqual(2);
        expect(exp.weights.length).toBe(exp.variants.length);
        expect(exp.variants).toContain(exp.defaultVariant);
        expect(exp.weights.reduce((sum, w) => sum + w, 0)).toBeGreaterThan(0);
        expect(exp.primaryMetric.length).toBeGreaterThan(0);
        expect(exp.guardrails.length).toBeGreaterThan(0);
      }

      const watermark = EXPERIMENT_REGISTRY.find((e) => e.id === "watermark_default");
      expect(watermark?.defaultVariant).toBe("off");
      const offIndex = watermark!.variants.indexOf("off");
      expect(offIndex).toBeGreaterThanOrEqual(0);
      expect(watermark!.weights[offIndex]).toBe(100);
    });
  });
});
