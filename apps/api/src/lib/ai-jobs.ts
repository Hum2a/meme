/**
 * AI job queue, lane priority ordering, prompt deduplication cache,
 * paid-job approval gate, and provider fallback chain for @meme/api
 * (PRJ-4755, PRJ-4756, PRJ-4758, PRJ-4765, PRJ-4766).
 */

export type AiJobLane = "interactive" | "agent" | "batch";

export const AI_JOB_LANE_PRIORITY: Record<AiJobLane, number> = {
  interactive: 0,
  agent: 1,
  batch: 2,
};

export interface PromptCacheKeyInput {
  kind: string;
  prompt: string;
  templateId?: string;
}

export type AiJobStatus = "queued" | "running" | "completed" | "failed";

export interface AiJob {
  id: string;
  seq: number;
  kind: string;
  prompt: string;
  templateId?: string;
  lane: AiJobLane;
  costUsd: number;
  cacheKey: string;
  status: AiJobStatus;
  enqueuedAt: string;
}

export interface EnqueueAiJobInput {
  kind: string;
  prompt: string;
  templateId?: string;
  lane: AiJobLane;
  costUsd?: number;
  approvalConfirmed?: boolean;
}

export type EnqueueAiJobResult<T = unknown> =
  | {
      ok: true;
      deduped: true;
      cacheKey: string;
      result: T;
    }
  | {
      ok: true;
      deduped: false;
      cacheKey: string;
      job: AiJob;
    }
  | {
      ok: false;
      error: "approval_required";
      cacheKey: string;
      estimatedCostUsd: number;
      message: string;
    };

function normalizePart(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Computes a deterministic cache key for an AI prompt request.
 * Normalizes leading/trailing/internal whitespace and letter casing so
 * semantically identical prompts hit the deduplication cache.
 */
export function computePromptCacheKey(input: PromptCacheKeyInput): string {
  const kind = normalizePart(input.kind);
  const prompt = normalizePart(input.prompt);
  const templateId = input.templateId ? normalizePart(input.templateId) : "none";
  const canonical = `${kind}|${templateId}|${prompt}`;
  const digest = `${fnv1a32(canonical, 0x811c9dc5)}${fnv1a32(canonical, 0x9e3779b1)}`;
  return `ai:${kind}:${templateId}:${digest}`;
}

export class InMemoryAiJobQueue<TResult = unknown> {
  private readonly pending: AiJob[] = [];
  private readonly jobsById = new Map<string, AiJob>();
  private readonly cache = new Map<string, TResult>();
  private seq = 0;

  /**
   * Enqueues an AI job if it passes the paid-job approval gate and is not
   * already present in the prompt deduplication cache.
   */
  enqueue(input: EnqueueAiJobInput): EnqueueAiJobResult<TResult> {
    const costUsd = input.costUsd ?? 0;
    const cacheKey = computePromptCacheKey({
      kind: input.kind,
      prompt: input.prompt,
      templateId: input.templateId,
    });

    if (costUsd > 0 && !input.approvalConfirmed) {
      return {
        ok: false,
        error: "approval_required",
        cacheKey,
        estimatedCostUsd: costUsd,
        message: `Paid AI job (${costUsd.toFixed(4)} USD) requires explicit approvalConfirmed: true.`,
      };
    }

    if (this.cache.has(cacheKey)) {
      return {
        ok: true,
        deduped: true,
        cacheKey,
        result: this.cache.get(cacheKey) as TResult,
      };
    }

    this.seq += 1;
    const job: AiJob = {
      id: `aijob_${this.seq}`,
      seq: this.seq,
      kind: input.kind,
      prompt: input.prompt,
      ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
      lane: input.lane,
      costUsd,
      cacheKey,
      status: "queued",
      enqueuedAt: new Date().toISOString(),
    };

    this.pending.push(job);
    this.jobsById.set(job.id, job);

    return {
      ok: true,
      deduped: false,
      cacheKey,
      job: { ...job },
    };
  }

  /**
   * Dequeues the highest-priority pending job (interactive > agent > batch),
   * breaking ties in strict FIFO enqueue order.
   */
  dequeueNext(): AiJob | null {
    if (this.pending.length === 0) {
      return null;
    }

    let bestIndex = 0;
    let bestJob = this.pending[0];
    for (let i = 1; i < this.pending.length; i += 1) {
      const candidate = this.pending[i];
      const priorityDiff =
        AI_JOB_LANE_PRIORITY[candidate.lane] - AI_JOB_LANE_PRIORITY[bestJob.lane];
      if (priorityDiff < 0 || (priorityDiff === 0 && candidate.seq < bestJob.seq)) {
        bestIndex = i;
        bestJob = candidate;
      }
    }

    this.pending.splice(bestIndex, 1);
    bestJob.status = "running";
    return { ...bestJob };
  }

  /**
   * Marks a job complete and stores its output in the deduplication cache.
   */
  completeJob(jobId: string, result: TResult): void {
    const job = this.jobsById.get(jobId);
    if (!job) return;
    job.status = "completed";
    this.cache.set(job.cacheKey, result);
  }

  /**
   * Directly seeds or updates a cached result by cache key.
   */
  setCachedResult(cacheKey: string, result: TResult): void {
    this.cache.set(cacheKey, result);
  }

  getCachedResult(cacheKey: string): TResult | undefined {
    return this.cache.get(cacheKey);
  }

  size(): number {
    return this.pending.length;
  }
}

export interface FallbackAttemptError {
  provider: string;
  message: string;
}

export interface FallbackChainOptions<T> {
  deterministicFallback?: (
    attempted: string[],
    errors: FallbackAttemptError[]
  ) => T;
}

export type FallbackChainResult<T> =
  | {
      ok: true;
      degraded: false;
      providerUsed: string;
      attempted: string[];
      errors: FallbackAttemptError[];
      value: T;
    }
  | {
      ok: true;
      degraded: true;
      providerUsed: "deterministic-fallback";
      attempted: string[];
      errors: FallbackAttemptError[];
      value: T | null;
    };

/**
 * Executes an AI task across an ordered provider fallback chain.
 * Returns the first successful result with `providerUsed` and `attempted`.
 * When every provider fails (or the list is empty), degrades cleanly to a
 * deterministic fallback with `degraded: true`.
 */
export async function runWithFallbackChain<T>(
  providers: readonly string[],
  taskFn: (provider: string) => Promise<T>,
  options: FallbackChainOptions<T> = {}
): Promise<FallbackChainResult<T>> {
  const attempted: string[] = [];
  const errors: FallbackAttemptError[] = [];

  for (const provider of providers) {
    attempted.push(provider);
    try {
      const value = await taskFn(provider);
      return {
        ok: true,
        degraded: false,
        providerUsed: provider,
        attempted,
        errors,
        value,
      };
    } catch (error) {
      errors.push({
        provider,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const fallbackValue = options.deterministicFallback
    ? options.deterministicFallback(attempted, errors)
    : null;

  return {
    ok: true,
    degraded: true,
    providerUsed: "deterministic-fallback",
    attempted,
    errors,
    value: fallbackValue,
  };
}
