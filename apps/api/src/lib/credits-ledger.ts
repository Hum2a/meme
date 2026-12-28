/**
 * Append-only credits ledger, paid-job charging & approval gate, auto/partial
 * refunds, and credit-farming detection for @meme/api.
 *
 * Covers:
 * - PRJ-4732: Free-tier allowance contract & append-only credits ledger
 * - PRJ-4733: Full auto-refund on failed jobs (with double-refund prevention)
 * - PRJ-4734: Partial refund calculation (`1 - delivered/requested`) for multi-variant jobs
 * - PRJ-4735: Explicit approval gate & idempotent debit per job
 * - PRJ-4738: Credit-farming detection (IP/subnet bursts & disposable email domains)
 */

import { isDisposableEmail } from "./abuse-guard";

export const FREE_TIER_ALLOWANCE = {
  anonymousExportsPerDay: Infinity,
  watermarkFree: true,
  freeAiCreditsUsd: 0,
} as const;

export type FreeTierAllowance = typeof FREE_TIER_ALLOWANCE;

export type CreditsLedgerKind = "grant" | "debit" | "refund";

export interface CreditsLedgerEntry {
  id: string;
  userId: string;
  jobId: string | null;
  deltaCents: number;
  kind: CreditsLedgerKind;
  reason: string;
  createdAtMs: number;
}

export interface GrantCreditsInput {
  userId: string;
  amountCents: number;
  reason: string;
  jobId?: string | null;
  createdAtMs?: number;
}

export interface ChargeForJobInput {
  userId: string;
  jobId: string;
  amountCents: number;
  approvalConfirmed: boolean;
  reason?: string;
  createdAtMs?: number;
}

export type ChargeForJobResult =
  | {
      ok: true;
      idempotent: boolean;
      entry: CreditsLedgerEntry;
      balanceCents: number;
    }
  | {
      ok: false;
      error: "approval_required" | "insufficient_credits" | "invalid_amount";
      balanceCents: number;
      requiredCents: number;
      message: string;
    };

export interface RefundJobInput {
  userId: string;
  jobId: string;
  reason: string;
  /** Fraction of the debit to refund, in [0, 1]. Overrides delivered/requested counts if provided. */
  partialRatio?: number;
  /** Optional multi-variant job counts to compute `1 - delivered/requested`. */
  deliveredCount?: number;
  requestedCount?: number;
  createdAtMs?: number;
}

export type RefundJobResult =
  | {
      ok: true;
      entry: CreditsLedgerEntry;
      refundedCents: number;
      ratio: number;
      balanceCents: number;
    }
  | {
      ok: false;
      error:
        | "debit_not_found"
        | "already_refunded"
        | "invalid_ratio"
        | "nothing_to_refund";
      balanceCents: number;
      entry?: CreditsLedgerEntry;
      message: string;
    };

function cloneEntry(entry: CreditsLedgerEntry): CreditsLedgerEntry {
  return { ...entry };
}

/**
 * Computes the refundable fraction (`1 - delivered / requested`) for a
 * multi-variant job, clamped to `[0, 1]`.
 */
export function computePartialRefundRatio(
  deliveredCount: number,
  requestedCount: number
): number {
  if (!Number.isFinite(requestedCount) || requestedCount <= 0) {
    return 0;
  }
  const safeDelivered = Number.isFinite(deliveredCount)
    ? Math.min(Math.max(deliveredCount, 0), requestedCount)
    : 0;
  return 1 - safeDelivered / requestedCount;
}

/**
 * Pure in-memory append-only credits ledger.
 *
 * Entries are never mutated or deleted; balances are always derived by
 * summing `deltaCents` across all entries for a given `userId`.
 */
export class InMemoryCreditsLedger {
  private readonly entries: CreditsLedgerEntry[] = [];
  private seq = 0;

  private nextId(): string {
    this.seq += 1;
    return `led_${this.seq}`;
  }

  /**
   * Computes a user's current balance by folding all append-only ledger entries.
   */
  getBalanceCents(userId: string): number {
    let total = 0;
    for (const entry of this.entries) {
      if (entry.userId === userId) {
        total += entry.deltaCents;
      }
    }
    return total;
  }

  /**
   * Returns a read-only snapshot of ledger entries (optionally filtered by userId).
   */
  getEntries(userId?: string): ReadonlyArray<CreditsLedgerEntry> {
    if (userId === undefined) {
      return this.entries.map(cloneEntry);
    }
    return this.entries.filter((e) => e.userId === userId).map(cloneEntry);
  }

  /**
   * Grants positive credits to a user by appending a `grant` entry.
   */
  grantCredits(input: GrantCreditsInput): CreditsLedgerEntry {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      throw new RangeError("amountCents must be a positive integer");
    }

    const entry: CreditsLedgerEntry = {
      id: this.nextId(),
      userId: input.userId,
      jobId: input.jobId ?? null,
      deltaCents: input.amountCents,
      kind: "grant",
      reason: input.reason,
      createdAtMs: input.createdAtMs ?? Date.now(),
    };

    this.entries.push(entry);
    return cloneEntry(entry);
  }

  /**
   * Debits a user for a paid job.
   *
   * - Rejects unapproved charges with `approval_required`.
   * - Idempotent per `(userId, jobId)`: retrying an already-charged job
   *   returns the original debit entry without double-charging.
   * - Rejects debits when the user's balance is below `amountCents`.
   */
  chargeForJob(input: ChargeForJobInput): ChargeForJobResult {
    const balanceCents = this.getBalanceCents(input.userId);

    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      return {
        ok: false,
        error: "invalid_amount",
        balanceCents,
        requiredCents: input.amountCents,
        message: "amountCents must be a positive integer.",
      };
    }

    if (!input.approvalConfirmed) {
      return {
        ok: false,
        error: "approval_required",
        balanceCents,
        requiredCents: input.amountCents,
        message: `Charging ${input.amountCents} cents requires explicit approvalConfirmed: true.`,
      };
    }

    const existingDebit = this.entries.find(
      (e) =>
        e.kind === "debit" &&
        e.userId === input.userId &&
        e.jobId === input.jobId
    );
    if (existingDebit) {
      return {
        ok: true,
        idempotent: true,
        entry: cloneEntry(existingDebit),
        balanceCents,
      };
    }

    if (balanceCents < input.amountCents) {
      return {
        ok: false,
        error: "insufficient_credits",
        balanceCents,
        requiredCents: input.amountCents,
        message: `Insufficient credits: balance is ${balanceCents} cents, required ${input.amountCents} cents.`,
      };
    }

    const entry: CreditsLedgerEntry = {
      id: this.nextId(),
      userId: input.userId,
      jobId: input.jobId,
      deltaCents: -input.amountCents,
      kind: "debit",
      reason: input.reason ?? `Charge for job ${input.jobId}`,
      createdAtMs: input.createdAtMs ?? Date.now(),
    };

    this.entries.push(entry);
    return {
      ok: true,
      idempotent: false,
      entry: cloneEntry(entry),
      balanceCents: balanceCents - input.amountCents,
    };
  }

  /**
   * Refunds a previously debited job in full or partially.
   *
   * - Supports explicit `partialRatio` in `[0, 1]` or multi-variant
   *   `deliveredCount` / `requestedCount` (`1 - delivered/requested`).
   * - Prevents double-refunding the same `(userId, jobId)`.
   */
  refundJob(input: RefundJobInput): RefundJobResult {
    const balanceCents = this.getBalanceCents(input.userId);

    const debit = this.entries.find(
      (e) =>
        e.kind === "debit" &&
        e.userId === input.userId &&
        e.jobId === input.jobId
    );
    if (!debit) {
      return {
        ok: false,
        error: "debit_not_found",
        balanceCents,
        message: `No debit found for user ${input.userId} and job ${input.jobId}.`,
      };
    }

    const existingRefund = this.entries.find(
      (e) =>
        e.kind === "refund" &&
        e.userId === input.userId &&
        e.jobId === input.jobId
    );
    if (existingRefund) {
      return {
        ok: false,
        error: "already_refunded",
        balanceCents,
        entry: cloneEntry(existingRefund),
        message: `Job ${input.jobId} for user ${input.userId} has already been refunded.`,
      };
    }

    let ratio = 1;
    if (input.partialRatio !== undefined) {
      if (
        !Number.isFinite(input.partialRatio) ||
        input.partialRatio < 0 ||
        input.partialRatio > 1
      ) {
        return {
          ok: false,
          error: "invalid_ratio",
          balanceCents,
          message: "partialRatio must be a finite number between 0 and 1.",
        };
      }
      ratio = input.partialRatio;
    } else if (
      input.deliveredCount !== undefined &&
      input.requestedCount !== undefined
    ) {
      ratio = computePartialRefundRatio(
        input.deliveredCount,
        input.requestedCount
      );
    }

    const debitedCents = Math.abs(debit.deltaCents);
    const refundedCents = Math.min(debitedCents, Math.round(debitedCents * ratio));

    if (refundedCents <= 0) {
      return {
        ok: false,
        error: "nothing_to_refund",
        balanceCents,
        message: `Computed refund amount is 0 cents for job ${input.jobId}.`,
      };
    }

    const entry: CreditsLedgerEntry = {
      id: this.nextId(),
      userId: input.userId,
      jobId: input.jobId,
      deltaCents: refundedCents,
      kind: "refund",
      reason: input.reason,
      createdAtMs: input.createdAtMs ?? Date.now(),
    };

    this.entries.push(entry);
    return {
      ok: true,
      entry: cloneEntry(entry),
      refundedCents,
      ratio,
      balanceCents: balanceCents + refundedCents,
    };
  }
}

export interface CreditFarmingSignup {
  userId: string;
  email: string;
  ip: string;
  createdAtMs: number;
}

export type CreditFarmingReason =
  | "disposable_email"
  | "ip_burst"
  | "subnet_burst";

export interface CreditFarmingSignal {
  reason: CreditFarmingReason;
  key: string;
  userIds: string[];
  count: number;
}

export interface CreditFarmingOptions {
  /** Rolling window in milliseconds for IP/subnet burst detection. Default: 1 hour. */
  windowMs?: number;
  /** Minimum signups from the same exact IP within `windowMs` to flag. Default: 3. */
  maxPerIp?: number;
  /** Minimum signups from the same subnet (/24 IPv4 or /48 IPv6) within `windowMs` to flag. Default: 4. */
  maxPerSubnet?: number;
}

export interface CreditFarmingReport {
  flagged: boolean;
  signals: CreditFarmingSignal[];
  suspiciousUserIds: string[];
}

const DEFAULT_FARMING_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_MAX_PER_IP = 3;
const DEFAULT_MAX_PER_SUBNET = 4;

/**
 * Extracts a coarse subnet identifier (`/24` for IPv4, `/48` prefix for IPv6).
 */
export function extractIpSubnet(ip: string): string {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) {
    return "unknown";
  }

  const ipv4Parts = normalized.split(".");
  if (
    ipv4Parts.length === 4 &&
    ipv4Parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)
  ) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.0/24`;
  }

  if (normalized.includes(":")) {
    const groups = normalized.split(":").slice(0, 3);
    while (groups.length < 3) {
      groups.push("0");
    }
    return `${groups.join(":")}::/48`;
  }

  return normalized;
}

/**
 * Detects potential credit-farming behavior across a batch of signup events.
 *
 * Flags:
 * - Signups using disposable email domains (`disposable_email`)
 * - Bursts from the same IP within `windowMs` (`ip_burst`)
 * - Bursts from the same IPv4 `/24` or IPv6 `/48` subnet within `windowMs` (`subnet_burst`)
 */
export function detectCreditFarming(
  signups: ReadonlyArray<CreditFarmingSignup>,
  options: CreditFarmingOptions = {}
): CreditFarmingReport {
  if (signups.length === 0) {
    return { flagged: false, signals: [], suspiciousUserIds: [] };
  }

  const windowMs = Math.max(1, options.windowMs ?? DEFAULT_FARMING_WINDOW_MS);
  const maxPerIp = Math.max(2, options.maxPerIp ?? DEFAULT_MAX_PER_IP);
  const maxPerSubnet = Math.max(2, options.maxPerSubnet ?? DEFAULT_MAX_PER_SUBNET);

  const signals: CreditFarmingSignal[] = [];
  const suspicious = new Set<string>();

  // 1. Disposable email domains
  for (const signup of signups) {
    if (isDisposableEmail(signup.email)) {
      const domain = signup.email.trim().toLowerCase().split("@").pop() ?? "unknown";
      signals.push({
        reason: "disposable_email",
        key: domain,
        userIds: [signup.userId],
        count: 1,
      });
      suspicious.add(signup.userId);
    }
  }

  const recordBurstSignals = (
    reason: "ip_burst" | "subnet_burst",
    threshold: number,
    keyFn: (s: CreditFarmingSignup) => string
  ) => {
    const groups = new Map<string, CreditFarmingSignup[]>();
    for (const signup of signups) {
      const key = keyFn(signup);
      const list = groups.get(key) ?? [];
      list.push(signup);
      groups.set(key, list);
    }

    for (const [key, list] of groups) {
      if (list.length < threshold) {
        continue;
      }
      const sorted = [...list].sort((a, b) => a.createdAtMs - b.createdAtMs);
      let left = 0;
      let bestWindow: CreditFarmingSignup[] = [];

      for (let right = 0; right < sorted.length; right += 1) {
        while (sorted[right].createdAtMs - sorted[left].createdAtMs > windowMs) {
          left += 1;
        }
        const currentSize = right - left + 1;
        if (currentSize >= threshold && currentSize > bestWindow.length) {
          bestWindow = sorted.slice(left, right + 1);
        }
      }

      if (bestWindow.length >= threshold) {
        const userIds = Array.from(new Set(bestWindow.map((s) => s.userId)));
        signals.push({
          reason,
          key,
          userIds,
          count: bestWindow.length,
        });
        for (const id of userIds) {
          suspicious.add(id);
        }
      }
    }
  };

  // 2. Same-IP burst detection
  recordBurstSignals("ip_burst", maxPerIp, (s) => s.ip.trim().toLowerCase() || "unknown");

  // 3. Same-subnet burst detection
  recordBurstSignals("subnet_burst", maxPerSubnet, (s) => extractIpSubnet(s.ip));

  return {
    flagged: signals.length > 0,
    signals,
    suspiciousUserIds: Array.from(suspicious),
  };
}
