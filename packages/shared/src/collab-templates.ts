/**
 * Social collaboration & community template submission helpers.
 *
 * Edge-safe (zero Node-only dependencies).
 *
 * Covers:
 * - PRJ-4955: Collaborator invites & role-based permissions (`viewer`, `commenter`, `editor`, `owner`)
 * - PRJ-4956: Co-author credit formatting
 * - PRJ-4958: Canvas-pinned collab comment threads (normalized `[0, 1]` coordinates)
 * - PRJ-4975: Community template submission validator & rights declaration
 * - PRJ-4977: Review queue checks (duplicate slug/title, text-box bounds, SVG safety)
 * - PRJ-4979: Template versioning, deprecation notice, and repair patch metadata
 */

// ---------------------------------------------------------------------------
// Collab invites & role permissions (PRJ-4955, PRJ-4956)
// ---------------------------------------------------------------------------

export type CollabRole = "viewer" | "commenter" | "editor" | "owner";

export type CollabAction =
  | "view"
  | "comment"
  | "edit"
  | "invite"
  | "remove"
  | "publish"
  | "delete"
  | "manage_roles";

export const COLLAB_ROLE_RANK: Readonly<Record<CollabRole, number>> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  owner: 4,
};

export const COLLAB_ROLE_PERMISSIONS: Readonly<
  Record<CollabRole, readonly CollabAction[]>
> = {
  viewer: ["view"],
  commenter: ["view", "comment"],
  editor: ["view", "comment", "edit", "invite"],
  owner: [
    "view",
    "comment",
    "edit",
    "invite",
    "remove",
    "publish",
    "delete",
    "manage_roles",
  ],
};

export interface Collaborator {
  userId: string;
  displayName: string;
  role: CollabRole;
  invitedAtMs: number;
  invitedBy?: string;
  handle?: string;
  email?: string;
  status?: "active" | "pending";
}

export interface FormatCoAuthorCreditsOptions {
  maxNames?: number;
  includeViewers?: boolean;
  includePending?: boolean;
  roles?: readonly CollabRole[];
}

/**
 * Returns whether a collaborator with `role` is permitted to perform `action`.
 */
export function canCollabAction(role: CollabRole, action: CollabAction): boolean {
  const allowed = COLLAB_ROLE_PERMISSIONS[role];
  return Boolean(allowed && allowed.includes(action));
}

/**
 * Adds or updates a collaborator in a new array without mutating the input.
 *
 * - Only `editor` and `owner` may invite collaborators.
 * - Only `owner` may grant the `owner` role or modify an existing `owner`.
 */
export function addCollaborator(
  collaborators: readonly Collaborator[],
  entry: Collaborator,
  actorRole: CollabRole
): Collaborator[] {
  if (!canCollabAction(actorRole, "invite")) {
    throw new Error(`Role "${actorRole}" is not allowed to invite collaborators.`);
  }

  const userId = entry.userId.trim();
  const displayName = entry.displayName.trim();
  if (!userId) {
    throw new Error("Collaborator userId must be a non-empty string.");
  }
  if (!displayName) {
    throw new Error("Collaborator displayName must be a non-empty string.");
  }

  if (entry.role === "owner" && actorRole !== "owner") {
    throw new Error('Only an "owner" may assign the "owner" role.');
  }

  const normalizedEntry: Collaborator = {
    ...entry,
    userId,
    displayName,
    status: entry.status ?? "active",
  };

  const existingIndex = collaborators.findIndex((c) => c.userId === userId);
  if (existingIndex === -1) {
    return [...collaborators, normalizedEntry];
  }

  const existing = collaborators[existingIndex];
  if (existing.role === "owner" && actorRole !== "owner") {
    throw new Error('Only an "owner" may modify an existing "owner".');
  }

  const next = [...collaborators];
  next[existingIndex] = normalizedEntry;
  return next;
}

/**
 * Removes a collaborator by `targetUserId` in a new array without mutating input.
 *
 * - Only `owner` may remove collaborators.
 * - Prevents removing the last remaining `owner`.
 */
export function removeCollaborator(
  collaborators: readonly Collaborator[],
  targetUserId: string,
  actorRole: CollabRole
): Collaborator[] {
  if (!canCollabAction(actorRole, "remove")) {
    throw new Error(`Role "${actorRole}" is not allowed to remove collaborators.`);
  }

  const trimmedTarget = targetUserId.trim();
  const target = collaborators.find((c) => c.userId === trimmedTarget);
  if (!target) {
    return [...collaborators];
  }

  if (target.role === "owner") {
    const ownerCount = collaborators.filter((c) => c.role === "owner").length;
    if (ownerCount <= 1) {
      throw new Error("Cannot remove the last remaining owner.");
    }
  }

  return collaborators.filter((c) => c.userId !== trimmedTarget);
}

/**
 * Formats a human-readable co-author credit string ordered by role rank
 * (highest first), then invitation timestamp, then display name.
 */
export function formatCoAuthorCredits(
  collaborators: readonly Collaborator[],
  options: FormatCoAuthorCreditsOptions = {}
): string {
  const {
    maxNames = 3,
    includeViewers = false,
    includePending = false,
    roles,
  } = options;

  const allowedRoles: readonly CollabRole[] =
    roles ??
    (includeViewers
      ? ["owner", "editor", "commenter", "viewer"]
      : ["owner", "editor"]);

  const roleSet = new Set<CollabRole>(allowedRoles);
  const seen = new Set<string>();

  const filtered = collaborators
    .filter((c) => {
      if (!roleSet.has(c.role)) return false;
      if (!includePending && c.status === "pending") return false;
      const key = c.userId.trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return c.displayName.trim().length > 0;
    })
    .sort((a, b) => {
      const rankDiff = COLLAB_ROLE_RANK[b.role] - COLLAB_ROLE_RANK[a.role];
      if (rankDiff !== 0) return rankDiff;
      const timeDiff = a.invitedAtMs - b.invitedAtMs;
      if (timeDiff !== 0) return timeDiff;
      return a.displayName.localeCompare(b.displayName);
    });

  const names = filtered.map((c) => c.displayName.trim());
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];

  const safeMax = Math.max(1, Math.floor(maxNames));
  if (names.length > safeMax) {
    const visible = names.slice(0, safeMax);
    const remaining = names.length - safeMax;
    const suffix = remaining === 1 ? "+1 other" : `+${remaining} others`;
    return `${visible.join(", ")} ${suffix}`;
  }

  if (names.length === 2) {
    return `${names[0]} & ${names[1]}`;
  }

  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Canvas-pinned collab comment threads (PRJ-4958)
// ---------------------------------------------------------------------------

export interface CommentPinPosition {
  /** Normalized horizontal coordinate in `[0, 1]`. */
  x: number;
  /** Normalized vertical coordinate in `[0, 1]`. */
  y: number;
}

export interface CollabThreadReply {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAtMs: number;
}

export type CollabThreadStatus = "open" | "resolved";

export interface CollabCommentThread {
  id: string;
  docId: string;
  position: CommentPinPosition;
  authorId: string;
  authorName: string;
  body: string;
  status: CollabThreadStatus;
  createdAtMs: number;
  updatedAtMs: number;
  resolvedBy?: string;
  resolvedAtMs?: number;
  reopenedBy?: string;
  reopenedAtMs?: number;
  replies: CollabThreadReply[];
}

export interface CreateCollabThreadInput {
  id: string;
  docId: string;
  x: number;
  y: number;
  authorId: string;
  authorName: string;
  body: string;
  createdAtMs: number;
}

export interface ReplyToCollabThreadInput {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAtMs: number;
}

function assertNormalizedCoord(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(
      `Coordinate "${label}" must be a finite number in [0, 1], received ${value}.`
    );
  }
}

function assertNonEmpty(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return trimmed;
}

/**
 * Creates a new open canvas-pinned comment thread with normalized `[0, 1]` coordinates.
 */
export function createCollabThread(
  input: CreateCollabThreadInput
): CollabCommentThread {
  const id = assertNonEmpty(input.id, "Thread id");
  const docId = assertNonEmpty(input.docId, "Thread docId");
  const authorId = assertNonEmpty(input.authorId, "Thread authorId");
  const authorName = assertNonEmpty(input.authorName, "Thread authorName");
  const body = assertNonEmpty(input.body, "Thread body");
  assertNormalizedCoord(input.x, "x");
  assertNormalizedCoord(input.y, "y");

  return {
    id,
    docId,
    position: { x: input.x, y: input.y },
    authorId,
    authorName,
    body,
    status: "open",
    createdAtMs: input.createdAtMs,
    updatedAtMs: input.createdAtMs,
    replies: [],
  };
}

/**
 * Appends a reply to a canvas-pinned comment thread without mutating the original.
 */
export function replyToCollabThread(
  thread: CollabCommentThread,
  reply: ReplyToCollabThreadInput
): CollabCommentThread {
  const id = assertNonEmpty(reply.id, "Reply id");
  const authorId = assertNonEmpty(reply.authorId, "Reply authorId");
  const authorName = assertNonEmpty(reply.authorName, "Reply authorName");
  const body = assertNonEmpty(reply.body, "Reply body");

  return {
    ...thread,
    updatedAtMs: Math.max(thread.updatedAtMs, reply.createdAtMs),
    replies: [
      ...thread.replies,
      {
        id,
        authorId,
        authorName,
        body,
        createdAtMs: reply.createdAtMs,
      },
    ],
  };
}

/**
 * Marks a canvas-pinned comment thread as resolved without mutating the original.
 */
export function resolveCollabThread(
  thread: CollabCommentThread,
  resolvedBy: string,
  resolvedAtMs: number
): CollabCommentThread {
  const actor = assertNonEmpty(resolvedBy, "resolvedBy");
  return {
    ...thread,
    status: "resolved",
    resolvedBy: actor,
    resolvedAtMs,
    updatedAtMs: Math.max(thread.updatedAtMs, resolvedAtMs),
  };
}

/**
 * Reopens a resolved canvas-pinned comment thread without mutating the original.
 */
export function reopenCollabThread(
  thread: CollabCommentThread,
  reopenedBy: string,
  reopenedAtMs: number
): CollabCommentThread {
  const actor = assertNonEmpty(reopenedBy, "reopenedBy");
  const { resolvedBy: _rb, resolvedAtMs: _ra, ...rest } = thread;
  return {
    ...rest,
    status: "open",
    reopenedBy: actor,
    reopenedAtMs,
    updatedAtMs: Math.max(thread.updatedAtMs, reopenedAtMs),
  };
}

// ---------------------------------------------------------------------------
// Community template submission validator & review queue (PRJ-4975, PRJ-4977)
// ---------------------------------------------------------------------------

export type TemplateRightsDeclaration = "original" | "cc0" | "licensed" | "byo";

export const ALLOWED_RIGHTS_DECLARATIONS: readonly TemplateRightsDeclaration[] = [
  "original",
  "cc0",
  "licensed",
  "byo",
];

export interface TemplateTextBox {
  id: string;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize?: number;
  maxWidth?: number;
}

export interface ExistingTemplateRef {
  id: string;
  slug: string;
  title: string;
}

export interface TemplateSubmissionInput {
  title: string;
  slug: string;
  authorId: string;
  rights: string;
  rightsAttribution?: string;
  artworkSvg?: string;
  textBoxes: readonly TemplateTextBox[];
  tags?: readonly string[];
  description?: string;
  submittedAtMs?: number;
}

export interface SubmissionValidationIssue {
  code: string;
  field: string;
  message: string;
  severity: "error" | "warning";
}

export type ReviewQueueStatus = "ready" | "needs_changes" | "rejected";

export interface TemplateSubmissionValidationResult {
  valid: boolean;
  errors: SubmissionValidationIssue[];
  warnings: SubmissionValidationIssue[];
  reviewQueueStatus: ReviewQueueStatus;
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BOUNDS_EPSILON = 1e-6;

const UNSAFE_SVG_CHECKS: ReadonlyArray<{
  code: string;
  pattern: RegExp;
  message: string;
}> = [
  {
    code: "SVG_SCRIPT_TAG",
    pattern: /<\s*script\b/i,
    message: "SVG artwork must not contain <script> tags.",
  },
  {
    code: "SVG_EVENT_HANDLER",
    pattern: /\bon[a-z]+\s*=/i,
    message: "SVG artwork must not contain inline event handler attributes.",
  },
  {
    code: "SVG_JAVASCRIPT_URI",
    pattern: /\b(?:javascript|vbscript)\s*:/i,
    message: "SVG artwork must not contain javascript: or vbscript: URIs.",
  },
  {
    code: "SVG_DATA_HTML_URI",
    pattern: /\bdata\s*:\s*text\/html/i,
    message: "SVG artwork must not contain data:text/html URIs.",
  },
  {
    code: "SVG_FOREIGN_OBJECT",
    pattern: /<\s*foreignObject\b/i,
    message: "SVG artwork must not contain <foreignObject> elements.",
  },
  {
    code: "SVG_EMBEDDED_ELEMENT",
    pattern: /<\s*(?:iframe|embed|object)\b/i,
    message: "SVG artwork must not contain <iframe>, <embed>, or <object> elements.",
  },
  {
    code: "SVG_EXTERNAL_REF",
    pattern: /\b(?:xlink:)?href\s*=\s*["']\s*(?:https?:)?\/\//i,
    message: "SVG artwork must not reference external URLs via href or xlink:href.",
  },
  {
    code: "SVG_CSS_EXTERNAL_URL",
    pattern: /@import\b|url\(\s*["']?\s*(?:https?:)?\/\//i,
    message: "SVG artwork must not contain external CSS @import or url() references.",
  },
];

const REJECT_CODES = new Set<string>([
  "INVALID_RIGHTS",
  ...UNSAFE_SVG_CHECKS.map((check) => check.code),
]);

function normalizeTitle(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Checks raw SVG markup for unsafe constructs (scripts, event handlers,
 * dangerous URIs, foreignObject, external references) using edge-safe rules.
 */
export function checkSvgSafety(svg: string): SubmissionValidationIssue[] {
  const issues: SubmissionValidationIssue[] = [];
  if (!svg) return issues;

  for (const check of UNSAFE_SVG_CHECKS) {
    if (check.pattern.test(svg)) {
      issues.push({
        code: check.code,
        field: "artworkSvg",
        message: check.message,
        severity: "error",
      });
    }
  }

  return issues;
}

/**
 * Validates a community template submission including rights declaration,
 * duplicate slug/title checks, normalized text-box bounds, and SVG safety.
 */
export function validateTemplateSubmission(
  submission: TemplateSubmissionInput,
  existingTemplates: readonly ExistingTemplateRef[] = []
): TemplateSubmissionValidationResult {
  const errors: SubmissionValidationIssue[] = [];
  const warnings: SubmissionValidationIssue[] = [];

  const title = submission.title.trim();
  const slug = submission.slug.trim().toLowerCase();
  const authorId = submission.authorId.trim();

  if (title.length < 2 || title.length > 120) {
    errors.push({
      code: "INVALID_TITLE",
      field: "title",
      message: "Template title must be between 2 and 120 characters.",
      severity: "error",
    });
  }

  if (!SLUG_PATTERN.test(slug)) {
    errors.push({
      code: "INVALID_SLUG",
      field: "slug",
      message: "Template slug must be lowercase kebab-case (a-z, 0-9, hyphens).",
      severity: "error",
    });
  }

  if (!authorId) {
    errors.push({
      code: "MISSING_AUTHOR",
      field: "authorId",
      message: "Submission authorId is required.",
      severity: "error",
    });
  }

  const rightsAllowed = (ALLOWED_RIGHTS_DECLARATIONS as readonly string[]).includes(
    submission.rights
  );
  if (!rightsAllowed) {
    errors.push({
      code: "INVALID_RIGHTS",
      field: "rights",
      message: `Rights declaration must be one of: ${ALLOWED_RIGHTS_DECLARATIONS.join(", ")}.`,
      severity: "error",
    });
  } else if (
    submission.rights === "licensed" &&
    (!submission.rightsAttribution || !submission.rightsAttribution.trim())
  ) {
    warnings.push({
      code: "MISSING_ATTRIBUTION",
      field: "rightsAttribution",
      message: "Licensed templates should include attribution details.",
      severity: "warning",
    });
  }

  if (slug) {
    const duplicateSlug = existingTemplates.find(
      (tpl) => tpl.slug.trim().toLowerCase() === slug
    );
    if (duplicateSlug) {
      errors.push({
        code: "DUPLICATE_SLUG",
        field: "slug",
        message: `Slug "${slug}" is already used by template "${duplicateSlug.id}".`,
        severity: "error",
      });
    }
  }

  if (title) {
    const normTitle = normalizeTitle(title);
    const duplicateTitle = existingTemplates.find(
      (tpl) => normalizeTitle(tpl.title) === normTitle
    );
    if (duplicateTitle) {
      errors.push({
        code: "DUPLICATE_TITLE",
        field: "title",
        message: `Title "${title}" duplicates existing template "${duplicateTitle.id}".`,
        severity: "error",
      });
    }
  }

  if (submission.textBoxes.length === 0) {
    warnings.push({
      code: "NO_TEXT_BOXES",
      field: "textBoxes",
      message: "Template defines no text boxes.",
      severity: "warning",
    });
  }

  const boxIds = new Set<string>();
  submission.textBoxes.forEach((box, index) => {
    const field = `textBoxes[${index}]`;
    const boxId = box.id.trim();
    if (!boxId) {
      errors.push({
        code: "EMPTY_TEXT_BOX_ID",
        field: `${field}.id`,
        message: `Text box at index ${index} must have a non-empty id.`,
        severity: "error",
      });
    } else if (boxIds.has(boxId)) {
      errors.push({
        code: "DUPLICATE_TEXT_BOX_ID",
        field: `${field}.id`,
        message: `Duplicate text box id "${boxId}".`,
        severity: "error",
      });
    } else {
      boxIds.add(boxId);
    }

    const validNumbers =
      Number.isFinite(box.x) &&
      Number.isFinite(box.y) &&
      Number.isFinite(box.width) &&
      Number.isFinite(box.height);

    if (!validNumbers) {
      errors.push({
        code: "TEXT_BOX_INVALID_NUMBER",
        field,
        message: `Text box "${boxId || index}" must have finite x, y, width, height.`,
        severity: "error",
      });
      return;
    }

    if (
      box.x < 0 ||
      box.x > 1 ||
      box.y < 0 ||
      box.y > 1 ||
      box.width <= 0 ||
      box.width > 1 ||
      box.height <= 0 ||
      box.height > 1 ||
      box.x + box.width > 1 + BOUNDS_EPSILON ||
      box.y + box.height > 1 + BOUNDS_EPSILON
    ) {
      errors.push({
        code: "TEXT_BOX_OUT_OF_BOUNDS",
        field,
        message: `Text box "${boxId || index}" must stay within normalized [0, 1] bounds.`,
        severity: "error",
      });
    }
  });

  if (submission.artworkSvg !== undefined) {
    errors.push(...checkSvgSafety(submission.artworkSvg));
  }

  let reviewQueueStatus: ReviewQueueStatus = "ready";
  if (errors.length > 0) {
    reviewQueueStatus = errors.some((e) => REJECT_CODES.has(e.code))
      ? "rejected"
      : "needs_changes";
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    reviewQueueStatus,
  };
}

// ---------------------------------------------------------------------------
// Template versioning, deprecation notice, and repair patches (PRJ-4979)
// ---------------------------------------------------------------------------

export type TemplatePatchKind =
  | "initial"
  | "minor"
  | "major"
  | "repair"
  | "deprecation";

export interface TemplateRepairPatch {
  patchId: string;
  summary: string;
  fixedIssues: string[];
  appliedAtMs: number;
  appliedBy: string;
}

export interface TemplateVersionRecord {
  templateId: string;
  version: number;
  previousVersion: number | null;
  schemaVersion: number;
  kind: TemplatePatchKind;
  changelog: string;
  authorId: string;
  createdAtMs: number;
  checksum?: string;
  repairPatch?: TemplateRepairPatch;
}

export interface CreateTemplateVersionInput {
  templateId: string;
  version: number;
  previousVersion?: number | null;
  schemaVersion?: number;
  kind?: TemplatePatchKind;
  changelog: string;
  authorId: string;
  createdAtMs: number;
  checksum?: string;
  repairPatch?: TemplateRepairPatch;
}

export interface TemplateDeprecationNotice {
  templateId: string;
  deprecated: true;
  reason: string;
  deprecatedBy: string;
  deprecatedAtMs: number;
  replacementTemplateId?: string;
  sunsetAtMs?: number;
  migrationNotes?: string;
}

export interface DeprecateTemplateInput {
  templateId: string;
  reason: string;
  deprecatedBy: string;
  deprecatedAtMs: number;
  replacementTemplateId?: string;
  sunsetAtMs?: number;
  migrationNotes?: string;
}

/**
 * Creates a validated template version record with optional repair patch metadata.
 */
export function createTemplateVersionRecord(
  input: CreateTemplateVersionInput
): TemplateVersionRecord {
  const templateId = assertNonEmpty(input.templateId, "templateId");
  const changelog = assertNonEmpty(input.changelog, "changelog");
  const authorId = assertNonEmpty(input.authorId, "authorId");

  if (!Number.isInteger(input.version) || input.version < 1) {
    throw new RangeError(
      `Template version must be a positive integer, received ${input.version}.`
    );
  }

  const previousVersion =
    input.previousVersion === undefined ? null : input.previousVersion;
  if (
    previousVersion !== null &&
    (!Number.isInteger(previousVersion) ||
      previousVersion < 1 ||
      previousVersion >= input.version)
  ) {
    throw new RangeError(
      `previousVersion (${previousVersion}) must be null or an integer less than version (${input.version}).`
    );
  }

  const schemaVersion = input.schemaVersion ?? 1;
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new RangeError(
      `schemaVersion must be a positive integer, received ${schemaVersion}.`
    );
  }

  const kind: TemplatePatchKind =
    input.kind ??
    (input.repairPatch
      ? "repair"
      : previousVersion === null
        ? "initial"
        : "minor");

  let repairPatch: TemplateRepairPatch | undefined;
  if (input.repairPatch) {
    repairPatch = {
      patchId: assertNonEmpty(input.repairPatch.patchId, "repairPatch.patchId"),
      summary: assertNonEmpty(input.repairPatch.summary, "repairPatch.summary"),
      fixedIssues: [...input.repairPatch.fixedIssues],
      appliedAtMs: input.repairPatch.appliedAtMs,
      appliedBy: assertNonEmpty(
        input.repairPatch.appliedBy,
        "repairPatch.appliedBy"
      ),
    };
  }

  return {
    templateId,
    version: input.version,
    previousVersion,
    schemaVersion,
    kind,
    changelog,
    authorId,
    createdAtMs: input.createdAtMs,
    ...(input.checksum !== undefined ? { checksum: input.checksum } : {}),
    ...(repairPatch ? { repairPatch } : {}),
  };
}

/**
 * Builds a structured deprecation notice for a community or system template.
 */
export function deprecateTemplate(
  input: DeprecateTemplateInput
): TemplateDeprecationNotice {
  const templateId = assertNonEmpty(input.templateId, "templateId");
  const reason = assertNonEmpty(input.reason, "reason");
  const deprecatedBy = assertNonEmpty(input.deprecatedBy, "deprecatedBy");

  const replacementTemplateId = input.replacementTemplateId?.trim();
  if (replacementTemplateId && replacementTemplateId === templateId) {
    throw new Error("replacementTemplateId cannot reference the deprecated template itself.");
  }

  if (
    input.sunsetAtMs !== undefined &&
    input.sunsetAtMs < input.deprecatedAtMs
  ) {
    throw new RangeError("sunsetAtMs must not precede deprecatedAtMs.");
  }

  return {
    templateId,
    deprecated: true,
    reason,
    deprecatedBy,
    deprecatedAtMs: input.deprecatedAtMs,
    ...(replacementTemplateId ? { replacementTemplateId } : {}),
    ...(input.sunsetAtMs !== undefined ? { sunsetAtMs: input.sunsetAtMs } : {}),
    ...(input.migrationNotes !== undefined
      ? { migrationNotes: input.migrationNotes }
      : {}),
  };
}
