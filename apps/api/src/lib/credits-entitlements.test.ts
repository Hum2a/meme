import { describe, expect, it } from "vitest";
import {
  FREE_TIER_ALLOWANCE,
  InMemoryCreditsLedger,
  computePartialRefundRatio,
  detectCreditFarming,
  extractIpSubnet,
} from "./credits-ledger";
import {
  PLAN_ENTITLEMENTS,
  checkEntitlement,
  getEntitlements,
  type PlanTier,
} from "./entitlements";

describe("credits ledger & entitlements integration (PRJ-5192)", () => {
  describe("free-tier contract & $0 AI cap parity", () => {
    it("aligns FREE_TIER_ALLOWANCE with PLAN_ENTITLEMENTS for anonymous and free tiers", () => {
      expect(FREE_TIER_ALLOWANCE.anonymousExportsPerDay).toBe(Infinity);
      expect(FREE_TIER_ALLOWANCE.watermarkFree).toBe(true);
      expect(FREE_TIER_ALLOWANCE.freeAiCreditsUsd).toBe(0);

      for (const tier of ["anonymous", "free"] as const) {
        const ent = getEntitlements(tier);
        expect(ent.watermarkFreeExport).toBe(FREE_TIER_ALLOWANCE.watermarkFree);
        expect(ent.exportsLimit).toBeNull();
        expect(ent.aiSpendCapUsd).toBe(FREE_TIER_ALLOWANCE.freeAiCreditsUsd);
        expect(checkEntitlement(tier, "export")).toEqual({
          allowed: true,
          limit: null,
          remaining: null,
        });
      }
    });

    it("enforces $0 AI cap on anonymous and free tiers while allowing $0 deterministic calls", () => {
      for (const tier of ["anonymous", "free", "pro"] as PlanTier[]) {
        expect(
          checkEntitlement(tier, "ai_spend", {
            estimatedUsd: 0,
            approvalConfirmed: false,
          }).allowed
        ).toBe(true);
      }

      for (const tier of ["anonymous", "free"] as const) {
        expect(
          checkEntitlement(tier, "ai_spend", {
            estimatedUsd: 0.01,
            approvalConfirmed: false,
          })
        ).toEqual({
          allowed: false,
          reason: "approval_required",
          limit: 0,
          remaining: 0,
        });

        expect(
          checkEntitlement(tier, "ai_spend", {
            estimatedUsd: 0.01,
            approvalConfirmed: true,
          })
        ).toEqual({
          allowed: false,
          reason: "ai_cap_exceeded",
          limit: 0,
          remaining: 0,
        });
      }
    });

    it("blocks paid AI jobs via kill switch even with approval and positive ledger balance", () => {
      const ledger = new InMemoryCreditsLedger();
      ledger.grantCredits({ userId: "pro-1", amountCents: 500, reason: "Pro allowance" });

      const decision = checkEntitlement("pro", "ai_spend", {
        estimatedUsd: 0.5,
        currentAiSpendUsd: 0,
        approvalConfirmed: true,
        killSwitchEngaged: true,
      });
      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("kill_switch");
      // Ledger remains untouched when entitlement check blocks the job
      expect(ledger.getBalanceCents("pro-1")).toBe(500);
    });
  });

  describe("grant / spend / refund invariants & no negative balances", () => {
    it("rejects non-positive or non-integer credit grants", () => {
      const ledger = new InMemoryCreditsLedger();
      expect(() =>
        ledger.grantCredits({ userId: "u1", amountCents: 0, reason: "zero" })
      ).toThrow(RangeError);
      expect(() =>
        ledger.grantCredits({ userId: "u1", amountCents: -50, reason: "neg" })
      ).toThrow(RangeError);
      expect(() =>
        ledger.grantCredits({ userId: "u1", amountCents: 12.5, reason: "float" })
      ).toThrow(RangeError);
      expect(ledger.getBalanceCents("u1")).toBe(0);
    });

    it("requires explicit approval on both entitlements and ledger debit", () => {
      const ledger = new InMemoryCreditsLedger();
      ledger.grantCredits({ userId: "u1", amountCents: 500, reason: "seed" });

      const ent = checkEntitlement("pro", "ai_spend", {
        estimatedUsd: 1,
        approvalConfirmed: false,
      });
      expect(ent.allowed).toBe(false);
      expect(ent.reason).toBe("approval_required");

      const charge = ledger.chargeForJob({
        userId: "u1",
        jobId: "job-1",
        amountCents: 100,
        approvalConfirmed: false,
      });
      expect(charge.ok).toBe(false);
      if (!charge.ok) {
        expect(charge.error).toBe("approval_required");
        expect(charge.balanceCents).toBe(500);
      }
      expect(ledger.getBalanceCents("u1")).toBe(500);
    });

    it("prevents negative balances and keeps debits idempotent per (userId, jobId)", () => {
      const ledger = new InMemoryCreditsLedger();
      ledger.grantCredits({ userId: "u1", amountCents: 150, reason: "topup" });

      const first = ledger.chargeForJob({
        userId: "u1",
        jobId: "job-A",
        amountCents: 100,
        approvalConfirmed: true,
      });
      expect(first.ok).toBe(true);
      if (first.ok) {
        expect(first.idempotent).toBe(false);
        expect(first.balanceCents).toBe(50);
      }

      // Retrying same job is idempotent
      const retry = ledger.chargeForJob({
        userId: "u1",
        jobId: "job-A",
        amountCents: 100,
        approvalConfirmed: true,
      });
      expect(retry.ok).toBe(true);
      if (retry.ok) {
        expect(retry.idempotent).toBe(true);
        expect(retry.balanceCents).toBe(50);
        if (first.ok) expect(retry.entry.id).toBe(first.entry.id);
      }

      // Overdraft is rejected without going negative
      const overdraft = ledger.chargeForJob({
        userId: "u1",
        jobId: "job-B",
        amountCents: 51,
        approvalConfirmed: true,
      });
      expect(overdraft.ok).toBe(false);
      if (!overdraft.ok) {
        expect(overdraft.error).toBe("insufficient_credits");
        expect(overdraft.balanceCents).toBe(50);
      }

      // Other user cannot spend u1's credits
      const crossUser = ledger.chargeForJob({
        userId: "u2",
        jobId: "job-C",
        amountCents: 1,
        approvalConfirmed: true,
      });
      expect(crossUser.ok).toBe(false);
      if (!crossUser.ok) {
        expect(crossUser.error).toBe("insufficient_credits");
        expect(crossUser.balanceCents).toBe(0);
      }
      expect(ledger.getBalanceCents("u1")).toBe(50);
    });

    it("supports full and partial refunds (1 - delivered/requested) and blocks double refunds", () => {
      const ledger = new InMemoryCreditsLedger();
      ledger.grantCredits({ userId: "u1", amountCents: 400, reason: "seed" });

      ledger.chargeForJob({
        userId: "u1",
        jobId: "job-full",
        amountCents: 200,
        approvalConfirmed: true,
      });
      ledger.chargeForJob({
        userId: "u1",
        jobId: "job-partial",
        amountCents: 200,
        approvalConfirmed: true,
      });
      expect(ledger.getBalanceCents("u1")).toBe(0);

      // Full refund on failed job
      const fullRefund = ledger.refundJob({
        userId: "u1",
        jobId: "job-full",
        reason: "provider timeout",
      });
      expect(fullRefund.ok).toBe(true);
      if (fullRefund.ok) {
        expect(fullRefund.refundedCents).toBe(200);
        expect(fullRefund.ratio).toBe(1);
        expect(fullRefund.balanceCents).toBe(200);
      }

      // Double refund blocked
      const dupRefund = ledger.refundJob({
        userId: "u1",
        jobId: "job-full",
        reason: "retry",
      });
      expect(dupRefund.ok).toBe(false);
      if (!dupRefund.ok) expect(dupRefund.error).toBe("already_refunded");

      // Partial refund: 1 of 4 delivered => 75% refunded = 150 cents
      expect(computePartialRefundRatio(1, 4)).toBe(0.75);
      expect(computePartialRefundRatio(4, 4)).toBe(0);
      expect(computePartialRefundRatio(5, 4)).toBe(0);
      expect(computePartialRefundRatio(-1, 4)).toBe(1);

      const partialRefund = ledger.refundJob({
        userId: "u1",
        jobId: "job-partial",
        reason: "only 1 of 4 variants delivered",
        deliveredCount: 1,
        requestedCount: 4,
      });
      expect(partialRefund.ok).toBe(true);
      if (partialRefund.ok) {
        expect(partialRefund.refundedCents).toBe(150);
        expect(partialRefund.ratio).toBe(0.75);
        expect(partialRefund.balanceCents).toBe(350);
      }

      // Balance always equals fold of append-only entries
      const sum = ledger.getEntries("u1").reduce((acc, e) => acc + e.deltaCents, 0);
      expect(sum).toBe(ledger.getBalanceCents("u1"));
      expect(sum).toBe(350);
    });

    it("rejects invalid partial ratios, zero refunds, and missing debits", () => {
      const ledger = new InMemoryCreditsLedger();
      ledger.grantCredits({ userId: "u1", amountCents: 100, reason: "seed" });
      ledger.chargeForJob({
        userId: "u1",
        jobId: "job-ok",
        amountCents: 100,
        approvalConfirmed: true,
      });

      const missing = ledger.refundJob({ userId: "u1", jobId: "unknown", reason: "n/a" });
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.error).toBe("debit_not_found");

      const badRatio = ledger.refundJob({
        userId: "u1",
        jobId: "job-ok",
        reason: "bad",
        partialRatio: 1.5,
      });
      expect(badRatio.ok).toBe(false);
      if (!badRatio.ok) expect(badRatio.error).toBe("invalid_ratio");

      const zeroRefund = ledger.refundJob({
        userId: "u1",
        jobId: "job-ok",
        reason: "all delivered",
        deliveredCount: 3,
        requestedCount: 3,
      });
      expect(zeroRefund.ok).toBe(false);
      if (!zeroRefund.ok) expect(zeroRefund.error).toBe("nothing_to_refund");
    });

    it("tracks Pro $5 AI cap headroom identically in entitlements and ledger cents", () => {
      const capCents = Math.round(PLAN_ENTITLEMENTS.pro.aiSpendCapUsd * 100);
      expect(capCents).toBe(500);

      const ledger = new InMemoryCreditsLedger();
      ledger.grantCredits({ userId: "pro-user", amountCents: capCents, reason: "monthly cap" });

      let spentCents = 0;
      const spend = (jobId: string, cents: number) => {
        const ent = checkEntitlement("pro", "ai_spend", {
          currentAiSpendUsd: spentCents / 100,
          estimatedUsd: cents / 100,
          approvalConfirmed: true,
        });
        if (!ent.allowed) return ent;
        const charge = ledger.chargeForJob({
          userId: "pro-user",
          jobId,
          amountCents: cents,
          approvalConfirmed: true,
        });
        expect(charge.ok).toBe(true);
        spentCents += cents;
        expect(ent.remaining).toBeCloseTo(ledger.getBalanceCents("pro-user") / 100, 6);
        return ent;
      };

      expect(spend("j1", 200).allowed).toBe(true);
      expect(spend("j2", 300).allowed).toBe(true);
      expect(ledger.getBalanceCents("pro-user")).toBe(0);

      // Cap exhausted
      const blocked = spend("j3", 1);
      expect(blocked.allowed).toBe(false);
      expect(blocked.reason).toBe("ai_cap_exceeded");
      expect(ledger.getBalanceCents("pro-user")).toBe(0);
    });
  });

  describe("credit-farming window expiry & subnet invariants", () => {
    it("expires older signups outside the rolling window while flagging in-window bursts", () => {
      const base = 1_700_000_000_000;
      const windowMs = 60_000;

      const spread = detectCreditFarming(
        [
          { userId: "u1", email: "a@example.com", ip: "198.51.100.1", createdAtMs: base },
          { userId: "u2", email: "b@example.com", ip: "198.51.100.1", createdAtMs: base + 70_000 },
          { userId: "u3", email: "c@example.com", ip: "198.51.100.1", createdAtMs: base + 140_000 },
        ],
        { windowMs, maxPerIp: 3, maxPerSubnet: 4 }
      );
      expect(spread.flagged).toBe(false);

      const burst = detectCreditFarming(
        [
          { userId: "u1", email: "a@example.com", ip: "198.51.100.1", createdAtMs: base },
          { userId: "u2", email: "b@example.com", ip: "198.51.100.1", createdAtMs: base + 10_000 },
          { userId: "u3", email: "c@example.com", ip: "198.51.100.1", createdAtMs: base + 20_000 },
        ],
        { windowMs, maxPerIp: 3, maxPerSubnet: 4 }
      );
      expect(burst.flagged).toBe(true);
      expect(burst.signals.some((s) => s.reason === "ip_burst")).toBe(true);
      expect(burst.suspiciousUserIds).toEqual(["u1", "u2", "u3"]);
    });

    it("normalizes IPv4 /24 and IPv6 /48 subnets accurately", () => {
      expect(extractIpSubnet("203.0.113.42")).toBe("203.0.113.0/24");
      expect(extractIpSubnet("2001:db8:abcd:0012::1")).toBe("2001:db8:abcd::/48");
      expect(extractIpSubnet("")).toBe("unknown");
    });
  });
});
