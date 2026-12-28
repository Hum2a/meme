/**
 * Edge-safe feature flag system with kill switches for @meme/api (PRJ-4368).
 *
 * Designed behind the `FeatureFlagStore` interface so the v1 in-memory store
 * can be backed by Cloudflare D1, KV, or a dedicated config service later
 * without changing route handlers.
 */

export type FeatureFlagKey =
  | "ai_generation_enabled"
  | "instagram_auto_post_enabled"
  | "anonymous_export_enabled"
  | "public_gallery_enabled"
  | "byo_uploads_enabled"
  | "mcp_server_enabled";

export interface FeatureFlagDefinition {
  key: string;
  enabled: boolean;
  description: string;
  killSwitch: boolean;
  updatedAt: string;
}

export interface FeatureFlagAuditEntry {
  key: string;
  previousEnabled: boolean;
  nextEnabled: boolean;
  actor: string;
  updatedAt: string;
}

export type FeatureFlagAuditCallback = (entry: FeatureFlagAuditEntry) => void;

export interface FeatureFlagStore {
  list(): FeatureFlagDefinition[];
  get(key: string): FeatureFlagDefinition | undefined;
  isEnabled(key: string): boolean;
  setFlag(key: string, enabled: boolean, actor: string): FeatureFlagDefinition;
}

const DEFAULT_FLAG_SEED: ReadonlyArray<Omit<FeatureFlagDefinition, "updatedAt">> = [
  {
    key: "ai_generation_enabled",
    enabled: false,
    description: "Allow paid AI image/caption generation endpoints ($0 cap by default).",
    killSwitch: true,
  },
  {
    key: "instagram_auto_post_enabled",
    enabled: false,
    description: "Allow automated Instagram publishing beyond dry-run packages.",
    killSwitch: true,
  },
  {
    key: "anonymous_export_enabled",
    enabled: true,
    description: "Allow anonymous users to export rendered memes with zero login.",
    killSwitch: true,
  },
  {
    key: "public_gallery_enabled",
    enabled: true,
    description: "Expose public gallery listing endpoints.",
    killSwitch: true,
  },
  {
    key: "byo_uploads_enabled",
    enabled: true,
    description: "Allow bring-your-own image uploads into the meme editor.",
    killSwitch: true,
  },
  {
    key: "mcp_server_enabled",
    enabled: true,
    description: "Enable JSON-RPC 2.0 MCP server endpoint for AI agents.",
    killSwitch: true,
  },
];

export function createDefaultFeatureFlags(nowIso = new Date().toISOString()): FeatureFlagDefinition[] {
  return DEFAULT_FLAG_SEED.map((flag) => ({
    ...flag,
    updatedAt: nowIso,
  }));
}

export interface InMemoryFeatureFlagStoreOptions {
  initialFlags?: ReadonlyArray<FeatureFlagDefinition>;
  onAudit?: FeatureFlagAuditCallback;
  now?: () => string;
}

export class InMemoryFeatureFlagStore implements FeatureFlagStore {
  private readonly flags = new Map<string, FeatureFlagDefinition>();
  private readonly onAudit?: FeatureFlagAuditCallback;
  private readonly now: () => string;

  constructor(options: InMemoryFeatureFlagStoreOptions = {}) {
    this.onAudit = options.onAudit;
    this.now = options.now ?? (() => new Date().toISOString());

    const seed = options.initialFlags ?? createDefaultFeatureFlags(this.now());
    for (const flag of seed) {
      this.flags.set(flag.key, { ...flag });
    }
  }

  list(): FeatureFlagDefinition[] {
    return Array.from(this.flags.values(), (flag) => ({ ...flag }));
  }

  get(key: string): FeatureFlagDefinition | undefined {
    const flag = this.flags.get(key);
    return flag ? { ...flag } : undefined;
  }

  isEnabled(key: string): boolean {
    return this.flags.get(key)?.enabled ?? false;
  }

  setFlag(key: string, enabled: boolean, actor: string): FeatureFlagDefinition {
    const existing = this.flags.get(key);
    if (!existing) {
      throw new Error(`Unknown feature flag: ${key}`);
    }

    const updatedAt = this.now();
    const previousEnabled = existing.enabled;
    const updated: FeatureFlagDefinition = {
      ...existing,
      enabled,
      updatedAt,
    };
    this.flags.set(key, updated);

    if (this.onAudit) {
      this.onAudit({
        key,
        previousEnabled,
        nextEnabled: enabled,
        actor,
        updatedAt,
      });
    }

    return { ...updated };
  }
}

export function buildPublicFlagsResponse(store: FeatureFlagStore): {
  flags: Record<string, boolean>;
  definitions: FeatureFlagDefinition[];
  updatedAt: string;
} {
  const definitions = store.list();
  const flags: Record<string, boolean> = {};
  let latest = "";
  for (const def of definitions) {
    flags[def.key] = def.enabled;
    if (def.updatedAt > latest) latest = def.updatedAt;
  }
  return {
    flags,
    definitions,
    updatedAt: latest || new Date().toISOString(),
  };
}
