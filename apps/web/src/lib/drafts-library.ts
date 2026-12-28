export interface DraftVersion<TData = unknown> {
  id: string;
  label: string;
  createdAtMs: number;
  pinned: boolean;
  data: TData;
}

export interface DraftRecord<TData = unknown> {
  id: string;
  title: string;
  templateId: string;
  data: TData;
  createdAtMs: number;
  updatedAtMs: number;
  pinned: boolean;
  versions: DraftVersion<TData>[];
  recovered: boolean;
}

export interface CreateDraftInput<TData = unknown> {
  id?: string;
  title?: string;
  templateId: string;
  data: TData;
  pinned?: boolean;
  recovered?: boolean;
}

export interface InMemoryDraftsLibraryOptions {
  /** Optional clock override for deterministic tests. */
  now?: () => number;
  /** Optional ID generator override for deterministic tests. */
  idGenerator?: () => string;
}

export interface QuotaDraftLike {
  id: string;
  updatedAtMs: number;
  pinned?: boolean;
  versions?: readonly { pinned?: boolean }[];
}

export interface DraftQuotaResult<T extends QuotaDraftLike = QuotaDraftLike> {
  kept: T[];
  evicted: T[];
  totalBytes: number;
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function createDefaultIdGenerator(): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `draft-${counter}`;
  };
}

function estimateJsonBytes(value: unknown): number {
  const serialized = JSON.stringify(value) ?? "";
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(serialized).byteLength;
  }
  return serialized.length * 2;
}

function isPinnedDraft(draft: QuotaDraftLike): boolean {
  if (draft.pinned === true) {
    return true;
  }
  return Array.isArray(draft.versions) && draft.versions.some((version) => version?.pinned === true);
}

/**
 * In-memory drafts library supporting CRUD, isolated duplication,
 * named snapshots, and version pinning.
 */
export class InMemoryDraftsLibrary<TData = unknown> {
  private readonly now: () => number;
  private readonly generateId: () => string;
  private readonly drafts = new Map<string, DraftRecord<TData>>();

  constructor(options: InMemoryDraftsLibraryOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.generateId = options.idGenerator ?? createDefaultIdGenerator();
  }

  get size(): number {
    return this.drafts.size;
  }

  create(input: CreateDraftInput<TData>): DraftRecord<TData> {
    const timestamp = this.now();
    const id = input.id?.trim() || this.generateId();
    const title = input.title?.trim() || "Untitled Draft";

    const draft: DraftRecord<TData> = {
      id,
      title,
      templateId: input.templateId,
      data: deepClone(input.data),
      createdAtMs: timestamp,
      updatedAtMs: timestamp,
      pinned: input.pinned ?? false,
      versions: [],
      recovered: input.recovered ?? false,
    };

    this.drafts.set(draft.id, draft);
    return deepClone(draft);
  }

  /** Return all drafts sorted by `updatedAtMs` descending. */
  list(): DraftRecord<TData>[] {
    return Array.from(this.drafts.values())
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs || b.createdAtMs - a.createdAtMs)
      .map((draft) => deepClone(draft));
  }

  get(draftId: string): DraftRecord<TData> | null {
    const draft = this.drafts.get(draftId);
    return draft ? deepClone(draft) : null;
  }

  rename(draftId: string, title: string): DraftRecord<TData> | null {
    const draft = this.drafts.get(draftId);
    if (!draft) {
      return null;
    }

    const trimmed = title.trim();
    if (trimmed.length > 0) {
      draft.title = trimmed;
    }
    draft.updatedAtMs = this.now();
    return deepClone(draft);
  }

  /** Create a completely isolated copy of an existing draft with new IDs. */
  duplicate(draftId: string): DraftRecord<TData> | null {
    const source = this.drafts.get(draftId);
    if (!source) {
      return null;
    }

    const timestamp = this.now();
    const copy: DraftRecord<TData> = {
      id: this.generateId(),
      title: `${source.title} (Copy)`,
      templateId: source.templateId,
      data: deepClone(source.data),
      createdAtMs: timestamp,
      updatedAtMs: timestamp,
      pinned: false,
      versions: source.versions.map((version) => ({
        id: this.generateId(),
        label: version.label,
        createdAtMs: version.createdAtMs,
        pinned: false,
        data: deepClone(version.data),
      })),
      recovered: false,
    };

    this.drafts.set(copy.id, copy);
    return deepClone(copy);
  }

  delete(draftId: string): boolean {
    return this.drafts.delete(draftId);
  }

  /** Save a deep-cloned named snapshot of the draft's current data. */
  saveNamedSnapshot(draftId: string, label: string): DraftVersion<TData> | null {
    const draft = this.drafts.get(draftId);
    if (!draft) {
      return null;
    }

    const timestamp = this.now();
    const version: DraftVersion<TData> = {
      id: this.generateId(),
      label: label.trim() || "Snapshot",
      createdAtMs: timestamp,
      pinned: false,
      data: deepClone(draft.data),
    };

    draft.versions.push(version);
    draft.updatedAtMs = timestamp;
    return deepClone(version);
  }

  /** Pin a saved version and protect its parent draft from quota eviction. */
  pinVersion(draftId: string, versionId: string): DraftRecord<TData> | null {
    const draft = this.drafts.get(draftId);
    if (!draft) {
      return null;
    }

    const version = draft.versions.find((entry) => entry.id === versionId);
    if (!version) {
      return null;
    }

    version.pinned = true;
    draft.pinned = true;
    draft.updatedAtMs = this.now();
    return deepClone(draft);
  }
}

/**
 * Enforce draft count and total serialized byte quotas by evicting the oldest
 * non-pinned drafts first. Pinned drafts (or drafts containing any pinned version)
 * are always preserved.
 */
export function enforceDraftQuota<T extends QuotaDraftLike>(
  drafts: readonly T[],
  maxCount = 25,
  maxTotalBytes = 4_000_000,
): DraftQuotaResult<T> {
  const safeMaxCount = Math.max(0, Math.floor(maxCount));
  const safeMaxBytes = Math.max(0, Math.floor(maxTotalBytes));

  const entries = drafts.map((draft) => ({
    draft,
    bytes: estimateJsonBytes(draft),
    pinned: isPinnedDraft(draft),
  }));

  let totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  const evictedIds = new Set<string>();
  const evicted: T[] = [];

  if (entries.length > safeMaxCount || totalBytes > safeMaxBytes) {
    const candidates = entries
      .filter((entry) => !entry.pinned)
      .sort((a, b) => a.draft.updatedAtMs - b.draft.updatedAtMs);

    let remainingCount = entries.length;
    for (const candidate of candidates) {
      if (remainingCount <= safeMaxCount && totalBytes <= safeMaxBytes) {
        break;
      }
      evictedIds.add(candidate.draft.id);
      evicted.push(candidate.draft);
      remainingCount -= 1;
      totalBytes -= candidate.bytes;
    }
  }

  const kept = entries
    .filter((entry) => !evictedIds.has(entry.draft.id))
    .map((entry) => entry.draft)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  return {
    kept,
    evicted,
    totalBytes,
  };
}

function buildRecoveryStub<TData>(
  fallbackTemplateId: string,
  timestamp: number,
): DraftRecord<TData> {
  return {
    id: `recovered-${timestamp}`,
    title: "Recovered Draft",
    templateId: fallbackTemplateId,
    data: {} as TData,
    createdAtMs: timestamp,
    updatedAtMs: timestamp,
    pinned: false,
    versions: [],
    recovered: true,
  };
}

/**
 * Safely parse a serialized draft JSON string.
 * When the input is missing, malformed, or lacks a valid `templateId`, returns
 * a clean recovery stub marked with `recovered: true`.
 */
export function recoverCorruptedDraft<TData = Record<string, unknown>>(
  rawJson: string | null | undefined,
  fallbackTemplateId: string,
  now: () => number = () => Date.now(),
): DraftRecord<TData> {
  const timestamp = now();
  if (typeof rawJson !== "string" || rawJson.trim().length === 0) {
    return buildRecoveryStub<TData>(fallbackTemplateId, timestamp);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return buildRecoveryStub<TData>(fallbackTemplateId, timestamp);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return buildRecoveryStub<TData>(fallbackTemplateId, timestamp);
  }

  const candidate = parsed as Record<string, unknown>;
  if (
    typeof candidate.templateId !== "string" ||
    candidate.templateId.trim().length === 0
  ) {
    return buildRecoveryStub<TData>(fallbackTemplateId, timestamp);
  }

  const createdAtMs =
    typeof candidate.createdAtMs === "number" && Number.isFinite(candidate.createdAtMs)
      ? candidate.createdAtMs
      : timestamp;
  const updatedAtMs =
    typeof candidate.updatedAtMs === "number" && Number.isFinite(candidate.updatedAtMs)
      ? candidate.updatedAtMs
      : createdAtMs;

  const versions = Array.isArray(candidate.versions)
    ? (deepClone(candidate.versions) as DraftVersion<TData>[])
    : [];

  const data =
    "data" in candidate && candidate.data !== undefined
      ? (deepClone(candidate.data) as TData)
      : ({} as TData);

  return {
    id:
      typeof candidate.id === "string" && candidate.id.trim().length > 0
        ? candidate.id
        : `draft-${timestamp}`,
    title:
      typeof candidate.title === "string" && candidate.title.trim().length > 0
        ? candidate.title
        : "Untitled Draft",
    templateId: candidate.templateId,
    data,
    createdAtMs,
    updatedAtMs,
    pinned: candidate.pinned === true,
    versions,
    recovered: false,
  };
}
