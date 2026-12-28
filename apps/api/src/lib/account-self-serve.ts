/**
 * Account and data self-serve helpers for @meme/api (PRJ-5282):
 * GDPR-style user data export (with recursive secret stripping) and
 * ordered D1 + R2 account deletion cascade planning.
 */

export const SENSITIVE_EXPORT_FIELDS = new Set([
  "password_hash",
  "passwordHash",
  "key_hash",
  "tokenHash",
  "secret",
]);

export interface BuildUserDataExportInput<
  TUser extends Record<string, unknown> = Record<string, unknown>,
  TMeme extends Record<string, unknown> = Record<string, unknown>,
  TApiKey extends Record<string, unknown> = Record<string, unknown>,
  TQueueItem extends Record<string, unknown> = Record<string, unknown>,
> {
  user: TUser;
  memes: TMeme[];
  apiKeys: TApiKey[];
  queueItems: TQueueItem[];
  exportedAt?: string;
}

export interface UserDataExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  user: Record<string, unknown>;
  memes: Record<string, unknown>[];
  apiKeys: Record<string, unknown>[];
  queueItems: Record<string, unknown>[];
  counts: {
    memes: number;
    apiKeys: number;
    queueItems: number;
  };
}

export function stripSensitiveFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveFields(item)) as unknown as T;
  }

  if (value !== null && typeof value === "object") {
    if (value instanceof Date) {
      return new Date(value.getTime()) as unknown as T;
    }

    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_EXPORT_FIELDS.has(key)) {
        continue;
      }
      result[key] = stripSensitiveFields(entry);
    }
    return result as T;
  }

  return value;
}

export function buildUserDataExport<
  TUser extends Record<string, unknown> = Record<string, unknown>,
  TMeme extends Record<string, unknown> = Record<string, unknown>,
  TApiKey extends Record<string, unknown> = Record<string, unknown>,
  TQueueItem extends Record<string, unknown> = Record<string, unknown>,
>(input: BuildUserDataExportInput<TUser, TMeme, TApiKey, TQueueItem>): UserDataExportBundle {
  const user = stripSensitiveFields(input.user) as Record<string, unknown>;
  const memes = input.memes.map((meme) => stripSensitiveFields(meme) as Record<string, unknown>);
  const apiKeys = input.apiKeys.map((key) => stripSensitiveFields(key) as Record<string, unknown>);
  const queueItems = input.queueItems.map(
    (item) => stripSensitiveFields(item) as Record<string, unknown>
  );

  return {
    schemaVersion: 1,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    user,
    memes,
    apiKeys,
    queueItems,
    counts: {
      memes: memes.length,
      apiKeys: apiKeys.length,
      queueItems: queueItems.length,
    },
  };
}

export type AccountDeletionTable = "sessions" | "api_keys" | "memes" | "users";

export interface AccountDeletionD1Step {
  order: number;
  table: AccountDeletionTable;
  keyColumn: "user_id" | "id";
  keyValue: string;
  estimatedRows: number;
}

export interface PlanAccountDeletionInput {
  userId: string;
  confirmText: string;
  memeSlugs: string[];
  sessionCount: number;
  apiKeyCount: number;
}

export interface AccountDeletionPlan {
  userId: string;
  d1Steps: AccountDeletionD1Step[];
  r2Keys: string[];
  totals: {
    d1Rows: number;
    r2Objects: number;
  };
}

export type PlanAccountDeletionResult =
  | { ok: true; plan: AccountDeletionPlan }
  | { ok: false; error: "invalid_user_id"; message: string }
  | { ok: false; error: "confirmation_required"; message: string };

export function planAccountDeletion(
  input: PlanAccountDeletionInput
): PlanAccountDeletionResult {
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  if (!userId) {
    return {
      ok: false,
      error: "invalid_user_id",
      message: "A non-empty userId is required to plan account deletion.",
    };
  }

  if (input.confirmText !== "DELETE") {
    return {
      ok: false,
      error: "confirmation_required",
      message: 'Confirmation text must be exactly "DELETE" to delete an account.',
    };
  }

  const normalizedSlugs: string[] = [];
  const seen = new Set<string>();
  for (const rawSlug of input.memeSlugs) {
    const slug = typeof rawSlug === "string" ? rawSlug.trim() : "";
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    normalizedSlugs.push(slug);
  }

  const sessionCount = Math.max(0, Math.floor(Number.isFinite(input.sessionCount) ? input.sessionCount : 0));
  const apiKeyCount = Math.max(0, Math.floor(Number.isFinite(input.apiKeyCount) ? input.apiKeyCount : 0));
  const memeCount = normalizedSlugs.length;

  const d1Steps: AccountDeletionD1Step[] = [
    {
      order: 1,
      table: "sessions",
      keyColumn: "user_id",
      keyValue: userId,
      estimatedRows: sessionCount,
    },
    {
      order: 2,
      table: "api_keys",
      keyColumn: "user_id",
      keyValue: userId,
      estimatedRows: apiKeyCount,
    },
    {
      order: 3,
      table: "memes",
      keyColumn: "user_id",
      keyValue: userId,
      estimatedRows: memeCount,
    },
    {
      order: 4,
      table: "users",
      keyColumn: "id",
      keyValue: userId,
      estimatedRows: 1,
    },
  ];

  const r2Keys = normalizedSlugs.map((slug) => `memes/${slug}.png`);

  return {
    ok: true,
    plan: {
      userId,
      d1Steps,
      r2Keys,
      totals: {
        d1Rows: sessionCount + apiKeyCount + memeCount + 1,
        r2Objects: r2Keys.length,
      },
    },
  };
}
