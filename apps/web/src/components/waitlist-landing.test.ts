import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { checkDarkPatterns } from "@meme/shared";
import {
  HONEST_COPY_SECTIONS,
  WAITLIST_MAX_EMAIL_LENGTH,
  WaitlistLanding,
  validateWaitlistEmail,
} from "./WaitlistLanding";

function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

describe("validateWaitlistEmail (PRJ-5252)", () => {
  it("accepts valid email addresses and normalizes case and outer whitespace", () => {
    expect(validateWaitlistEmail("creator@humza.website")).toEqual({
      valid: true,
      normalized: "creator@humza.website",
      error: null,
    });

    expect(validateWaitlistEmail("  Meme.Fan+beta@Sub.Example.CO.UK  ")).toEqual({
      valid: true,
      normalized: "meme.fan+beta@sub.example.co.uk",
      error: null,
    });
  });

  it("rejects empty, whitespace-only, and malformed email addresses", () => {
    const invalidInputs = [
      "",
      "   ",
      "not-an-email",
      "a@@example.com",
      "a@b@example.com",
      "has space@example.com",
      ".leading@example.com",
      "trailing.@example.com",
      "double..dot@example.com",
      "user@.example.com",
      "user@example.com.",
      "user@example..com",
      "user@localhost",
      "user@example.c",
      "user@bad_domain.com",
      "user@exam\nple.com",
      `${"a".repeat(65)}@example.com`,
      `${"a".repeat(60)}@${"b.".repeat(100)}com`,
    ];

    for (const input of invalidInputs) {
      const result = validateWaitlistEmail(input);
      expect(result.valid, `expected invalid for ${JSON.stringify(input)}`).toBe(false);
      expect(result.error).toBeTruthy();
    }

    expect(
      validateWaitlistEmail(`${"a".repeat(WAITLIST_MAX_EMAIL_LENGTH)}@x.com`).valid
    ).toBe(false);
  });
});

describe("HONEST_COPY_SECTIONS (PRJ-5296)", () => {
  it("covers pricing, limits, errors, and onboarding with grounded facts", () => {
    expect(HONEST_COPY_SECTIONS.map((s) => s.id)).toEqual([
      "pricing",
      "limits",
      "errors",
      "onboarding",
    ]);

    const combined = HONEST_COPY_SECTIONS.map((s) =>
      [s.title, s.summary, ...s.bullets].join(" ")
    ).join(" ");

    expect(combined).toContain("$0");
    expect(combined).toContain("Watermark-free");
    expect(combined).toContain("8 MB");
    expect(combined).toContain("429");
    expect(combined).toContain("402");
    expect(combined).toContain("@unsolicited.lore.drops");
  });

  it("contains zero dark patterns across all honest copy sections", () => {
    for (const section of HONEST_COPY_SECTIONS) {
      const copy = [section.title, section.summary, ...section.bullets].join(" ");
      const result = checkDarkPatterns(copy);
      expect(result.clean, `section ${section.id} flagged`).toBe(true);
      expect(result.findings).toEqual([]);
    }
  });
});

describe("WaitlistLanding SSR (PRJ-5252, PRJ-5295, PRJ-5296)", () => {
  it("renders accessible pre-launch waitlist form with honest $0 copy and reduced-motion classes", () => {
    const html = renderToStaticMarkup(createElement(WaitlistLanding));

    expect(html).toContain('data-mode="pre-launch"');
    expect(html).toContain("Crisp memes for humans and AI agents.");
    expect(html).toContain("$0 free forever");
    expect(html).toContain("Watermark-free export");
    expect(html).toContain("No account required");

    // Accessible label wired to the email input
    const labelForMatch = html.match(/<label[^>]*for="([^"]+)"[^>]*>Email address for beta invite<\/label>/);
    expect(labelForMatch).not.toBeNull();
    const inputId = labelForMatch?.[1];
    expect(html).toContain(`id="${inputId}"`);
    expect(html).toContain('type="email"');
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain('aria-describedby="');
    expect(html).toContain("Join waitlist");

    // Reduced-motion-safe micro-interactions (PRJ-5295)
    expect(html).toContain("motion-reduce:transition-none");
    expect(html).toContain("motion-reduce:transform-none");
    expect(html).toContain("motion-reduce:animate-none");

    // Dark-pattern scan on rendered visible copy
    const plainText = stripHtmlToText(html);
    expect(checkDarkPatterns(plainText)).toEqual({ clean: true, findings: [] });
  });

  it("renders inline error alert and aria-invalid when status is error", () => {
    const html = renderToStaticMarkup(
      createElement(WaitlistLanding, {
        initialEmail: "bad-email",
        initialStatus: "error",
        initialError: "Enter a valid email address with a single @ symbol.",
      })
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Enter a valid email address with a single @ symbol.");
  });

  it("renders polite confirmation status when status is success", () => {
    const html = renderToStaticMarkup(
      createElement(WaitlistLanding, {
        initialStatus: "success",
        initialSubmittedEmail: "creator@humza.website",
      })
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("You are on the invite list.");
    expect(html).toContain("creator@humza.website");
    expect(html).toContain("Use another email");
  });

  it("disables submit button and announces progress while submitting", () => {
    const html = renderToStaticMarkup(
      createElement(WaitlistLanding, {
        initialEmail: "creator@humza.website",
        initialStatus: "submitting",
      })
    );

    expect(html).toContain("Joining…");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    expect(html).toContain("motion-reduce:animate-none");
  });

  it("renders direct launch CTAs without waitlist gate in live mode", () => {
    const html = renderToStaticMarkup(
      createElement(WaitlistLanding, {
        mode: "live",
        onLaunchEditor: vi.fn(),
        onBrowseTemplates: vi.fn(),
      })
    );

    expect(html).toContain('data-mode="live"');
    expect(html).toContain("Now live · $0 free forever");
    expect(html).toContain("Open editor — $0 free");
    expect(html).toContain("Browse templates");
    expect(html).not.toContain("Join waitlist");
  });
});
