import { describe, expect, it, vi } from "vitest";
import { checkDarkPatterns } from "@meme/shared";
import {
  CreditPackLedger,
  DEFAULT_DUNNING_RETRY_DAYS,
  InMemoryDisputeTracker,
  InMemoryStripeWebhookProcessor,
  STRIPE_CATALOG_CONFIG,
  buildBillingPortalRequest,
  buildCheckoutSessionRequest,
  computeRevenueDashboard,
  evaluateDunningState,
  evaluatePromoCode,
  evaluateUpgradePrompt,
  getBillingCapabilityStatus,
  planStorageCleanup,
  planSubscriptionMigration,
  resolveCatalogItem,
  signStripePayload,
  verifyStripeSignature,
  type PromoOffer,
  type StripeBillingEnv,
} from "./billing-engine";

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_MS = Date.UTC(2026, 5, 1, 12, 0, 0);
const BASE_SEC = Math.floor(BASE_MS / 1000);

// Test-only placeholder secrets (never real Stripe keys).
const TEST_SECRET_KEY = "test_placeholder_api_key_value";
const TEST_WEBHOOK_SECRET = "test_placeholder_whsec_value";

const FULL_ENV: StripeBillingEnv = {
  STRIPE_SECRET_KEY: TEST_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
  STRIPE_PRICE_PRO_MONTHLY: "price_test_pro_monthly",
  STRIPE_PRICE_PRO_ANNUAL: "price_test_pro_annual",
  STRIPE_PRICE_CREDITS_PACK_SMALL: "price_test_credits_small",
  STRIPE_PRICE_CREDITS_PACK_MEDIUM: "price_test_credits_medium",
  STRIPE_PRICE_CREDITS_PACK_LARGE: "price_test_credits_large",
  STRIPE_TAX_CODE_SAAS: "txcd_custom_saas",
  STRIPE_TAX_CODE_CREDITS: "txcd_custom_credits",
};

describe("billing-engine (slice-j: PRJ-5261..5272, PRJ-5278)", () => {
  describe("catalog config & fail-closed capability status (PRJ-5261, PRJ-5272)", () => {
    it("keeps core creation & watermark-free export $0 forever in catalog config", () => {
      expect(STRIPE_CATALOG_CONFIG.coreFreeForever.anonymousMonthlyPriceCents).toBe(0);
      expect(STRIPE_CATALOG_CONFIG.coreFreeForever.freeMonthlyPriceCents).toBe(0);
      expect(STRIPE_CATALOG_CONFIG.coreFreeForever.watermarkFreeExport).toBe(true);
      expect(STRIPE_CATALOG_CONFIG.coreFreeForever.unlimitedLocalEdits).toBe(true);
      expect(STRIPE_CATALOG_CONFIG.coreFreeForever.defaultAiCapCents).toBe(0);
    });

    it("fails closed when STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are missing or blank", () => {
      const empty = getBillingCapabilityStatus({});
      expect(empty.billingEnabled).toBe(false);
      expect(empty.webhooksEnabled).toBe(false);
      expect(empty.hasSecretKey).toBe(false);
      expect(empty.hasWebhookSecret).toBe(false);
      expect(empty.disabledReasons).toEqual([
        "stripe_secret_missing",
        "stripe_webhook_secret_missing",
      ]);
      expect(empty.missingPriceEnvKeys).toHaveLength(5);
      expect(empty.coreCreationAlwaysFree).toBe(true);
      expect(empty.watermarkFreeExportAlwaysFree).toBe(true);

      const blank = getBillingCapabilityStatus({
        STRIPE_SECRET_KEY: "   ",
        STRIPE_WEBHOOK_SECRET: "",
      });
      expect(blank.billingEnabled).toBe(false);
      expect(blank.webhooksEnabled).toBe(false);
    });

    it("enables capabilities and maps env-driven price & tax codes when configured", () => {
      const status = getBillingCapabilityStatus(FULL_ENV);
      expect(status.billingEnabled).toBe(true);
      expect(status.webhooksEnabled).toBe(true);
      expect(status.configuredProductIds).toHaveLength(5);
      expect(status.missingPriceEnvKeys).toEqual([]);
      expect(status.disabledReasons).toEqual([]);

      const proMonthly = resolveCatalogItem(FULL_ENV, "pro_monthly");
      expect(proMonthly.priceId).toBe("price_test_pro_monthly");
      expect(proMonthly.priceConfigured).toBe(true);
      expect(proMonthly.taxCode).toBe("txcd_custom_saas");
      expect(proMonthly.product.unitAmountCents).toBe(900);

      const fallbackItem = resolveCatalogItem({}, "credits_pack_small");
      expect(fallbackItem.priceId).toBeNull();
      expect(fallbackItem.priceConfigured).toBe(false);
      expect(fallbackItem.taxCode).toBe("txcd_10103001");
    });

    it("contains zero hardcoded Stripe key prefixes in catalog config", () => {
      const serialized = JSON.stringify(STRIPE_CATALOG_CONFIG);
      expect(serialized).not.toMatch(/\bsk_live_|\bsk_test_|\bwhsec_/);
    });
  });

  describe("checkout session & billing portal builders (PRJ-5262, PRJ-5272)", () => {
    it("builds a dry-run safe checkout request when Stripe env is missing", () => {
      const res = buildCheckoutSessionRequest({
        productId: "pro_monthly",
        userId: "user_1",
        customerEmail: "u1@example.com",
        successUrl: "https://example.com/billing/success",
        cancelUrl: "https://example.com/billing/cancel",
        idempotencyKey: "idem_1",
        allowPromotionCodes: true,
      });

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.mode).toBe("dry_run");
      expect(res.dryRun).toBe(true);
      expect(res.billingEnabled).toBe(false);
      expect(res.disabledReason).toBe("stripe_secret_missing");
      expect(res.totalBeforeTaxCents).toBe(900);
      expect(res.request.endpoint).toBe("https://api.stripe.com/v1/checkout/sessions");
      expect(res.request.authHeaderAttached).toBe(false);
      expect(res.request.headers.Authorization).toBeUndefined();
      expect(res.request.headers["Idempotency-Key"]).toBe("idem_1");
      expect(res.request.formParams.mode).toBe("subscription");
      expect(res.request.formParams["automatic_tax[enabled]"]).toBe("true");
      expect(res.request.formParams["line_items[0][price]"]).toBe(
        "UNSET_STRIPE_PRICE_PRO_MONTHLY"
      );
      expect(res.request.formParams.allow_promotion_codes).toBe("true");
      expect(res.request.body).toContain("client_reference_id=user_1");
    });

    it("reports price_id_missing dry-run when secret is present but price env is absent", () => {
      const res = buildCheckoutSessionRequest(
        {
          productId: "credits_pack_medium",
          userId: "user_2",
          successUrl: "https://example.com/ok",
          cancelUrl: "https://example.com/cancel",
        },
        { STRIPE_SECRET_KEY: TEST_SECRET_KEY }
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.dryRun).toBe(true);
      expect(res.billingEnabled).toBe(false);
      expect(res.disabledReason).toBe("price_id_missing");
    });

    it("builds a live-ready checkout request without leaking raw secret into headers", () => {
      const res = buildCheckoutSessionRequest(
        {
          productId: "credits_pack_small",
          userId: "user_3",
          customerId: "cus_123",
          successUrl: "http://localhost:3000/ok",
          cancelUrl: "http://localhost:3000/cancel",
          quantity: 2,
          promotionCodeId: "promo_abc",
          metadata: { source: "account_settings" },
        },
        FULL_ENV
      );

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.mode).toBe("live");
      expect(res.dryRun).toBe(false);
      expect(res.billingEnabled).toBe(true);
      expect(res.disabledReason).toBeNull();
      expect(res.totalBeforeTaxCents).toBe(1000);
      expect(res.request.formParams.mode).toBe("payment");
      expect(res.request.formParams.customer).toBe("cus_123");
      expect(res.request.formParams["line_items[0][price]"]).toBe("price_test_credits_small");
      expect(res.request.formParams["discounts[0][promotion_code]"]).toBe("promo_abc");
      expect(res.request.formParams["metadata[source]"]).toBe("account_settings");
      expect(JSON.stringify(res)).not.toContain(TEST_SECRET_KEY);
    });

    it("enforces URL safety, ethical checkout invariants, and no-dark-patterns", () => {
      const badUrl = buildCheckoutSessionRequest({
        productId: "pro_monthly",
        userId: "u1",
        successUrl: "javascript:alert(1)",
        cancelUrl: "https://example.com/cancel",
      });
      expect(badUrl.ok).toBe(false);
      if (!badUrl.ok) expect(badUrl.error).toBe("invalid_url");

      const ethicalFail = buildCheckoutSessionRequest({
        productId: "pro_monthly",
        userId: "u1",
        successUrl: "https://example.com/ok",
        cancelUrl: "https://example.com/cancel",
        preselectedAddOns: true,
        cancelPathVisible: false,
        totalShownUpfront: false,
      });
      expect(ethicalFail.ok).toBe(false);
      if (!ethicalFail.ok) {
        expect(ethicalFail.error).toBe("ethical_checkout_violation");
        expect(ethicalFail.violations).toEqual([
          "preselected_add_ons",
          "hidden_cancel_path",
          "hidden_total",
        ]);
      }

      const darkPatternFail = buildCheckoutSessionRequest({
        productId: "pro_monthly",
        userId: "u1",
        successUrl: "https://example.com/ok",
        cancelUrl: "https://example.com/cancel",
        checkoutCopy: "Hurry! Only 1 left before this limited time only offer ends!",
      });
      expect(darkPatternFail.ok).toBe(false);
      if (!darkPatternFail.ok) {
        expect(darkPatternFail.error).toBe("dark_pattern_detected");
        expect(darkPatternFail.findings?.length).toBeGreaterThanOrEqual(2);
      }

      const badQty = buildCheckoutSessionRequest({
        productId: "pro_monthly",
        userId: "u1",
        successUrl: "https://example.com/ok",
        cancelUrl: "https://example.com/cancel",
        quantity: 0,
      });
      expect(badQty.ok).toBe(false);
      if (!badQty.ok) expect(badQty.error).toBe("invalid_quantity");
    });

    it("builds dry-run and live billing portal requests safely", () => {
      const dry = buildBillingPortalRequest({
        customerId: "cus_1",
        returnUrl: "https://example.com/settings",
      });
      expect(dry.ok).toBe(true);
      if (!dry.ok) return;
      expect(dry.dryRun).toBe(true);
      expect(dry.billingEnabled).toBe(false);
      expect(dry.disabledReason).toBe("stripe_secret_missing");
      expect(dry.cancelPathVisible).toBe(true);

      const live = buildBillingPortalRequest(
        {
          customerId: "cus_1",
          returnUrl: "https://example.com/settings",
          configurationId: "bpc_1",
          idempotencyKey: "portal_idem_1",
        },
        FULL_ENV
      );
      expect(live.ok).toBe(true);
      if (!live.ok) return;
      expect(live.mode).toBe("live");
      expect(live.billingEnabled).toBe(true);
      expect(live.request.formParams.configuration).toBe("bpc_1");
      expect(live.request.headers["Idempotency-Key"]).toBe("portal_idem_1");
      expect(JSON.stringify(live)).not.toContain(TEST_SECRET_KEY);
    });
  });

  describe("Stripe HMAC-SHA256 webhook verifier & processor (PRJ-5263)", () => {
    it("fails closed with 503 when STRIPE_WEBHOOK_SECRET is absent", async () => {
      const verified = await verifyStripeSignature({
        secret: undefined,
        header: `t=${BASE_SEC},v1=deadbeef`,
        rawBody: "{}",
        nowSec: BASE_SEC,
      });
      expect(verified.ok).toBe(false);
      if (!verified.ok) {
        expect(verified.status).toBe(503);
        expect(verified.error).toBe("webhook_secret_missing");
      }

      const processor = new InMemoryStripeWebhookProcessor({ webhookSecret: "   " });
      expect(processor.isEnabled()).toBe(false);
      const res = await processor.processEvent({
        header: `t=${BASE_SEC},v1=deadbeef`,
        rawBody: JSON.stringify({ id: "evt_1", type: "invoice.paid" }),
        nowSec: BASE_SEC,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(503);
        expect(res.error).toBe("webhook_secret_missing");
      }
    });

    it("verifies valid signatures, supports rotated v1 keys, and rejects tampering/replays", async () => {
      const body = JSON.stringify({ id: "evt_ok", type: "checkout.session.completed" });
      const validHeader = await signStripePayload(TEST_WEBHOOK_SECRET, BASE_SEC, body);

      const ok = await verifyStripeSignature({
        secret: TEST_WEBHOOK_SECRET,
        header: validHeader,
        rawBody: body,
        nowSec: BASE_SEC + 30,
      });
      expect(ok).toEqual({ ok: true, timestampSec: BASE_SEC });

      // Multiple v1 signatures (secret rotation)
      const rotatedHeader = `${validHeader.replace("v1=", "v1=0000,v1=")}`;
      const rotatedOk = await verifyStripeSignature({
        secret: TEST_WEBHOOK_SECRET,
        header: rotatedHeader,
        rawBody: body,
        nowSec: BASE_SEC,
      });
      expect(rotatedOk.ok).toBe(true);

      // Tampered payload
      const tampered = await verifyStripeSignature({
        secret: TEST_WEBHOOK_SECRET,
        header: validHeader,
        rawBody: body.replace("evt_ok", "evt_evil"),
        nowSec: BASE_SEC,
      });
      expect(tampered.ok).toBe(false);
      if (!tampered.ok) {
        expect(tampered.status).toBe(401);
        expect(tampered.error).toBe("invalid_signature");
      }

      // Expired replay timestamp
      const stale = await verifyStripeSignature({
        secret: TEST_WEBHOOK_SECRET,
        header: validHeader,
        rawBody: body,
        toleranceSec: 300,
        nowSec: BASE_SEC + 301,
      });
      expect(stale.ok).toBe(false);
      if (!stale.ok) {
        expect(stale.status).toBe(401);
        expect(stale.error).toBe("timestamp_out_of_range");
      }

      // Missing header
      const missing = await verifyStripeSignature({
        secret: TEST_WEBHOOK_SECRET,
        header: null,
        rawBody: body,
        nowSec: BASE_SEC,
      });
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.status).toBe(400);
    });

    it("deduplicates duplicate deliveries and retries cleanly after handler failure", async () => {
      const processor = new InMemoryStripeWebhookProcessor({
        webhookSecret: TEST_WEBHOOK_SECRET,
        toleranceSec: 300,
      });
      expect(processor.isEnabled()).toBe(true);

      const body = JSON.stringify({ id: "evt_100", type: "invoice.paid" });
      const header = await signStripePayload(TEST_WEBHOOK_SECRET, BASE_SEC, body);

      const failingHandler = vi.fn().mockRejectedValueOnce(new Error("transient db error"));
      const first = await processor.processEvent({
        header,
        rawBody: body,
        nowSec: BASE_SEC,
        nowMs: BASE_MS,
        handler: failingHandler,
      });
      expect(first.ok).toBe(false);
      if (!first.ok) expect(first.error).toBe("handler_failed");
      expect(processor.hasProcessed("evt_100")).toBe(false);

      const succeedingHandler = vi.fn().mockResolvedValue({ credited: 500 });
      const retry = await processor.processEvent({
        header,
        rawBody: body,
        nowSec: BASE_SEC + 10,
        nowMs: BASE_MS + 10_000,
        handler: succeedingHandler,
      });
      expect(retry.ok).toBe(true);
      if (retry.ok && retry.processed) {
        expect(retry.processed).toBe(true);
        expect(retry.duplicate).toBe(false);
        expect(retry.result).toEqual({ credited: 500 });
      }
      expect(processor.getProcessedCount()).toBe(1);
      expect(processor.listProcessedEventIds()).toEqual(["evt_100"]);
      expect(processor.getProcessedRecord("evt_100")?.eventType).toBe("invoice.paid");

      const duplicate = await processor.processEvent({
        header,
        rawBody: body,
        nowSec: BASE_SEC + 20,
        handler: succeedingHandler,
      });
      expect(duplicate.ok).toBe(true);
      if (duplicate.ok) {
        expect(duplicate.processed).toBe(false);
        expect(duplicate.duplicate).toBe(true);
      }
      expect(succeedingHandler).toHaveBeenCalledTimes(1);
    });
  });

  describe("CreditPackLedger: packs, expiry, FIFO, auto-refund & clawback (PRJ-5264)", () => {
    it("grants idempotently, consumes soonest-expiring pack first, and tracks expiring summary", () => {
      const ledger = new CreditPackLedger();

      const g1 = ledger.grantPack({
        userId: "u1",
        packId: "pack_long",
        amountCents: 1000,
        source: "purchase",
        reason: "Non-expiring pack",
        expiresAtMs: null,
        nowMs: BASE_MS,
      });
      const g1Dup = ledger.grantPack({
        userId: "u1",
        packId: "pack_long",
        amountCents: 1000,
        source: "purchase",
        reason: "Duplicate webhook",
        nowMs: BASE_MS,
      });
      expect(g1.idempotent).toBe(false);
      expect(g1Dup.idempotent).toBe(true);

      ledger.grantPack({
        userId: "u1",
        packId: "pack_soon",
        amountCents: 400,
        source: "promo",
        reason: "Expiring promo",
        expiresAtMs: BASE_MS + 10 * DAY_MS,
        nowMs: BASE_MS,
      });

      const summaryBefore = ledger.getBalanceSummary("u1", {
        nowMs: BASE_MS,
        expiringWithinDays: 30,
      });
      expect(summaryBefore.totalAvailableCents).toBe(1400);
      expect(summaryBefore.expiringSoonCents).toBe(400);

      // Must require explicit approval
      const unapproved = ledger.chargeForJob({
        userId: "u1",
        jobId: "job_1",
        amountCents: 600,
        approvalConfirmed: false,
        nowMs: BASE_MS,
      });
      expect(unapproved.ok).toBe(false);
      if (!unapproved.ok) expect(unapproved.error).toBe("approval_required");

      // FIFO consumes 400 from pack_soon and 200 from pack_long
      const charged = ledger.chargeForJob({
        userId: "u1",
        jobId: "job_1",
        amountCents: 600,
        approvalConfirmed: true,
        nowMs: BASE_MS,
      });
      expect(charged.ok).toBe(true);
      if (!charged.ok) return;
      expect(charged.balanceCents).toBe(800);
      expect(charged.allocations).toEqual([
        { packId: "pack_soon", amountCents: 400 },
        { packId: "pack_long", amountCents: 200 },
      ]);

      // Idempotent duplicate debit
      const dupCharge = ledger.chargeForJob({
        userId: "u1",
        jobId: "job_1",
        amountCents: 600,
        approvalConfirmed: true,
        nowMs: BASE_MS,
      });
      expect(dupCharge.ok).toBe(true);
      if (dupCharge.ok) {
        expect(dupCharge.idempotent).toBe(true);
        expect(dupCharge.balanceCents).toBe(800);
      }
    });

    it("expires due packs, auto-refunds failed jobs with grace replacement, and handles clawback", () => {
      const ledger = new CreditPackLedger();
      ledger.grantPack({
        userId: "u2",
        packId: "pack_exp",
        amountCents: 500,
        source: "subscription_allowance",
        reason: "Monthly allowance",
        expiresAtMs: BASE_MS + 5 * DAY_MS,
        nowMs: BASE_MS,
      });

      const charge = ledger.chargeForJob({
        userId: "u2",
        jobId: "job_fail",
        amountCents: 400,
        approvalConfirmed: true,
        nowMs: BASE_MS + DAY_MS,
      });
      expect(charge.ok).toBe(true);

      // Advance past expiry: remaining 100c expires, then job fails -> replacement pack granted with 30d grace
      const refundTime = BASE_MS + 6 * DAY_MS;
      const refund = ledger.refundFailedJob({
        userId: "u2",
        jobId: "job_fail",
        reason: "provider timeout",
        deliveredCount: 1,
        requestedCount: 4,
        nowMs: refundTime,
      });
      expect(refund.ok).toBe(true);
      if (!refund.ok) return;
      expect(refund.ratio).toBe(0.75);
      expect(refund.refundedCents).toBe(300);
      expect(refund.balanceCents).toBe(300);

      // Double-refund prevented
      const doubleRefund = ledger.refundFailedJob({
        userId: "u2",
        jobId: "job_fail",
        reason: "duplicate retry",
        nowMs: refundTime,
      });
      expect(doubleRefund.ok).toBe(false);
      if (!doubleRefund.ok) expect(doubleRefund.error).toBe("already_refunded");

      // Clawback never drives balance negative
      const cb = ledger.clawbackPack({
        userId: "u2",
        packId: "refund_job_fail",
        amountCents: 500,
        reason: "chargeback",
        nowMs: refundTime,
      });
      expect(cb.clawedBackCents).toBe(300);
      expect(cb.shortfallCents).toBe(200);
      expect(cb.balanceCents).toBe(0);

      const summary = ledger.getBalanceSummary("u2", { nowMs: refundTime });
      expect(summary.expiredCents).toBe(100);
      expect(summary.spentCents).toBe(400);
      expect(summary.refundedCents).toBe(300);
      expect(ledger.listEntries("u2").length).toBeGreaterThanOrEqual(5);
    });
  });

  describe("dunning retry schedule & grace-period state machine (PRJ-5266)", () => {
    it("transitions cleanly while keeping core creation and watermark-free export allowed", () => {
      expect(DEFAULT_DUNNING_RETRY_DAYS).toEqual([0, 1, 3, 5, 7]);

      const firstFail = evaluateDunningState({
        failedAtMs: BASE_MS,
        nowMs: BASE_MS + 1000,
        attemptCount: 1,
      });
      expect(firstFail.state).toBe("past_due_retrying");
      expect(firstFail.effectiveTier).toBe("pro");
      expect(firstFail.paidAiAllowed).toBe(true);
      expect(firstFail.emailTemplate).toBe("payment_failed_first");
      expect(firstFail.coreCreationAllowed).toBe(true);
      expect(firstFail.watermarkFreeExportAllowed).toBe(true);

      const finalGrace = evaluateDunningState({
        failedAtMs: BASE_MS,
        nowMs: BASE_MS + 6 * DAY_MS,
        attemptCount: 4,
      });
      expect(finalGrace.state).toBe("grace_period_final");
      expect(finalGrace.emailTemplate).toBe("final_warning");
      expect(finalGrace.paidAiAllowed).toBe(false);
      expect(finalGrace.effectiveTier).toBe("pro");
      expect(finalGrace.coreCreationAllowed).toBe(true);

      const downgraded = evaluateDunningState({
        failedAtMs: BASE_MS,
        nowMs: BASE_MS + 8 * DAY_MS,
        attemptCount: 5,
      });
      expect(downgraded.state).toBe("paused_downgraded_to_free");
      expect(downgraded.effectiveTier).toBe("free");
      expect(downgraded.paidAiAllowed).toBe(false);
      expect(downgraded.nextRetryAtMs).toBeNull();
      expect(downgraded.coreCreationAllowed).toBe(true);
      expect(downgraded.watermarkFreeExportAllowed).toBe(true);

      const recovered = evaluateDunningState({
        failedAtMs: BASE_MS,
        nowMs: BASE_MS + 2 * DAY_MS,
        attemptCount: 2,
        invoicePaid: true,
      });
      expect(recovered.state).toBe("active");
      expect(recovered.paidAiAllowed).toBe(true);
      expect(recovered.shouldSendEmail).toBe(false);
    });
  });

  describe("refunds, chargebacks & dispute tracker (PRJ-5267)", () => {
    it("enforces idempotency, caps cumulative refunds, and tracks dispute lifecycle", () => {
      const tracker = new InMemoryDisputeTracker();

      const r1 = tracker.recordRefund({
        refundId: "re_1",
        paymentIntentId: "pi_1",
        userId: "u1",
        amountCents: 600,
        originalAmountCents: 900,
        reason: "requested_by_customer",
        createdAtMs: BASE_MS,
      });
      expect(r1.ok && !r1.idempotent).toBe(true);

      const r1Dup = tracker.recordRefund({
        refundId: "re_1",
        paymentIntentId: "pi_1",
        userId: "u1",
        amountCents: 600,
        originalAmountCents: 900,
        reason: "requested_by_customer",
      });
      expect(r1Dup.ok && r1Dup.idempotent).toBe(true);

      const overRefund = tracker.recordRefund({
        refundId: "re_2",
        paymentIntentId: "pi_1",
        userId: "u1",
        amountCents: 400,
        originalAmountCents: 900,
        reason: "overage",
      });
      expect(overRefund.ok).toBe(false);
      if (!overRefund.ok) expect(overRefund.error).toBe("exceeds_original_amount");

      const d1 = tracker.openDispute({
        disputeId: "dp_1",
        paymentIntentId: "pi_2",
        userId: "u1",
        amountCents: 900,
        reason: "fraudulent",
        evidenceDueByMs: BASE_MS + 7 * DAY_MS,
        createdAtMs: BASE_MS,
      });
      expect(d1.dispute.status).toBe("needs_response");
      expect(d1.dispute.actionRequired).toBe(true);

      const riskOpen = tracker.getAccountRiskStatus("u1");
      expect(riskOpen.hasOpenDispute).toBe(true);
      expect(riskOpen.pausePaidAi).toBe(true);
      expect(riskOpen.coreExportAlwaysAllowed).toBe(true);

      const submitted = tracker.submitDisputeEvidence({
        disputeId: "dp_1",
        evidenceSummary: "Logs attached",
      });
      expect(submitted.ok).toBe(true);
      if (submitted.ok) {
        expect(submitted.dispute.status).toBe("under_review");
        expect(submitted.dispute.actionRequired).toBe(false);
      }

      const lost = tracker.updateDisputeStatus({ disputeId: "dp_1", status: "lost" });
      expect(lost.ok).toBe(true);

      const invalidReopen = tracker.updateDisputeStatus({
        disputeId: "dp_1",
        status: "needs_response",
      });
      expect(invalidReopen.ok).toBe(false);
      if (!invalidReopen.ok) expect(invalidReopen.error).toBe("invalid_transition");

      const summary = tracker.getSummary();
      expect(summary).toEqual({
        refundCount: 1,
        totalRefundedCents: 600,
        openDisputeCount: 0,
        wonDisputeCount: 0,
        lostDisputeCount: 1,
        totalDisputedLostCents: 900,
      });
    });
  });

  describe("promo codes, launch offers & beta grandfathering (PRJ-5268)", () => {
    const catalog: PromoOffer[] = [
      {
        code: "LAUNCH20",
        kind: "percent_off",
        value: 20,
        label: "20% off launch offer",
        startsAtMs: BASE_MS - DAY_MS,
        endsAtMs: BASE_MS + 30 * DAY_MS,
        maxRedemptions: 100,
        redemptionCount: 10,
        eligibleProductIds: ["pro_monthly", "pro_annual"],
        firstTimeOnly: true,
        durationMonths: 3,
      },
      {
        code: "BONUS5",
        kind: "bonus_credits_cents",
        value: 500,
        label: "$5 bonus credits",
      },
      {
        code: "EXPIRED",
        kind: "amount_off_cents",
        value: 300,
        label: "Expired",
        endsAtMs: BASE_MS - 1,
      },
      {
        code: "BETALOCK",
        kind: "beta_grandfather",
        value: 500,
        label: "Beta $5/mo lock",
        betaCohortOnly: true,
      },
    ];

    it("applies valid percent-off and bonus-credit promos and rejects invalid states", () => {
      const launch = evaluatePromoCode({
        code: "launch20",
        productId: "pro_monthly",
        nowMs: BASE_MS,
        catalog,
      });
      expect(launch.valid).toBe(true);
      expect(launch.appliedDiscountCents).toBe(180);
      expect(launch.finalAmountCents).toBe(720);
      expect(launch.renewalDisclosure).toContain("3 month(s)");

      const bonus = evaluatePromoCode({
        code: "BONUS5",
        productId: "credits_pack_small",
        nowMs: BASE_MS,
        catalog,
      });
      expect(bonus.valid).toBe(true);
      expect(bonus.bonusCreditsCents).toBe(500);
      expect(bonus.finalAmountCents).toBe(500);

      const expired = evaluatePromoCode({
        code: "EXPIRED",
        productId: "pro_monthly",
        nowMs: BASE_MS,
        catalog,
      });
      expect(expired.valid).toBe(false);
      expect(expired.reason).toBe("promo_expired");

      const existingBlocked = evaluatePromoCode({
        code: "LAUNCH20",
        productId: "pro_monthly",
        isExistingSubscriber: true,
        nowMs: BASE_MS,
        catalog,
      });
      expect(existingBlocked.valid).toBe(false);
      expect(existingBlocked.reason).toBe("first_time_only");

      const nonBeta = evaluatePromoCode({
        code: "BETALOCK",
        productId: "pro_monthly",
        isBetaUser: false,
        nowMs: BASE_MS,
        catalog,
      });
      expect(nonBeta.valid).toBe(false);
      expect(nonBeta.reason).toBe("beta_cohort_only");
    });

    it("honors beta-user grandfathering automatically even without a promo code", () => {
      const gf = evaluatePromoCode({
        productId: "pro_monthly",
        isBetaUser: true,
        betaGrandfatheredMonthlyCents: 500,
        nowMs: BASE_MS,
      });
      expect(gf.valid).toBe(true);
      expect(gf.grandfathered).toBe(true);
      expect(gf.finalAmountCents).toBe(500);
      expect(gf.appliedDiscountCents).toBe(400);
    });
  });

  describe("ethical limit-moment upgrade prompts (PRJ-5269)", () => {
    it("never prompts or paywalls anonymous creation or watermark-free export", () => {
      for (const action of [
        "anonymous_create",
        "local_edit",
        "export",
        "watermark_free_export",
        "core_template",
      ] as const) {
        const res = evaluateUpgradePrompt({ plan: "anonymous", action });
        expect(res.shouldPrompt).toBe(false);
        expect(res.blocked).toBe(false);
        expect(res.reason).toBe("core_feature_always_free");
        expect(res.dismissible).toBe(true);
      }
    });

    it("prompts gently at limits with clean copy and respects dismissal cooldown", () => {
      const withinLimit = evaluateUpgradePrompt({
        plan: "free",
        action: "saved_memes_limit",
        used: 10,
        limit: 500,
      });
      expect(withinLimit.shouldPrompt).toBe(false);
      expect(withinLimit.reason).toBe("within_limit");

      const atLimit = evaluateUpgradePrompt({
        plan: "free",
        action: "saved_memes_limit",
        used: 500,
        limit: 500,
        nowMs: BASE_MS,
      });
      expect(atLimit.shouldPrompt).toBe(true);
      expect(atLimit.blocked).toBe(false);
      expect(atLimit.dismissible).toBe(true);
      expect(atLimit.declineLabel).toBe("Continue free");
      expect(atLimit.darkPatternCheckClean).toBe(true);
      expect(
        checkDarkPatterns(`${atLimit.headline} ${atLimit.body} ${atLimit.declineLabel}`).clean
      ).toBe(true);

      const cooled = evaluateUpgradePrompt({
        plan: "free",
        action: "saved_memes_limit",
        used: 500,
        limit: 500,
        nowMs: BASE_MS + 60 * 60 * 1000,
        lastDismissedAtMs: BASE_MS,
      });
      expect(cooled.shouldPrompt).toBe(false);
      expect(cooled.reason).toBe("cooldown_active");
    });
  });

  describe("revenue dashboard metrics aggregator (PRJ-5270)", () => {
    it("computes MRR, ARR, ARPU, net revenue, rates, and NDR safely", () => {
      const metrics = computeRevenueDashboard({
        subscriptions: [
          { userId: "u1", interval: "month", priceCents: 900, status: "active" },
          {
            userId: "u2",
            interval: "month",
            priceCents: 500,
            status: "active",
            isBetaGrandfathered: true,
          },
          { userId: "u3", interval: "year", priceCents: 9000, status: "past_due" },
          { userId: "u4", interval: "month", priceCents: 900, status: "cancelled" },
        ],
        creditPackRevenueCents: 1500,
        refundedCents: 500,
        disputedLostCents: 0,
        freeUsersCount: 200,
        newPaidSubscribersInPeriod: 4,
        churnedSubscribersInPeriod: 1,
        startingActiveSubscribers: 4,
        priorMrrCents: 2000,
        expansionMrrCents: 400,
        contractionMrrCents: 100,
        stripeConfigured: false,
      });

      expect(metrics.activePaidSubscribers).toBe(3);
      expect(metrics.monthlySubscribers).toBe(2);
      expect(metrics.annualSubscribers).toBe(1);
      expect(metrics.activeBetaGrandfatheredCount).toBe(1);
      expect(metrics.mrrCents).toBe(2150);
      expect(metrics.arrCents).toBe(25800);
      expect(metrics.grossRevenueCents).toBe(3650);
      expect(metrics.netRevenueCents).toBe(3150);
      expect(metrics.freeToPaidConversionRatePercent).toBe(2);
      expect(metrics.churnRatePercent).toBe(25);
      expect(metrics.netDollarRetentionPercent).toBe(115);
      expect(metrics.stripeConfigured).toBe(false);

      // Zero-division safe
      const empty = computeRevenueDashboard({ subscriptions: [] });
      expect(empty.arpuCents).toBe(0);
      expect(empty.refundRatePercent).toBe(0);
      expect(empty.freeToPaidConversionRatePercent).toBe(0);
      expect(empty.netDollarRetentionPercent).toBeNull();
    });
  });

  describe("plan migration & price-change policy (PRJ-5271)", () => {
    it("prorates monthly->annual upgrades and preserves beta rates on price changes", () => {
      const mToA = planSubscriptionMigration({
        kind: "pro_monthly_to_annual",
        nowMs: BASE_MS + 15 * DAY_MS,
        currentPeriodStartMs: BASE_MS,
        currentPeriodEndMs: BASE_MS + 30 * DAY_MS,
      });
      expect(mToA.timing).toBe("immediate");
      expect(mToA.prorationCreditCents).toBe(450);
      expect(mToA.chargeDueNowCents).toBe(8550);
      expect(mToA.savingsVsMonthlyAnnualizedCents).toBe(1800);
      expect(mToA.cancelPathVisible).toBe(true);

      const gfChange = planSubscriptionMigration({
        kind: "price_change",
        currentPriceCents: 500,
        targetPriceCents: 1200,
        isBetaGrandfathered: true,
        nowMs: BASE_MS,
      });
      expect(gfChange.timing).toBe("unchanged");
      expect(gfChange.grandfatheredPricePreserved).toBe(true);
      expect(gfChange.targetRecurringPriceCents).toBe(500);
      expect(gfChange.requiresExplicitConsent).toBe(false);

      const standardIncrease = planSubscriptionMigration({
        kind: "price_change",
        currentPriceCents: 900,
        targetPriceCents: 1200,
        isBetaGrandfathered: false,
        nowMs: BASE_MS,
      });
      expect(standardIncrease.timing).toBe("after_notice");
      expect(standardIncrease.noticeRequiredDays).toBe(30);
      expect(standardIncrease.requiresExplicitConsent).toBe(true);

      const cancel = planSubscriptionMigration({
        kind: "pro_to_free",
        nowMs: BASE_MS,
        currentPeriodEndMs: BASE_MS + 20 * DAY_MS,
      });
      expect(cancel.timing).toBe("period_end");
      expect(cancel.targetRecurringPriceCents).toBe(0);
      expect(cancel.coreCreationAndExportPreserved).toBe(true);
    });
  });

  describe("R2 storage/egress compression & cleanup planner (PRJ-5278)", () => {
    it("deletes unreferenced stale artifacts, compresses large PNGs, and never deletes referenced memes", () => {
      const plan = planStorageCleanup(
        [
          {
            key: "tmp/draft-1.png",
            sizeBytes: 200_000,
            contentType: "image/png",
            createdAtMs: BASE_MS - 3 * DAY_MS,
            lastAccessedAtMs: BASE_MS - 3 * DAY_MS,
            referencedBySavedMeme: false,
          },
          {
            key: "renders/cache-old.webp",
            sizeBytes: 500_000,
            contentType: "image/webp",
            createdAtMs: BASE_MS - 60 * DAY_MS,
            lastAccessedAtMs: BASE_MS - 45 * DAY_MS,
            referencedBySavedMeme: false,
            isCompressed: true,
          },
          {
            key: "tmp/referenced-never-delete.png",
            sizeBytes: 100_000,
            contentType: "image/png",
            createdAtMs: BASE_MS - 10 * DAY_MS,
            lastAccessedAtMs: BASE_MS - 10 * DAY_MS,
            referencedBySavedMeme: true,
          },
          {
            key: "memes/cold-saved.webp",
            sizeBytes: 150_000,
            contentType: "image/webp",
            createdAtMs: BASE_MS - 120 * DAY_MS,
            lastAccessedAtMs: BASE_MS - 100 * DAY_MS,
            referencedBySavedMeme: true,
            isCompressed: true,
          },
          {
            key: "uploads/hot-small.webp",
            sizeBytes: 20_000,
            contentType: "image/webp",
            createdAtMs: BASE_MS - DAY_MS,
            lastAccessedAtMs: BASE_MS - 1000,
            referencedBySavedMeme: true,
            isCompressed: true,
          },
        ],
        { nowMs: BASE_MS }
      );

      expect(plan.deleteKeys).toEqual(["tmp/draft-1.png", "renders/cache-old.webp"]);
      expect(plan.compressKeys).toEqual(["tmp/referenced-never-delete.png"]);
      expect(plan.archiveKeys).toEqual(["memes/cold-saved.webp"]);
      expect(plan.deleteKeys).not.toContain("tmp/referenced-never-delete.png");
      expect(plan.reclaimableDeleteBytes).toBe(700_000);
      expect(plan.estimatedCompressSavingsBytes).toBe(30_000);
      expect(plan.totalEstimatedSavingsBytes).toBe(730_000);
      expect(plan.projectedBytesAfter).toBe(plan.totalBytesBefore - 730_000);
      expect(plan.estimatedMonthlyEgressSavingsUsd).toBe(0);
      expect(plan.estimatedMonthlyStorageSavingsUsd).toBeGreaterThan(0);
    });
  });
});
