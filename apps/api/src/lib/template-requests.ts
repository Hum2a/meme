/**
 * Template Request & Vote Board primitives for @meme/api (PRJ-5184).
 *
 * Edge-safe with zero Node-only dependencies.
 */

export const TEMPLATE_REQUEST_STATUSES = [
  "open",
  "planned",
  "shipped",
  "declined",
] as const;

export type TemplateRequestStatus = (typeof TEMPLATE_REQUEST_STATUSES)[number];

const ALLOWED_STATUS_SET = new Set<string>(TEMPLATE_REQUEST_STATUSES);

export interface SubmitTemplateRequestInput {
  title: string;
  description: string;
  category: string;
  requestedBy: string;
}

export interface TemplateRequestRecord {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: string;
  requestedBy: string;
  status: TemplateRequestStatus;
  votes: number;
  createdAt: number;
  updatedAt: number;
  possibleDuplicate: boolean;
  duplicateOfIds: string[];
}

export interface ToggleVoteResult {
  voted: boolean;
  votes: number;
}

export interface ListTemplateRequestsFilter {
  category?: string;
  status?: TemplateRequestStatus;
}

export interface TemplateRequestBoardOptions {
  now?: () => number;
}

/**
 * Normalizes a template request title into a URL-safe slug.
 */
export function normalizeTemplateSlug(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

interface InternalTemplateRequest extends TemplateRequestRecord {
  seq: number;
  voters: Set<string>;
}

function toPublicRecord(
  entry: InternalTemplateRequest
): TemplateRequestRecord {
  return {
    id: entry.id,
    title: entry.title,
    slug: entry.slug,
    description: entry.description,
    category: entry.category,
    requestedBy: entry.requestedBy,
    status: entry.status,
    votes: entry.voters.size,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    possibleDuplicate: entry.possibleDuplicate,
    duplicateOfIds: [...entry.duplicateOfIds],
  };
}

export class InMemoryTemplateRequestBoard {
  private readonly now: () => number;
  private readonly requestsById = new Map<string, InternalTemplateRequest>();
  private nextSeq = 1;

  constructor(options: TemplateRequestBoardOptions = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Submits a new template request, normalizes its slug, and flags possible
   * duplicate titles against existing requests.
   */
  submit(input: SubmitTemplateRequestInput): TemplateRequestRecord {
    const title = input.title.trim();
    const description = input.description.trim();
    const category = input.category.trim();
    const requestedBy = input.requestedBy.trim();

    if (!title) {
      throw new Error("Template request title is required");
    }
    if (!description) {
      throw new Error("Template request description is required");
    }
    if (!category) {
      throw new Error("Template request category is required");
    }
    if (!requestedBy) {
      throw new Error("Template request requester is required");
    }

    const slug = normalizeTemplateSlug(title);
    if (!slug) {
      throw new Error(
        "Template request title must contain at least one alphanumeric character"
      );
    }

    const duplicateOfIds: string[] = [];
    for (const existing of this.requestsById.values()) {
      if (existing.slug === slug) {
        duplicateOfIds.push(existing.id);
      }
    }

    const seq = this.nextSeq++;
    const timestamp = this.now();
    const id = `treq_${seq}`;

    const entry: InternalTemplateRequest = {
      id,
      title,
      slug,
      description,
      category,
      requestedBy,
      status: "open",
      votes: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      possibleDuplicate: duplicateOfIds.length > 0,
      duplicateOfIds,
      seq,
      voters: new Set<string>(),
    };

    this.requestsById.set(id, entry);
    return toPublicRecord(entry);
  }

  /**
   * Idempotently toggles a voter's upvote on a template request.
   */
  toggleVote(requestId: string, voterId: string): ToggleVoteResult {
    const normalizedVoterId = voterId.trim();
    if (!normalizedVoterId) {
      throw new Error("Voter ID is required");
    }

    const entry = this.requestsById.get(requestId);
    if (!entry) {
      throw new Error(`Template request not found: ${requestId}`);
    }

    let voted: boolean;
    if (entry.voters.has(normalizedVoterId)) {
      entry.voters.delete(normalizedVoterId);
      voted = false;
    } else {
      entry.voters.add(normalizedVoterId);
      voted = true;
    }

    entry.votes = entry.voters.size;
    entry.updatedAt = this.now();

    return { voted, votes: entry.votes };
  }

  /**
   * Lists template requests sorted descending by vote count, then newest.
   */
  listRanked(
    filter: ListTemplateRequestsFilter = {}
  ): TemplateRequestRecord[] {
    const categoryFilter = filter.category?.trim().toLowerCase();
    const statusFilter = filter.status;

    if (statusFilter !== undefined && !ALLOWED_STATUS_SET.has(statusFilter)) {
      throw new Error(`Invalid status: ${String(statusFilter)}`);
    }

    const entries: InternalTemplateRequest[] = [];
    for (const entry of this.requestsById.values()) {
      if (categoryFilter && entry.category.toLowerCase() !== categoryFilter) {
        continue;
      }
      if (statusFilter && entry.status !== statusFilter) {
        continue;
      }
      entries.push(entry);
    }

    entries.sort((a, b) => {
      const voteDiff = b.voters.size - a.voters.size;
      if (voteDiff !== 0) return voteDiff;
      const timeDiff = b.createdAt - a.createdAt;
      if (timeDiff !== 0) return timeDiff;
      return b.seq - a.seq;
    });

    return entries.map(toPublicRecord);
  }

  /**
   * Updates the workflow status of a template request.
   */
  updateStatus(
    requestId: string,
    status: TemplateRequestStatus
  ): TemplateRequestRecord {
    if (!ALLOWED_STATUS_SET.has(status)) {
      throw new Error(`Invalid status: ${String(status)}`);
    }

    const entry = this.requestsById.get(requestId);
    if (!entry) {
      throw new Error(`Template request not found: ${requestId}`);
    }

    entry.status = status;
    entry.updatedAt = this.now();
    return toPublicRecord(entry);
  }
}
