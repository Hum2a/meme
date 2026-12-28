export interface SearchableItem {
  id: string;
  title: string;
  caption: string;
  tags: string[];
  author: string;
  templateId?: string;
  format?: string;
  likes: number;
  createdAtIso: string;
}

export interface SearchFilterOptions {
  query: string;
  author?: string;
  templateId?: string;
  format?: string;
  minLikes?: number;
  afterIso?: string;
  beforeIso?: string;
}

export interface ZeroResultQueryStat {
  query: string;
  count: number;
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function parseTimestamp(iso: string | undefined): number | undefined {
  if (!iso) {
    return undefined;
  }
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Case-insensitive substring and token search across title, caption, and tags,
 * combined with optional author, templateId, format, minLikes, and ISO date-range filters.
 */
export function searchItems<T extends SearchableItem>(
  items: readonly T[],
  options: SearchFilterOptions,
): T[] {
  const normalizedQuery = normalizeText(options.query);
  const tokens = normalizedQuery ? normalizedQuery.split(" ") : [];

  const authorFilter = options.author?.trim().toLowerCase() || undefined;
  const templateFilter = options.templateId?.trim() || undefined;
  const formatFilter = options.format?.trim().toLowerCase() || undefined;
  const minLikesFilter =
    typeof options.minLikes === "number" && Number.isFinite(options.minLikes)
      ? options.minLikes
      : undefined;
  const afterMs = parseTimestamp(options.afterIso);
  const beforeMs = parseTimestamp(options.beforeIso);

  const scored: Array<{ item: T; score: number; index: number }> = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];

    if (authorFilter && item.author.trim().toLowerCase() !== authorFilter) {
      continue;
    }

    if (templateFilter && item.templateId?.trim() !== templateFilter) {
      continue;
    }

    if (formatFilter && item.format?.trim().toLowerCase() !== formatFilter) {
      continue;
    }

    if (minLikesFilter !== undefined && item.likes < minLikesFilter) {
      continue;
    }

    if (afterMs !== undefined || beforeMs !== undefined) {
      const itemMs = parseTimestamp(item.createdAtIso);
      if (itemMs === undefined) {
        continue;
      }
      if (afterMs !== undefined && itemMs < afterMs) {
        continue;
      }
      if (beforeMs !== undefined && itemMs > beforeMs) {
        continue;
      }
    }

    if (tokens.length === 0) {
      scored.push({ item, score: 0, index: i });
      continue;
    }

    const titleLower = item.title.toLowerCase();
    const captionLower = item.caption.toLowerCase();
    const tagsLower = item.tags.map((tag) => tag.toLowerCase());
    const haystack = `${titleLower} ${captionLower} ${tagsLower.join(" ")}`;

    const matchesSubstring =
      titleLower.includes(normalizedQuery) ||
      captionLower.includes(normalizedQuery) ||
      tagsLower.some((tag) => tag.includes(normalizedQuery));
    const matchesAllTokens = tokens.every((token) => haystack.includes(token));

    if (!matchesSubstring && !matchesAllTokens) {
      continue;
    }

    let score = 0;
    if (titleLower.includes(normalizedQuery)) {
      score += 4;
    }
    if (tagsLower.some((tag) => tag === normalizedQuery)) {
      score += 3;
    } else if (tagsLower.some((tag) => tag.includes(normalizedQuery))) {
      score += 2;
    }
    if (captionLower.includes(normalizedQuery)) {
      score += 1;
    }

    scored.push({ item, score, index: i });
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}

/**
 * Returns ranked unique tag and title suggestions starting with `prefix`.
 * Candidates are ranked by occurrence frequency descending, then exact prefix match,
 * then shorter length, then lexicographical order.
 */
export function buildSearchSuggestions(
  items: readonly Pick<SearchableItem, "title" | "tags">[],
  prefix: string,
  limit = 6,
): string[] {
  const normalizedPrefix = normalizeText(prefix);
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 6;

  if (!normalizedPrefix || safeLimit === 0) {
    return [];
  }

  const stats = new Map<string, { value: string; count: number }>();

  const record = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return;
    }
    const key = trimmed.toLowerCase();
    if (!key.startsWith(normalizedPrefix)) {
      return;
    }
    const existing = stats.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      stats.set(key, { value: trimmed, count: 1 });
    }
  };

  for (const item of items) {
    for (const tag of item.tags) {
      record(tag);
    }
    record(item.title);
  }

  return Array.from(stats.entries())
    .sort(([keyA, a], [keyB, b]) => {
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      const exactA = keyA === normalizedPrefix ? 1 : 0;
      const exactB = keyB === normalizedPrefix ? 1 : 0;
      if (exactB !== exactA) {
        return exactB - exactA;
      }
      if (keyA.length !== keyB.length) {
        return keyA.length - keyB.length;
      }
      return keyA.localeCompare(keyB);
    })
    .slice(0, safeLimit)
    .map(([, entry]) => entry.value);
}

/**
 * Aggregates zero-result queries sorted descending by frequency so template demand is visible.
 * Whitespace and casing are normalized before counting; empty queries are ignored.
 */
export function trackZeroResultQueries(queries: readonly string[]): ZeroResultQueryStat[] {
  const counts = new Map<string, number>();

  for (const raw of queries) {
    const normalized = normalizeText(raw);
    if (!normalized) {
      continue;
    }
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([query, count]) => ({ query, count }))
    .sort((a, b) => b.count - a.count || a.query.localeCompare(b.query));
}
