import { describe, expect, it } from "vitest";
import {
  FREE_TIER_ALLOWANCE,
  InMemoryCreditsLedger,
  computePartialRefundRatio,
  detectCreditFarming,
  extractIpSubnet,
} from "./lib/credits-ledger";

describe("FREE_TIER_ALLOWANCE", () => {
  it("exposes unlimited watermark-free anonymous exports and $0 free AI credits", () => {
    expect(FREE_TIER_ALLOWANCE).toEqual({
      anonymousExportsPerDay: Infinity,
      watermarkFree: true,
      freeAiCreditsUsd: 0,
    });
  });
});

describe("InMemoryCreditsLedger", () => {
  it("computes balance purely from append-only grant, debit, and refund entries", () => {
    const ledger = new InMemoryCreditsLedger();
    expect(ledger.getBalanceCents("u1")).toBe(0);

    const grant = ledger.grantCredits({
      userId: "u1",
      amountCents: 1_000,
      reason: "Starter top-up",
      createdAtMs: 1_000,
    });
    expect(grant).toMatchObject({
      userId: "u1",
      jobId: null,
      deltaCents: 1_000,
      kind: "grant",
      reason: "Starter top-up",
      createdAtMs: 1_000,
    });
    expect(ledger.getBalanceCents("u1")).toBe(1_000);

    const charge = ledger.chargeForJob({
      userId: "u1",
      jobId: "job_1",
      amountCents: 300,
      approvalConfirmed: true,
      createdAtMs: 2_000,
    });
    expect(charge.ok).toBe(true);
    expect(ledger.getBalanceCents("u1")).toBe(700);

    const refund = ledger.refundJob({
      userId: "u1",
      jobId: "job_1",
      reason: "Provider timeout",
      createdAtMs: 3_000,
    });
    expect(refund.ok).toBe(true);
    expect(ledger.getBalanceCents("u1")).toBe(1_000);

    // Append-only: all 3 entries remain intact and in order
    const entries = ledger.getEntries("u1");
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => [e.kind, e.deltaCents])).toEqual([
      ["grant", 1_000],
      ["debit", -300],
      ["refund", 300],
    ]);

    // Returned snapshot is isolated from internal ledger state
    (entries[0] as { deltaCents: number }).deltaCents = 999_999;
    expect(ledger.getBalanceCents("u1")).toBe(1_000);

    // Other users are unaffected
    expect(ledger.getBalanceCents("u2")).toBe(0);
  });

  it("rejects unapproved charges with approval_required", () => {
    const ledger = new InMemoryCreditsLedger();
    ledger.grantCredits({ userId: "u1", amountCents: 500, reason: "top-up" });

    const blocked = ledger.chargeForJob({
      userId: "u1",
      jobId: "job_unapproved",
      amountCents: 200,
      approvalConfirmed: false,
    });

    expect(blocked.ok).toBe(false);
    if (blocked.ok) throw new Error("Expected approval_required");
    expect(blocked.error).toBe("approval_required");
    expect(blocked.balanceCents).toBe(500);
    expect(blocked.requiredCents).toBe(200);
    expect(ledger.getEntries("u1")).toHaveLength(1);
  });

  it("rejects charges when balance is insufficient", () => {
    const ledger = new InMemoryCreditsLedger();
    ledger.grantCredits({ userId: "u1", amountCents: 100, reason: "top-up" });

    const rejected = ledger.chargeForJob({
      userId: "u1",
      jobId: "job_expensive",
      amountCents: 250,
      approvalConfirmed: true,
    });

    expect(rejected.ok).toBe(false);
    if (rejected.ok) throw new Error("Expected insufficient_credits");
    expect(rejected.error).toBe("insufficient_credits");
    expect(rejected.balanceCents).toBe(100);
    expect(rejected.requiredCents).toBe(250);
    expect(ledger.getBalanceCents("u1")).toBe(100);
  });

  it("is idempotent per (userId, jobId) and prevents double-charging", () => {
    const ledger = new InMemoryCreditsLedger();
    ledger.grantCredits({ userId: "u1", amountCents: 400, reason: "top-up" });

    const first = ledger.chargeForJob({
      userId: "u1",
      jobId: "job_same",
      amountCents: 300,
      approvalConfirmed: true,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Expected first charge to succeed");
    expect(first.idempotent).toBe(false);
    expect(first.balanceCents).toBe(100);

    // Retry with same jobId — even though remaining balance (100) < 300,
    // idempotency returns the original debit without charging again.
    const retry = ledger.chargeForJob({
      userId: "u1",
      jobId: "job_same",
      amountCents: 300,
      approvalConfirmed: true,
    });
    expect(retry.ok).toBe(true);
    if (!retry.ok) throw new Error("Expected idempotent retry to succeed");
    expect(retry.idempotent).toBe(true);
    expect(retry.entry.id).toBe(first.entry.id);
    expect(retry.balanceCents).toBe(100);
    expect(ledger.getEntries("u1")).toHaveLength(2);
  });

  it("handles full refund, partial refund (ratio & delivered/requested), and prevents double-refunding", () => {
    const ledger = new InMemoryCreditsLedger();
    ledger.grantCredits({ userId: "u1", amountCents: 1_000, reason: "top-up" });

    // Multi-variant job: 4 requested, 1 delivered => 3/4 = 0.75 refunded (300 of 400 cents)
    ledger.chargeForJob({
      userId: "u1",
      jobId: "job_multi",
      amountCents: 400,
      approvalConfirmed: true,
    });
    expect(computePartialRefundRatio(1, 4)).toBeCloseTo(0.75);

    const partial = ledger.refundJob({
      userId: "u1",
      jobId: "job_multi",
      reason: "3 of 4 variants failed",
      deliveredCount: 1,
      requestedCount: 4,
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) throw new Error("Expected partial refund to succeed");
    expect(partial.refundedCents).toBe(300);
    expect(partial.ratio).toBeCloseTo(0.75);
    expect(partial.balanceCents).toBe(900);

    // Double-refund prevention
    const duplicateRefund = ledger.refundJob({
      userId: "u1",
      jobId: "job_multi",
      reason: "retry refund",
    });
    expect(duplicateRefund.ok).toBe(false);
    if (duplicateRefund.ok) throw new Error("Expected already_refunded");
    expect(duplicateRefund.error).toBe("already_refunded");
    expect(duplicateRefund.balanceCents).toBe(900);

    // Explicit partialRatio
    ledger.chargeForJob({
      userId: "u1",
      jobId: "job_ratio",
      amountCents: 200,
      approvalConfirmed: true,
    });
    const ratioRefund = ledger.refundJob({
      userId: "u1",
      jobId: "job_ratio",
      reason: "half failed",
      partialRatio: 0.5,
    });
    expect(ratioRefund.ok).toBe(true);
    if (!ratioRefund.ok) throw new Error("Expected ratio refund to succeed");
    expect(ratioRefund.refundedCents).toBe(100);
    expect(ratioRefund.balanceCents).toBe(800);

    // Missing debit
    const missing = ledger.refundJob({
      userId: "u1",
      jobId: "job_nonexistent",
      reason: "oops",
    });
    expect(missing.ok).toBe(false);
    if (missing.ok) throw new Error("Expected debit_not_found");
    expect(missing.error).toBe("debit_not_found");
  });
});

describe("extractIpSubnet & detectCreditFarming", () => {
  it("extracts IPv4 /24 and IPv6 /48 subnets", () => {
    expect(extractIpSubnet("203.0.113.42")).toBe("203.0.113.0/24");
    expect(extractIpSubnet("2001:db8:abcd:0012::1")).toBe("2001:db8:abcd::/48");
  });

  it("returns clean report for normal distinct signups", () => {
    const t0 = 1_700_000_000_000;
    const report = detectCreditFarming([
      { userId: "u1", email: "a@gmail.com", ip: "198.51.100.1", createdAtMs: t0 },
      { userId: "u2", email: "b@acme.io", ip: "203.0.113.2", createdAtMs: t0 + 1_000 },
    ]);

    expect(report).toEqual({
      flagged: false,
      signals: [],
      suspiciousUserIds: [],
    });
  });

  it("flags disposable emails, exact IP bursts, and /24 subnet bursts", () => {
    const t0 = 1_700_000_000_000;
    const report = detectCreditFarming([
      // Disposable email
      { userId: "u_disp", email: "free@mailinator.com", ip: "192.0.2.10", createdAtMs: t0 },
      // Same exact IP burst (3 within 1 hour)
      { userId: "u_ip1", email: "one@example.com", ip: "198.51.100.9", createdAtMs: t0 },
      { userId: "u_ip2", email: "two@example.com", ip: "198.51.100.9", createdAtMs: t0 + 60_000 },
      { userId: "u_ip3", email: "three@example.com", ip: "198.51.100.9", createdAtMs: t0 + 120_000 },
      // Same /24 subnet burst across distinct IPs (4 within 1 hour)
      { userId: "u_sub1", email: "s1@gmail.com", ip: "203.0.113.1", createdAtMs: t0 },
      { userId: "u_sub2", email: "s2@gmail.com", ip: "203.0.113.2", createdAtMs: t0 + 10_000 },
      { userId: "u_sub3", email: "s3@gmail.com", ip: "203.0.113.3", createdAtMs: t0 + 20_000 },
      { userId: "u_sub4", email: "s4@gmail.com", ip: "203.0.113.4", createdAtMs: t0 + 30_000 },
    ]);

    expect(report.flagged).toBe(true);
    expect(report.signals.map((s) => s.reason)).toEqual(
      expect.arrayContaining(["disposable_email", "ip_burst", "subnet_burst"])
    );
    expect(report.suspiciousUserIds).toEqual(
      expect.arrayContaining([
        "u_disp",
        "u_ip1",
        "u_ip2",
        "u_ip3",
        "u_sub1",
        "u_sub2",
        "u_sub3",
        "u_sub4",
      ])
    );
  });

  it("ignores IP bursts spread outside the rolling window", () => {
    const t0 = 1_700_000_000_000;
    const hour = 60 * 60 * 1000;
    const report = detectCreditFarming([
      { userId: "u1", email: "a@gmail.com", ip: "198.51.100.9", createdAtMs: t0 },
      { userId: "u2", email: "b@gmail.com", ip: "198.51.100.9", createdAtMs: t0 + 2 * hour },
      { userId: "u3", email: "c@gmail.com", ip: "198.51.100.9", createdAtMs: t0 + 4 * hour },
    ]);

    expect(report.flagged).toBe(false);
    expect(report.signals).toEqual([]);
  });
});
