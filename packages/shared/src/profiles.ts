/**
 * Username rules, profile link safety, legal consent versioning, and profile state display.
 *
 * Covers:
 * - PRJ-4877: Reserved usernames & impersonation rules
 * - PRJ-4880: Safe profile link validation
 * - PRJ-4883: Legal consent versioning & minimum age checks
 * - PRJ-4887: Profile lifecycle display resolution
 */

export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  "admin",
  "api",
  "cdn",
  "mcp",
  "root",
  "support",
  "staff",
  "system",
  "meme",
  "memes",
  "official",
  "security",
  "help",
  "billing",
  "settings",
  "auth",
  "login",
  "signup",
]);

const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/;
const IMPERSONATION_PREFIXES = ["official_", "staff_", "admin_"] as const;
const MIN_USERNAME_LENGTH = 3;
const MAX_USERNAME_LENGTH = 24;

export type UsernameValidationResult =
  | { ok: true; username: string }
  | { ok: false; error: string };

/**
 * Normalizes and validates a username against length, character, reserved-name,
 * and impersonation rules.
 */
export function validateUsername(raw: string): UsernameValidationResult {
  const username = raw.trim().toLowerCase();

  if (username.length < MIN_USERNAME_LENGTH || username.length > MAX_USERNAME_LENGTH) {
    return {
      ok: false,
      error: `Username must be between ${MIN_USERNAME_LENGTH} and ${MAX_USERNAME_LENGTH} characters.`,
    };
  }

  if (!USERNAME_PATTERN.test(username)) {
    return {
      ok: false,
      error:
        "Username may only contain lowercase letters, numbers, underscores, and hyphens, and must start and end with a letter or number.",
    };
  }

  if (username.includes("__") || username.includes("--")) {
    return {
      ok: false,
      error: "Username cannot contain consecutive underscores or hyphens.",
    };
  }

  if (RESERVED_USERNAMES.has(username)) {
    return {
      ok: false,
      error: "That username is reserved and cannot be used.",
    };
  }

  for (const prefix of IMPERSONATION_PREFIXES) {
    if (username.startsWith(prefix)) {
      return {
        ok: false,
        error: `Username cannot start with "${prefix}".`,
      };
    }
  }

  return { ok: true, username };
}

export interface ProfileLink {
  label: string;
  url: string;
}

export type ProfileLinksValidationResult =
  | { ok: true; links: ProfileLink[] }
  | { ok: false; error: string };

const MAX_LINK_LABEL_LENGTH = 40;
const ALLOWED_LINK_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:"]);

/**
 * Validates profile links, restricting protocols to http/https and enforcing
 * maximum link count and label length.
 */
export function validateProfileLinks(
  links: Array<{ label: string; url: string }>,
  maxLinks = 5
): ProfileLinksValidationResult {
  if (links.length > maxLinks) {
    return {
      ok: false,
      error: `You can add at most ${maxLinks} profile links.`,
    };
  }

  const normalized: ProfileLink[] = [];

  for (let i = 0; i < links.length; i += 1) {
    const entry = links[i];
    const label = entry.label.trim();
    const rawUrl = entry.url.trim();

    if (label.length === 0) {
      return {
        ok: false,
        error: `Link ${i + 1} must include a label.`,
      };
    }

    if (label.length > MAX_LINK_LABEL_LENGTH) {
      return {
        ok: false,
        error: `Link ${i + 1} label must be ${MAX_LINK_LABEL_LENGTH} characters or fewer.`,
      };
    }

    if (rawUrl.length === 0) {
      return {
        ok: false,
        error: `Link ${i + 1} must include a URL.`,
      };
    }

    const lowerUrl = rawUrl.toLowerCase();
    if (
      lowerUrl.startsWith("javascript:") ||
      lowerUrl.startsWith("data:") ||
      lowerUrl.startsWith("vbscript:")
    ) {
      return {
        ok: false,
        error: `Link ${i + 1} uses a disallowed URL scheme.`,
      };
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return {
        ok: false,
        error: `Link ${i + 1} is not a valid URL.`,
      };
    }

    if (!ALLOWED_LINK_PROTOCOLS.has(parsed.protocol)) {
      return {
        ok: false,
        error: `Link ${i + 1} must use http:// or https://.`,
      };
    }

    normalized.push({ label, url: parsed.toString() });
  }

  return { ok: true, links: normalized };
}

export const CURRENT_LEGAL_VERSIONS = {
  terms: "2026-12-28",
  privacy: "2026-12-28",
  minAge: 13,
} as const;

export interface LegalConsentRecord {
  termsVersion?: string | null;
  privacyVersion?: string | null;
  age?: number | null;
  ageConfirmed?: boolean | null;
}

/**
 * Checks whether a user's recorded consent matches the current terms, privacy
 * policy, and minimum age requirements.
 */
export function hasCurrentConsent(
  consent: LegalConsentRecord | null | undefined
): boolean {
  if (!consent) {
    return false;
  }

  if (consent.termsVersion !== CURRENT_LEGAL_VERSIONS.terms) {
    return false;
  }

  if (consent.privacyVersion !== CURRENT_LEGAL_VERSIONS.privacy) {
    return false;
  }

  if (typeof consent.age === "number") {
    return consent.age >= CURRENT_LEGAL_VERSIONS.minAge;
  }

  return consent.ageConfirmed === true;
}

export type ProfileStatus = "active" | "renamed" | "suspended" | "deleted";

export interface ProfileDisplayInput {
  username: string;
  status: ProfileStatus;
  redirectUsername?: string | null;
}

export interface ProfileDisplayResolution {
  renderMode: "profile" | "redirect" | "notice" | "gone";
  redirectTo?: string;
  notice?: string;
}

/**
 * Maps a profile's lifecycle status to the appropriate UI/HTTP display behavior.
 */
export function resolveProfileDisplay(
  profile: ProfileDisplayInput
): ProfileDisplayResolution {
  switch (profile.status) {
    case "active":
      return { renderMode: "profile" };
    case "renamed": {
      const target = profile.redirectUsername?.trim().toLowerCase();
      if (target) {
        return {
          renderMode: "redirect",
          redirectTo: `/@${target}`,
          notice: `This profile has moved to @${target}.`,
        };
      }
      return {
        renderMode: "notice",
        notice: "This profile has been renamed.",
      };
    }
    case "suspended":
      return {
        renderMode: "notice",
        notice: "This account has been suspended.",
      };
    case "deleted":
      return {
        renderMode: "gone",
        notice: "This profile is no longer available.",
      };
  }
}
