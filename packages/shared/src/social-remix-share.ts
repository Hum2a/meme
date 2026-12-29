/**
 * Slice G — Social Remix Chain, Sharing, QR SVG & Dead-Link Pages
 * (PRJ-4909..4921)
 *
 * Edge-safe: zero Node-only dependencies.
 * Cleanly reuses `./remix`, `./viral`, and `./spec-rendering`.
 */

import type { MemeDocument } from "./schemas";
import {
  ANONYMOUS_CREATOR,
  forkMemeForRemix,
  formatRemixCredit,
  type RemixLineage,
  type RemixedMemeDocument,
} from "./remix";
import {
  buildShareDestinations,
  buildShareUrlWithRef,
  escapeHtml,
  parseReferralCode,
} from "./viral";
import {
  buildSocialCardMeta,
  DEFAULT_PUBLIC_ORIGIN,
  hmacSha256Hex,
  sha256Hex,
  timingSafeEqualHex,
  type SocialMetaResult,
  type SocialMetaTag,
} from "./spec-rendering";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const SHARE_SHORT_PATH_PREFIX = "/m/" as const;
export const MAX_SOCIAL_REMIX_DEPTH = 32 as const;
export const MAX_SHORT_SLUG_HOPS = 5 as const;

export const SOCIAL_DOWNLOAD_FORMATS = ["png", "jpg", "gif", "webm"] as const;
export type SocialDownloadFormat = (typeof SOCIAL_DOWNLOAD_FORMATS)[number];

export const PLATFORM_SHARE_INTENTS = [
  "x",
  "reddit",
  "whatsapp",
  "discord",
  "telegram",
  "facebook",
] as const;
export type PlatformShareIntent = (typeof PLATFORM_SHARE_INTENTS)[number];

export const OG_ENTITY_TYPES = ["meme", "profile", "collection"] as const;
export type OgEntityType = (typeof OG_ENTITY_TYPES)[number];

export const SHARE_ANALYTICS_CHANNELS = [
  "x",
  "reddit",
  "whatsapp",
  "discord",
  "telegram",
  "facebook",
  "bluesky",
  "email",
  "qr",
  "direct",
  "other",
] as const;
export type ShareAnalyticsChannel = (typeof SHARE_ANALYTICS_CHANNELS)[number];

const SHORT_SLUG_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/;
const HASHTAG_TOKEN_RE = /^[a-zA-Z0-9_]+$/;
const SAFE_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)|[a-zA-Z]{3,20})$/;

const DOWNLOAD_MIME_TYPES: Record<SocialDownloadFormat, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webm: "video/webm",
};

const SAFE_UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;

const textEncoder = new TextEncoder();

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function normalizeOrigin(origin?: string): string {
  const raw = (origin ?? DEFAULT_PUBLIC_ORIGIN).trim().replace(/\/+$/, "");
  const parsed = assertSafeUrl(raw, "origin");
  return parsed.origin;
}

function assertSafeUrl(raw: string, fieldName = "url"): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid ${fieldName}: must be a valid absolute URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Unsafe ${fieldName} protocol "${parsed.protocol}": only http: and https: are allowed.`,
    );
  }
  return parsed;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidShortId(id: string): boolean {
  return SHORT_SLUG_ID_RE.test(id) && !id.includes("..");
}

function normalizeHandle(raw: string): string {
  const trimmed = raw.trim().replace(/^@+/, "");
  if (!trimmed || trimmed.toLowerCase() === ANONYMOUS_CREATOR) {
    return ANONYMOUS_CREATOR;
  }
  return trimmed;
}

function cleanHashtags(hashtags?: readonly string[]): string[] {
  if (!hashtags || hashtags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of hashtags) {
    const stripped = tag.trim().replace(/^#+/, "");
    if (!stripped || !HASHTAG_TOKEN_RE.test(stripped)) continue;
    const key = stripped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(stripped);
  }
  return out;
}

function truncateText(value: string, maxLen: number): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  if (normalized.length <= maxLen) return normalized;
  if (maxLen <= 1) return normalized.slice(0, maxLen);
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

function sanitizeFilenameSlug(raw: string, fallback: string): string {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 80) : fallback;
}

function sanitizeSvgColor(color: string, fallback: string): string {
  const trimmed = color.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, " ").trim().slice(0, 256);
}

function inferImageMimeFromUrl(url: string): string | null {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith(".png")) return "image/png";
    if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
    if (pathname.endsWith(".webp")) return "image/webp";
    if (pathname.endsWith(".gif")) return "image/gif";
    return null;
  } catch {
    return null;
  }
}

function appendSafeAttributionParams(
  target: URL,
  queryString?: string,
): string | null {
  if (!queryString) return null;
  const cleaned = queryString.startsWith("?") ? queryString.slice(1) : queryString;
  const params = new URLSearchParams(cleaned);
  const refCode = parseReferralCode(params);
  if (refCode) {
    target.searchParams.set("ref", refCode);
  }
  for (const key of SAFE_UTM_KEYS) {
    const val = params.get(key)?.trim();
    if (val) {
      target.searchParams.set(key, val.slice(0, 64));
    }
  }
  return refCode;
}

// ---------------------------------------------------------------------------
// 1. Attribution Chain Model & Remix Fork Builder
// ---------------------------------------------------------------------------

export interface SocialRemixPermissions {
  allowRemix: boolean;
  allowDownload: boolean;
  allowCommercialUse: boolean;
  requireAttribution: boolean;
  unstrippableCredit: boolean;
}

export interface RemixChainNodeRef {
  id: string;
  slug: string;
  creatorId: string;
  creatorHandle: string;
  title?: string;
}

export interface RemixAttributionChain {
  parent: RemixChainNodeRef;
  root: RemixChainNodeRef;
  ancestors: RemixChainNodeRef[];
  depth: number;
  permissions: SocialRemixPermissions;
  lineage: RemixLineage;
  creditText: string;
  creditSignature: string;
}

export const DEFAULT_REMIX_PERMISSIONS: Readonly<SocialRemixPermissions> = Object.freeze({
  allowRemix: true,
  allowDownload: true,
  allowCommercialUse: false,
  requireAttribution: true,
  unstrippableCredit: true,
});

/**
 * Normalizes remix permissions with safe defaults.
 */
export function normalizeSocialRemixPermissions(
  input?: Partial<SocialRemixPermissions>,
): SocialRemixPermissions {
  return {
    allowRemix: input?.allowRemix ?? DEFAULT_REMIX_PERMISSIONS.allowRemix,
    allowDownload: input?.allowDownload ?? DEFAULT_REMIX_PERMISSIONS.allowDownload,
    allowCommercialUse:
      input?.allowCommercialUse ?? DEFAULT_REMIX_PERMISSIONS.allowCommercialUse,
    requireAttribution:
      input?.requireAttribution ?? DEFAULT_REMIX_PERMISSIONS.requireAttribution,
    unstrippableCredit:
      input?.unstrippableCredit ?? DEFAULT_REMIX_PERMISSIONS.unstrippableCredit,
  };
}

/**
 * Monotonically restricts permissions from parent to child:
 * a child cannot grant permissions revoked by an ancestor or disable required credit.
 */
export function mergeSocialRemixPermissions(
  parentPermissions: Partial<SocialRemixPermissions> | undefined,
  requestedChildOverrides?: Partial<SocialRemixPermissions>,
): SocialRemixPermissions {
  const parent = normalizeSocialRemixPermissions(parentPermissions);
  const child = requestedChildOverrides ?? {};
  return {
    allowRemix: parent.allowRemix && (child.allowRemix ?? true),
    allowDownload: parent.allowDownload && (child.allowDownload ?? true),
    allowCommercialUse:
      parent.allowCommercialUse && (child.allowCommercialUse ?? true),
    requireAttribution:
      parent.requireAttribution || (child.requireAttribution ?? false),
    unstrippableCredit:
      parent.unstrippableCredit || (child.unstrippableCredit ?? false),
  };
}

function canonicalChainPayload(params: {
  parent: RemixChainNodeRef;
  root: RemixChainNodeRef;
  ancestors: readonly RemixChainNodeRef[];
  depth: number;
  permissions: SocialRemixPermissions;
  lineage: RemixLineage;
}): string {
  return JSON.stringify({
    v: 1,
    parent: { id: params.parent.id, slug: params.parent.slug, creatorId: params.parent.creatorId },
    root: { id: params.root.id, slug: params.root.slug, creatorId: params.root.creatorId },
    ancestors: params.ancestors.map((a) => ({
      id: a.id,
      slug: a.slug,
      creatorId: a.creatorId,
    })),
    depth: params.depth,
    permissions: {
      allowRemix: params.permissions.allowRemix,
      allowDownload: params.permissions.allowDownload,
      allowCommercialUse: params.permissions.allowCommercialUse,
      requireAttribution: params.permissions.requireAttribution,
      unstrippableCredit: params.permissions.unstrippableCredit,
    },
    originalCreator: params.lineage.originalCreator,
  });
}

/**
 * Computes a deterministic SHA-256 (or HMAC-SHA256 when `secret` is given)
 * integrity signature for an attribution chain.
 */
export function computeRemixCreditSignature(
  params: {
    parent: RemixChainNodeRef;
    root: RemixChainNodeRef;
    ancestors: readonly RemixChainNodeRef[];
    depth: number;
    permissions: SocialRemixPermissions;
    lineage: RemixLineage;
  },
  secret?: string,
): string {
  const payload = canonicalChainPayload(params);
  if (secret && secret.trim().length > 0) {
    return hmacSha256Hex(secret, payload);
  }
  return sha256Hex(payload);
}

function normalizeNodeRef(ref: RemixChainNodeRef, label: string): RemixChainNodeRef {
  const id = ref.id.trim();
  const slug = ref.slug.trim();
  const creatorId = ref.creatorId.trim();
  if (!id || !slug || !creatorId) {
    throw new Error(`Invalid ${label} node ref: id, slug, and creatorId are required.`);
  }
  return {
    id,
    slug,
    creatorId,
    creatorHandle: normalizeHandle(ref.creatorHandle),
    ...(ref.title?.trim() ? { title: ref.title.trim() } : {}),
  };
}

export interface BuildRemixAttributionChainInput {
  parent: RemixChainNodeRef;
  parentChain?: RemixAttributionChain;
  parentPermissions?: Partial<SocialRemixPermissions>;
  requestedPermissions?: Partial<SocialRemixPermissions>;
  nowIso?: string;
  signingSecret?: string;
}

/**
 * Builds a complete, signed attribution chain (`parent`, `root`, `depth`,
 * `ancestors`, `permissions`) for a newly created remix.
 */
export function buildRemixAttributionChain(
  input: BuildRemixAttributionChainInput,
): RemixAttributionChain {
  const parent = normalizeNodeRef(input.parent, "parent");
  const root = input.parentChain
    ? normalizeNodeRef(input.parentChain.root, "root")
    : parent;

  const ancestorList: RemixChainNodeRef[] = [];
  const seenIds = new Set<string>();
  const pushAncestor = (node: RemixChainNodeRef) => {
    if (seenIds.has(node.id)) return;
    seenIds.add(node.id);
    ancestorList.push(node);
  };

  if (input.parentChain) {
    for (const ancestor of input.parentChain.ancestors) {
      pushAncestor(normalizeNodeRef(ancestor, "ancestor"));
    }
  } else {
    pushAncestor(root);
  }
  pushAncestor(parent);

  const depth = input.parentChain ? input.parentChain.depth + 1 : 1;
  const permissions = mergeSocialRemixPermissions(
    input.parentChain?.permissions ?? input.parentPermissions,
    input.requestedPermissions,
  );

  const lineage: RemixLineage = {
    parentSlug: parent.slug,
    rootSlug: root.slug,
    originalCreator: root.creatorHandle,
    depth,
    forkedAt: input.nowIso ?? new Date().toISOString(),
  };

  const creditText = formatRemixCredit(lineage);
  const creditSignature = computeRemixCreditSignature(
    { parent, root, ancestors: ancestorList, depth, permissions, lineage },
    input.signingSecret,
  );

  return {
    parent,
    root,
    ancestors: ancestorList,
    depth,
    permissions,
    lineage,
    creditText,
    creditSignature,
  };
}

export interface BuildSocialRemixForkInput {
  sourceDoc: MemeDocument & { lineage?: RemixLineage };
  newId?: string;
  parent: RemixChainNodeRef;
  parentChain?: RemixAttributionChain;
  parentPermissions?: Partial<SocialRemixPermissions>;
  requestedPermissions?: Partial<SocialRemixPermissions>;
  maxDepth?: number;
  nowIso?: string;
  signingSecret?: string;
}

export type SocialRemixForkResult =
  | {
      ok: true;
      document: RemixedMemeDocument;
      attributionChain: RemixAttributionChain;
      creditBadgeText: string;
    }
  | {
      ok: false;
      reason: "remix_disallowed" | "max_depth_exceeded";
      message: string;
    };

/**
 * Forks a MemeDocument via `forkMemeForRemix` while enforcing parent remix
 * permissions, max depth limits, and attaching a signed attribution chain.
 */
export function buildSocialRemixFork(
  input: BuildSocialRemixForkInput,
): SocialRemixForkResult {
  const effectiveParentPerms = normalizeSocialRemixPermissions(
    input.parentChain?.permissions ?? input.parentPermissions,
  );
  if (!effectiveParentPerms.allowRemix) {
    return {
      ok: false,
      reason: "remix_disallowed",
      message: `Remixing is disabled by permissions on "${input.parent.slug}".`,
    };
  }

  const nextDepth = input.parentChain ? input.parentChain.depth + 1 : 1;
  const maxDepth = input.maxDepth ?? MAX_SOCIAL_REMIX_DEPTH;
  if (nextDepth > maxDepth) {
    return {
      ok: false,
      reason: "max_depth_exceeded",
      message: `Remix depth ${nextDepth} exceeds maximum allowed depth of ${maxDepth}.`,
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const attributionChain = buildRemixAttributionChain({
    parent: input.parent,
    parentChain: input.parentChain,
    parentPermissions: effectiveParentPerms,
    requestedPermissions: input.requestedPermissions,
    nowIso,
    signingSecret: input.signingSecret,
  });

  const document = forkMemeForRemix(input.sourceDoc, {
    newId: input.newId,
    sourceSlug: attributionChain.parent.slug,
    originalCreator: attributionChain.root.creatorHandle,
    nowIso,
  });

  // Keep lineage depth synchronized with the verified attribution chain.
  document.lineage = {
    ...document.lineage,
    parentSlug: attributionChain.parent.slug,
    rootSlug: attributionChain.root.slug,
    originalCreator: attributionChain.root.creatorHandle,
    depth: attributionChain.depth,
    forkedAt: nowIso,
  };

  return {
    ok: true,
    document,
    attributionChain,
    creditBadgeText: attributionChain.creditText,
  };
}

// ---------------------------------------------------------------------------
// 2. Unstrippable Credit Enforcement Verifier
// ---------------------------------------------------------------------------

export type CreditViolationCode =
  | "missing_credit_text"
  | "missing_parent_attribution"
  | "missing_root_attribution"
  | "missing_creator_handle"
  | "depth_mismatch"
  | "permissions_weakened"
  | "signature_mismatch"
  | "watermark_stripped";

export interface CreditViolation {
  code: CreditViolationCode;
  message: string;
}

export interface VerifyUnstrippableCreditInput {
  expectedChain: RemixAttributionChain;
  candidateChain?: Partial<RemixAttributionChain> | null;
  renderedCreditText?: string | null;
  watermarkPresent?: boolean;
  signingSecret?: string;
}

export interface CreditVerificationResult {
  ok: boolean;
  violations: CreditViolation[];
  enforcedCreditText: string;
  repairedChain?: RemixAttributionChain;
}

/**
 * Verifies that unstrippable attribution credit, ancestor lineage, permissions,
 * signature, and watermark have not been removed or tampered with.
 */
export function verifyUnstrippableCredit(
  input: VerifyUnstrippableCreditInput,
): CreditVerificationResult {
  const { expectedChain } = input;
  const violations: CreditViolation[] = [];
  const creditRequired =
    expectedChain.permissions.requireAttribution ||
    expectedChain.permissions.unstrippableCredit;

  if (creditRequired) {
    if (input.renderedCreditText !== undefined) {
      const rendered = (input.renderedCreditText ?? "").trim();
      if (!rendered) {
        violations.push({
          code: "missing_credit_text",
          message: "Required remix attribution credit text is missing or empty.",
        });
      } else {
        const lower = rendered.toLowerCase();
        if (!lower.includes(expectedChain.parent.slug.toLowerCase())) {
          violations.push({
            code: "missing_parent_attribution",
            message: `Credit text must reference parent slug "${expectedChain.parent.slug}".`,
          });
        }
        if (
          expectedChain.depth > 1 &&
          expectedChain.root.slug !== expectedChain.parent.slug &&
          !lower.includes(expectedChain.root.slug.toLowerCase())
        ) {
          violations.push({
            code: "missing_root_attribution",
            message: `Credit text must reference root slug "${expectedChain.root.slug}".`,
          });
        }
        const creator = expectedChain.root.creatorHandle;
        if (creator !== ANONYMOUS_CREATOR) {
          const bareCreator = creator.replace(/^@+/, "").toLowerCase();
          if (!lower.includes(bareCreator)) {
            violations.push({
              code: "missing_creator_handle",
              message: `Credit text must reference original creator "${creator}".`,
            });
          }
        }
      }
    }

    if (
      expectedChain.permissions.unstrippableCredit &&
      input.watermarkPresent === false
    ) {
      violations.push({
        code: "watermark_stripped",
        message: "Unstrippable attribution watermark was removed.",
      });
    }
  }

  if (input.candidateChain !== undefined) {
    const candidate = input.candidateChain;
    if (!candidate) {
      violations.push({
        code: "missing_credit_text",
        message: "Remix attribution chain metadata was stripped.",
      });
    } else {
      if (candidate.depth !== undefined && candidate.depth !== expectedChain.depth) {
        violations.push({
          code: "depth_mismatch",
          message: `Expected remix depth ${expectedChain.depth}, got ${candidate.depth}.`,
        });
      }
      if (candidate.parent?.slug !== expectedChain.parent.slug) {
        violations.push({
          code: "missing_parent_attribution",
          message: `Expected parent slug "${expectedChain.parent.slug}".`,
        });
      }
      if (candidate.root?.slug !== expectedChain.root.slug) {
        violations.push({
          code: "missing_root_attribution",
          message: `Expected root slug "${expectedChain.root.slug}".`,
        });
      }
      if (candidate.permissions) {
        const ep = expectedChain.permissions;
        const cp = candidate.permissions;
        const weakened =
          (ep.requireAttribution && cp.requireAttribution === false) ||
          (ep.unstrippableCredit && cp.unstrippableCredit === false) ||
          (!ep.allowCommercialUse && cp.allowCommercialUse === true) ||
          (!ep.allowRemix && cp.allowRemix === true) ||
          (!ep.allowDownload && cp.allowDownload === true);
        if (weakened) {
          violations.push({
            code: "permissions_weakened",
            message: "Candidate remix permissions weaken ancestor constraints.",
          });
        }
      }
      if (candidate.creditSignature !== undefined) {
        const expectedSig = computeRemixCreditSignature(
          {
            parent: expectedChain.parent,
            root: expectedChain.root,
            ancestors: expectedChain.ancestors,
            depth: expectedChain.depth,
            permissions: expectedChain.permissions,
            lineage: expectedChain.lineage,
          },
          input.signingSecret,
        );
        if (
          !timingSafeEqualHex(
            candidate.creditSignature.toLowerCase(),
            expectedSig.toLowerCase(),
          )
        ) {
          violations.push({
            code: "signature_mismatch",
            message: "Attribution chain integrity signature verification failed.",
          });
        }
      } else if (expectedChain.permissions.unstrippableCredit) {
        violations.push({
          code: "signature_mismatch",
          message: "Attribution chain signature is missing.",
        });
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    enforcedCreditText: expectedChain.creditText,
    ...(violations.length > 0 ? { repairedChain: expectedChain } : {}),
  };
}

// ---------------------------------------------------------------------------
// 3. Remix Tree Visualization Builder
// ---------------------------------------------------------------------------

export type RemixNodeStatus = "active" | "private" | "taken_down" | "deleted";

export interface RemixTreeRecord {
  id: string;
  slug: string;
  title: string;
  creatorHandle: string;
  parentId: string | null;
  createdAt: string;
  views?: number;
  likes?: number;
  status?: RemixNodeStatus;
}

export interface RemixTreeNode {
  id: string;
  slug: string;
  title: string;
  creatorHandle: string;
  parentId: string | null;
  depth: number;
  createdAt: string;
  status: RemixNodeStatus;
  views: number;
  likes: number;
  directChildCount: number;
  descendantCount: number;
  children: RemixTreeNode[];
}

export interface RemixTreeEdge {
  fromId: string;
  toId: string;
  depth: number;
}

export interface RemixTreeVisualization {
  rootId: string;
  root: RemixTreeNode;
  nodesByDepth: Record<number, RemixTreeNode[]>;
  edges: RemixTreeEdge[];
  totalNodes: number;
  maxDepth: number;
  orphanIds: string[];
  cycleIds: string[];
}

function compareRecordsDeterministic(a: RemixTreeRecord, b: RemixTreeRecord): number {
  const timeCmp = a.createdAt.localeCompare(b.createdAt);
  if (timeCmp !== 0) return timeCmp;
  return a.slug.localeCompare(b.slug);
}

/**
 * Builds a cycle-safe remix lineage tree suitable for graph/list visualization.
 */
export function buildRemixTreeVisualization(
  records: readonly RemixTreeRecord[],
  rootId?: string,
): RemixTreeVisualization {
  if (records.length === 0) {
    throw new Error("Cannot build a remix tree from an empty record list.");
  }

  const byId = new Map<string, RemixTreeRecord>();
  for (const record of records) {
    byId.set(record.id, record);
  }

  const resolvedRootId =
    rootId && byId.has(rootId)
      ? rootId
      : (records.find((r) => r.parentId === null)?.id ?? records[0].id);

  const childrenMap = new Map<string, RemixTreeRecord[]>();
  const orphanIds: string[] = [];

  for (const record of records) {
    if (record.id === resolvedRootId) continue;
    if (record.parentId === null || !byId.has(record.parentId)) {
      orphanIds.push(record.id);
      continue;
    }
    const bucket = childrenMap.get(record.parentId) ?? [];
    bucket.push(record);
    childrenMap.set(record.parentId, bucket);
  }

  for (const bucket of childrenMap.values()) {
    bucket.sort(compareRecordsDeterministic);
  }

  const visited = new Set<string>();
  const cycleIds = new Set<string>();
  const nodesByDepth: Record<number, RemixTreeNode[]> = {};
  const edges: RemixTreeEdge[] = [];
  let totalNodes = 0;
  let maxDepth = 0;

  function buildSubtree(record: RemixTreeRecord, depth: number, stack: Set<string>): RemixTreeNode {
    visited.add(record.id);
    stack.add(record.id);
    totalNodes += 1;
    if (depth > maxDepth) maxDepth = depth;

    const rawChildren = childrenMap.get(record.id) ?? [];
    const childNodes: RemixTreeNode[] = [];
    let descendantCount = 0;

    for (const child of rawChildren) {
      if (stack.has(child.id)) {
        cycleIds.add(child.id);
        continue;
      }
      if (visited.has(child.id)) {
        continue;
      }
      edges.push({ fromId: record.id, toId: child.id, depth: depth + 1 });
      const childNode = buildSubtree(child, depth + 1, stack);
      childNodes.push(childNode);
      descendantCount += 1 + childNode.descendantCount;
    }

    stack.delete(record.id);

    const node: RemixTreeNode = {
      id: record.id,
      slug: record.slug,
      title: record.title,
      creatorHandle: normalizeHandle(record.creatorHandle),
      parentId: record.parentId,
      depth,
      createdAt: record.createdAt,
      status: record.status ?? "active",
      views: Math.max(0, record.views ?? 0),
      likes: Math.max(0, record.likes ?? 0),
      directChildCount: childNodes.length,
      descendantCount,
      children: childNodes,
    };

    const depthBucket = nodesByDepth[depth] ?? [];
    depthBucket.push(node);
    nodesByDepth[depth] = depthBucket;
    return node;
  }

  const rootRecord = byId.get(resolvedRootId)!;
  const root = buildSubtree(rootRecord, 0, new Set());

  // Identify records stuck in disconnected cycles (not reached from root or orphan list).
  const orphanSet = new Set(orphanIds);
  for (const record of records) {
    if (!visited.has(record.id) && !orphanSet.has(record.id)) {
      cycleIds.add(record.id);
    }
  }

  return {
    rootId: resolvedRootId,
    root,
    nodesByDepth,
    edges,
    totalNodes,
    maxDepth,
    orphanIds: orphanIds.sort(),
    cycleIds: Array.from(cycleIds).sort(),
  };
}

/**
 * Renders a compact plain-text ASCII tree representation for debugging/summaries.
 */
export function renderRemixTreeText(tree: RemixTreeVisualization): string {
  const lines: string[] = [];

  function walk(node: RemixTreeNode, prefix: string, isLast: boolean, isRoot: boolean) {
    const connector = isRoot ? "" : isLast ? "└─ " : "├─ ";
    const statusSuffix = node.status === "active" ? "" : ` [${node.status}]`;
    lines.push(`${prefix}${connector}${node.slug} (@${node.creatorHandle})${statusSuffix}`);
    const nextPrefix = isRoot ? "" : `${prefix}${isLast ? "   " : "│  "}`;
    node.children.forEach((child, idx) => {
      walk(child, nextPrefix, idx === node.children.length - 1, false);
    });
  }

  walk(tree.root, "", true, true);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 4. Remix Notifications, Ancestor Stats & Takedown Propagation Planner
// ---------------------------------------------------------------------------

export interface RemixNotification {
  id: string;
  recipientCreatorId: string;
  recipientRole: "parent" | "root" | "ancestor";
  sourceMemeId: string;
  remixMemeId: string;
  remixSlug: string;
  remixerHandle: string;
  depth: number;
  message: string;
  createdAt: string;
}

export interface BuildRemixNotificationsInput {
  remixMemeId: string;
  remixSlug: string;
  remixTitle?: string;
  remixerId: string;
  remixerHandle: string;
  chain: RemixAttributionChain;
  nowIso?: string;
  suppressSelfNotifications?: boolean;
}

/**
 * Generates deduplicated notifications for the parent, root, and intermediate
 * ancestor creators when a remix is published.
 */
export function buildRemixNotifications(
  input: BuildRemixNotificationsInput,
): RemixNotification[] {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const suppressSelf = input.suppressSelfNotifications ?? true;
  const remixerHandle = normalizeHandle(input.remixerHandle);
  const notifiedCreators = new Set<string>();
  const notifications: RemixNotification[] = [];

  const targets: Array<{
    role: RemixNotification["recipientRole"];
    node: RemixChainNodeRef;
  }> = [
    { role: "parent", node: input.chain.parent },
    { role: "root", node: input.chain.root },
    ...input.chain.ancestors.map((node) => ({ role: "ancestor" as const, node })),
  ];

  for (const target of targets) {
    const creatorId = target.node.creatorId;
    if (suppressSelf && creatorId === input.remixerId) continue;
    if (notifiedCreators.has(creatorId)) continue;
    notifiedCreators.add(creatorId);

    const roleLabel =
      target.role === "parent"
        ? `your meme "${target.node.slug}"`
        : target.role === "root"
          ? `your original meme "${target.node.slug}"`
          : `a remix chain rooted at "${input.chain.root.slug}"`;

    const id = `notif_${sha256Hex(`${input.remixMemeId}:${creatorId}:${target.node.id}`).slice(0, 12)}`;
    notifications.push({
      id,
      recipientCreatorId: creatorId,
      recipientRole: target.role,
      sourceMemeId: target.node.id,
      remixMemeId: input.remixMemeId,
      remixSlug: input.remixSlug,
      remixerHandle,
      depth: input.chain.depth,
      message: `@${remixerHandle} remixed ${roleLabel} into "${input.remixSlug}" (depth ${input.chain.depth}).`,
      createdAt: nowIso,
    });
  }

  return notifications;
}

export interface AncestorRemixStats {
  memeId: string;
  slug: string;
  directRemixes: number;
  totalDescendants: number;
  maxSubtreeDepth: number;
  aggregateViews: number;
  aggregateLikes: number;
  uniqueRemixers: number;
}

/**
 * Computes direct and transitive descendant stats (views, likes, depth, unique
 * remixers) for every meme node in a cycle-safe manner.
 */
export function computeAncestorRemixStats(
  records: readonly RemixTreeRecord[],
): Record<string, AncestorRemixStats> {
  const byId = new Map<string, RemixTreeRecord>();
  const childrenMap = new Map<string, RemixTreeRecord[]>();

  for (const record of records) {
    byId.set(record.id, record);
    if (record.parentId !== null) {
      const list = childrenMap.get(record.parentId) ?? [];
      list.push(record);
      childrenMap.set(record.parentId, list);
    }
  }

  const out: Record<string, AncestorRemixStats> = {};

  for (const root of records) {
    const visited = new Set<string>([root.id]);
    const queue: Array<{ id: string; depth: number }> = [{ id: root.id, depth: 0 }];
    const remixers = new Set<string>();
    let totalDescendants = 0;
    let maxSubtreeDepth = 0;
    let aggregateViews = Math.max(0, root.views ?? 0);
    let aggregateLikes = Math.max(0, root.likes ?? 0);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = childrenMap.get(current.id) ?? [];
      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        const childDepth = current.depth + 1;
        totalDescendants += 1;
        if (childDepth > maxSubtreeDepth) maxSubtreeDepth = childDepth;
        aggregateViews += Math.max(0, child.views ?? 0);
        aggregateLikes += Math.max(0, child.likes ?? 0);
        remixers.add(normalizeHandle(child.creatorHandle).toLowerCase());
        queue.push({ id: child.id, depth: childDepth });
      }
    }

    const directChildren = (childrenMap.get(root.id) ?? []).filter(
      (c) => c.id !== root.id && byId.has(c.id),
    );

    out[root.id] = {
      memeId: root.id,
      slug: root.slug,
      directRemixes: directChildren.length,
      totalDescendants,
      maxSubtreeDepth,
      aggregateViews,
      aggregateLikes,
      uniqueRemixers: remixers.size,
    };
  }

  return out;
}

export type TakedownReason =
  | "dmca"
  | "policy_violation"
  | "owner_deleted"
  | "privacy_change";

export type TakedownAction =
  | "remove_immediately"
  | "detach_and_tombstone"
  | "strip_source_preview"
  | "restrict_visibility"
  | "no_action";

export interface RemixTakedownRecord extends RemixTreeRecord {
  creatorId: string;
}

export interface TakedownPropagationStep {
  memeId: string;
  slug: string;
  creatorId: string;
  depth: number;
  action: TakedownAction;
  reason: string;
  notifyCreator: boolean;
  invalidateShareLinks: boolean;
}

export interface RemixTakedownPropagationPlan {
  targetMemeId: string;
  reason: TakedownReason;
  severity: "hard" | "soft";
  affectedCount: number;
  steps: TakedownPropagationStep[];
  summary: string;
}

/**
 * Plans takedown propagation across a remix subtree when an ancestor meme is
 * removed, struck by DMCA, violates policy, or becomes private.
 */
export function planRemixTakedownPropagation(input: {
  targetMemeId: string;
  records: readonly RemixTakedownRecord[];
  reason: TakedownReason;
  hardRemoveDescendants?: boolean;
}): RemixTakedownPropagationPlan {
  const byId = new Map<string, RemixTakedownRecord>();
  const childrenMap = new Map<string, RemixTakedownRecord[]>();

  for (const record of input.records) {
    byId.set(record.id, record);
    if (record.parentId !== null) {
      const list = childrenMap.get(record.parentId) ?? [];
      list.push(record);
      childrenMap.set(record.parentId, list);
    }
  }

  const target = byId.get(input.targetMemeId);
  if (!target) {
    throw new Error(`Takedown target meme "${input.targetMemeId}" was not found.`);
  }

  const hardRemove =
    input.hardRemoveDescendants ?? input.reason === "dmca";
  const severity: "hard" | "soft" =
    input.reason === "dmca" || input.reason === "policy_violation"
      ? "hard"
      : "soft";

  const steps: TakedownPropagationStep[] = [];
  const visited = new Set<string>([target.id]);
  const queue: Array<{ record: RemixTakedownRecord; depth: number }> = [
    { record: target, depth: 0 },
  ];

  while (queue.length > 0) {
    const { record, depth } = queue.shift()!;
    let action: TakedownAction;
    let reasonText: string;
    let invalidateShareLinks = false;

    if (depth === 0) {
      if (input.reason === "privacy_change") {
        action = "restrict_visibility";
        reasonText = "Owner changed visibility to private.";
        invalidateShareLinks = true;
      } else {
        action = "remove_immediately";
        reasonText = `Target meme removed due to ${input.reason}.`;
        invalidateShareLinks = true;
      }
    } else if (input.reason === "dmca") {
      action = hardRemove ? "remove_immediately" : "strip_source_preview";
      reasonText = hardRemove
        ? `Descendant removed due to ancestor DMCA takedown on "${target.slug}".`
        : `Ancestor source imagery stripped due to DMCA takedown on "${target.slug}".`;
      invalidateShareLinks = hardRemove;
    } else if (input.reason === "policy_violation") {
      action = hardRemove ? "remove_immediately" : "strip_source_preview";
      reasonText = `Ancestor "${target.slug}" removed for policy violation.`;
      invalidateShareLinks = hardRemove;
    } else if (input.reason === "owner_deleted") {
      action = "detach_and_tombstone";
      reasonText = `Parent "${target.slug}" was deleted by its owner; attribution preserved as tombstone.`;
    } else {
      action = "detach_and_tombstone";
      reasonText = `Parent "${target.slug}" became private; parent link tombstoned.`;
    }

    steps.push({
      memeId: record.id,
      slug: record.slug,
      creatorId: record.creatorId,
      depth,
      action,
      reason: reasonText,
      notifyCreator: true,
      invalidateShareLinks,
    });

    const children = (childrenMap.get(record.id) ?? []).sort(
      compareRecordsDeterministic,
    );
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      queue.push({ record: child, depth: depth + 1 });
    }
  }

  const descendantCount = Math.max(0, steps.length - 1);
  return {
    targetMemeId: target.id,
    reason: input.reason,
    severity,
    affectedCount: steps.length,
    steps,
    summary: `Planned ${severity} ${input.reason} propagation for "${target.slug}" affecting ${descendantCount} descendant remix${descendantCount === 1 ? "" : "es"}.`,
  };
}

// ---------------------------------------------------------------------------
// 5. Short Canonical `/m/:id` Slug Redirect Resolver
// ---------------------------------------------------------------------------

export interface ShortSlugTarget {
  id: string;
  canonicalSlug: string;
  status: "active" | "private" | "deleted" | "taken_down" | "rotated";
  rotatedToId?: string;
}

export type ShortSlugResolution =
  | {
      ok: true;
      statusCode: 301 | 302;
      location: string;
      shortPath: string;
      canonicalPath: string;
      id: string;
      rotatedFromId?: string;
      refCode: string | null;
      cacheControl: string;
    }
  | {
      ok: false;
      statusCode: 400 | 403 | 404 | 410;
      reason:
        | "invalid_slug"
        | "not_found"
        | "private"
        | "deleted"
        | "taken_down"
        | "redirect_loop";
      shortPath: string;
      cacheControl: string;
    };

/**
 * Formats a short canonical `/m/:id` share path after validating `:id`.
 */
export function buildShortSharePath(id: string): string {
  const trimmed = id.trim();
  if (!isValidShortId(trimmed)) {
    throw new Error(`Invalid short share id "${id}".`);
  }
  return `${SHARE_SHORT_PATH_PREFIX}${encodeURIComponent(trimmed)}`;
}

function extractShortIdAndQuery(rawPathOrId: string): {
  id: string;
  queryString?: string;
} {
  const trimmed = rawPathOrId.trim();
  let pathPart = trimmed;
  let queryString: string | undefined;

  if (trimmed.includes("://")) {
    const parsed = new URL(trimmed);
    pathPart = parsed.pathname;
    queryString = parsed.search || undefined;
  } else {
    const qIdx = trimmed.indexOf("?");
    if (qIdx !== -1) {
      pathPart = trimmed.slice(0, qIdx);
      const hashIdx = trimmed.indexOf("#", qIdx);
      queryString =
        hashIdx === -1 ? trimmed.slice(qIdx + 1) : trimmed.slice(qIdx + 1, hashIdx);
    }
  }

  if (pathPart.startsWith(SHARE_SHORT_PATH_PREFIX)) {
    pathPart = pathPart.slice(SHARE_SHORT_PATH_PREFIX.length);
  }
  const decoded = decodeURIComponent(pathPart.replace(/^\/+|\/+$/g, ""));
  return { id: decoded, queryString };
}

/**
 * Resolves a short canonical `/m/:id` URL/path to its safe same-origin canonical
 * meme page, following link rotations while defending against loops and open redirects.
 */
export function resolveShortSlugRedirect(input: {
  rawPathOrId: string;
  origin?: string;
  lookup: (id: string) => ShortSlugTarget | null | undefined;
  queryString?: string;
  maxHops?: number;
}): ShortSlugResolution {
  const origin = normalizeOrigin(input.origin);
  const maxHops = Math.max(1, input.maxHops ?? MAX_SHORT_SLUG_HOPS);

  let extracted: { id: string; queryString?: string };
  try {
    extracted = extractShortIdAndQuery(input.rawPathOrId);
  } catch {
    return {
      ok: false,
      statusCode: 400,
      reason: "invalid_slug",
      shortPath: SHARE_SHORT_PATH_PREFIX,
      cacheControl: "no-store",
    };
  }

  const initialId = extracted.id;
  const shortPath = `${SHARE_SHORT_PATH_PREFIX}${initialId}`;
  if (!isValidShortId(initialId)) {
    return {
      ok: false,
      statusCode: 400,
      reason: "invalid_slug",
      shortPath,
      cacheControl: "no-store",
    };
  }

  const visited = new Set<string>();
  let currentId = initialId;
  let rotated = false;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    if (visited.has(currentId)) {
      return {
        ok: false,
        statusCode: 400,
        reason: "redirect_loop",
        shortPath,
        cacheControl: "no-store",
      };
    }
    visited.add(currentId);

    const record = input.lookup(currentId);
    if (!record) {
      return {
        ok: false,
        statusCode: 404,
        reason: "not_found",
        shortPath,
        cacheControl: "public, max-age=60",
      };
    }

    if (record.status === "rotated") {
      if (!record.rotatedToId || !isValidShortId(record.rotatedToId)) {
        return {
          ok: false,
          statusCode: 404,
          reason: "not_found",
          shortPath,
          cacheControl: "no-store",
        };
      }
      rotated = true;
      currentId = record.rotatedToId;
      continue;
    }

    if (record.status === "private") {
      return {
        ok: false,
        statusCode: 403,
        reason: "private",
        shortPath,
        cacheControl: "no-store",
      };
    }

    if (record.status === "deleted" || record.status === "taken_down") {
      return {
        ok: false,
        statusCode: 410,
        reason: record.status,
        shortPath,
        cacheControl: "public, max-age=300",
      };
    }

    const safeSlug = sanitizeFilenameSlug(record.canonicalSlug, record.id);
    const canonicalPath = `/memes/${encodeURIComponent(safeSlug)}`;
    const targetUrl = new URL(canonicalPath, origin);
    const refCode = appendSafeAttributionParams(
      targetUrl,
      input.queryString ?? extracted.queryString,
    );

    return {
      ok: true,
      statusCode: rotated ? 301 : 302,
      location: targetUrl.toString(),
      shortPath,
      canonicalPath,
      id: record.id,
      ...(rotated ? { rotatedFromId: initialId } : {}),
      refCode,
      cacheControl: rotated ? "public, max-age=86400" : "public, max-age=300",
    };
  }

  return {
    ok: false,
    statusCode: 400,
    reason: "redirect_loop",
    shortPath,
    cacheControl: "no-store",
  };
}

// ---------------------------------------------------------------------------
// 6. Dynamic OG / Twitter Card Builder (`meme` / `profile` / `collection`)
// ---------------------------------------------------------------------------

export type DynamicSocialCardInput =
  | {
      entity: "meme";
      id: string;
      slug: string;
      title: string;
      caption?: string;
      authorHandle?: string;
      templateName?: string;
      imageUrl: string;
      width?: number;
      height?: number;
      altText?: string;
      remixDepth?: number;
      origin?: string;
      twitterHandle?: string;
    }
  | {
      entity: "profile";
      handle: string;
      displayName: string;
      bio?: string;
      avatarUrl: string;
      memeCount?: number;
      remixCount?: number;
      origin?: string;
      twitterHandle?: string;
    }
  | {
      entity: "collection";
      id: string;
      slug: string;
      title: string;
      description?: string;
      curatorHandle?: string;
      coverImageUrl: string;
      itemCount?: number;
      origin?: string;
      twitterHandle?: string;
    };

export interface DynamicSocialCardResult extends SocialMetaResult {
  entity: OgEntityType;
  ogType: string;
  imageUrl: string;
  shortUrl?: string;
}

/**
 * Builds escaped dynamic OpenGraph + Twitter Card metadata for `meme`,
 * `profile`, and `collection` share pages by delegating to `buildSocialCardMeta`.
 */
export function buildDynamicSocialCard(
  input: DynamicSocialCardInput,
): DynamicSocialCardResult {
  const origin = normalizeOrigin(input.origin);
  let title: string;
  let description: string;
  let pageUrl: string;
  let imageUrl: string;
  let width: number;
  let height: number;
  let ogType = "website";
  let cardType: "summary_large_image" | "summary" = "summary_large_image";
  let authorName: string | undefined;
  let templateName: string | undefined;
  let altText: string | undefined;
  let shortUrl: string | undefined;
  const extraTags: SocialMetaTag[] = [];

  if (input.entity === "meme") {
    imageUrl = assertSafeUrl(input.imageUrl, "imageUrl").toString();
    const safeSlug = sanitizeFilenameSlug(input.slug, input.id);
    pageUrl = `${origin}/memes/${encodeURIComponent(safeSlug)}`;
    if (isValidShortId(input.id)) {
      shortUrl = `${origin}${buildShortSharePath(input.id)}`;
    }
    title = truncateText(input.title || "Meme", 90);
    const depthNote =
      input.remixDepth && input.remixDepth > 0
        ? ` · Remix #${input.remixDepth}`
        : "";
    description = truncateText(
      input.caption || `Made on meme.humza.website${depthNote}`,
      200,
    );
    width = input.width ?? 1080;
    height = input.height ?? 1080;
    authorName = input.authorHandle ? normalizeHandle(input.authorHandle) : undefined;
    templateName = input.templateName;
    altText = input.altText ?? title;
    if (authorName && authorName !== ANONYMOUS_CREATOR) {
      extraTags.push({
        attr: "name",
        key: "twitter:creator",
        content: `@${authorName}`,
      });
    }
  } else if (input.entity === "profile") {
    imageUrl = assertSafeUrl(input.avatarUrl, "avatarUrl").toString();
    const handle = normalizeHandle(input.handle);
    pageUrl = `${origin}/u/${encodeURIComponent(handle)}`;
    ogType = "profile";
    cardType = "summary";
    title = truncateText(`${input.displayName} (@${handle})`, 90);
    const statsParts: string[] = [];
    if (input.memeCount !== undefined) statsParts.push(`${input.memeCount} memes`);
    if (input.remixCount !== undefined) statsParts.push(`${input.remixCount} remixes`);
    const statsSuffix = statsParts.length > 0 ? ` (${statsParts.join(", ")})` : "";
    description = truncateText(
      `${input.bio?.trim() || `Creator profile for @${handle}`}${statsSuffix}`,
      200,
    );
    width = 600;
    height = 600;
    authorName = handle;
    altText = `Avatar of ${input.displayName}`;
    extraTags.push({ attr: "property", key: "profile:username", content: handle });
  } else {
    imageUrl = assertSafeUrl(input.coverImageUrl, "coverImageUrl").toString();
    const safeSlug = sanitizeFilenameSlug(input.slug, input.id);
    pageUrl = `${origin}/collections/${encodeURIComponent(safeSlug)}`;
    title = truncateText(input.title, 90);
    const itemNote =
      input.itemCount !== undefined ? `${input.itemCount} curated memes. ` : "";
    description = truncateText(
      `${itemNote}${input.description?.trim() || "Explore this curated meme collection."}`,
      200,
    );
    width = 1200;
    height = 630;
    authorName = input.curatorHandle ? normalizeHandle(input.curatorHandle) : undefined;
    altText = `Cover image for collection ${title}`;
  }

  const baseMeta = buildSocialCardMeta({
    title,
    description,
    pageUrl,
    imageUrl,
    width,
    height,
    authorName,
    templateName,
    altText,
    cardType,
    twitterHandle: input.twitterHandle,
  });

  const tags: SocialMetaTag[] = baseMeta.tags.map((tag) =>
    tag.key === "og:type" ? { ...tag, content: ogType } : tag,
  );
  const inferredMime = inferImageMimeFromUrl(imageUrl);
  if (inferredMime) {
    tags.push({ attr: "property", key: "og:image:type", content: inferredMime });
  }
  tags.push(...extraTags);

  const html = tags
    .map(
      (tag) =>
        `<meta ${tag.attr}="${escapeHtml(tag.key)}" content="${escapeHtml(tag.content)}" />`,
    )
    .join("\n");

  return {
    entity: input.entity,
    ogType,
    imageUrl,
    ...(shortUrl ? { shortUrl } : {}),
    title: baseMeta.title,
    canonicalUrl: baseMeta.canonicalUrl,
    tags,
    html,
  };
}

// ---------------------------------------------------------------------------
// 7. Permission-Checked Download Descriptor (`png`/`jpg`/`gif`/`webm`)
// ---------------------------------------------------------------------------

export interface BuildDownloadDescriptorInput {
  memeId: string;
  slug: string;
  format: SocialDownloadFormat;
  permissions: SocialRemixPermissions;
  isOwner?: boolean;
  visibility?: "public" | "unlisted" | "private";
  isAnimated?: boolean;
  assetUrl: string;
  attributionChain?: RemixAttributionChain;
  creditText?: string;
  fileSizeBytes?: number;
  width?: number;
  height?: number;
  expiresInSeconds?: number;
  nowEpochSeconds?: number;
  signingSecret?: string;
}

export type DownloadDescriptorResult =
  | {
      ok: true;
      memeId: string;
      format: SocialDownloadFormat;
      mimeType: string;
      filename: string;
      downloadUrl: string;
      contentDisposition: string;
      watermarkRequired: boolean;
      embeddedCredit: string | null;
      width?: number;
      height?: number;
      fileSizeBytes?: number;
      expiresAt?: number;
      headers: Record<string, string>;
    }
  | {
      ok: false;
      statusCode: 400 | 403 | 415;
      reason:
        | "download_disabled"
        | "private_unauthorized"
        | "animated_format_required"
        | "unsafe_asset_url"
        | "credit_required";
      message: string;
    };

/**
 * Builds a permission-checked download descriptor for `png`, `jpg`, `gif`,
 * or `webm`, enforcing privacy, download rights, animated compatibility,
 * and unstrippable credit requirements.
 */
export function buildDownloadDescriptor(
  input: BuildDownloadDescriptorInput,
): DownloadDescriptorResult {
  const isOwner = Boolean(input.isOwner);
  const visibility = input.visibility ?? "public";

  if (visibility === "private" && !isOwner) {
    return {
      ok: false,
      statusCode: 403,
      reason: "private_unauthorized",
      message: "Only the owner can download a private meme.",
    };
  }

  if (!input.permissions.allowDownload && !isOwner) {
    return {
      ok: false,
      statusCode: 403,
      reason: "download_disabled",
      message: "Downloads are disabled by this meme's remix permissions.",
    };
  }

  if (
    (input.format === "gif" || input.format === "webm") &&
    input.isAnimated === false
  ) {
    return {
      ok: false,
      statusCode: 415,
      reason: "animated_format_required",
      message: `Format "${input.format}" is only available for animated memes.`,
    };
  }

  if (!isSafeHttpUrl(input.assetUrl)) {
    return {
      ok: false,
      statusCode: 400,
      reason: "unsafe_asset_url",
      message: "Asset URL must be a valid http(s) URL.",
    };
  }

  const creditRequired =
    input.permissions.unstrippableCredit || input.permissions.requireAttribution;
  let embeddedCredit: string | null = null;
  if (input.attributionChain) {
    embeddedCredit = input.attributionChain.creditText;
  } else if (input.creditText !== undefined) {
    const trimmedCredit = input.creditText.trim();
    if (!trimmedCredit && input.permissions.unstrippableCredit) {
      return {
        ok: false,
        statusCode: 403,
        reason: "credit_required",
        message: "Unstrippable attribution credit text cannot be empty.",
      };
    }
    embeddedCredit = trimmedCredit || null;
  }

  const watermarkRequired = Boolean(
    input.permissions.unstrippableCredit && (embeddedCredit || creditRequired),
  );

  const parsedUrl = new URL(input.assetUrl);
  let expiresAt: number | undefined;
  if (input.signingSecret && input.signingSecret.trim().length > 0) {
    const now = Math.floor(input.nowEpochSeconds ?? Date.now() / 1000);
    const ttl = Math.max(30, Math.min(86_400, Math.floor(input.expiresInSeconds ?? 300)));
    expiresAt = now + ttl;
    parsedUrl.searchParams.set("dl", "1");
    parsedUrl.searchParams.set("fmt", input.format);
    parsedUrl.searchParams.set("exp", String(expiresAt));
    const sigPayload = `dl-v1|${input.memeId}|${input.format}|${expiresAt}|${embeddedCredit ?? ""}`;
    parsedUrl.searchParams.set("sig", hmacSha256Hex(input.signingSecret, sigPayload));
  }

  const baseName = sanitizeFilenameSlug(input.slug, input.memeId);
  const filename = `${baseName}.${input.format}`;
  const contentDisposition = `attachment; filename="${filename}"`;
  const mimeType = DOWNLOAD_MIME_TYPES[input.format];

  const headers: Record<string, string> = {
    "Content-Type": mimeType,
    "Content-Disposition": contentDisposition,
    "X-Content-Type-Options": "nosniff",
    "X-Meme-Watermark": watermarkRequired ? "required" : "optional",
    "Cache-Control": visibility === "private" ? "private, no-store" : "public, max-age=300",
  };
  if (embeddedCredit) {
    headers["X-Meme-Credit"] = sanitizeHeaderValue(embeddedCredit);
  }

  return {
    ok: true,
    memeId: input.memeId,
    format: input.format,
    mimeType,
    filename,
    downloadUrl: parsedUrl.toString(),
    contentDisposition,
    watermarkRequired,
    embeddedCredit,
    ...(input.width !== undefined ? { width: input.width } : {}),
    ...(input.height !== undefined ? { height: input.height } : {}),
    ...(input.fileSizeBytes !== undefined ? { fileSizeBytes: input.fileSizeBytes } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    headers,
  };
}

// ---------------------------------------------------------------------------
// 8. Web Share API Payload
// ---------------------------------------------------------------------------

export interface WebSharePayloadInput {
  url: string;
  title: string;
  text?: string;
  refCode?: string | null;
  hashtags?: readonly string[];
  maxTextLength?: number;
}

export interface WebSharePayload {
  title: string;
  text: string;
  url: string;
  canShareFiles: false;
}

/**
 * Builds a clean, sanitized Web Share API (`navigator.share`) payload.
 */
export function buildWebSharePayload(input: WebSharePayloadInput): WebSharePayload {
  const url =
    input.refCode !== undefined
      ? buildShareUrlWithRef(input.url, input.refCode)
      : assertSafeUrl(input.url, "url").toString();

  const title = truncateText(input.title || "Meme", 120);
  const tags = cleanHashtags(input.hashtags).map((t) => `#${t}`).join(" ");
  const rawText = [input.text?.trim() ?? "", tags].filter(Boolean).join(" ");
  const maxTextLength = Math.max(20, input.maxTextLength ?? 280);

  return {
    title,
    text: truncateText(rawText || title, maxTextLength),
    url,
    canShareFiles: false,
  };
}

// ---------------------------------------------------------------------------
// 9. Deterministic SVG QR Matrix Renderer (ISO/IEC 18004 Byte Mode, EC-L v1–v6)
// ---------------------------------------------------------------------------

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignPos: number | null;
  maxBytes: number;
}

const QR_VERSION_SPECS: readonly QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: 1, alignPos: null, maxBytes: 17 },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: 1, alignPos: 18, maxBytes: 32 },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: 1, alignPos: 22, maxBytes: 53 },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: 1, alignPos: 26, maxBytes: 78 },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: 1, alignPos: 30, maxBytes: 106 },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: 2, alignPos: 34, maxBytes: 134 },
] as const;

// GF(256) log/exp tables with primitive polynomial 0x11d.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(data.length + ecCount);
  rem.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = rem[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      rem[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return rem.slice(data.length);
}

function encodeQrCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (value: number, width: number) => {
    for (let i = width - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + 8-bit length (versions 1..9) + payload.
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }

  const maxBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  pushBits(0, terminatorLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    data[byteIdx++] = b;
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < spec.dataCodewords) {
    data[byteIdx++] = pads[padIdx & 1];
    padIdx += 1;
  }

  const blockSize = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = data.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }

  const total = spec.dataCodewords + spec.blocks * spec.ecPerBlock;
  const out = new Uint8Array(total);
  let outIdx = 0;
  for (let i = 0; i < blockSize; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) out[outIdx++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) out[outIdx++] = ecBlocks[b][i];
  }
  return out;
}

function computeFormatBits(mask: number): number {
  // EC Level L = 01 (bits 4..3), mask = 0..7 (bits 2..0)
  const data = (0b01 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((rem >>> bit) & 1) {
      rem ^= 0x537 << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function applyMaskPredicate(mask: number, r: number, c: number): boolean {
  switch (mask & 7) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function scoreQrPenalty(grid: boolean[][]): number {
  const n = grid.length;
  let penalty = 0;

  // Rule 1: horizontal & vertical runs of >= 5 same-color modules.
  for (let r = 0; r < n; r += 1) {
    let run = 1;
    for (let c = 1; c < n; c += 1) {
      if (grid[r][c] === grid[r][c - 1]) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let run = 1;
    for (let r = 1; r < n; r += 1) {
      if (grid[r][c] === grid[r - 1][c]) {
        run += 1;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 solid blocks.
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = grid[r][c];
      if (grid[r][c + 1] === v && grid[r + 1][c] === v && grid[r + 1][c + 1] === v) {
        penalty += 3;
      }
    }
  }

  // Rule 4: dark/light balance deviation from 50%.
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (grid[r][c]) dark += 1;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export interface ShareQrOptions {
  mask?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

export interface ShareQrMatrix {
  version: number;
  moduleCount: number;
  mask: number;
  dataBytes: number;
  modules: boolean[][];
}

/**
 * Computes a deterministic, ISO/IEC 18004-compliant QR code matrix (Byte mode,
 * EC Level L, Versions 1–6 up to 134 UTF-8 bytes).
 */
export function buildShareQrMatrix(
  data: string,
  options: ShareQrOptions = {},
): ShareQrMatrix {
  const value = data.trim();
  if (!value) {
    throw new Error("QR payload must be non-empty.");
  }
  const bytes = textEncoder.encode(value);
  const spec = QR_VERSION_SPECS.find((s) => bytes.length <= s.maxBytes);
  if (!spec) {
    throw new Error(
      `QR payload (${bytes.length} bytes) exceeds maximum supported length of 134 bytes. Use a short /m/:id URL.`,
    );
  }

  const size = spec.size;
  const baseModules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const reserved: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  const setFixed = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    baseModules[r][c] = dark;
    reserved[r][c] = true;
  };

  // Finder patterns + 1-module white separator.
  const placeFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFixed(top + r, left + c, inOuter && (onBorder || inCore));
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns.
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFixed(6, i, dark);
    setFixed(i, 6, dark);
  }

  // Single alignment pattern for versions 2..6.
  if (spec.alignPos !== null) {
    const center = spec.alignPos;
    for (let r = -2; r <= 2; r += 1) {
      for (let c = -2; c <= 2; c += 1) {
        const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
        setFixed(center + r, center + c, dark);
      }
    }
  }

  // Dark module + reserve format info cells.
  setFixed(4 * spec.version + 9, 8, true);
  for (let i = 0; i <= 8; i += 1) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = size - 8; i < size; i += 1) reserved[8][i] = true;
  for (let i = size - 7; i < size; i += 1) reserved[i][8] = true;

  // Data codewords placement (right-to-left 2-col zig-zag skipping col 6).
  const codewords = encodeQrCodewords(bytes, spec);
  const dataBits: boolean[] = [];
  for (let i = 0; i < codewords.length; i += 1) {
    for (let b = 7; b >= 0; b -= 1) {
      dataBits.push(((codewords[i] >>> b) & 1) === 1);
    }
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (let offset = 0; offset < 2; offset += 1) {
        const c = col - offset;
        if (reserved[row][c]) continue;
        baseModules[row][c] = bitIdx < dataBits.length ? dataBits[bitIdx] : false;
        bitIdx += 1;
      }
    }
    upward = !upward;
  }

  const writeFormatInfo = (grid: boolean[][], mask: number) => {
    const bits = computeFormatBits(mask);
    const getBit = (idx: number) => ((bits >>> idx) & 1) === 1;

    // Around top-left finder.
    for (let i = 0; i <= 5; i += 1) grid[8][i] = getBit(14 - i);
    grid[8][7] = getBit(8);
    grid[8][8] = getBit(7);
    grid[7][8] = getBit(6);
    for (let i = 0; i <= 5; i += 1) grid[5 - i][8] = getBit(5 - i);

    // Top-right & bottom-left copies.
    for (let i = 0; i <= 7; i += 1) grid[8][size - 1 - i] = getBit(i);
    for (let i = 0; i <= 6; i += 1) grid[size - 1 - i][8] = getBit(14 - i);
  };

  const buildCandidate = (mask: number): boolean[][] => {
    const grid = baseModules.map((row) => row.slice());
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!reserved[r][c] && applyMaskPredicate(mask, r, c)) {
          grid[r][c] = !grid[r][c];
        }
      }
    }
    writeFormatInfo(grid, mask);
    return grid;
  };

  if (options.mask !== undefined) {
    return {
      version: spec.version,
      moduleCount: size,
      mask: options.mask,
      dataBytes: bytes.length,
      modules: buildCandidate(options.mask),
    };
  }

  let bestMask = 0;
  let bestGrid = buildCandidate(0);
  let bestScore = scoreQrPenalty(bestGrid);
  for (let m = 1; m < 8; m += 1) {
    const grid = buildCandidate(m);
    const score = scoreQrPenalty(grid);
    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
      bestGrid = grid;
    }
  }

  return {
    version: spec.version,
    moduleCount: size,
    mask: bestMask,
    dataBytes: bytes.length,
    modules: bestGrid,
  };
}

export interface ShareQrSvgOptions extends ShareQrOptions {
  size?: number;
  margin?: number;
  foreground?: string;
  background?: string;
  title?: string;
}

/**
 * Renders a lightweight, deterministic, escaped SVG QR code matrix with a
 * single merged `<path>` element.
 */
export function buildShareQrSvg(
  data: string,
  options: ShareQrSvgOptions = {},
): string {
  const matrix = buildShareQrMatrix(data, { mask: options.mask });
  const margin = Math.max(0, Math.min(16, Math.round(options.margin ?? 4)));
  const viewBoxSize = matrix.moduleCount + margin * 2;
  const pixelSize = Math.max(64, Math.min(2048, Math.round(options.size ?? 256)));
  const foreground = sanitizeSvgColor(options.foreground ?? "#111827", "#111827");
  const background = sanitizeSvgColor(options.background ?? "#ffffff", "#ffffff");
  const title = (options.title ?? "Share QR code").trim() || "Share QR code";

  const pathParts: string[] = [];
  for (let r = 0; r < matrix.moduleCount; r += 1) {
    const row = matrix.modules[r];
    let c = 0;
    while (c < matrix.moduleCount) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      let end = c + 1;
      while (end < matrix.moduleCount && row[end]) {
        end += 1;
      }
      pathParts.push(`M${c + margin},${r + margin}h${end - c}v1h-${end - c}z`);
      c = end;
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" width="${pixelSize}" height="${pixelSize}" role="img" aria-label="${escapeHtml(title)}" shape-rendering="crispEdges">`,
    `<title>${escapeHtml(title)}</title>`,
    `<rect width="${viewBoxSize}" height="${viewBoxSize}" fill="${escapeHtml(background)}"/>`,
    `<path d="${pathParts.join("")}" fill="${escapeHtml(foreground)}"/>`,
    `</svg>`,
  ].join("");
}

// ---------------------------------------------------------------------------
// 10. Platform Share Intents (`x`, `reddit`, `whatsapp`, `discord`, `telegram`, `facebook`)
// ---------------------------------------------------------------------------

export interface PlatformShareIntentInput {
  url: string;
  caption: string;
  title?: string;
  hashtags?: readonly string[];
  refCode?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
}

export interface PlatformShareIntentLink {
  platform: PlatformShareIntent;
  label: string;
  href: string;
  text: string;
  delivery: "redirect" | "copy_payload";
}

/**
 * Builds platform share intent payloads for X, Reddit, WhatsApp, Discord,
 * Telegram, and Facebook — reusing `buildShareDestinations` from `./viral`.
 */
export function buildPlatformShareIntents(
  input: PlatformShareIntentInput,
): Record<PlatformShareIntent, PlatformShareIntentLink> {
  const hasUtm =
    Boolean(input.utmSource?.trim()) ||
    Boolean(input.utmMedium?.trim()) ||
    Boolean(input.utmCampaign?.trim());

  const targetUrl =
    input.refCode !== undefined || hasUtm
      ? buildShareUrlWithRef(input.url, input.refCode, {
          utmSource: input.utmSource,
          utmMedium: input.utmMedium,
          utmCampaign: input.utmCampaign,
        })
      : assertSafeUrl(input.url, "url").toString();

  const viral = buildShareDestinations({
    url: targetUrl,
    caption: input.caption,
    hashtags: input.hashtags,
    title: input.title,
  });

  const caption = input.caption.trim();
  const hashtags = cleanHashtags(input.hashtags);
  const hashtagString = hashtags.map((t) => `#${t}`).join(" ");
  const fullText = [caption, hashtagString].filter(Boolean).join(" ");
  const discordText = [fullText, targetUrl].filter(Boolean).join("\n");

  const telegramParams = new URLSearchParams({ url: targetUrl });
  if (fullText) telegramParams.set("text", fullText);

  const facebookParams = new URLSearchParams({ u: targetUrl });
  if (fullText) facebookParams.set("quote", fullText);

  return {
    x: {
      platform: "x",
      label: viral.x.label,
      href: viral.x.href,
      text: viral.x.text,
      delivery: "redirect",
    },
    reddit: {
      platform: "reddit",
      label: viral.reddit.label,
      href: viral.reddit.href,
      text: viral.reddit.text,
      delivery: "redirect",
    },
    whatsapp: {
      platform: "whatsapp",
      label: viral.whatsapp.label,
      href: viral.whatsapp.href,
      text: viral.whatsapp.text,
      delivery: "redirect",
    },
    discord: {
      platform: "discord",
      label: "Share on Discord",
      href: "https://discord.com/app",
      text: discordText,
      delivery: "copy_payload",
    },
    telegram: {
      platform: "telegram",
      label: "Share on Telegram",
      href: `https://t.me/share/url?${telegramParams.toString()}`,
      text: [fullText, targetUrl].filter(Boolean).join(" "),
      delivery: "redirect",
    },
    facebook: {
      platform: "facebook",
      label: "Share on Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?${facebookParams.toString()}`,
      text: [fullText, targetUrl].filter(Boolean).join(" "),
      delivery: "redirect",
    },
  };
}

// ---------------------------------------------------------------------------
// 11. Cookieless Referrer Share Analytics Aggregator
// ---------------------------------------------------------------------------

export type ShareAnalyticsEventType = "share_click" | "visit" | "remix" | "download";

export interface ShareAnalyticsEvent {
  memeId: string;
  event: ShareAnalyticsEventType;
  referrer?: string | null;
  utmSource?: string | null;
  refCode?: string | null;
  timestampIso: string;
}

export interface ShareChannelStats {
  channel: ShareAnalyticsChannel;
  shareClicks: number;
  visits: number;
  remixes: number;
  downloads: number;
  totalEvents: number;
  visitToRemixRate: number;
}

export interface ShareAnalyticsSummary {
  memeId: string | "all";
  windowStartIso: string | null;
  windowEndIso: string | null;
  totalEvents: number;
  totals: {
    shareClicks: number;
    visits: number;
    remixes: number;
    downloads: number;
  };
  byChannel: ShareChannelStats[];
  topRefCodes: Array<{ refCode: string; count: number }>;
  cookieless: true;
  piiStored: false;
}

function matchChannelToken(token: string): ShareAnalyticsChannel | null {
  const lower = token.toLowerCase();
  if (
    lower === "x" ||
    lower === "twitter" ||
    lower === "t.co" ||
    lower === "x.com" ||
    lower === "twitter.com" ||
    lower.endsWith(".twitter.com") ||
    lower.endsWith(".x.com")
  ) {
    return "x";
  }
  if (lower === "reddit" || lower === "redd.it" || lower === "reddit.com" || lower.endsWith(".reddit.com")) {
    return "reddit";
  }
  if (lower === "whatsapp" || lower === "wa.me" || lower === "whatsapp.com" || lower.endsWith(".whatsapp.com")) {
    return "whatsapp";
  }
  if (lower === "discord" || lower === "discord.gg" || lower === "discord.com" || lower.endsWith(".discord.com") || lower.endsWith("discordapp.com")) {
    return "discord";
  }
  if (lower === "telegram" || lower === "t.me" || lower === "telegram.org" || lower.endsWith(".telegram.org")) {
    return "telegram";
  }
  if (lower === "facebook" || lower === "fb" || lower === "fb.me" || lower === "fb.com" || lower === "facebook.com" || lower.endsWith(".facebook.com")) {
    return "facebook";
  }
  if (lower === "bluesky" || lower === "bsky" || lower === "bsky.app" || lower.endsWith(".bsky.app")) {
    return "bluesky";
  }
  if (lower === "email" || lower === "mail" || lower === "mailto") {
    return "email";
  }
  if (lower === "qr" || lower === "qrcode") {
    return "qr";
  }
  return null;
}

/**
 * Classifies a raw referrer URL or `utm_source` token into a coarse
 * cookieless channel without retaining URL paths, queries, or identifiers.
 */
export function classifyShareReferrer(
  referrer?: string | null,
  utmSource?: string | null,
): ShareAnalyticsChannel {
  const utm = utmSource?.trim();
  if (utm) {
    const matched = matchChannelToken(utm);
    if (matched) return matched;
  }

  const ref = referrer?.trim();
  if (!ref) return "direct";

  if (/^mailto:/i.test(ref)) return "email";

  let hostname: string;
  try {
    hostname = new URL(ref).hostname.toLowerCase();
  } catch {
    const matched = matchChannelToken(ref);
    return matched ?? "other";
  }

  if (!hostname) return "direct";
  return matchChannelToken(hostname) ?? "other";
}

export interface AggregateShareAnalyticsOptions {
  memeId?: string;
  sinceIso?: string;
  untilIso?: string;
  maxRefCodes?: number;
}

/**
 * Aggregates share/visit/remix/download events into coarse cookieless metrics
 * without storing cookies, IPs, user agents, or raw referrer URLs.
 */
export function aggregateCookielessShareAnalytics(
  events: readonly ShareAnalyticsEvent[],
  options: AggregateShareAnalyticsOptions = {},
): ShareAnalyticsSummary {
  const sinceMs = options.sinceIso ? Date.parse(options.sinceIso) : -Infinity;
  const untilMs = options.untilIso ? Date.parse(options.untilIso) : Infinity;
  const maxRefCodes = Math.max(1, Math.min(50, options.maxRefCodes ?? 10));

  const channelMap = new Map<ShareAnalyticsChannel, ShareChannelStats>();
  const refCounts = new Map<string, number>();
  const totals = { shareClicks: 0, visits: 0, remixes: 0, downloads: 0 };
  let totalEvents = 0;
  let minMs = Infinity;
  let maxMs = -Infinity;

  for (const event of events) {
    if (options.memeId && event.memeId !== options.memeId) continue;
    const ts = Date.parse(event.timestampIso);
    if (Number.isNaN(ts)) continue;
    if (ts < sinceMs || ts > untilMs) continue;

    if (ts < minMs) minMs = ts;
    if (ts > maxMs) maxMs = ts;

    const channel = classifyShareReferrer(event.referrer, event.utmSource);
    const stats = channelMap.get(channel) ?? {
      channel,
      shareClicks: 0,
      visits: 0,
      remixes: 0,
      downloads: 0,
      totalEvents: 0,
      visitToRemixRate: 0,
    };

    if (event.event === "share_click") {
      stats.shareClicks += 1;
      totals.shareClicks += 1;
    } else if (event.event === "visit") {
      stats.visits += 1;
      totals.visits += 1;
    } else if (event.event === "remix") {
      stats.remixes += 1;
      totals.remixes += 1;
    } else if (event.event === "download") {
      stats.downloads += 1;
      totals.downloads += 1;
    }
    stats.totalEvents += 1;
    totalEvents += 1;
    channelMap.set(channel, stats);

    const sanitizedRef = parseReferralCode(event.refCode);
    if (sanitizedRef) {
      refCounts.set(sanitizedRef, (refCounts.get(sanitizedRef) ?? 0) + 1);
    }
  }

  const byChannel = Array.from(channelMap.values())
    .map((stats) => ({
      ...stats,
      visitToRemixRate:
        stats.visits > 0
          ? Number((stats.remixes / stats.visits).toFixed(4))
          : 0,
    }))
    .sort((a, b) => b.totalEvents - a.totalEvents || a.channel.localeCompare(b.channel));

  const topRefCodes = Array.from(refCounts.entries())
    .map(([refCode, count]) => ({ refCode, count }))
    .sort((a, b) => b.count - a.count || a.refCode.localeCompare(b.refCode))
    .slice(0, maxRefCodes);

  return {
    memeId: options.memeId ?? "all",
    windowStartIso: Number.isFinite(minMs) ? new Date(minMs).toISOString() : null,
    windowEndIso: Number.isFinite(maxMs) ? new Date(maxMs).toISOString() : null,
    totalEvents,
    totals,
    byChannel,
    topRefCodes,
    cookieless: true,
    piiStored: false,
  };
}

// ---------------------------------------------------------------------------
// 12. Dead / Private / Rotated Share-Link Landing State Resolver
// ---------------------------------------------------------------------------

export type ShareLinkLandingKind =
  | "active"
  | "rotated"
  | "private"
  | "deleted"
  | "taken_down"
  | "expired"
  | "not_found"
  | "invalid";

export interface ShareLinkStateRecord {
  id: string;
  slug?: string;
  title?: string;
  status: "active" | "private" | "deleted" | "taken_down" | "rotated" | "expired";
  rotatedToId?: string;
  ownerId?: string;
  expiresAtIso?: string;
  takedownReason?: TakedownReason;
  suggestedAlternatives?: Array<{ id: string; slug: string; title: string }>;
}

export interface ShareLinkLandingAction {
  kind:
    | "redirect"
    | "view"
    | "request_access"
    | "sign_in"
    | "browse_templates"
    | "create_new"
    | "go_home";
  label: string;
  href: string;
}

export interface ShareLinkLandingState {
  kind: ShareLinkLandingKind;
  httpStatus: 200 | 301 | 400 | 401 | 403 | 404 | 410;
  robotsMeta: "index,follow" | "noindex,nofollow";
  title: string;
  heading: string;
  message: string;
  showRetry: boolean;
  canonicalRedirectPath: string | null;
  suggestedAlternatives: Array<{ id: string; slug: string; title: string }>;
  actions: ShareLinkLandingAction[];
  ogCard: SocialMetaResult;
}

/**
 * Resolves the safe landing page state (HTTP status, robots policy, actions,
 * escaped OG card) for active, rotated, private, expired, deleted, taken-down,
 * missing, or malformed share links.
 */
export function resolveShareLinkLandingState(input: {
  requestedId: string;
  record: ShareLinkStateRecord | null | undefined;
  viewerId?: string | null;
  isAuthenticated?: boolean;
  nowIso?: string;
  origin?: string;
  fallbackImageUrl?: string;
}): ShareLinkLandingState {
  const origin = normalizeOrigin(input.origin);
  const fallbackImage = input.fallbackImageUrl && isSafeHttpUrl(input.fallbackImageUrl)
    ? input.fallbackImageUrl
    : `${origin}/og/fallback.png`;
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const requestedId = input.requestedId.trim();

  const makeOg = (title: string, description: string, path: string): SocialMetaResult =>
    buildSocialCardMeta({
      title,
      description,
      pageUrl: `${origin}${path}`,
      imageUrl: fallbackImage,
      width: 1200,
      height: 630,
      cardType: "summary",
    });

  const baseBrowseActions: ShareLinkLandingAction[] = [
    { kind: "browse_templates", label: "Browse templates", href: "/templates" },
    { kind: "create_new", label: "Create a meme", href: "/create" },
    { kind: "go_home", label: "Go home", href: "/" },
  ];

  if (!isValidShortId(requestedId)) {
    const title = "Invalid share link";
    const message = "This share link is malformed and cannot be resolved.";
    return {
      kind: "invalid",
      httpStatus: 400,
      robotsMeta: "noindex,nofollow",
      title,
      heading: title,
      message,
      showRetry: false,
      canonicalRedirectPath: null,
      suggestedAlternatives: [],
      actions: baseBrowseActions,
      ogCard: makeOg(title, message, SHARE_SHORT_PATH_PREFIX),
    };
  }

  const shortPath = buildShortSharePath(requestedId);
  const record = input.record;

  if (!record) {
    const title = "Meme not found";
    const message = "This share link does not match any meme. It may have been mistyped or removed.";
    return {
      kind: "not_found",
      httpStatus: 404,
      robotsMeta: "noindex,nofollow",
      title,
      heading: title,
      message,
      showRetry: false,
      canonicalRedirectPath: null,
      suggestedAlternatives: [],
      actions: baseBrowseActions,
      ogCard: makeOg(title, message, shortPath),
    };
  }

  const alternatives = (record.suggestedAlternatives ?? []).slice(0, 6);

  if (
    record.status === "rotated" &&
    record.rotatedToId &&
    isValidShortId(record.rotatedToId) &&
    record.rotatedToId !== requestedId
  ) {
    const nextPath = buildShortSharePath(record.rotatedToId);
    const title = "Link moved";
    const message = "This share link was rotated to a new URL. Redirecting to the latest link.";
    return {
      kind: "rotated",
      httpStatus: 301,
      robotsMeta: "noindex,nofollow",
      title,
      heading: title,
      message,
      showRetry: false,
      canonicalRedirectPath: nextPath,
      suggestedAlternatives: alternatives,
      actions: [{ kind: "redirect", label: "Open updated link", href: nextPath }, ...baseBrowseActions.slice(0, 1)],
      ogCard: makeOg(title, message, nextPath),
    };
  }

  const isExpired =
    record.status === "expired" ||
    (record.expiresAtIso !== undefined &&
      !Number.isNaN(Date.parse(record.expiresAtIso)) &&
      Date.parse(record.expiresAtIso) <= nowMs);

  if (isExpired) {
    const title = "Share link expired";
    const message = "This share link has expired and is no longer active.";
    return {
      kind: "expired",
      httpStatus: 410,
      robotsMeta: "noindex,nofollow",
      title,
      heading: title,
      message,
      showRetry: false,
      canonicalRedirectPath: null,
      suggestedAlternatives: alternatives,
      actions: baseBrowseActions,
      ogCard: makeOg(title, message, shortPath),
    };
  }

  if (record.status === "deleted") {
    const title = "Meme deleted";
    const message = "The creator deleted this meme.";
    return {
      kind: "deleted",
      httpStatus: 410,
      robotsMeta: "noindex,nofollow",
      title,
      heading: title,
      message,
      showRetry: false,
      canonicalRedirectPath: null,
      suggestedAlternatives: alternatives,
      actions: baseBrowseActions,
      ogCard: makeOg(title, message, shortPath),
    };
  }

  if (record.status === "taken_down") {
    const title = "Meme unavailable";
    const message =
      record.takedownReason === "dmca"
        ? "This meme was removed following a copyright takedown notice."
        : "This meme was removed for violating platform policies.";
    return {
      kind: "taken_down",
      httpStatus: 410,
      robotsMeta: "noindex,nofollow",
      title,
      heading: title,
      message,
      showRetry: false,
      canonicalRedirectPath: null,
      suggestedAlternatives: alternatives,
      actions: baseBrowseActions,
      ogCard: makeOg(title, message, shortPath),
    };
  }

  if (record.status === "private") {
    const isOwner = Boolean(
      input.viewerId && record.ownerId && input.viewerId === record.ownerId,
    );
    if (!isOwner) {
      const authenticated = Boolean(input.isAuthenticated || input.viewerId);
      const title = "Private meme";
      const message = authenticated
        ? "You do not have permission to view this private meme."
        : "Sign in to check whether you have access to this private meme.";
      const actions: ShareLinkLandingAction[] = authenticated
        ? [
            { kind: "request_access", label: "Request access", href: `${shortPath}/request-access` },
            ...baseBrowseActions,
          ]
        : [
            { kind: "sign_in", label: "Sign in", href: `/login?next=${encodeURIComponent(shortPath)}` },
            ...baseBrowseActions,
          ];
      return {
        kind: "private",
        httpStatus: authenticated ? 403 : 401,
        robotsMeta: "noindex,nofollow",
        title,
        heading: title,
        message,
        showRetry: authenticated,
        canonicalRedirectPath: null,
        suggestedAlternatives: alternatives,
        actions,
        ogCard: makeOg(title, "This meme is private.", shortPath),
      };
    }

    const safeTitle = record.title?.trim() || "Private meme";
    return {
      kind: "active",
      httpStatus: 200,
      robotsMeta: "noindex,nofollow",
      title: safeTitle,
      heading: safeTitle,
      message: "Visible to you as the owner.",
      showRetry: false,
      canonicalRedirectPath: null,
      suggestedAlternatives: alternatives,
      actions: [{ kind: "view", label: "Open meme", href: shortPath }],
      ogCard: makeOg(safeTitle, "Private meme.", shortPath),
    };
  }

  const safeTitle = record.title?.trim() || "Shared meme";
  const viewPath = record.slug
    ? `/memes/${encodeURIComponent(sanitizeFilenameSlug(record.slug, record.id))}`
    : shortPath;
  return {
    kind: "active",
    httpStatus: 200,
    robotsMeta: "index,follow",
    title: safeTitle,
    heading: safeTitle,
    message: "Ready to view and remix.",
    showRetry: false,
    canonicalRedirectPath: null,
    suggestedAlternatives: alternatives,
    actions: [{ kind: "view", label: "View meme", href: viewPath }],
    ogCard: makeOg(safeTitle, "View and remix on meme.humza.website.", viewPath),
  };
}
