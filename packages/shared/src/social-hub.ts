/**
 * Social profiles, feed metadata, engagement controls, and collections hub.
 *
 * Edge-safe module (zero Node-only dependencies).
 *
 * Covers slice-g:
 * - PRJ-4881, PRJ-4882, PRJ-4884, PRJ-4885, PRJ-4886: `/u/:username` profile schema,
 *   privacy controls, avatar/banner crop & safety validation, badge definitions,
 *   and settings hub model.
 * - PRJ-4891, PRJ-4893, PRJ-4894: Meme detail social hub payload, feed empty-state
 *   teaching actions, feed cache key & a11y metadata helper.
 * - PRJ-4901, PRJ-4902, PRJ-4903, PRJ-4904: Mute store (users, tags, templates without
 *   blocking), comment slow-mode & new-account link limits, and engagement counter
 *   reconciliation helper.
 * - PRJ-4905, PRJ-4906, PRJ-4907, PRJ-4908: Collections store (public/private CRUD,
 *   save-to-collection bookmarking, follow & collaborative editors, share/OG/bulk-download
 *   manifest, and smart collections: Saved / Liked / My remixes / Drafts).
 */

import { z } from "zod";
import { type CropRect, CropRectSchema } from "./image-ops";
import {
  type ProfileStatus,
  validateProfileLinks,
  validateUsername,
} from "./profiles";

// ---------------------------------------------------------------------------
// Badges (creator, staff, founding-member)
// ---------------------------------------------------------------------------

export const ProfileBadgeIdSchema = z.enum([
  "creator",
  "staff",
  "founding-member",
]);
export type ProfileBadgeId = z.infer<typeof ProfileBadgeIdSchema>;

export interface ProfileBadgeDefinition {
  readonly id: ProfileBadgeId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly tone: "accent" | "info" | "warning";
  readonly icon: string;
  readonly priority: number;
  readonly verified: boolean;
}

export const PROFILE_BADGE_DEFINITIONS: Readonly<
  Record<ProfileBadgeId, ProfileBadgeDefinition>
> = Object.freeze({
  staff: Object.freeze({
    id: "staff",
    label: "Staff",
    shortLabel: "Staff",
    description: "Official team member who helps run and moderate the community.",
    tone: "info",
    icon: "shield-check",
    priority: 1,
    verified: true,
  }),
  "founding-member": Object.freeze({
    id: "founding-member",
    label: "Founding Member",
    shortLabel: "Founder",
    description: "Joined during the founding community era.",
    tone: "warning",
    icon: "sparkles",
    priority: 2,
    verified: true,
  }),
  creator: Object.freeze({
    id: "creator",
    label: "Creator",
    shortLabel: "Creator",
    description: "Active meme or template creator recognized by the community.",
    tone: "accent",
    icon: "badge-check",
    priority: 3,
    verified: true,
  }),
});

/**
 * Deduplicates and orders profile badge definitions by display priority.
 */
export function resolveProfileBadges(
  badgeIds: readonly ProfileBadgeId[],
): ProfileBadgeDefinition[] {
  const seen = new Set<ProfileBadgeId>();
  const resolved: ProfileBadgeDefinition[] = [];

  for (const id of badgeIds) {
    if (seen.has(id)) continue;
    const def = PROFILE_BADGE_DEFINITIONS[id];
    if (def) {
      seen.add(id);
      resolved.push(def);
    }
  }

  return resolved.sort((a, b) => a.priority - b.priority);
}

// ---------------------------------------------------------------------------
// Privacy controls
// ---------------------------------------------------------------------------

export const VisibilityScopeSchema = z.enum(["public", "followers", "private"]);
export type VisibilityScope = z.infer<typeof VisibilityScopeSchema>;

export const ProfilePrivacySettingsSchema = z.object({
  likesVisibility: VisibilityScopeSchema.default("public"),
  followersVisibility: VisibilityScopeSchema.default("public"),
  collectionsVisibility: VisibilityScopeSchema.default("public"),
});
export type ProfilePrivacySettings = z.infer<
  typeof ProfilePrivacySettingsSchema
>;

export const DEFAULT_PROFILE_PRIVACY: Readonly<ProfilePrivacySettings> =
  Object.freeze({
    likesVisibility: "public",
    followersVisibility: "public",
    collectionsVisibility: "public",
  });

export interface ProfileViewerContext {
  viewerId: string | null;
  isOwner: boolean;
  isFollower: boolean;
  isStaff?: boolean;
}

export interface ProfileVisibilityAccess {
  likes: boolean;
  followers: boolean;
  collections: boolean;
}

/**
 * Evaluates whether a viewer may access a section protected by a visibility scope.
 */
export function canViewProfileSection(
  scope: VisibilityScope,
  viewer: ProfileViewerContext,
): boolean {
  if (viewer.isOwner || viewer.isStaff) {
    return true;
  }
  switch (scope) {
    case "public":
      return true;
    case "followers":
      return Boolean(viewer.viewerId) && viewer.isFollower;
    case "private":
      return false;
  }
}

/**
 * Resolves access flags for likes, followers, and collections tabs on a profile.
 */
export function resolveProfileVisibility(
  privacy: ProfilePrivacySettings,
  viewer: ProfileViewerContext,
): ProfileVisibilityAccess {
  return {
    likes: canViewProfileSection(privacy.likesVisibility, viewer),
    followers: canViewProfileSection(privacy.followersVisibility, viewer),
    collections: canViewProfileSection(privacy.collectionsVisibility, viewer),
  };
}

// ---------------------------------------------------------------------------
// Avatar / banner crop & safety validation
// ---------------------------------------------------------------------------

export const ProfileMediaKindSchema = z.enum(["avatar", "banner"]);
export type ProfileMediaKind = z.infer<typeof ProfileMediaKindSchema>;

export interface ProfileMediaRule {
  readonly kind: ProfileMediaKind;
  readonly targetAspect: number;
  readonly aspectTolerance: number;
  readonly minWidth: number;
  readonly minHeight: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly maxBytes: number;
  readonly allowedMimeTypes: readonly string[];
  readonly maxNsfwScore: number;
}

export const PROFILE_MEDIA_RULES: Readonly<
  Record<ProfileMediaKind, ProfileMediaRule>
> = Object.freeze({
  avatar: Object.freeze({
    kind: "avatar",
    targetAspect: 1,
    aspectTolerance: 0.05,
    minWidth: 128,
    minHeight: 128,
    maxWidth: 4096,
    maxHeight: 4096,
    maxBytes: 5 * 1024 * 1024,
    allowedMimeTypes: Object.freeze(["image/png", "image/jpeg", "image/webp"]),
    maxNsfwScore: 0.7,
  }),
  banner: Object.freeze({
    kind: "banner",
    targetAspect: 3,
    aspectTolerance: 0.15,
    minWidth: 600,
    minHeight: 200,
    maxWidth: 4096,
    maxHeight: 2048,
    maxBytes: 10 * 1024 * 1024,
    allowedMimeTypes: Object.freeze(["image/png", "image/jpeg", "image/webp"]),
    maxNsfwScore: 0.7,
  }),
});

export const ProfileMediaInputSchema = z.object({
  kind: ProfileMediaKindSchema,
  url: z.string().min(1).max(2_000_000),
  mimeType: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  byteSize: z.number().int().nonnegative(),
  crop: CropRectSchema.optional(),
  nsfwScore: z.number().min(0).max(1).optional(),
  altText: z.string().max(300).optional(),
});
export type ProfileMediaInput = z.infer<typeof ProfileMediaInputSchema>;

export interface PixelCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ProfileMediaValidationResult =
  | {
      ok: true;
      kind: ProfileMediaKind;
      url: string;
      mimeType: string;
      crop: CropRect;
      pixelCrop: PixelCropRect;
      altText: string;
    }
  | {
      ok: false;
      errors: string[];
    };

const SAFE_MEDIA_DATA_URL_PREFIX = /^data:image\/(png|jpeg|webp);base64,/i;

function isSafeProfileImageUrl(rawUrl: string): { ok: boolean; error?: string } {
  const trimmed = rawUrl.trim();
  const lower = trimmed.toLowerCase();

  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:text/") ||
    lower.startsWith("data:image/svg+xml")
  ) {
    return {
      ok: false,
      error: "Profile media URL uses a disallowed scheme or SVG data URI.",
    };
  }

  if (lower.startsWith("data:")) {
    if (!SAFE_MEDIA_DATA_URL_PREFIX.test(trimmed)) {
      return {
        ok: false,
        error: "Data URIs must be base64-encoded PNG, JPEG, or WebP images.",
      };
    }
    return { ok: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Profile media URL is not valid." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      error: "Profile media URL must use http:// or https://.",
    };
  }

  return { ok: true };
}

/**
 * Validates avatar/banner media URL safety, MIME type, file size, crop bounds,
 * cropped pixel dimensions, aspect ratio tolerance, and NSFW safety threshold.
 */
export function validateProfileMedia(
  rawInput: ProfileMediaInput,
): ProfileMediaValidationResult {
  const parsed = ProfileMediaInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) =>
        `${issue.path.join(".") || "media"}: ${issue.message}`,
      ),
    };
  }

  const input = parsed.data;
  const rule = PROFILE_MEDIA_RULES[input.kind];
  const errors: string[] = [];

  const urlCheck = isSafeProfileImageUrl(input.url);
  if (!urlCheck.ok && urlCheck.error) {
    errors.push(urlCheck.error);
  }

  const mimeType = input.mimeType.trim().toLowerCase();
  if (!rule.allowedMimeTypes.includes(mimeType)) {
    errors.push(
      `Unsupported ${input.kind} MIME type "${mimeType}". Allowed: ${rule.allowedMimeTypes.join(", ")}.`,
    );
  }

  if (input.byteSize <= 0) {
    errors.push(`${input.kind} file size must be greater than 0 bytes.`);
  } else if (input.byteSize > rule.maxBytes) {
    errors.push(
      `${input.kind} exceeds maximum file size of ${rule.maxBytes} bytes.`,
    );
  }

  if (input.width > rule.maxWidth || input.height > rule.maxHeight) {
    errors.push(
      `${input.kind} dimensions (${input.width}x${input.height}) exceed maximum ${rule.maxWidth}x${rule.maxHeight}.`,
    );
  }

  if (
    typeof input.nsfwScore === "number" &&
    input.nsfwScore >= rule.maxNsfwScore
  ) {
    errors.push(
      `${input.kind} failed safety screening (nsfwScore ${input.nsfwScore} >= ${rule.maxNsfwScore}).`,
    );
  }

  const crop: CropRect = input.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const pixelCrop: PixelCropRect = {
    x: Math.round(crop.x * input.width),
    y: Math.round(crop.y * input.height),
    width: Math.round(crop.w * input.width),
    height: Math.round(crop.h * input.height),
  };

  if (pixelCrop.width < rule.minWidth || pixelCrop.height < rule.minHeight) {
    errors.push(
      `Cropped ${input.kind} (${pixelCrop.width}x${pixelCrop.height}) is smaller than minimum ${rule.minWidth}x${rule.minHeight}.`,
    );
  }

  if (pixelCrop.width > 0 && pixelCrop.height > 0) {
    const croppedAspect = pixelCrop.width / pixelCrop.height;
    const relativeDiff =
      Math.abs(croppedAspect - rule.targetAspect) / rule.targetAspect;
    if (relativeDiff > rule.aspectTolerance) {
      errors.push(
        `Cropped ${input.kind} aspect ratio (${croppedAspect.toFixed(2)}) must be close to ${rule.targetAspect}:1 (tolerance ${(rule.aspectTolerance * 100).toFixed(0)}%).`,
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    kind: input.kind,
    url: input.url.trim(),
    mimeType,
    crop,
    pixelCrop,
    altText: input.altText?.trim() ?? "",
  };
}

// ---------------------------------------------------------------------------
// /u/:username Profile schema & path helpers
// ---------------------------------------------------------------------------

export const ProfileStatusSchema = z.enum([
  "active",
  "renamed",
  "suspended",
  "deleted",
]);

export const ProfileLinkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  url: z.string().trim().min(1).max(2048),
});

export const ProfileStatsSchema = z.object({
  memes: z.number().int().nonnegative().default(0),
  followers: z.number().int().nonnegative().default(0),
  following: z.number().int().nonnegative().default(0),
  likes: z.number().int().nonnegative().default(0),
  collections: z.number().int().nonnegative().default(0),
});
export type ProfileStats = z.infer<typeof ProfileStatsSchema>;

export const UserProfileSchema = z
  .object({
    id: z.string().min(1),
    username: z.string().min(1),
    displayName: z.string().trim().min(1).max(50),
    bio: z.string().max(300).default(""),
    status: ProfileStatusSchema.default("active"),
    redirectUsername: z.string().min(1).nullable().optional(),
    avatarUrl: z.string().min(1).max(2_000_000).nullable().optional(),
    bannerUrl: z.string().min(1).max(2_000_000).nullable().optional(),
    links: z.array(ProfileLinkSchema).max(5).default([]),
    badges: z.array(ProfileBadgeIdSchema).default([]),
    privacy: ProfilePrivacySettingsSchema.default({
      ...DEFAULT_PROFILE_PRIVACY,
    }),
    stats: ProfileStatsSchema.default({
      memes: 0,
      followers: 0,
      following: 0,
      likes: 0,
      collections: 0,
    }),
    createdAtMs: z.number().int().nonnegative(),
    updatedAtMs: z.number().int().nonnegative(),
  })
  .superRefine((profile, ctx) => {
    const usernameCheck = validateUsername(profile.username);
    if (!usernameCheck.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["username"],
        message: usernameCheck.error,
      });
    }

    if (profile.links.length > 0) {
      const linksCheck = validateProfileLinks(profile.links, 5);
      if (!linksCheck.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["links"],
          message: linksCheck.error,
        });
      }
    }

    if (profile.avatarUrl) {
      const avatarCheck = isSafeProfileImageUrl(profile.avatarUrl);
      if (!avatarCheck.ok && avatarCheck.error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["avatarUrl"],
          message: avatarCheck.error,
        });
      }
    }

    if (profile.bannerUrl) {
      const bannerCheck = isSafeProfileImageUrl(profile.bannerUrl);
      if (!bannerCheck.ok && bannerCheck.error) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["bannerUrl"],
          message: bannerCheck.error,
        });
      }
    }
  });

export type UserProfile = Omit<z.infer<typeof UserProfileSchema>, "status"> & {
  status: ProfileStatus;
};

/**
 * Builds canonical `/u/:username` profile path.
 */
export function buildProfilePath(username: string): string {
  const check = validateUsername(username);
  if (!check.ok) {
    throw new Error(check.error);
  }
  return `/u/${check.username}`;
}

/**
 * Parses a `/u/:username` pathname and returns the normalized username, or null.
 */
export function parseProfilePath(pathname: string): string | null {
  const clean = pathname.trim().split("?")[0]?.split("#")[0] ?? "";
  const match = /^\/u\/([^/]+)\/?$/i.exec(clean);
  if (!match) {
    return null;
  }
  const candidate = match[1].toLowerCase();
  const check = validateUsername(candidate);
  return check.ok ? check.username : null;
}

export type ParseUserProfileResult =
  | { ok: true; profile: UserProfile }
  | { ok: false; errors: string[] };

/**
 * Parses and normalizes a `/u/:username` profile payload.
 */
export function parseUserProfile(raw: unknown): ParseUserProfileResult {
  const parsed = UserProfileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "profile"}: ${issue.message}`,
      ),
    };
  }

  const normalizedUsername = parsed.data.username.trim().toLowerCase();
  const normalizedLinks =
    parsed.data.links.length > 0
      ? (() => {
          const check = validateProfileLinks(parsed.data.links, 5);
          return check.ok ? check.links : parsed.data.links;
        })()
      : [];

  const dedupedBadges = Array.from(new Set(parsed.data.badges));

  return {
    ok: true,
    profile: {
      ...parsed.data,
      username: normalizedUsername,
      redirectUsername: parsed.data.redirectUsername
        ? parsed.data.redirectUsername.trim().toLowerCase()
        : parsed.data.redirectUsername,
      links: normalizedLinks,
      badges: dedupedBadges,
    },
  };
}

// ---------------------------------------------------------------------------
// Settings hub model
// ---------------------------------------------------------------------------

export const SettingsSectionIdSchema = z.enum([
  "profile",
  "privacy",
  "safety-mutes",
  "notifications",
  "appearance",
  "account",
]);
export type SettingsSectionId = z.infer<typeof SettingsSectionIdSchema>;

export const NotificationPreferencesSchema = z.object({
  likes: z.boolean().default(true),
  comments: z.boolean().default(true),
  mentions: z.boolean().default(true),
  remixes: z.boolean().default(true),
  newFollowers: z.boolean().default(true),
  collectionFollows: z.boolean().default(true),
  emailDigest: z.enum(["off", "daily", "weekly"]).default("weekly"),
});
export type NotificationPreferences = z.infer<
  typeof NotificationPreferencesSchema
>;

export const AppearancePreferencesSchema = z.object({
  theme: z.enum(["system", "light", "dark"]).default("system"),
  reducedMotion: z.boolean().default(false),
  autoplayGifs: z.boolean().default(true),
  showAltTextBadges: z.boolean().default(true),
});
export type AppearancePreferences = z.infer<
  typeof AppearancePreferencesSchema
>;

export const AccountSettingsSchema = z.object({
  emailVerified: z.boolean().default(false),
  twoFactorEnabled: z.boolean().default(false),
  allowRemixesByDefault: z.boolean().default(true),
  dataExportRequestedAtMs: z.number().int().nonnegative().nullable().default(null),
});
export type AccountSettings = z.infer<typeof AccountSettingsSchema>;

export const SettingsHubModelSchema = z.object({
  profile: z.object({
    displayName: z.string().trim().min(1).max(50).default("Meme Creator"),
    bio: z.string().max(300).default(""),
    links: z.array(ProfileLinkSchema).max(5).default([]),
  }),
  privacy: ProfilePrivacySettingsSchema.default({ ...DEFAULT_PROFILE_PRIVACY }),
  safetyMutes: z.object({
    hideSensitiveMedia: z.boolean().default(true),
    mutedUserCount: z.number().int().nonnegative().default(0),
    mutedTagCount: z.number().int().nonnegative().default(0),
    mutedTemplateCount: z.number().int().nonnegative().default(0),
  }),
  notifications: NotificationPreferencesSchema.default({
    likes: true,
    comments: true,
    mentions: true,
    remixes: true,
    newFollowers: true,
    collectionFollows: true,
    emailDigest: "weekly",
  }),
  appearance: AppearancePreferencesSchema.default({
    theme: "system",
    reducedMotion: false,
    autoplayGifs: true,
    showAltTextBadges: true,
  }),
  account: AccountSettingsSchema.default({
    emailVerified: false,
    twoFactorEnabled: false,
    allowRemixesByDefault: true,
    dataExportRequestedAtMs: null,
  }),
});
export type SettingsHubModel = z.infer<typeof SettingsHubModelSchema>;

export interface SettingsSectionDescriptor {
  readonly id: SettingsSectionId;
  readonly title: string;
  readonly description: string;
  readonly route: string;
  readonly requiresAuth: boolean;
}

export const SETTINGS_HUB_SECTIONS: readonly SettingsSectionDescriptor[] =
  Object.freeze([
    Object.freeze({
      id: "profile",
      title: "Profile",
      description: "Display name, bio, avatar, banner, and social links.",
      route: "/settings/profile",
      requiresAuth: true,
    }),
    Object.freeze({
      id: "privacy",
      title: "Privacy",
      description: "Control who can view your likes, followers, and collections.",
      route: "/settings/privacy",
      requiresAuth: true,
    }),
    Object.freeze({
      id: "safety-mutes",
      title: "Safety & Mutes",
      description: "Manage muted users, tags, templates, and sensitive media.",
      route: "/settings/mutes",
      requiresAuth: true,
    }),
    Object.freeze({
      id: "notifications",
      title: "Notifications",
      description: "Choose activity alerts and email digest frequency.",
      route: "/settings/notifications",
      requiresAuth: true,
    }),
    Object.freeze({
      id: "appearance",
      title: "Appearance",
      description: "Theme, motion, GIF autoplay, and accessibility badges.",
      route: "/settings/appearance",
      requiresAuth: false,
    }),
    Object.freeze({
      id: "account",
      title: "Account",
      description: "Verification, security, remix defaults, and data export.",
      route: "/settings/account",
      requiresAuth: true,
    }),
  ]);

/**
 * Creates a validated default SettingsHubModel with optional overrides.
 */
export function createDefaultSettingsHub(
  overrides?: Partial<SettingsHubModel>,
): SettingsHubModel {
  return SettingsHubModelSchema.parse({
    profile: overrides?.profile ?? {
      displayName: "Meme Creator",
      bio: "",
      links: [],
    },
    privacy: overrides?.privacy ?? { ...DEFAULT_PROFILE_PRIVACY },
    safetyMutes: overrides?.safetyMutes ?? {
      hideSensitiveMedia: true,
      mutedUserCount: 0,
      mutedTagCount: 0,
      mutedTemplateCount: 0,
    },
    notifications: overrides?.notifications ?? {
      likes: true,
      comments: true,
      mentions: true,
      remixes: true,
      newFollowers: true,
      collectionFollows: true,
      emailDigest: "weekly",
    },
    appearance: overrides?.appearance ?? {
      theme: "system",
      reducedMotion: false,
      autoplayGifs: true,
      showAltTextBadges: true,
    },
    account: overrides?.account ?? {
      emailVerified: false,
      twoFactorEnabled: false,
      allowRemixesByDefault: true,
      dataExportRequestedAtMs: null,
    },
  });
}

/**
 * Immutably updates one section of the settings hub model and validates the result.
 */
export function updateSettingsHubSection<
  K extends keyof SettingsHubModel,
>(
  model: SettingsHubModel,
  section: K,
  patch: Partial<SettingsHubModel[K]>,
): SettingsHubModel {
  const next = {
    ...model,
    [section]: {
      ...model[section],
      ...patch,
    },
  };
  return SettingsHubModelSchema.parse(next);
}

// ---------------------------------------------------------------------------
// Meme detail social hub payload
// ---------------------------------------------------------------------------

export const MemeEngagementCountersSchema = z.object({
  likes: z.number().int().nonnegative().default(0),
  comments: z.number().int().nonnegative().default(0),
  shares: z.number().int().nonnegative().default(0),
  saves: z.number().int().nonnegative().default(0),
  remixes: z.number().int().nonnegative().default(0),
});
export type MemeEngagementCounters = z.infer<
  typeof MemeEngagementCountersSchema
>;

export const ViewerMemeEngagementSchema = z.object({
  liked: z.boolean().default(false),
  saved: z.boolean().default(false),
  followingAuthor: z.boolean().default(false),
  collectionIds: z.array(z.string().min(1)).default([]),
});
export type ViewerMemeEngagement = z.infer<typeof ViewerMemeEngagementSchema>;

export const MemeAuthorSummarySchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1).max(50),
  avatarUrl: z.string().nullable().optional(),
  badges: z.array(ProfileBadgeIdSchema).default([]),
});
export type MemeAuthorSummary = z.infer<typeof MemeAuthorSummarySchema>;

export const CommentPreviewSchema = z.object({
  id: z.string().min(1),
  authorUsername: z.string().min(1),
  text: z.string().min(1).max(1000),
  createdAtMs: z.number().int().nonnegative(),
  score: z.number().int().default(0),
  isPinned: z.boolean().default(false),
});
export type CommentPreview = z.infer<typeof CommentPreviewSchema>;

export const MemeDetailSocialPayloadSchema = z.object({
  memeId: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(1).max(160),
  altText: z.string().max(1000).default(""),
  templateId: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  createdAtMs: z.number().int().nonnegative(),
  author: MemeAuthorSummarySchema,
  counters: MemeEngagementCountersSchema,
  viewer: ViewerMemeEngagementSchema,
  commentsPreview: z.array(CommentPreviewSchema).max(20).default([]),
  totalComments: z.number().int().nonnegative().default(0),
  relatedCollectionIds: z.array(z.string()).default([]),
  canonicalPath: z.string().min(1),
  og: z.object({
    title: z.string(),
    description: z.string(),
    url: z.string(),
    imageUrl: z.string().nullable(),
  }),
});
export type MemeDetailSocialPayload = z.infer<
  typeof MemeDetailSocialPayloadSchema
>;

export interface BuildMemeDetailSocialInput {
  memeId: string;
  slug: string;
  title: string;
  altText?: string;
  templateId?: string | null;
  tags?: readonly string[];
  createdAtMs: number;
  author: MemeAuthorSummary;
  counters?: Partial<MemeEngagementCounters>;
  viewer?: Partial<ViewerMemeEngagement>;
  commentsPreview?: readonly CommentPreview[];
  relatedCollectionIds?: readonly string[];
  imageUrl?: string | null;
  baseUrl?: string;
}

/**
 * Builds a validated social hub payload for a meme detail page.
 */
export function buildMemeDetailSocialPayload(
  input: BuildMemeDetailSocialInput,
): MemeDetailSocialPayload {
  const cleanSlug = input.slug.trim().toLowerCase().replace(/^\/+/, "");
  const canonicalPath = `/m/${cleanSlug}`;
  const baseUrl = (input.baseUrl ?? "https://meme.app").replace(/\/+$/, "");

  const normalizedTags = Array.from(
    new Set(
      (input.tags ?? [])
        .map((t) => t.trim().replace(/^#+/, "").toLowerCase())
        .filter((t) => t.length > 0),
    ),
  );

  const counters = MemeEngagementCountersSchema.parse({
    likes: input.counters?.likes ?? 0,
    comments: input.counters?.comments ?? input.commentsPreview?.length ?? 0,
    shares: input.counters?.shares ?? 0,
    saves: input.counters?.saves ?? 0,
    remixes: input.counters?.remixes ?? 0,
  });

  const viewer = ViewerMemeEngagementSchema.parse({
    liked: input.viewer?.liked ?? false,
    saved: input.viewer?.saved ?? false,
    followingAuthor: input.viewer?.followingAuthor ?? false,
    collectionIds: Array.from(new Set(input.viewer?.collectionIds ?? [])),
  });

  const author = MemeAuthorSummarySchema.parse({
    ...input.author,
    username: input.author.username.trim().toLowerCase(),
    badges: Array.from(new Set(input.author.badges ?? [])),
  });

  const altText = input.altText?.trim() ?? "";
  const description =
    altText.length > 0
      ? altText.slice(0, 200)
      : `Meme by @${author.username} — ${counters.likes} likes, ${counters.remixes} remixes.`;

  return MemeDetailSocialPayloadSchema.parse({
    memeId: input.memeId,
    slug: cleanSlug,
    title: input.title.trim(),
    altText,
    templateId: input.templateId ?? null,
    tags: normalizedTags,
    createdAtMs: input.createdAtMs,
    author,
    counters,
    viewer,
    commentsPreview: (input.commentsPreview ?? []).slice(0, 20),
    totalComments: Math.max(counters.comments, input.commentsPreview?.length ?? 0),
    relatedCollectionIds: Array.from(new Set(input.relatedCollectionIds ?? [])),
    canonicalPath,
    og: {
      title: `${input.title.trim()} | @${author.username}`,
      description,
      url: `${baseUrl}${canonicalPath}`,
      imageUrl: input.imageUrl ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// Feed empty-state teaching actions
// ---------------------------------------------------------------------------

export const FeedEmptyReasonSchema = z.enum([
  "following-empty",
  "filtered-empty",
  "muted-all",
  "search-empty",
  "cold-start",
]);
export type FeedEmptyReason = z.infer<typeof FeedEmptyReasonSchema>;

export type FeedTeachingActionKind =
  | "navigate"
  | "clear-filters"
  | "open-mutes"
  | "create"
  | "follow-suggested";

export interface FeedTeachingAction {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly href: string;
  readonly actionKind: FeedTeachingActionKind;
  readonly priority: number;
}

export interface FeedEmptyState {
  readonly reason: FeedEmptyReason;
  readonly title: string;
  readonly message: string;
  readonly actions: readonly FeedTeachingAction[];
  readonly dismissible: boolean;
}

export interface FeedEmptyStateContext {
  activeFilterCount?: number;
  mutedCount?: number;
  query?: string;
}

/**
 * Returns guided empty-state copy and teaching actions for each feed empty condition.
 */
export function getFeedEmptyState(
  reason: FeedEmptyReason,
  context: FeedEmptyStateContext = {},
): FeedEmptyState {
  switch (reason) {
    case "following-empty":
      return {
        reason,
        title: "Your Following feed is quiet",
        message:
          "Follow a few creators or explore Discover to start filling this stream with fresh memes.",
        dismissible: false,
        actions: [
          {
            id: "follow-suggested",
            label: "Find creators to follow",
            description: "Browse active meme makers and starter packs.",
            href: "/discover?tab=creators",
            actionKind: "follow-suggested",
            priority: 1,
          },
          {
            id: "browse-discover",
            label: "Explore Discover",
            description: "See trending and diversified memes right now.",
            href: "/discover",
            actionKind: "navigate",
            priority: 2,
          },
          {
            id: "create-first-meme",
            label: "Create a meme",
            description: "Jump straight into the studio and post your first one.",
            href: "/studio",
            actionKind: "create",
            priority: 3,
          },
        ],
      };

    case "filtered-empty": {
      const count = context.activeFilterCount ?? 0;
      const filterLabel =
        count > 0 ? `Your ${count} active filter${count === 1 ? "" : "s"}` : "Your active filters";
      return {
        reason,
        title: "No memes match these filters",
        message: `${filterLabel} narrowed the feed down to zero results. Clear filters to widen the view.`,
        dismissible: true,
        actions: [
          {
            id: "clear-filters",
            label: "Clear all filters",
            description: "Reset format, template, tag, and time filters.",
            href: "/discover",
            actionKind: "clear-filters",
            priority: 1,
          },
          {
            id: "create-from-filter",
            label: "Make one for this niche",
            description: "Be the first to publish with this template or tag.",
            href: "/studio",
            actionKind: "create",
            priority: 2,
          },
        ],
      };
    }

    case "muted-all": {
      const muted = context.mutedCount ?? 0;
      const mutedPhrase =
        muted > 0
          ? `${muted} active mute rule${muted === 1 ? "" : "s"}`
          : "your mute rules";
      return {
        reason,
        title: "Everything here is muted",
        message: `All available items were hidden by ${mutedPhrase}. You can review or relax them anytime without blocking anyone.`,
        dismissible: true,
        actions: [
          {
            id: "review-mutes",
            label: "Review mute list",
            description: "Inspect or unmute users, tags, and templates.",
            href: "/settings/mutes",
            actionKind: "open-mutes",
            priority: 1,
          },
          {
            id: "browse-trending",
            label: "Browse Discover",
            description: "Check fresh categories outside your current view.",
            href: "/discover",
            actionKind: "navigate",
            priority: 2,
          },
        ],
      };
    }

    case "search-empty": {
      const query = context.query?.trim();
      return {
        reason,
        title: query ? `No results for "${query}"` : "No search results",
        message:
          "Try a shorter keyword, check spelling, or create a new meme using that idea.",
        dismissible: true,
        actions: [
          {
            id: "reset-search",
            label: "Reset search",
            description: "Return to the full meme feed.",
            href: "/discover",
            actionKind: "clear-filters",
            priority: 1,
          },
          {
            id: "create-idea",
            label: "Create this meme",
            description: "Open the studio and turn your idea into a template or meme.",
            href: "/studio",
            actionKind: "create",
            priority: 2,
          },
        ],
      };
    }

    case "cold-start":
    default:
      return {
        reason: "cold-start",
        title: "Welcome to the meme feed",
        message:
          "Start by saving memes you love, remixing a popular template, or following creators who match your humor.",
        dismissible: true,
        actions: [
          {
            id: "explore-starter-packs",
            label: "Browse trending templates",
            description: "Pick a popular format to remix in seconds.",
            href: "/templates",
            actionKind: "navigate",
            priority: 1,
          },
          {
            id: "follow-creators",
            label: "Follow creators",
            description: "Personalize your Following feed.",
            href: "/discover?tab=creators",
            actionKind: "follow-suggested",
            priority: 2,
          },
          {
            id: "open-studio",
            label: "Create your first meme",
            description: "Build and share something original.",
            href: "/studio",
            actionKind: "create",
            priority: 3,
          },
        ],
      };
  }
}

// ---------------------------------------------------------------------------
// Feed cache key & a11y metadata helper
// ---------------------------------------------------------------------------

export interface FeedCacheKeyInput {
  surface: "following" | "discover" | "trending" | "profile" | "collection" | "tag";
  mode?: "chronological" | "ranked" | "now" | "today" | "week";
  viewerId?: string | null;
  targetId?: string | null;
  format?: string | null;
  templateId?: string | null;
  tag?: string | null;
  maxAgeHours?: number;
  cursor?: string | null;
  muteHash?: string | null;
  limit?: number;
  version?: number;
}

function normalizeCacheToken(value: string | null | undefined): string {
  if (!value) return "-";
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "_");
  return cleaned.length > 0 ? cleaned : "-";
}

/**
 * Generates a deterministic, canonical edge cache key for feed queries.
 */
export function buildFeedCacheKey(input: FeedCacheKeyInput): string {
  const version =
    typeof input.version === "number" && Number.isInteger(input.version) && input.version > 0
      ? input.version
      : 1;

  const limit =
    typeof input.limit === "number" && Number.isFinite(input.limit) && input.limit > 0
      ? String(Math.floor(input.limit))
      : "-";

  const maxAge =
    typeof input.maxAgeHours === "number" &&
    Number.isFinite(input.maxAgeHours) &&
    input.maxAgeHours >= 0
      ? String(input.maxAgeHours)
      : "-";

  const params: Array<[string, string]> = [
    ["cursor", normalizeCacheToken(input.cursor)],
    ["format", normalizeCacheToken(input.format)],
    ["limit", limit],
    ["maxAge", maxAge],
    ["mode", normalizeCacheToken(input.mode)],
    ["mute", normalizeCacheToken(input.muteHash)],
    ["tag", normalizeCacheToken(input.tag?.replace(/^#+/, ""))],
    ["target", normalizeCacheToken(input.targetId)],
    ["template", normalizeCacheToken(input.templateId)],
    ["viewer", input.viewerId ? normalizeCacheToken(input.viewerId) : "anon"],
  ];

  params.sort((a, b) => a[0].localeCompare(b[0]));
  const serialized = params.map(([k, v]) => `${k}=${v}`).join(":");
  return `feed:v${version}:${input.surface}:${serialized}`;
}

export interface FeedItemA11yInput {
  id: string;
  title?: string;
  altText?: string;
  authorUsername: string;
  templateName?: string;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  createdAtLabel?: string;
  hasAnimation?: boolean;
  isSensitive?: boolean;
}

export interface FeedItemA11yMetadata {
  readonly role: "article";
  readonly ariaLabel: string;
  readonly ariaPosInSet: number;
  readonly ariaSetSize: number;
  readonly imgAlt: string;
  readonly tabIndex: 0;
  readonly liveAnnouncement?: string;
}

/**
 * Generates accessible ARIA labels, image alt fallback, and feed position metadata.
 */
export function buildFeedItemA11yMetadata(
  item: FeedItemA11yInput,
  index: number,
  total: number,
): FeedItemA11yMetadata {
  const safeIndex = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0;
  const safeTotal =
    Number.isFinite(total) && total > 0
      ? Math.max(Math.floor(total), safeIndex + 1)
      : safeIndex + 1;

  const username = item.authorUsername.trim().replace(/^@+/, "") || "creator";
  const title = item.title?.trim();
  const templateName = item.templateName?.trim();
  const alt = item.altText?.trim();

  const imgAlt = alt
    ? alt
    : title
      ? `${title}${templateName ? ` (${templateName} template)` : ""} meme by @${username}`
      : templateName
        ? `${templateName} meme by @${username}`
        : `Meme by @${username}`;

  const parts: string[] = [];
  if (item.isSensitive) {
    parts.push("Sensitive content warning.");
  }
  if (item.hasAnimation) {
    parts.push("Animated meme");
  } else {
    parts.push("Meme");
  }
  if (title) {
    parts.push(`"${title}"`);
  }
  parts.push(`by @${username}`);
  if (item.createdAtLabel?.trim()) {
    parts.push(item.createdAtLabel.trim());
  }
  parts.push(
    `${Math.max(0, Math.floor(item.likes))} likes, ${Math.max(0, Math.floor(item.comments))} comments, ${Math.max(0, Math.floor(item.shares))} shares, ${Math.max(0, Math.floor(item.saves))} saves`,
  );

  const ariaLabel = parts.join(", ");
  const liveAnnouncement = item.isSensitive
    ? `Sensitive meme by @${username} hidden until revealed`
    : undefined;

  return {
    role: "article",
    ariaLabel,
    ariaPosInSet: safeIndex + 1,
    ariaSetSize: safeTotal,
    imgAlt,
    tabIndex: 0,
    ...(liveAnnouncement ? { liveAnnouncement } : {}),
  };
}

// ---------------------------------------------------------------------------
// Mute store (users, tags, templates — without blocking)
// ---------------------------------------------------------------------------

export const MuteTargetTypeSchema = z.enum(["user", "tag", "template"]);
export type MuteTargetType = z.infer<typeof MuteTargetTypeSchema>;

export interface MuteEntry {
  readonly targetType: MuteTargetType;
  readonly targetValue: string;
  readonly createdAtMs: number;
  readonly expiresAtMs?: number;
  readonly reason?: string;
  readonly blocksUser: false;
}

export interface MuteOptions {
  nowMs?: number;
  ttlMs?: number;
  reason?: string;
}

export interface MuteableFeedItem {
  creatorId?: string;
  authorUsername?: string;
  tags?: readonly string[];
  templateId?: string;
}

export interface MuteMatchResult {
  hidden: boolean;
  matched: MuteEntry[];
}

function normalizeMuteValue(targetType: MuteTargetType, rawValue: string): string {
  const trimmed = rawValue.trim();
  if (targetType === "user") {
    return trimmed.replace(/^@+/, "").toLowerCase();
  }
  if (targetType === "tag") {
    return trimmed.replace(/^#+/, "").toLowerCase();
  }
  return trimmed.toLowerCase();
}

function muteMapKey(targetType: MuteTargetType, normalizedValue: string): string {
  return `${targetType}:${normalizedValue}`;
}

/**
 * Computes a deterministic 32-bit FNV-1a hex digest (edge-safe, zero Node deps).
 */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * In-memory mute store allowing users to mute other users, tags, or templates
 * without blocking them.
 */
export class InMemoryMuteStore {
  private readonly buckets = new Map<string, Map<string, MuteEntry>>();

  private getBucket(ownerId: string, create = false): Map<string, MuteEntry> | undefined {
    const key = ownerId.trim();
    if (!key) {
      throw new Error("ownerId must be a non-empty string.");
    }
    let bucket = this.buckets.get(key);
    if (!bucket && create) {
      bucket = new Map<string, MuteEntry>();
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  private pruneExpired(bucket: Map<string, MuteEntry>, nowMs: number): void {
    for (const [key, entry] of bucket.entries()) {
      if (entry.expiresAtMs !== undefined && nowMs >= entry.expiresAtMs) {
        bucket.delete(key);
      }
    }
  }

  mute(
    ownerId: string,
    targetType: MuteTargetType,
    targetValue: string,
    options: MuteOptions = {},
  ): MuteEntry {
    const normalized = normalizeMuteValue(targetType, targetValue);
    if (!normalized) {
      throw new Error(`Mute target value for "${targetType}" cannot be empty.`);
    }

    const nowMs = options.nowMs ?? Date.now();
    const expiresAtMs =
      typeof options.ttlMs === "number" &&
      Number.isFinite(options.ttlMs) &&
      options.ttlMs > 0
        ? nowMs + options.ttlMs
        : undefined;

    const entry: MuteEntry = Object.freeze({
      targetType,
      targetValue: normalized,
      createdAtMs: nowMs,
      ...(expiresAtMs !== undefined ? { expiresAtMs } : {}),
      ...(options.reason?.trim() ? { reason: options.reason.trim() } : {}),
      blocksUser: false as const,
    });

    const bucket = this.getBucket(ownerId, true)!;
    bucket.set(muteMapKey(targetType, normalized), entry);
    return entry;
  }

  unmute(ownerId: string, targetType: MuteTargetType, targetValue: string): boolean {
    const bucket = this.getBucket(ownerId);
    if (!bucket) return false;
    const normalized = normalizeMuteValue(targetType, targetValue);
    if (!normalized) return false;
    return bucket.delete(muteMapKey(targetType, normalized));
  }

  isMuted(
    ownerId: string,
    targetType: MuteTargetType,
    targetValue: string,
    nowMs: number = Date.now(),
  ): boolean {
    const bucket = this.getBucket(ownerId);
    if (!bucket) return false;
    this.pruneExpired(bucket, nowMs);
    const normalized = normalizeMuteValue(targetType, targetValue);
    if (!normalized) return false;
    return bucket.has(muteMapKey(targetType, normalized));
  }

  list(
    ownerId: string,
    options: { targetType?: MuteTargetType; nowMs?: number } = {},
  ): MuteEntry[] {
    const bucket = this.getBucket(ownerId);
    if (!bucket) return [];
    const nowMs = options.nowMs ?? Date.now();
    this.pruneExpired(bucket, nowMs);

    const results: MuteEntry[] = [];
    for (const entry of bucket.values()) {
      if (!options.targetType || entry.targetType === options.targetType) {
        results.push(entry);
      }
    }

    return results.sort((a, b) => {
      if (a.targetType !== b.targetType) {
        return a.targetType.localeCompare(b.targetType);
      }
      return a.targetValue.localeCompare(b.targetValue);
    });
  }

  shouldHideItem(
    ownerId: string,
    item: MuteableFeedItem,
    nowMs: number = Date.now(),
  ): MuteMatchResult {
    const bucket = this.getBucket(ownerId);
    if (!bucket) {
      return { hidden: false, matched: [] };
    }
    this.pruneExpired(bucket, nowMs);

    const matched: MuteEntry[] = [];
    const seenKeys = new Set<string>();

    const check = (type: MuteTargetType, raw: string | undefined) => {
      if (!raw) return;
      const normalized = normalizeMuteValue(type, raw);
      if (!normalized) return;
      const key = muteMapKey(type, normalized);
      if (seenKeys.has(key)) return;
      const entry = bucket.get(key);
      if (entry) {
        seenKeys.add(key);
        matched.push(entry);
      }
    };

    check("user", item.creatorId);
    check("user", item.authorUsername);
    check("template", item.templateId);
    if (item.tags) {
      for (const tag of item.tags) {
        check("tag", tag);
      }
    }

    return { hidden: matched.length > 0, matched };
  }

  filterItems<T extends MuteableFeedItem>(
    ownerId: string,
    items: readonly T[],
    nowMs: number = Date.now(),
  ): T[] {
    return items.filter((item) => !this.shouldHideItem(ownerId, item, nowMs).hidden);
  }

  computeMuteHash(ownerId: string, nowMs: number = Date.now()): string {
    const active = this.list(ownerId, { nowMs });
    if (active.length === 0) {
      return "none";
    }
    const signature = active
      .map((entry) => `${entry.targetType}:${entry.targetValue}`)
      .join("|");
    return fnv1aHex(signature);
  }

  clear(ownerId: string): void {
    const key = ownerId.trim();
    if (key) {
      this.buckets.delete(key);
    }
  }
}

// ---------------------------------------------------------------------------
// Comment slow-mode & new-account link limits
// ---------------------------------------------------------------------------

export const COMMENT_LIMIT_DEFAULTS = Object.freeze({
  slowModeSeconds: 0,
  newAccountAgeHours: 24,
  newAccountMaxLinks: 0,
  establishedMaxLinks: 3,
  maxCommentLength: 1000,
});

const COMMENT_LINK_PATTERN =
  /(?<![a-zA-Z0-9._%+-@])(?:https?:\/\/[^\s<>()]+|www\.[^\s<>()]+|(?:[a-zA-Z0-9-]+\.)+(?:com|net|org|io|co|ai|app|dev|gg|me|tv|xyz|info|biz|edu|gov|ly|be)(?:\/[^\s<>()]*)?)/gi;

/**
 * Extracts URLs and link-like domain references from comment text while ignoring
 * email addresses and `@mentions`.
 */
export function extractCommentLinks(text: string): string[] {
  if (!text) return [];
  const matches: string[] = [];
  for (const match of text.matchAll(COMMENT_LINK_PATTERN)) {
    const raw = match[0].replace(/[.,;:!?)'"]+$/, "");
    if (raw.length > 0) {
      matches.push(raw);
    }
  }
  return matches;
}

export interface CommentRateLimitPolicy {
  slowModeSeconds?: number;
  newAccountAgeHours?: number;
  newAccountMaxLinks?: number;
  establishedMaxLinks?: number;
  maxCommentLength?: number;
  bypassForModerator?: boolean;
}

export interface CommentRateLimitCheckInput {
  authorId: string;
  text: string;
  accountCreatedAtMs: number;
  lastCommentAtMs?: number | null;
  nowMs: number;
  isModerator?: boolean;
  policy?: CommentRateLimitPolicy;
}

export type CommentRateLimitRejectionReason =
  | "empty-comment"
  | "comment-too-long"
  | "slow-mode"
  | "new-account-links"
  | "too-many-links";

export type CommentRateLimitCheckResult =
  | {
      allowed: true;
      isNewAccount: boolean;
      linkCount: number;
      maxLinks: number;
      retryAfterMs: 0;
    }
  | {
      allowed: false;
      reason: CommentRateLimitRejectionReason;
      isNewAccount: boolean;
      linkCount: number;
      maxLinks: number;
      retryAfterMs: number;
      message: string;
    };

const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Enforces comment length, slow-mode cooldown, and new-account link limits.
 */
export function checkCommentLimits(
  input: CommentRateLimitCheckInput,
): CommentRateLimitCheckResult {
  const slowModeSeconds = Math.max(
    0,
    input.policy?.slowModeSeconds ?? COMMENT_LIMIT_DEFAULTS.slowModeSeconds,
  );
  const newAccountAgeHours = Math.max(
    0,
    input.policy?.newAccountAgeHours ?? COMMENT_LIMIT_DEFAULTS.newAccountAgeHours,
  );
  const newAccountMaxLinks = Math.max(
    0,
    input.policy?.newAccountMaxLinks ?? COMMENT_LIMIT_DEFAULTS.newAccountMaxLinks,
  );
  const establishedMaxLinks = Math.max(
    0,
    input.policy?.establishedMaxLinks ?? COMMENT_LIMIT_DEFAULTS.establishedMaxLinks,
  );
  const maxCommentLength = Math.max(
    1,
    input.policy?.maxCommentLength ?? COMMENT_LIMIT_DEFAULTS.maxCommentLength,
  );
  const bypassForModerator = input.policy?.bypassForModerator ?? true;

  const trimmed = input.text.trim();
  const accountAgeMs = Math.max(0, input.nowMs - input.accountCreatedAtMs);
  const isNewAccount = accountAgeMs < newAccountAgeHours * MS_PER_HOUR;
  const maxLinks = isNewAccount ? newAccountMaxLinks : establishedMaxLinks;
  const linkCount = extractCommentLinks(trimmed).length;

  if (trimmed.length === 0) {
    return {
      allowed: false,
      reason: "empty-comment",
      isNewAccount,
      linkCount: 0,
      maxLinks,
      retryAfterMs: 0,
      message: "Comment cannot be empty.",
    };
  }

  if (trimmed.length > maxCommentLength) {
    return {
      allowed: false,
      reason: "comment-too-long",
      isNewAccount,
      linkCount,
      maxLinks,
      retryAfterMs: 0,
      message: `Comment must be ${maxCommentLength} characters or fewer.`,
    };
  }

  if (input.isModerator && bypassForModerator) {
    return {
      allowed: true,
      isNewAccount,
      linkCount,
      maxLinks: Number.POSITIVE_INFINITY,
      retryAfterMs: 0,
    };
  }

  if (slowModeSeconds > 0 && typeof input.lastCommentAtMs === "number") {
    const cooldownMs = slowModeSeconds * 1000;
    const elapsedMs = input.nowMs - input.lastCommentAtMs;
    if (elapsedMs < cooldownMs) {
      const retryAfterMs = Math.ceil(cooldownMs - elapsedMs);
      const retrySec = Math.ceil(retryAfterMs / 1000);
      return {
        allowed: false,
        reason: "slow-mode",
        isNewAccount,
        linkCount,
        maxLinks,
        retryAfterMs,
        message: `Slow mode is active. Please wait ${retrySec}s before commenting again.`,
      };
    }
  }

  if (linkCount > maxLinks) {
    if (isNewAccount) {
      return {
        allowed: false,
        reason: "new-account-links",
        isNewAccount,
        linkCount,
        maxLinks,
        retryAfterMs: 0,
        message:
          maxLinks === 0
            ? "New accounts cannot post links in comments yet."
            : `New accounts can post at most ${maxLinks} link${maxLinks === 1 ? "" : "s"} per comment.`,
      };
    }
    return {
      allowed: false,
      reason: "too-many-links",
      isNewAccount,
      linkCount,
      maxLinks,
      retryAfterMs: 0,
      message: `Comments may contain at most ${maxLinks} link${maxLinks === 1 ? "" : "s"}.`,
    };
  }

  return {
    allowed: true,
    isNewAccount,
    linkCount,
    maxLinks,
    retryAfterMs: 0,
  };
}

// ---------------------------------------------------------------------------
// Engagement counter reconciliation helper
// ---------------------------------------------------------------------------

export interface EngagementCounterSnapshot {
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  remixes: number;
}

export type EngagementMetricKey = keyof EngagementCounterSnapshot;

export const ENGAGEMENT_METRIC_KEYS: readonly EngagementMetricKey[] =
  Object.freeze(["likes", "comments", "shares", "saves", "remixes"]);

export interface EngagementMetricDiff {
  readonly metric: EngagementMetricKey;
  readonly stored: number;
  readonly authoritative: number;
  readonly delta: number;
}

export interface EngagementReconciliationOptions {
  alertThreshold?: number;
  clampNonNegative?: boolean;
  checkedAtMs?: number;
}

export interface EngagementReconciliationResult {
  readonly memeId: string;
  readonly reconciled: EngagementCounterSnapshot;
  readonly inSync: boolean;
  readonly driftCount: number;
  readonly maxAbsDelta: number;
  readonly diffs: readonly EngagementMetricDiff[];
  readonly needsAlert: boolean;
  readonly checkedAtMs: number;
}

function normalizeCounter(value: number, clampNonNegative: boolean): number {
  if (!Number.isFinite(value)) return 0;
  const floored = Math.floor(value);
  return clampNonNegative ? Math.max(0, floored) : floored;
}

/**
 * Reconciles denormalized stored engagement counters against authoritative counts
 * and reports per-metric drift and alert thresholds.
 */
export function reconcileEngagementCounters(
  memeId: string,
  stored: Partial<EngagementCounterSnapshot>,
  authoritative: Partial<EngagementCounterSnapshot>,
  options: EngagementReconciliationOptions = {},
): EngagementReconciliationResult {
  const alertThreshold = Math.max(1, Math.floor(options.alertThreshold ?? 5));
  const clampNonNegative = options.clampNonNegative ?? true;
  const checkedAtMs = options.checkedAtMs ?? Date.now();

  const reconciled: EngagementCounterSnapshot = {
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    remixes: 0,
  };

  const diffs: EngagementMetricDiff[] = [];
  let maxAbsDelta = 0;

  for (const metric of ENGAGEMENT_METRIC_KEYS) {
    const s = normalizeCounter(stored[metric] ?? 0, clampNonNegative);
    const a = normalizeCounter(authoritative[metric] ?? 0, clampNonNegative);
    const delta = a - s;
    reconciled[metric] = a;

    if (delta !== 0) {
      diffs.push({ metric, stored: s, authoritative: a, delta });
      const abs = Math.abs(delta);
      if (abs > maxAbsDelta) {
        maxAbsDelta = abs;
      }
    }
  }

  return {
    memeId,
    reconciled,
    inSync: diffs.length === 0,
    driftCount: diffs.length,
    maxAbsDelta,
    diffs,
    needsAlert: maxAbsDelta >= alertThreshold,
    checkedAtMs,
  };
}

// ---------------------------------------------------------------------------
// Collections store & smart collections
// ---------------------------------------------------------------------------

export const CollectionVisibilitySchema = z.enum(["public", "private"]);
export type CollectionVisibility = z.infer<typeof CollectionVisibilitySchema>;

export const SmartCollectionKindSchema = z.enum([
  "saved",
  "liked",
  "my-remixes",
  "drafts",
]);
export type SmartCollectionKind = z.infer<typeof SmartCollectionKindSchema>;

export interface SmartCollectionDefinition {
  readonly kind: SmartCollectionKind;
  readonly label: string;
  readonly slug: string;
  readonly description: string;
  readonly visibility: "private";
  readonly icon: string;
}

export const SMART_COLLECTION_DEFINITIONS: readonly SmartCollectionDefinition[] =
  Object.freeze([
    Object.freeze({
      kind: "saved",
      label: "Saved",
      slug: "saved",
      description: "Memes you bookmarked or saved to collections.",
      visibility: "private" as const,
      icon: "bookmark",
    }),
    Object.freeze({
      kind: "liked",
      label: "Liked",
      slug: "liked",
      description: "Memes you liked across the community.",
      visibility: "private" as const,
      icon: "heart",
    }),
    Object.freeze({
      kind: "my-remixes",
      label: "My remixes",
      slug: "my-remixes",
      description: "Remixes you created from community memes or templates.",
      visibility: "private" as const,
      icon: "git-fork",
    }),
    Object.freeze({
      kind: "drafts",
      label: "Drafts",
      slug: "drafts",
      description: "Unpublished studio drafts saved to your workspace.",
      visibility: "private" as const,
      icon: "file-edit",
    }),
  ]);

export const SMART_COLLECTION_BY_KIND: Readonly<
  Record<SmartCollectionKind, SmartCollectionDefinition>
> = Object.freeze({
  saved: SMART_COLLECTION_DEFINITIONS[0],
  liked: SMART_COLLECTION_DEFINITIONS[1],
  "my-remixes": SMART_COLLECTION_DEFINITIONS[2],
  drafts: SMART_COLLECTION_DEFINITIONS[3],
});

export interface SmartCollectionRecord {
  readonly kind: SmartCollectionKind;
  readonly ownerId: string;
  readonly label: string;
  readonly slug: string;
  readonly description: string;
  readonly visibility: "private";
  readonly icon: string;
  readonly memeIds: string[];
  readonly itemCount: number;
  readonly updatedAtMs: number;
}

export type CollectionEditorRole = "owner" | "editor" | "viewer";

export interface CollectionRecord {
  id: string;
  slug: string;
  ownerId: string;
  title: string;
  description: string;
  visibility: CollectionVisibility;
  coverMemeId: string | null;
  memeIds: string[];
  editorIds: string[];
  followerIds: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CreateCollectionInput {
  ownerId: string;
  title: string;
  description?: string;
  visibility?: CollectionVisibility;
  memeIds?: readonly string[];
  editorIds?: readonly string[];
  nowMs?: number;
  id?: string;
}

export interface UpdateCollectionPatch {
  title?: string;
  description?: string;
  visibility?: CollectionVisibility;
  coverMemeId?: string | null;
  nowMs?: number;
}

export interface CollectionAssetDescriptor {
  url: string;
  mimeType?: string;
  filename?: string;
  altText?: string;
  byteSize?: number;
}

export interface CollectionManifestItem {
  memeId: string;
  filename: string;
  url: string;
  mimeType: string;
  altText: string;
  position: number;
  byteSize: number;
}

export interface CollectionBulkDownloadManifest {
  collectionId: string;
  slug: string;
  title: string;
  generatedAtMs: number;
  itemCount: number;
  totalBytes: number;
  items: CollectionManifestItem[];
}

export interface CollectionOgMetadata {
  title: string;
  description: string;
  type: "website";
  url: string;
  imageUrl: string | null;
  itemCount: number;
}

export interface CollectionShareBundle {
  collectionId: string;
  slug: string;
  canonicalPath: string;
  shareUrl: string;
  title: string;
  description: string;
  visibility: CollectionVisibility;
  isShareable: boolean;
  og: CollectionOgMetadata;
  bulkDownloadManifest: CollectionBulkDownloadManifest;
}

export interface BuildCollectionShareOptions {
  baseUrl?: string;
  viewerId?: string | null;
  nowMs?: number;
  resolveAsset?: (
    memeId: string,
    position: number,
  ) => CollectionAssetDescriptor | null;
}

export type CollectionStoreErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "CONFLICT";

export class CollectionStoreError extends Error {
  readonly code: CollectionStoreErrorCode;

  constructor(code: CollectionStoreErrorCode, message: string) {
    super(message);
    this.name = "CollectionStoreError";
    this.code = code;
  }
}

function slugifyCollectionTitle(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "collection";
}

function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, "-");
  return cleaned.length > 0 ? cleaned : fallback;
}

function extensionFromMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "video/mp4":
      return "mp4";
    case "image/png":
    default:
      return "png";
  }
}

function cloneCollection(record: CollectionRecord): CollectionRecord {
  return {
    ...record,
    memeIds: [...record.memeIds],
    editorIds: [...record.editorIds],
    followerIds: [...record.followerIds],
  };
}

const MAX_COLLECTION_TITLE_LENGTH = 80;
const MAX_COLLECTION_DESC_LENGTH = 400;

/**
 * In-memory collections store supporting public/private CRUD, bookmarking,
 * following, collaborative editors, share/OG/bulk-download manifests, and
 * smart collections (`Saved`, `Liked`, `My remixes`, `Drafts`).
 */
export class InMemoryCollectionStore {
  private readonly collections = new Map<string, CollectionRecord>();
  private readonly slugIndex = new Map<string, string>();
  private readonly smartBuckets = new Map<
    string,
    Map<SmartCollectionKind, { items: string[]; updatedAtMs: number }>
  >();
  private nextId = 1;

  private allocateSlug(title: string): string {
    const base = slugifyCollectionTitle(title);
    let candidate = base;
    let suffix = 2;
    while (this.slugIndex.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  private getOrCreateSmartBucket(
    userId: string,
    kind: SmartCollectionKind,
  ): { items: string[]; updatedAtMs: number } {
    const normalizedUser = userId.trim();
    if (!normalizedUser) {
      throw new CollectionStoreError(
        "INVALID_INPUT",
        "userId must be a non-empty string.",
      );
    }
    let userMap = this.smartBuckets.get(normalizedUser);
    if (!userMap) {
      userMap = new Map();
      this.smartBuckets.set(normalizedUser, userMap);
    }
    let bucket = userMap.get(kind);
    if (!bucket) {
      bucket = { items: [], updatedAtMs: 0 };
      userMap.set(kind, bucket);
    }
    return bucket;
  }

  private requireRecord(collectionId: string): CollectionRecord {
    const record = this.collections.get(collectionId);
    if (!record) {
      throw new CollectionStoreError(
        "NOT_FOUND",
        `Collection "${collectionId}" was not found.`,
      );
    }
    return record;
  }

  getRole(
    collectionId: string,
    userId: string | null | undefined,
  ): CollectionEditorRole | null {
    const record = this.collections.get(collectionId);
    if (!record) return null;
    if (userId) {
      if (record.ownerId === userId) return "owner";
      if (record.editorIds.includes(userId)) return "editor";
    }
    return record.visibility === "public" ? "viewer" : null;
  }

  private canRead(record: CollectionRecord, viewerId?: string | null): boolean {
    if (record.visibility === "public") return true;
    if (!viewerId) return false;
    return record.ownerId === viewerId || record.editorIds.includes(viewerId);
  }

  private canEdit(record: CollectionRecord, actorId: string): boolean {
    return record.ownerId === actorId || record.editorIds.includes(actorId);
  }

  create(input: CreateCollectionInput): CollectionRecord {
    const ownerId = input.ownerId.trim();
    const title = input.title.trim();
    const description = (input.description ?? "").trim();

    if (!ownerId) {
      throw new CollectionStoreError("INVALID_INPUT", "ownerId is required.");
    }
    if (!title || title.length > MAX_COLLECTION_TITLE_LENGTH) {
      throw new CollectionStoreError(
        "INVALID_INPUT",
        `Collection title must be 1..${MAX_COLLECTION_TITLE_LENGTH} characters.`,
      );
    }
    if (description.length > MAX_COLLECTION_DESC_LENGTH) {
      throw new CollectionStoreError(
        "INVALID_INPUT",
        `Collection description must be at most ${MAX_COLLECTION_DESC_LENGTH} characters.`,
      );
    }

    const id = input.id?.trim() || `col_${this.nextId++}`;
    if (this.collections.has(id)) {
      throw new CollectionStoreError(
        "CONFLICT",
        `Collection with id "${id}" already exists.`,
      );
    }

    const nowMs = input.nowMs ?? Date.now();
    const slug = this.allocateSlug(title);
    const memeIds = Array.from(
      new Set((input.memeIds ?? []).map((m) => m.trim()).filter(Boolean)),
    );
    const editorIds = Array.from(
      new Set(
        (input.editorIds ?? [])
          .map((e) => e.trim())
          .filter((e) => e.length > 0 && e !== ownerId),
      ),
    );

    const record: CollectionRecord = {
      id,
      slug,
      ownerId,
      title,
      description,
      visibility: input.visibility ?? "private",
      coverMemeId: memeIds[0] ?? null,
      memeIds,
      editorIds,
      followerIds: [],
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    this.collections.set(id, record);
    this.slugIndex.set(slug, id);

    // Mirror initial saved items into the owner's "Saved" smart collection.
    for (const memeId of memeIds) {
      this.recordSmartItem(ownerId, "saved", memeId, nowMs);
    }

    return cloneCollection(record);
  }

  get(collectionId: string, viewerId?: string | null): CollectionRecord | null {
    const record = this.collections.get(collectionId);
    if (!record || !this.canRead(record, viewerId)) {
      return null;
    }
    return cloneCollection(record);
  }

  getBySlug(slug: string, viewerId?: string | null): CollectionRecord | null {
    const id = this.slugIndex.get(slug.trim().toLowerCase());
    if (!id) return null;
    return this.get(id, viewerId);
  }

  update(
    collectionId: string,
    actorId: string,
    patch: UpdateCollectionPatch,
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    if (record.ownerId !== actorId) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the collection owner can update collection settings.",
      );
    }

    if (patch.title !== undefined) {
      const title = patch.title.trim();
      if (!title || title.length > MAX_COLLECTION_TITLE_LENGTH) {
        throw new CollectionStoreError(
          "INVALID_INPUT",
          `Collection title must be 1..${MAX_COLLECTION_TITLE_LENGTH} characters.`,
        );
      }
      record.title = title;
    }

    if (patch.description !== undefined) {
      const description = patch.description.trim();
      if (description.length > MAX_COLLECTION_DESC_LENGTH) {
        throw new CollectionStoreError(
          "INVALID_INPUT",
          `Collection description must be at most ${MAX_COLLECTION_DESC_LENGTH} characters.`,
        );
      }
      record.description = description;
    }

    if (patch.visibility !== undefined) {
      record.visibility = patch.visibility;
    }

    if (patch.coverMemeId !== undefined) {
      if (
        patch.coverMemeId !== null &&
        !record.memeIds.includes(patch.coverMemeId)
      ) {
        throw new CollectionStoreError(
          "INVALID_INPUT",
          "coverMemeId must belong to the collection.",
        );
      }
      record.coverMemeId = patch.coverMemeId;
    }

    record.updatedAtMs = patch.nowMs ?? Date.now();
    return cloneCollection(record);
  }

  delete(collectionId: string, actorId: string): boolean {
    const record = this.collections.get(collectionId);
    if (!record) return false;
    if (record.ownerId !== actorId) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the collection owner can delete the collection.",
      );
    }
    this.slugIndex.delete(record.slug);
    this.collections.delete(collectionId);
    return true;
  }

  listByOwner(
    ownerId: string,
    viewerId?: string | null,
  ): CollectionRecord[] {
    const results: CollectionRecord[] = [];
    for (const record of this.collections.values()) {
      if (record.ownerId === ownerId && this.canRead(record, viewerId)) {
        results.push(cloneCollection(record));
      }
    }
    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  listPublic(): CollectionRecord[] {
    const results: CollectionRecord[] = [];
    for (const record of this.collections.values()) {
      if (record.visibility === "public") {
        results.push(cloneCollection(record));
      }
    }
    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  addMeme(
    collectionId: string,
    actorId: string,
    memeId: string,
    nowMs: number = Date.now(),
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    if (!this.canEdit(record, actorId)) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the owner or collaborative editors can add memes.",
      );
    }
    const cleanMemeId = memeId.trim();
    if (!cleanMemeId) {
      throw new CollectionStoreError("INVALID_INPUT", "memeId is required.");
    }
    if (!record.memeIds.includes(cleanMemeId)) {
      record.memeIds.push(cleanMemeId);
      if (!record.coverMemeId) {
        record.coverMemeId = cleanMemeId;
      }
      record.updatedAtMs = nowMs;
    }

    // Bookmarking into any collection also records it in the actor's "Saved" smart collection.
    this.recordSmartItem(actorId, "saved", cleanMemeId, nowMs);
    return cloneCollection(record);
  }

  removeMeme(
    collectionId: string,
    actorId: string,
    memeId: string,
    nowMs: number = Date.now(),
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    if (!this.canEdit(record, actorId)) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the owner or collaborative editors can remove memes.",
      );
    }
    const idx = record.memeIds.indexOf(memeId);
    if (idx !== -1) {
      record.memeIds.splice(idx, 1);
      if (record.coverMemeId === memeId) {
        record.coverMemeId = record.memeIds[0] ?? null;
      }
      record.updatedAtMs = nowMs;
    }
    return cloneCollection(record);
  }

  reorderMemes(
    collectionId: string,
    actorId: string,
    orderedMemeIds: readonly string[],
    nowMs: number = Date.now(),
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    if (!this.canEdit(record, actorId)) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the owner or collaborative editors can reorder memes.",
      );
    }

    const currentSet = new Set(record.memeIds);
    const nextUnique = Array.from(new Set(orderedMemeIds));
    if (
      nextUnique.length !== currentSet.size ||
      nextUnique.some((id) => !currentSet.has(id))
    ) {
      throw new CollectionStoreError(
        "INVALID_INPUT",
        "orderedMemeIds must contain the exact same memes as the collection.",
      );
    }

    record.memeIds = nextUnique;
    record.updatedAtMs = nowMs;
    return cloneCollection(record);
  }

  getBookmarkCollectionsForMeme(
    userId: string,
    memeId: string,
  ): CollectionRecord[] {
    const results: CollectionRecord[] = [];
    for (const record of this.collections.values()) {
      if (this.canEdit(record, userId) && record.memeIds.includes(memeId)) {
        results.push(cloneCollection(record));
      }
    }
    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  follow(
    collectionId: string,
    userId: string,
    nowMs: number = Date.now(),
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    const cleanUser = userId.trim();
    if (!cleanUser) {
      throw new CollectionStoreError("INVALID_INPUT", "userId is required.");
    }
    if (record.visibility !== "public") {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only public collections can be followed.",
      );
    }
    if (record.ownerId === cleanUser) {
      throw new CollectionStoreError(
        "CONFLICT",
        "Owners cannot follow their own collection.",
      );
    }
    if (!record.followerIds.includes(cleanUser)) {
      record.followerIds.push(cleanUser);
      record.updatedAtMs = nowMs;
    }
    return cloneCollection(record);
  }

  unfollow(collectionId: string, userId: string): boolean {
    const record = this.collections.get(collectionId);
    if (!record) return false;
    const idx = record.followerIds.indexOf(userId.trim());
    if (idx === -1) return false;
    record.followerIds.splice(idx, 1);
    return true;
  }

  listFollowed(userId: string): CollectionRecord[] {
    const cleanUser = userId.trim();
    const results: CollectionRecord[] = [];
    for (const record of this.collections.values()) {
      if (
        record.visibility === "public" &&
        record.followerIds.includes(cleanUser)
      ) {
        results.push(cloneCollection(record));
      }
    }
    return results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  addEditor(
    collectionId: string,
    actorId: string,
    editorId: string,
    nowMs: number = Date.now(),
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    if (record.ownerId !== actorId) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the collection owner can add editors.",
      );
    }
    const cleanEditor = editorId.trim();
    if (!cleanEditor) {
      throw new CollectionStoreError("INVALID_INPUT", "editorId is required.");
    }
    if (cleanEditor === record.ownerId) {
      throw new CollectionStoreError(
        "CONFLICT",
        "Collection owner already has full edit permissions.",
      );
    }
    if (!record.editorIds.includes(cleanEditor)) {
      record.editorIds.push(cleanEditor);
      record.updatedAtMs = nowMs;
    }
    return cloneCollection(record);
  }

  removeEditor(
    collectionId: string,
    actorId: string,
    editorId: string,
    nowMs: number = Date.now(),
  ): CollectionRecord {
    const record = this.requireRecord(collectionId);
    const cleanEditor = editorId.trim();
    const isOwner = record.ownerId === actorId;
    const isSelfLeave = actorId === cleanEditor;
    if (!isOwner && !isSelfLeave) {
      throw new CollectionStoreError(
        "FORBIDDEN",
        "Only the owner or the editor themselves can remove an editor.",
      );
    }
    const idx = record.editorIds.indexOf(cleanEditor);
    if (idx !== -1) {
      record.editorIds.splice(idx, 1);
      record.updatedAtMs = nowMs;
    }
    return cloneCollection(record);
  }

  recordSmartItem(
    userId: string,
    kind: SmartCollectionKind,
    memeId: string,
    nowMs: number = Date.now(),
  ): SmartCollectionRecord {
    const cleanMemeId = memeId.trim();
    if (!cleanMemeId) {
      throw new CollectionStoreError("INVALID_INPUT", "memeId is required.");
    }
    const bucket = this.getOrCreateSmartBucket(userId, kind);
    const existingIdx = bucket.items.indexOf(cleanMemeId);
    if (existingIdx !== -1) {
      bucket.items.splice(existingIdx, 1);
    }
    bucket.items.unshift(cleanMemeId);
    bucket.updatedAtMs = nowMs;
    return this.getSmartCollection(userId, kind);
  }

  removeSmartItem(
    userId: string,
    kind: SmartCollectionKind,
    memeId: string,
  ): boolean {
    const userMap = this.smartBuckets.get(userId.trim());
    const bucket = userMap?.get(kind);
    if (!bucket) return false;
    const idx = bucket.items.indexOf(memeId.trim());
    if (idx === -1) return false;
    bucket.items.splice(idx, 1);
    bucket.updatedAtMs = Date.now();
    return true;
  }

  getSmartCollection(
    userId: string,
    kind: SmartCollectionKind,
  ): SmartCollectionRecord {
    const def = SMART_COLLECTION_BY_KIND[kind];
    const userMap = this.smartBuckets.get(userId.trim());
    const bucket = userMap?.get(kind);
    const memeIds = bucket ? [...bucket.items] : [];
    return {
      kind: def.kind,
      ownerId: userId.trim(),
      label: def.label,
      slug: def.slug,
      description: def.description,
      visibility: def.visibility,
      icon: def.icon,
      memeIds,
      itemCount: memeIds.length,
      updatedAtMs: bucket?.updatedAtMs ?? 0,
    };
  }

  listSmartCollections(userId: string): SmartCollectionRecord[] {
    return SMART_COLLECTION_DEFINITIONS.map((def) =>
      this.getSmartCollection(userId, def.kind),
    );
  }

  buildShareBundle(
    collectionId: string,
    options: BuildCollectionShareOptions = {},
  ): CollectionShareBundle | null {
    const record = this.collections.get(collectionId);
    if (!record || !this.canRead(record, options.viewerId)) {
      return null;
    }

    const baseUrl = (options.baseUrl ?? "https://meme.app").replace(/\/+$/, "");
    const nowMs = options.nowMs ?? Date.now();
    const canonicalPath = `/c/${record.slug}`;
    const shareUrl = `${baseUrl}${canonicalPath}`;

    const items: CollectionManifestItem[] = [];
    let totalBytes = 0;

    for (let i = 0; i < record.memeIds.length; i += 1) {
      const memeId = record.memeIds[i];
      const resolved = options.resolveAsset?.(memeId, i) ?? null;
      const mimeType = resolved?.mimeType?.trim() || "image/png";
      const ext = extensionFromMime(mimeType);
      const fallbackName = `${String(i + 1).padStart(3, "0")}-${sanitizeFilename(memeId, "meme")}.${ext}`;
      const filename = resolved?.filename
        ? sanitizeFilename(resolved.filename, fallbackName)
        : fallbackName;
      const byteSize =
        typeof resolved?.byteSize === "number" &&
        Number.isFinite(resolved.byteSize) &&
        resolved.byteSize > 0
          ? Math.floor(resolved.byteSize)
          : 0;

      totalBytes += byteSize;
      items.push({
        memeId,
        filename,
        url: resolved?.url ?? `${baseUrl}/api/memes/${encodeURIComponent(memeId)}/download`,
        mimeType,
        altText: resolved?.altText?.trim() ?? "",
        position: i,
        byteSize,
      });
    }

    const coverItem =
      (record.coverMemeId
        ? items.find((item) => item.memeId === record.coverMemeId)
        : undefined) ?? items[0];

    const description =
      record.description ||
      `${record.memeIds.length} curated meme${record.memeIds.length === 1 ? "" : "s"} in "${record.title}".`;

    return {
      collectionId: record.id,
      slug: record.slug,
      canonicalPath,
      shareUrl,
      title: record.title,
      description,
      visibility: record.visibility,
      isShareable: record.visibility === "public",
      og: {
        title: record.title,
        description,
        type: "website",
        url: shareUrl,
        imageUrl: coverItem ? coverItem.url : null,
        itemCount: items.length,
      },
      bulkDownloadManifest: {
        collectionId: record.id,
        slug: record.slug,
        title: record.title,
        generatedAtMs: nowMs,
        itemCount: items.length,
        totalBytes,
        items,
      },
    };
  }
}
