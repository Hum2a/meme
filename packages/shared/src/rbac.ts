/**
 * Roles & permissions matrix (RBAC), pseudonymous public profile defaults,
 * account-deletion scheduled-post policy, and auth step-up challenge helper.
 *
 * Covers:
 * - PRJ-5382: guest, registered, curator, admin, owner, agent RBAC matrix
 * - PRJ-5383: pseudonymous public profile defaults (no email / real name exposed)
 * - PRJ-5384: account deletion scheduled-post policy helper
 * - PRJ-5385: auth step-up challenge helper
 */

export type UserRole =
  | "guest"
  | "registered"
  | "curator"
  | "admin"
  | "owner"
  | "agent";

export type Permission =
  | "meme:create"
  | "meme:export"
  | "meme:publish"
  | "queue:propose"
  | "queue:approve"
  | "moderation:review"
  | "flags:toggle"
  | "admin:view"
  | "keys:manage";

export const ALL_USER_ROLES: readonly UserRole[] = [
  "guest",
  "registered",
  "curator",
  "admin",
  "owner",
  "agent",
] as const;

export const ALL_PERMISSIONS: readonly Permission[] = [
  "meme:create",
  "meme:export",
  "meme:publish",
  "queue:propose",
  "queue:approve",
  "moderation:review",
  "flags:toggle",
  "admin:view",
  "keys:manage",
] as const;

/**
 * Explicit RBAC permission matrix.
 * Guests retain free anonymous meme creation and export.
 */
export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  guest: ["meme:create", "meme:export"],
  registered: ["meme:create", "meme:export", "meme:publish", "queue:propose"],
  curator: [
    "meme:create",
    "meme:export",
    "meme:publish",
    "queue:propose",
    "queue:approve",
    "moderation:review",
  ],
  admin: [
    "meme:create",
    "meme:export",
    "meme:publish",
    "queue:propose",
    "queue:approve",
    "moderation:review",
    "flags:toggle",
    "admin:view",
  ],
  owner: [
    "meme:create",
    "meme:export",
    "meme:publish",
    "queue:propose",
    "queue:approve",
    "moderation:review",
    "flags:toggle",
    "admin:view",
    "keys:manage",
  ],
  agent: ["meme:create", "meme:export", "queue:propose"],
};

/**
 * Checks whether the given role grants the specified permission.
 */
export function hasPermission(role: UserRole, permission: Permission): boolean {
  const granted = ROLE_PERMISSIONS[role];
  if (!granted) {
    return false;
  }
  return granted.includes(permission);
}

export interface PublicProfile {
  userId: string;
  handle: string;
  displayName: string;
  publicOptIn: boolean;
  email: null;
  realName: null;
}

function hashUserId(userId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < userId.length; i += 1) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(6, "0").slice(0, 6);
}

/**
 * Builds a privacy-preserving, pseudonymous default public profile.
 * Public visibility is opt-in (`publicOptIn: false`), and email/real name
 * are never exposed.
 */
export function buildDefaultPublicProfile(userId: string): PublicProfile {
  const normalized = userId.trim();
  const suffix = hashUserId(normalized.length > 0 ? normalized : "anon");
  return {
    userId: normalized,
    handle: `creator_${suffix}`,
    displayName: `Creator ${suffix.toUpperCase()}`,
    publicOptIn: false,
    email: null,
    realName: null,
  };
}

export type ScheduledPostDeletionPolicy =
  | "cancel"
  | "anonymize"
  | "retain_if_published";

export type PostLifecycleStatus = "draft" | "scheduled" | "published";

export type ScheduledPostDeletionOutcome =
  | "cancelled"
  | "anonymized"
  | "retained";

/**
 * Determines what happens to a user's post when their account is deleted.
 * Defaults to cancelling unpublished/scheduled posts and retaining published ones.
 */
export function resolveScheduledPostOnAccountDeletion(input: {
  status: PostLifecycleStatus;
  policy?: ScheduledPostDeletionPolicy;
}): ScheduledPostDeletionOutcome {
  const policy: ScheduledPostDeletionPolicy = input.policy ?? "cancel";

  if (input.status === "published") {
    return policy === "anonymize" ? "anonymized" : "retained";
  }

  if (policy === "anonymize") {
    return "anonymized";
  }

  return "cancelled";
}

export const STEP_UP_FAILED_ATTEMPT_THRESHOLD = 3;

export const SENSITIVE_STEP_UP_ACTIONS: readonly string[] = [
  "keys:manage",
  "flags:toggle",
  "account:delete",
  "role:change",
] as const;

export interface StepUpChallengeInput {
  failedAttempts: number;
  isNewIp: boolean;
  action: string;
}

/**
 * Determines whether an auth step-up challenge (e.g., MFA / re-auth) is required
 * based on recent failed attempts, new IP detection, or sensitive action scope.
 */
export function requiresStepUpChallenge({
  failedAttempts,
  isNewIp,
  action,
}: StepUpChallengeInput): boolean {
  if (failedAttempts >= STEP_UP_FAILED_ATTEMPT_THRESHOLD) {
    return true;
  }
  if (isNewIp) {
    return true;
  }
  return SENSITIVE_STEP_UP_ACTIONS.includes(action);
}
