/**
 * Edge-safe Stripe billing engine, webhooks, credit packs, dunning, refunds/disputes,
 * promos/grandfathering, ethical upgrade prompts, revenue analytics, plan migrations,
 * and R2 storage/egress cleanup planning.
 *
 * Covers:
 * - PRJ-5261: Stripe product/price/tax catalog config (env-mapped price IDs)
 * - PRJ-5262: Checkout session & Billing Portal request builders (dry-run safe)
 * - PRJ-5263: Idempotent, replay-safe HMAC-SHA256 Stripe webhook verifier & processor
 * - PRJ-5264: Credit packs, balance, expiry & failed-job auto-refund manager
 * - PRJ-5266: Dunning failed-payment retry schedule & grace-period state machine
 * - PRJ-5267: Refunds, chargebacks & dispute tracker
 * - PRJ-5268: Promo codes, launch offers & beta-user grandfathering evaluator
 * - PRJ-5269: Limit-moment upgrade prompt evaluator (never paywalls core creation/export)
 * - PRJ-5270: Revenue & conversion dashboard metrics aggregator
 * - PRJ-5271: Annual plan / price-change / plan-migration policy helper
 * - PRJ-5272: Ethical checkout & fail-closed Stripe configuration invariants
 * - PRJ-5278: R2 storage/egress compression & cleanup planner
 *
 * Security & ethics invariants:
 * - Zero Node-only dependencies (Web Crypto API only via `./webhooks`).
 * - Zero hardcoded Stripe API keys, webhook secrets, or live price IDs.
 * - Strictly fails closed / disabled when `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET`
 *   are absent or blank.
 * - Core creation and watermark-free export remain `$0` forever across all states.
 */

import {
  PRICING_TIERS,
  checkDarkPatterns,
  validateCheckoutOptions,
  type DarkPatternFinding,
  type PricingTierId,
} from "@meme/shared";
import { computePartialRefundRatio } from "./credits-ledger";
import { signWebhookPayload, verifyWebhookSignature } from "./webhooks";

const DAY_MS = 24 * 60 * 60 * 1000;
const MICRO_USD_SCALE = 1_000_000;
const BYTES_PER_GB = 1024 * 1024 * 1024;
/** Cloudflare R2 Standard storage pricing ($0.015 per GB-month; egress is $0). */
const R2_STORAGE_USD_PER_GB_MONTH = 0.015;
const R2_EGRESS_USD_PER_GB = 0;

function nonEmpty(value: string | undefined | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function roundUsd(amountUsd: number): number {
  return Math.round(amountUsd * MICRO_USD_SCALE) / MICRO_USD_SCALE;
}

function roundPercent(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  return Math.round((numerator / denominator) * 10_000) / 100;
}

function nonNegativeInt(value: number | undefined, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

function assertPositiveInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive integer.`);
  }
}

function validateRedirectUrl(rawUrl: string): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = nonEmpty(rawUrl);
  if (!trimmed) {
    return { ok: false, message: "Redirect URL must be non-empty." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: "Redirect URL is not a valid URL." };
  }
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    return {
      ok: false,
      message: "Redirect URL must use https: (or http://localhost for local development).",
    };
  }
  return { ok: true, url: parsed.toString() };
}

function encodeFormBody(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
}

// ---------------------------------------------------------------------------
// PRJ-5261: Stripe product / price / tax catalog config (env-mapped price IDs)
// ---------------------------------------------------------------------------

export interface StripeBillingEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_PRO_MONTHLY?: string;
  STRIPE_PRICE_PRO_ANNUAL?: string;
  STRIPE_PRICE_CREDITS_PACK_SMALL?: string;
  STRIPE_PRICE_CREDITS_PACK_MEDIUM?: string;
  STRIPE_PRICE_CREDITS_PACK_LARGE?: string;
  STRIPE_TAX_CODE_SAAS?: string;
  STRIPE_TAX_CODE_CREDITS?: string;
}

export type StripeProductId =
  | "pro_monthly"
  | "pro_annual"
  | "credits_pack_small"
  | "credits_pack_medium"
  | "credits_pack_large";

export type StripePriceEnvKey =
  | "STRIPE_PRICE_PRO_MONTHLY"
  | "STRIPE_PRICE_PRO_ANNUAL"
  | "STRIPE_PRICE_CREDITS_PACK_SMALL"
  | "STRIPE_PRICE_CREDITS_PACK_MEDIUM"
  | "STRIPE_PRICE_CREDITS_PACK_LARGE";

export type StripeTaxCodeEnvKey = "STRIPE_TAX_CODE_SAAS" | "STRIPE_TAX_CODE_CREDITS";

export interface StripeCatalogProduct {
  id: StripeProductId;
  label: string;
  billingMode: "subscription" | "one_time";
  interval: "month" | "year" | null;
  currency: "usd";
  unitAmountCents: number;
  priceEnvKey: StripePriceEnvKey;
  taxCodeEnvKey: StripeTaxCodeEnvKey;
  defaultTaxCode: string;
  taxBehavior: "exclusive";
  automaticTax: true;
  tierGranted: PricingTierId | null;
  includedCreditsCents: number;
  creditExpiryDays: number | null;
  description: string;
}

const PRO_MONTHLY_CENTS = Math.round(PRICING_TIERS.pro.monthlyPriceUsd * 100);
const PRO_MONTHLY_AI_CENTS = Math.round(PRICING_TIERS.pro.aiCapUsdByDefault * 100);

export const STRIPE_CATALOG_CONFIG = {
  currency: "usd" as const,
  apiVersion: "2024-12-18.acacia" as const,
  coreFreeForever: {
    anonymousMonthlyPriceCents: 0,
    freeMonthlyPriceCents: 0,
    watermarkFreeExport: true,
    unlimitedLocalEdits: true,
    defaultAiCapCents: 0,
  },
  products: {
    pro_monthly: {
      id: "pro_monthly",
      label: "Pro Monthly",
      billingMode: "subscription",
      interval: "month",
      currency: "usd",
      unitAmountCents: PRO_MONTHLY_CENTS,
      priceEnvKey: "STRIPE_PRICE_PRO_MONTHLY",
      taxCodeEnvKey: "STRIPE_TAX_CODE_SAAS",
      defaultTaxCode: "txcd_10103001",
      taxBehavior: "exclusive",
      automaticTax: true,
      tierGranted: "pro",
      includedCreditsCents: PRO_MONTHLY_AI_CENTS,
      creditExpiryDays: 31,
      description:
        "Optional monthly Pro plan with transparent billing, upfront total, one-click cancellation, and capped monthly AI allowance.",
    },
    pro_annual: {
      id: "pro_annual",
      label: "Pro Annual",
      billingMode: "subscription",
      interval: "year",
      currency: "usd",
      unitAmountCents: PRO_MONTHLY_CENTS * 10,
      priceEnvKey: "STRIPE_PRICE_PRO_ANNUAL",
      taxCodeEnvKey: "STRIPE_TAX_CODE_SAAS",
      defaultTaxCode: "txcd_10103001",
      taxBehavior: "exclusive",
      automaticTax: true,
      tierGranted: "pro",
      includedCreditsCents: PRO_MONTHLY_AI_CENTS * 12,
      creditExpiryDays: 365,
      description:
        "Optional annual Pro plan billed once per year (2 months free compared to monthly). Cancel anytime from Account Settings.",
    },
    credits_pack_small: {
      id: "credits_pack_small",
      label: "AI Credits Pack (Small - $5)",
      billingMode: "one_time",
      interval: null,
      currency: "usd",
      unitAmountCents: 500,
      priceEnvKey: "STRIPE_PRICE_CREDITS_PACK_SMALL",
      taxCodeEnvKey: "STRIPE_TAX_CODE_CREDITS",
      defaultTaxCode: "txcd_10103001",
      taxBehavior: "exclusive",
      automaticTax: true,
      tierGranted: null,
      includedCreditsCents: 500,
      creditExpiryDays: 365,
      description: "Optional one-time $5 AI credit pack. Expires 365 days after purchase. Never required for core creation or exports.",
    },
    credits_pack_medium: {
      id: "credits_pack_medium",
      label: "AI Credits Pack (Medium - $15)",
      billingMode: "one_time",
      interval: null,
      currency: "usd",
      unitAmountCents: 1500,
      priceEnvKey: "STRIPE_PRICE_CREDITS_PACK_MEDIUM",
      taxCodeEnvKey: "STRIPE_TAX_CODE_CREDITS",
      defaultTaxCode: "txcd_10103001",
      taxBehavior: "exclusive",
      automaticTax: true,
      tierGranted: null,
      includedCreditsCents: 1500,
      creditExpiryDays: 365,
      description: "Optional one-time $15 AI credit pack. Expires 365 days after purchase. Never required for core creation or exports.",
    },
    credits_pack_large: {
      id: "credits_pack_large",
      label: "AI Credits Pack (Large - $40)",
      billingMode: "one_time",
      interval: null,
      currency: "usd",
      unitAmountCents: 4000,
      priceEnvKey: "STRIPE_PRICE_CREDITS_PACK_LARGE",
      taxCodeEnvKey: "STRIPE_TAX_CODE_CREDITS",
      defaultTaxCode: "txcd_10103001",
      taxBehavior: "exclusive",
      automaticTax: true,
      tierGranted: null,
      includedCreditsCents: 4000,
      creditExpiryDays: 365,
      description: "Optional one-time $40 AI credit pack. Expires 365 days after purchase. Never required for core creation or exports.",
    },
  } as Readonly<Record<StripeProductId, StripeCatalogProduct>>,
} as const;

export interface BillingCapabilityStatus {
  billingEnabled: boolean;
  webhooksEnabled: boolean;
  hasSecretKey: boolean;
  hasWebhookSecret: boolean;
  configuredProductIds: StripeProductId[];
  missingPriceEnvKeys: StripePriceEnvKey[];
  disabledReasons: Array<"stripe_secret_missing" | "stripe_webhook_secret_missing">;
  coreCreationAlwaysFree: true;
  watermarkFreeExportAlwaysFree: true;
}

export function getBillingCapabilityStatus(env: StripeBillingEnv = {}): BillingCapabilityStatus {
  const hasSecretKey = nonEmpty(env.STRIPE_SECRET_KEY) !== null;
  const hasWebhookSecret = nonEmpty(env.STRIPE_WEBHOOK_SECRET) !== null;
  const configuredProductIds: StripeProductId[] = [];
  const missingPriceEnvKeys: StripePriceEnvKey[] = [];

  for (const product of Object.values(STRIPE_CATALOG_CONFIG.products)) {
    if (nonEmpty(env[product.priceEnvKey])) {
      configuredProductIds.push(product.id);
    } else {
      missingPriceEnvKeys.push(product.priceEnvKey);
    }
  }

  const disabledReasons: BillingCapabilityStatus["disabledReasons"] = [];
  if (!hasSecretKey) disabledReasons.push("stripe_secret_missing");
  if (!hasWebhookSecret) disabledReasons.push("stripe_webhook_secret_missing");

  return {
    billingEnabled: hasSecretKey && hasWebhookSecret,
    webhooksEnabled: hasWebhookSecret,
    hasSecretKey,
    hasWebhookSecret,
    configuredProductIds,
    missingPriceEnvKeys,
    disabledReasons,
    coreCreationAlwaysFree: true,
    watermarkFreeExportAlwaysFree: true,
  };
}

export interface ResolvedCatalogItem {
  product: StripeCatalogProduct;
  priceId: string | null;
  priceConfigured: boolean;
  taxCode: string;
}

export function resolveCatalogItem(
  env: StripeBillingEnv,
  productId: StripeProductId
): ResolvedCatalogItem {
  const product = STRIPE_CATALOG_CONFIG.products[productId];
  const priceId = nonEmpty(env[product.priceEnvKey]);
  const taxCode = nonEmpty(env[product.taxCodeEnvKey]) ?? product.defaultTaxCode;
  return {
    product,
    priceId,
    priceConfigured: priceId !== null,
    taxCode,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5262: Checkout session & Billing Portal request builders (dry-run safe)
// ---------------------------------------------------------------------------

export interface CheckoutSessionRequestInput {
  productId: StripeProductId;
  userId: string;
  customerId?: string;
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
  quantity?: number;
  idempotencyKey?: string;
  promotionCodeId?: string;
  allowPromotionCodes?: boolean;
  preselectedAddOns?: boolean;
  cancelPathVisible?: boolean;
  totalShownUpfront?: boolean;
  checkoutCopy?: string;
  metadata?: Record<string, string>;
}

export interface StripeRequestEnvelope {
  endpoint: string;
  method: "POST";
  headers: Record<string, string>;
  formParams: Record<string, string>;
  body: string;
  idempotencyKey: string | null;
  authHeaderAttached: boolean;
}

export type BuildCheckoutSessionResult =
  | {
      ok: true;
      mode: "live" | "dry_run";
      billingEnabled: boolean;
      dryRun: boolean;
      disabledReason: "stripe_secret_missing" | "price_id_missing" | null;
      product: StripeCatalogProduct;
      taxCode: string;
      totalBeforeTaxCents: number;
      request: StripeRequestEnvelope;
    }
  | {
      ok: false;
      error:
        | "invalid_product"
        | "invalid_user"
        | "invalid_quantity"
        | "invalid_url"
        | "ethical_checkout_violation"
        | "dark_pattern_detected";
      message: string;
      violations?: string[];
      findings?: DarkPatternFinding[];
    };

export function buildCheckoutSessionRequest(
  input: CheckoutSessionRequestInput,
  env: StripeBillingEnv = {}
): BuildCheckoutSessionResult {
  const product = STRIPE_CATALOG_CONFIG.products[input.productId];
  if (!product) {
    return {
      ok: false,
      error: "invalid_product",
      message: `Unknown billing product: ${String(input.productId)}.`,
    };
  }

  const userId = nonEmpty(input.userId);
  if (!userId) {
    return {
      ok: false,
      error: "invalid_user",
      message: "userId must be non-empty.",
    };
  }

  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    return {
      ok: false,
      error: "invalid_quantity",
      message: "quantity must be an integer between 1 and 100.",
    };
  }

  const successCheck = validateRedirectUrl(input.successUrl);
  if (!successCheck.ok) {
    return { ok: false, error: "invalid_url", message: `successUrl: ${successCheck.message}` };
  }
  const cancelCheck = validateRedirectUrl(input.cancelUrl);
  if (!cancelCheck.ok) {
    return { ok: false, error: "invalid_url", message: `cancelUrl: ${cancelCheck.message}` };
  }

  const checkoutValidation = validateCheckoutOptions({
    preselectedAddOns: input.preselectedAddOns ?? false,
    cancelPathVisible: input.cancelPathVisible ?? true,
    totalShownUpfront: input.totalShownUpfront ?? true,
  });
  if (!checkoutValidation.valid) {
    return {
      ok: false,
      error: "ethical_checkout_violation",
      message: checkoutValidation.violations.map((v) => v.message).join(" "),
      violations: checkoutValidation.violations.map((v) => v.code),
    };
  }

  if (typeof input.checkoutCopy === "string" && input.checkoutCopy.length > 0) {
    const dp = checkDarkPatterns(input.checkoutCopy);
    if (!dp.clean) {
      return {
        ok: false,
        error: "dark_pattern_detected",
        message: "Checkout copy violates no-dark-patterns policy.",
        findings: dp.findings,
      };
    }
  }

  const hasSecret = nonEmpty(env.STRIPE_SECRET_KEY) !== null;
  const resolved = resolveCatalogItem(env, product.id);
  const priceToken = resolved.priceId ?? `UNSET_${product.priceEnvKey}`;
  const isLive = hasSecret && resolved.priceConfigured;
  const disabledReason = !hasSecret
    ? "stripe_secret_missing"
    : !resolved.priceConfigured
      ? "price_id_missing"
      : null;

  const formParams: Record<string, string> = {
    mode: product.billingMode === "subscription" ? "subscription" : "payment",
    "line_items[0][price]": priceToken,
    "line_items[0][quantity]": String(quantity),
    "automatic_tax[enabled]": "true",
    success_url: successCheck.url,
    cancel_url: cancelCheck.url,
    client_reference_id: userId,
    "metadata[user_id]": userId,
    "metadata[product_id]": product.id,
    "metadata[tax_code]": resolved.taxCode,
    "metadata[cancel_path_visible]": "true",
  };

  const customerId = nonEmpty(input.customerId);
  const customerEmail = nonEmpty(input.customerEmail);
  if (customerId) {
    formParams.customer = customerId;
  } else if (customerEmail) {
    formParams.customer_email = customerEmail;
  }

  const promoId = nonEmpty(input.promotionCodeId);
  if (promoId) {
    formParams["discounts[0][promotion_code]"] = promoId;
  } else if (input.allowPromotionCodes) {
    formParams.allow_promotion_codes = "true";
  }

  if (input.metadata) {
    for (const [k, v] of Object.entries(input.metadata)) {
      const cleanKey = nonEmpty(k);
      if (cleanKey && typeof v === "string") {
        formParams[`metadata[${cleanKey}]`] = v;
      }
    }
  }

  const idempotencyKey = nonEmpty(input.idempotencyKey);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    "Stripe-Version": STRIPE_CATALOG_CONFIG.apiVersion,
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  // Raw secret keys are never copied into serializable request objects.
  // Callers performing live HTTP requests inject `Authorization: Bearer ${env.STRIPE_SECRET_KEY}` at transport time.
  return {
    ok: true,
    mode: isLive ? "live" : "dry_run",
    billingEnabled: isLive,
    dryRun: !isLive,
    disabledReason,
    product,
    taxCode: resolved.taxCode,
    totalBeforeTaxCents: product.unitAmountCents * quantity,
    request: {
      endpoint: "https://api.stripe.com/v1/checkout/sessions",
      method: "POST",
      headers,
      formParams,
      body: encodeFormBody(formParams),
      idempotencyKey,
      authHeaderAttached: false,
    },
  };
}

export interface BillingPortalRequestInput {
  customerId: string;
  returnUrl: string;
  configurationId?: string;
  idempotencyKey?: string;
}

export type BuildBillingPortalResult =
  | {
      ok: true;
      mode: "live" | "dry_run";
      billingEnabled: boolean;
      dryRun: boolean;
      disabledReason: "stripe_secret_missing" | null;
      cancelPathVisible: true;
      request: StripeRequestEnvelope;
    }
  | {
      ok: false;
      error: "invalid_customer" | "invalid_url";
      message: string;
    };

export function buildBillingPortalRequest(
  input: BillingPortalRequestInput,
  env: StripeBillingEnv = {}
): BuildBillingPortalResult {
  const customerId = nonEmpty(input.customerId);
  if (!customerId) {
    return {
      ok: false,
      error: "invalid_customer",
      message: "customerId must be non-empty.",
    };
  }

  const returnCheck = validateRedirectUrl(input.returnUrl);
  if (!returnCheck.ok) {
    return { ok: false, error: "invalid_url", message: `returnUrl: ${returnCheck.message}` };
  }

  const hasSecret = nonEmpty(env.STRIPE_SECRET_KEY) !== null;
  const formParams: Record<string, string> = {
    customer: customerId,
    return_url: returnCheck.url,
  };
  const configurationId = nonEmpty(input.configurationId);
  if (configurationId) {
    formParams.configuration = configurationId;
  }

  const idempotencyKey = nonEmpty(input.idempotencyKey);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    "Stripe-Version": STRIPE_CATALOG_CONFIG.apiVersion,
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  return {
    ok: true,
    mode: hasSecret ? "live" : "dry_run",
    billingEnabled: hasSecret,
    dryRun: !hasSecret,
    disabledReason: hasSecret ? null : "stripe_secret_missing",
    cancelPathVisible: true,
    request: {
      endpoint: "https://api.stripe.com/v1/billing_portal/sessions",
      method: "POST",
      headers,
      formParams,
      body: encodeFormBody(formParams),
      idempotencyKey,
      authHeaderAttached: false,
    },
  };
}

// ---------------------------------------------------------------------------
// PRJ-5263: Idempotent, replay-safe HMAC-SHA256 Stripe webhook verifier/processor
// ---------------------------------------------------------------------------

export interface VerifyStripeSignatureInput {
  secret?: string | null;
  header: string | null | undefined;
  rawBody: string;
  toleranceSec?: number;
  nowSec?: number;
}

export type VerifyStripeSignatureResult =
  | { ok: true; timestampSec: number }
  | {
      ok: false;
      status: 400 | 401 | 503;
      error:
        | "webhook_secret_missing"
        | "invalid_header"
        | "missing_signature"
        | "timestamp_out_of_range"
        | "invalid_signature";
      message: string;
    };

export async function signStripePayload(
  secret: string,
  timestampSec: number,
  rawBody: string
): Promise<string> {
  return signWebhookPayload(secret, timestampSec, rawBody);
}

/**
 * Verifies a `stripe-signature` header using constant-time Web Crypto HMAC-SHA256
 * with timestamp replay protection. Strictly fails closed when secret is absent.
 */
export async function verifyStripeSignature(
  input: VerifyStripeSignatureInput
): Promise<VerifyStripeSignatureResult> {
  const secret = nonEmpty(input.secret);
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: "webhook_secret_missing",
      message: "Stripe webhook processing is disabled because STRIPE_WEBHOOK_SECRET is not configured.",
    };
  }

  const header = nonEmpty(input.header);
  if (!header) {
    return {
      ok: false,
      status: 400,
      error: "invalid_header",
      message: "Missing stripe-signature header.",
    };
  }

  const res = await verifyWebhookSignature({
    secret,
    header,
    body: input.rawBody,
    toleranceSec: input.toleranceSec,
    nowSec: input.nowSec,
  });

  if (res.ok) {
    return { ok: true, timestampSec: res.timestampSec };
  }

  if (res.error === "invalid_secret") {
    return {
      ok: false,
      status: 503,
      error: "webhook_secret_missing",
      message: "Stripe webhook processing is disabled because STRIPE_WEBHOOK_SECRET is not configured.",
    };
  }

  const status = res.error === "invalid_header" || res.error === "missing_signature" ? 400 : 401;
  return {
    ok: false,
    status,
    error: res.error,
    message: res.message,
  };
}

export interface StripeWebhookEvent<TData = Record<string, unknown>> {
  id: string;
  type: string;
  created?: number;
  data?: { object?: TData };
}

export interface ProcessedWebhookRecord {
  eventId: string;
  eventType: string;
  receivedAtMs: number;
  signatureTimestampSec: number;
}

export interface StripeWebhookProcessorOptions {
  webhookSecret?: string | null;
  toleranceSec?: number;
}

export type ProcessWebhookResult<TResult = unknown> =
  | {
      ok: true;
      status: 200;
      processed: true;
      duplicate: false;
      eventId: string;
      eventType: string;
      signatureTimestampSec: number;
      result?: TResult;
    }
  | {
      ok: true;
      status: 200;
      processed: false;
      duplicate: true;
      eventId: string;
      eventType: string;
      signatureTimestampSec: number;
    }
  | {
      ok: false;
      status: 400 | 401 | 500 | 503;
      processed: false;
      duplicate: false;
      error:
        | "webhook_secret_missing"
        | "invalid_header"
        | "missing_signature"
        | "timestamp_out_of_range"
        | "invalid_signature"
        | "invalid_payload"
        | "handler_failed";
      message: string;
    };

export class InMemoryStripeWebhookProcessor {
  private readonly webhookSecret: string | null;
  private readonly toleranceSec?: number;
  private readonly processedEvents = new Map<string, ProcessedWebhookRecord>();

  constructor(options: StripeWebhookProcessorOptions = {}) {
    this.webhookSecret = nonEmpty(options.webhookSecret);
    this.toleranceSec = options.toleranceSec;
  }

  isEnabled(): boolean {
    return this.webhookSecret !== null;
  }

  hasProcessed(eventId: string): boolean {
    return this.processedEvents.has(eventId);
  }

  getProcessedCount(): number {
    return this.processedEvents.size;
  }

  getProcessedRecord(eventId: string): ProcessedWebhookRecord | null {
    const rec = this.processedEvents.get(eventId);
    return rec ? { ...rec } : null;
  }

  listProcessedEventIds(): string[] {
    return Array.from(this.processedEvents.keys());
  }

  async processEvent<TResult = unknown>(input: {
    header: string | null | undefined;
    rawBody: string;
    nowSec?: number;
    nowMs?: number;
    handler?: (event: StripeWebhookEvent) => TResult | Promise<TResult>;
  }): Promise<ProcessWebhookResult<TResult>> {
    const verified = await verifyStripeSignature({
      secret: this.webhookSecret,
      header: input.header,
      rawBody: input.rawBody,
      toleranceSec: this.toleranceSec,
      nowSec: input.nowSec,
    });

    if (!verified.ok) {
      return {
        ok: false,
        status: verified.status,
        processed: false,
        duplicate: false,
        error: verified.error,
        message: verified.message,
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(input.rawBody);
    } catch {
      return {
        ok: false,
        status: 400,
        processed: false,
        duplicate: false,
        error: "invalid_payload",
        message: "Webhook body is not valid JSON.",
      };
    }

    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof (parsed as StripeWebhookEvent).id !== "string" ||
      !(parsed as StripeWebhookEvent).id.trim() ||
      typeof (parsed as StripeWebhookEvent).type !== "string" ||
      !(parsed as StripeWebhookEvent).type.trim()
    ) {
      return {
        ok: false,
        status: 400,
        processed: false,
        duplicate: false,
        error: "invalid_payload",
        message: "Webhook event must include non-empty string id and type fields.",
      };
    }

    const event = parsed as StripeWebhookEvent;
    const eventId = event.id.trim();
    const eventType = event.type.trim();

    if (this.processedEvents.has(eventId)) {
      return {
        ok: true,
        status: 200,
        processed: false,
        duplicate: true,
        eventId,
        eventType,
        signatureTimestampSec: verified.timestampSec,
      };
    }

    let handlerResult: TResult | undefined;
    if (input.handler) {
      try {
        handlerResult = await input.handler(event);
      } catch (err) {
        return {
          ok: false,
          status: 500,
          processed: false,
          duplicate: false,
          error: "handler_failed",
          message: err instanceof Error ? err.message : "Webhook handler failed.",
        };
      }
    }

    this.processedEvents.set(eventId, {
      eventId,
      eventType,
      receivedAtMs: input.nowMs ?? Date.now(),
      signatureTimestampSec: verified.timestampSec,
    });

    return {
      ok: true,
      status: 200,
      processed: true,
      duplicate: false,
      eventId,
      eventType,
      signatureTimestampSec: verified.timestampSec,
      result: handlerResult,
    };
  }
}

// ---------------------------------------------------------------------------
// PRJ-5264: Credit packs, balance, expiry & failed-job auto-refund manager
// ---------------------------------------------------------------------------

export type CreditPackSource = "purchase" | "subscription_allowance" | "promo" | "refund_replacement";

export interface CreditPackRecord {
  packId: string;
  userId: string;
  source: CreditPackSource;
  originalCents: number;
  remainingCents: number;
  grantedAtMs: number;
  expiresAtMs: number | null;
  expired: boolean;
  reason: string;
}

export type CreditPackLedgerKind = "grant" | "debit" | "refund" | "expire" | "clawback";

export interface CreditPackLedgerEntry {
  id: string;
  userId: string;
  packId: string | null;
  jobId: string | null;
  kind: CreditPackLedgerKind;
  deltaCents: number;
  reason: string;
  createdAtMs: number;
}

interface JobAllocation {
  packId: string;
  amountCents: number;
}

interface JobDebitRecord {
  jobId: string;
  userId: string;
  amountCents: number;
  allocations: JobAllocation[];
  entry: CreditPackLedgerEntry;
  refunded: boolean;
  refundedCents: number;
}

export interface CreditBalanceSummary {
  totalAvailableCents: number;
  expiringSoonCents: number;
  expiringWithinDays: number;
  expiredCents: number;
  spentCents: number;
  refundedCents: number;
  activePacks: CreditPackRecord[];
}

export class CreditPackLedger {
  private seq = 0;
  private readonly packsById = new Map<string, CreditPackRecord>();
  private readonly packsByUser = new Map<string, CreditPackRecord[]>();
  private readonly entriesByUser = new Map<string, CreditPackLedgerEntry[]>();
  private readonly debitsByUserJob = new Map<string, JobDebitRecord>();

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  private userJobKey(userId: string, jobId: string): string {
    return `${userId}\0${jobId}`;
  }

  private appendEntry(entry: Omit<CreditPackLedgerEntry, "id">): CreditPackLedgerEntry {
    const full: CreditPackLedgerEntry = { id: this.nextId("cpl"), ...entry };
    const list = this.entriesByUser.get(entry.userId) ?? [];
    list.push(full);
    this.entriesByUser.set(entry.userId, list);
    return { ...full };
  }

  grantPack(input: {
    userId: string;
    packId?: string;
    amountCents: number;
    source: CreditPackSource;
    reason: string;
    expiresAtMs?: number | null;
    nowMs?: number;
  }): { pack: CreditPackRecord; idempotent: boolean; balanceCents: number } {
    assertPositiveInt(input.amountCents, "amountCents");
    const nowMs = input.nowMs ?? Date.now();
    const packId = nonEmpty(input.packId) ?? this.nextId("pack");

    const existing = this.packsById.get(packId);
    if (existing) {
      return {
        pack: { ...existing },
        idempotent: true,
        balanceCents: this.getBalanceCents(existing.userId, nowMs),
      };
    }

    const pack: CreditPackRecord = {
      packId,
      userId: input.userId,
      source: input.source,
      originalCents: input.amountCents,
      remainingCents: input.amountCents,
      grantedAtMs: nowMs,
      expiresAtMs: input.expiresAtMs ?? null,
      expired: false,
      reason: input.reason,
    };

    this.packsById.set(packId, pack);
    const userPacks = this.packsByUser.get(input.userId) ?? [];
    userPacks.push(pack);
    this.packsByUser.set(input.userId, userPacks);

    this.appendEntry({
      userId: input.userId,
      packId,
      jobId: null,
      kind: "grant",
      deltaCents: input.amountCents,
      reason: input.reason,
      createdAtMs: nowMs,
    });

    return {
      pack: { ...pack },
      idempotent: false,
      balanceCents: this.getBalanceCents(input.userId, nowMs),
    };
  }

  expireDuePacks(
    userId: string,
    nowMs = Date.now()
  ): { expiredCents: number; expiredPackIds: string[] } {
    const packs = this.packsByUser.get(userId) ?? [];
    let expiredCents = 0;
    const expiredPackIds: string[] = [];

    for (const pack of packs) {
      if (
        !pack.expired &&
        pack.expiresAtMs !== null &&
        pack.expiresAtMs <= nowMs
      ) {
        pack.expired = true;
        if (pack.remainingCents > 0) {
          const amount = pack.remainingCents;
          pack.remainingCents = 0;
          expiredCents += amount;
          expiredPackIds.push(pack.packId);
          this.appendEntry({
            userId,
            packId: pack.packId,
            jobId: null,
            kind: "expire",
            deltaCents: -amount,
            reason: `Pack ${pack.packId} expired`,
            createdAtMs: nowMs,
          });
        }
      }
    }

    return { expiredCents, expiredPackIds };
  }

  getBalanceCents(userId: string, nowMs = Date.now()): number {
    this.expireDuePacks(userId, nowMs);
    const packs = this.packsByUser.get(userId) ?? [];
    return packs.reduce((sum, p) => (p.expired ? sum : sum + p.remainingCents), 0);
  }

  getBalanceSummary(
    userId: string,
    options: { nowMs?: number; expiringWithinDays?: number } = {}
  ): CreditBalanceSummary {
    const nowMs = options.nowMs ?? Date.now();
    const expiringWithinDays = options.expiringWithinDays ?? 30;
    this.expireDuePacks(userId, nowMs);

    const packs = this.packsByUser.get(userId) ?? [];
    const activePacks = packs
      .filter((p) => !p.expired && p.remainingCents > 0)
      .map((p) => ({ ...p }));
    const soonCutoff = nowMs + expiringWithinDays * DAY_MS;

    const totalAvailableCents = activePacks.reduce((s, p) => s + p.remainingCents, 0);
    const expiringSoonCents = activePacks
      .filter((p) => p.expiresAtMs !== null && p.expiresAtMs <= soonCutoff)
      .reduce((s, p) => s + p.remainingCents, 0);

    const entries = this.entriesByUser.get(userId) ?? [];
    const expiredCents = entries
      .filter((e) => e.kind === "expire")
      .reduce((s, e) => s + Math.abs(e.deltaCents), 0);
    const spentCents = entries
      .filter((e) => e.kind === "debit")
      .reduce((s, e) => s + Math.abs(e.deltaCents), 0);
    const refundedCents = entries
      .filter((e) => e.kind === "refund")
      .reduce((s, e) => s + e.deltaCents, 0);

    return {
      totalAvailableCents,
      expiringSoonCents,
      expiringWithinDays,
      expiredCents,
      spentCents,
      refundedCents,
      activePacks,
    };
  }

  /**
   * Charges credits FIFO (soonest-expiring pack first, non-expiring packs last).
   * Requires explicit approval and is idempotent per `(userId, jobId)`.
   */
  chargeForJob(input: {
    userId: string;
    jobId: string;
    amountCents: number;
    approvalConfirmed: boolean;
    reason?: string;
    nowMs?: number;
  }):
    | {
        ok: true;
        idempotent: boolean;
        entry: CreditPackLedgerEntry;
        balanceCents: number;
        allocations: JobAllocation[];
      }
    | {
        ok: false;
        error: "approval_required" | "invalid_amount" | "insufficient_credits";
        balanceCents: number;
        requiredCents: number;
        message: string;
      } {
    const nowMs = input.nowMs ?? Date.now();
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      return {
        ok: false,
        error: "invalid_amount",
        balanceCents: this.getBalanceCents(input.userId, nowMs),
        requiredCents: input.amountCents,
        message: "amountCents must be a positive integer.",
      };
    }

    const key = this.userJobKey(input.userId, input.jobId);
    const existing = this.debitsByUserJob.get(key);
    if (existing) {
      return {
        ok: true,
        idempotent: true,
        entry: { ...existing.entry },
        balanceCents: this.getBalanceCents(input.userId, nowMs),
        allocations: existing.allocations.map((a) => ({ ...a })),
      };
    }

    if (!input.approvalConfirmed) {
      return {
        ok: false,
        error: "approval_required",
        balanceCents: this.getBalanceCents(input.userId, nowMs),
        requiredCents: input.amountCents,
        message: "Explicit user approval is required before charging credits.",
      };
    }

    const available = this.getBalanceCents(input.userId, nowMs);
    if (available < input.amountCents) {
      return {
        ok: false,
        error: "insufficient_credits",
        balanceCents: available,
        requiredCents: input.amountCents,
        message: `Insufficient credits: available ${available}c, required ${input.amountCents}c.`,
      };
    }

    const sortedPacks = [...(this.packsByUser.get(input.userId) ?? [])]
      .filter((p) => !p.expired && p.remainingCents > 0)
      .sort((a, b) => {
        if (a.expiresAtMs === null && b.expiresAtMs === null) return a.grantedAtMs - b.grantedAtMs;
        if (a.expiresAtMs === null) return 1;
        if (b.expiresAtMs === null) return -1;
        return a.expiresAtMs - b.expiresAtMs;
      });

    let remaining = input.amountCents;
    const allocations: JobAllocation[] = [];
    for (const pack of sortedPacks) {
      if (remaining <= 0) break;
      const take = Math.min(pack.remainingCents, remaining);
      pack.remainingCents -= take;
      remaining -= take;
      allocations.push({ packId: pack.packId, amountCents: take });
    }

    const entry = this.appendEntry({
      userId: input.userId,
      packId: allocations.length === 1 ? allocations[0].packId : null,
      jobId: input.jobId,
      kind: "debit",
      deltaCents: -input.amountCents,
      reason: input.reason ?? `Job ${input.jobId}`,
      createdAtMs: nowMs,
    });

    this.debitsByUserJob.set(key, {
      jobId: input.jobId,
      userId: input.userId,
      amountCents: input.amountCents,
      allocations,
      entry,
      refunded: false,
      refundedCents: 0,
    });

    return {
      ok: true,
      idempotent: false,
      entry,
      balanceCents: this.getBalanceCents(input.userId, nowMs),
      allocations: allocations.map((a) => ({ ...a })),
    };
  }

  /**
   * Auto-refunds a failed or partially delivered job back to its original packs.
   * If an original pack already expired, issues a replacement pack with a 30-day
   * grace window so users never silently lose an auto-refund.
   */
  refundFailedJob(input: {
    userId: string;
    jobId: string;
    reason: string;
    partialRatio?: number;
    deliveredCount?: number;
    requestedCount?: number;
    nowMs?: number;
  }):
    | {
        ok: true;
        refundedCents: number;
        ratio: number;
        balanceCents: number;
        entry: CreditPackLedgerEntry;
      }
    | {
        ok: false;
        error: "debit_not_found" | "already_refunded" | "invalid_ratio" | "nothing_to_refund";
        balanceCents: number;
        message: string;
      } {
    const nowMs = input.nowMs ?? Date.now();
    const key = this.userJobKey(input.userId, input.jobId);
    const debit = this.debitsByUserJob.get(key);
    if (!debit) {
      return {
        ok: false,
        error: "debit_not_found",
        balanceCents: this.getBalanceCents(input.userId, nowMs),
        message: `No debit found for job ${input.jobId}.`,
      };
    }

    if (debit.refunded) {
      return {
        ok: false,
        error: "already_refunded",
        balanceCents: this.getBalanceCents(input.userId, nowMs),
        message: `Job ${input.jobId} has already been refunded.`,
      };
    }

    let ratio = 1;
    if (typeof input.partialRatio === "number") {
      if (!Number.isFinite(input.partialRatio) || input.partialRatio < 0 || input.partialRatio > 1) {
        return {
          ok: false,
          error: "invalid_ratio",
          balanceCents: this.getBalanceCents(input.userId, nowMs),
          message: "partialRatio must be within [0, 1].",
        };
      }
      ratio = input.partialRatio;
    } else if (
      typeof input.deliveredCount === "number" &&
      typeof input.requestedCount === "number"
    ) {
      ratio = computePartialRefundRatio(input.deliveredCount, input.requestedCount);
    }

    const refundedCents = Math.round(debit.amountCents * ratio);
    if (refundedCents <= 0) {
      return {
        ok: false,
        error: "nothing_to_refund",
        balanceCents: this.getBalanceCents(input.userId, nowMs),
        message: "Calculated refund amount is 0 cents.",
      };
    }

    this.expireDuePacks(input.userId, nowMs);
    let toRestore = refundedCents;
    let expiredOverflow = 0;

    for (let i = debit.allocations.length - 1; i >= 0 && toRestore > 0; i--) {
      const alloc = debit.allocations[i];
      const restoreHere = Math.min(alloc.amountCents, toRestore);
      toRestore -= restoreHere;

      const pack = this.packsById.get(alloc.packId);
      if (pack && !pack.expired) {
        pack.remainingCents += restoreHere;
      } else {
        expiredOverflow += restoreHere;
      }
    }

    if (expiredOverflow > 0) {
      this.grantPack({
        userId: input.userId,
        packId: `refund_${input.jobId}`,
        amountCents: expiredOverflow,
        source: "refund_replacement",
        reason: `Failed job refund replacement for ${input.jobId}`,
        expiresAtMs: nowMs + 30 * DAY_MS,
        nowMs,
      });
    }

    debit.refunded = true;
    debit.refundedCents = refundedCents;

    const entry = this.appendEntry({
      userId: input.userId,
      packId: null,
      jobId: input.jobId,
      kind: "refund",
      deltaCents: refundedCents,
      reason: input.reason,
      createdAtMs: nowMs,
    });

    return {
      ok: true,
      refundedCents,
      ratio,
      balanceCents: this.getBalanceCents(input.userId, nowMs),
      entry,
    };
  }

  clawbackPack(input: {
    userId: string;
    packId: string;
    amountCents?: number;
    reason: string;
    nowMs?: number;
  }): { clawedBackCents: number; shortfallCents: number; balanceCents: number } {
    const nowMs = input.nowMs ?? Date.now();
    this.expireDuePacks(input.userId, nowMs);
    const pack = this.packsById.get(input.packId);
    if (!pack || pack.userId !== input.userId) {
      const target = input.amountCents ?? 0;
      return {
        clawedBackCents: 0,
        shortfallCents: Math.max(0, target),
        balanceCents: this.getBalanceCents(input.userId, nowMs),
      };
    }

    const requested =
      typeof input.amountCents === "number"
        ? Math.max(0, Math.floor(input.amountCents))
        : pack.remainingCents;
    const clawedBackCents = Math.min(pack.remainingCents, requested);
    const shortfallCents = Math.max(0, requested - clawedBackCents);
    pack.remainingCents -= clawedBackCents;

    if (clawedBackCents > 0) {
      this.appendEntry({
        userId: input.userId,
        packId: pack.packId,
        jobId: null,
        kind: "clawback",
        deltaCents: -clawedBackCents,
        reason: input.reason,
        createdAtMs: nowMs,
      });
    }

    return {
      clawedBackCents,
      shortfallCents,
      balanceCents: this.getBalanceCents(input.userId, nowMs),
    };
  }

  listEntries(userId: string): CreditPackLedgerEntry[] {
    return (this.entriesByUser.get(userId) ?? []).map((e) => ({ ...e }));
  }
}

// ---------------------------------------------------------------------------
// PRJ-5266: Dunning failed-payment retry schedule & grace-period state machine
// ---------------------------------------------------------------------------

export const DEFAULT_DUNNING_RETRY_DAYS = [0, 1, 3, 5, 7] as const;

export type DunningState =
  | "active"
  | "past_due_retrying"
  | "grace_period_final"
  | "paused_downgraded_to_free"
  | "cancelled";

export type DunningEmailTemplate =
  | "payment_failed_first"
  | "payment_retry_reminder"
  | "final_warning"
  | "downgraded_to_free"
  | null;

export interface EvaluateDunningInput {
  failedAtMs: number;
  nowMs: number;
  attemptCount: number;
  invoicePaid?: boolean;
  customerCancelled?: boolean;
  gracePeriodDays?: number;
  retryScheduleDays?: readonly number[];
}

export interface DunningEvaluation {
  state: DunningState;
  effectiveTier: "pro" | "free";
  gracePeriodEndsAtMs: number;
  graceDaysRemaining: number;
  nextRetryAtMs: number | null;
  attemptsRemaining: number;
  shouldSendEmail: boolean;
  emailTemplate: DunningEmailTemplate;
  coreCreationAllowed: true;
  watermarkFreeExportAllowed: true;
  paidAiAllowed: boolean;
}

export function evaluateDunningState(input: EvaluateDunningInput): DunningEvaluation {
  const retryDays = input.retryScheduleDays ?? DEFAULT_DUNNING_RETRY_DAYS;
  const gracePeriodDays = input.gracePeriodDays ?? 7;
  const gracePeriodEndsAtMs = input.failedAtMs + gracePeriodDays * DAY_MS;

  if (input.invoicePaid) {
    return {
      state: "active",
      effectiveTier: "pro",
      gracePeriodEndsAtMs,
      graceDaysRemaining: 0,
      nextRetryAtMs: null,
      attemptsRemaining: retryDays.length,
      shouldSendEmail: false,
      emailTemplate: null,
      coreCreationAllowed: true,
      watermarkFreeExportAllowed: true,
      paidAiAllowed: true,
    };
  }

  if (input.customerCancelled) {
    return {
      state: "cancelled",
      effectiveTier: "free",
      gracePeriodEndsAtMs,
      graceDaysRemaining: 0,
      nextRetryAtMs: null,
      attemptsRemaining: 0,
      shouldSendEmail: false,
      emailTemplate: null,
      coreCreationAllowed: true,
      watermarkFreeExportAllowed: true,
      paidAiAllowed: false,
    };
  }

  const attempts = nonNegativeInt(input.attemptCount, 0);
  const msRemaining = Math.max(0, gracePeriodEndsAtMs - input.nowMs);
  const graceDaysRemaining = Math.ceil(msRemaining / DAY_MS);
  const attemptsRemaining = Math.max(0, retryDays.length - attempts);

  if (input.nowMs >= gracePeriodEndsAtMs || attempts >= retryDays.length) {
    return {
      state: "paused_downgraded_to_free",
      effectiveTier: "free",
      gracePeriodEndsAtMs,
      graceDaysRemaining: 0,
      nextRetryAtMs: null,
      attemptsRemaining: 0,
      shouldSendEmail: true,
      emailTemplate: "downgraded_to_free",
      coreCreationAllowed: true,
      watermarkFreeExportAllowed: true,
      paidAiAllowed: false,
    };
  }

  const nextRetryDay = retryDays[attempts];
  const nextRetryAtMs = input.failedAtMs + nextRetryDay * DAY_MS;
  const isFinalWarning = graceDaysRemaining <= 2 || attemptsRemaining === 1;

  return {
    state: isFinalWarning ? "grace_period_final" : "past_due_retrying",
    effectiveTier: "pro",
    gracePeriodEndsAtMs,
    graceDaysRemaining,
    nextRetryAtMs,
    attemptsRemaining,
    shouldSendEmail: true,
    emailTemplate: isFinalWarning
      ? "final_warning"
      : attempts <= 1
        ? "payment_failed_first"
        : "payment_retry_reminder",
    coreCreationAllowed: true,
    watermarkFreeExportAllowed: true,
    paidAiAllowed: !isFinalWarning,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5267: Refunds, chargebacks & dispute tracker
// ---------------------------------------------------------------------------

export type RefundStatus = "pending" | "succeeded" | "failed" | "canceled";
export type DisputeStatus =
  | "needs_response"
  | "under_review"
  | "won"
  | "lost"
  | "withdrawn";

export interface RefundRecord {
  refundId: string;
  paymentIntentId: string;
  userId: string;
  amountCents: number;
  originalAmountCents: number;
  reason: string;
  status: RefundStatus;
  createdAtMs: number;
}

export interface DisputeRecord {
  disputeId: string;
  paymentIntentId: string;
  userId: string;
  amountCents: number;
  reason: string;
  status: DisputeStatus;
  evidenceDueByMs: number | null;
  evidenceSummary: string | null;
  actionRequired: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

const VALID_DISPUTE_TRANSITIONS: Record<DisputeStatus, readonly DisputeStatus[]> = {
  needs_response: ["under_review", "won", "lost", "withdrawn"],
  under_review: ["won", "lost", "withdrawn"],
  won: [],
  lost: [],
  withdrawn: [],
};

export class InMemoryDisputeTracker {
  private readonly refunds = new Map<string, RefundRecord>();
  private readonly disputes = new Map<string, DisputeRecord>();

  recordRefund(input: {
    refundId: string;
    paymentIntentId: string;
    userId: string;
    amountCents: number;
    originalAmountCents: number;
    reason: string;
    status?: RefundStatus;
    createdAtMs?: number;
  }):
    | { ok: true; idempotent: boolean; refund: RefundRecord }
    | { ok: false; error: "invalid_amount" | "exceeds_original_amount"; message: string } {
    const existing = this.refunds.get(input.refundId);
    if (existing) {
      return { ok: true, idempotent: true, refund: { ...existing } };
    }

    if (
      !Number.isInteger(input.amountCents) ||
      input.amountCents <= 0 ||
      !Number.isInteger(input.originalAmountCents) ||
      input.originalAmountCents <= 0
    ) {
      return {
        ok: false,
        error: "invalid_amount",
        message: "Refund and original amounts must be positive integers.",
      };
    }

    const alreadyRefunded = Array.from(this.refunds.values())
      .filter((r) => r.paymentIntentId === input.paymentIntentId && r.status !== "failed" && r.status !== "canceled")
      .reduce((sum, r) => sum + r.amountCents, 0);

    if (alreadyRefunded + input.amountCents > input.originalAmountCents) {
      return {
        ok: false,
        error: "exceeds_original_amount",
        message: `Cumulative refund (${alreadyRefunded + input.amountCents}c) exceeds original payment (${input.originalAmountCents}c).`,
      };
    }

    const record: RefundRecord = {
      refundId: input.refundId,
      paymentIntentId: input.paymentIntentId,
      userId: input.userId,
      amountCents: input.amountCents,
      originalAmountCents: input.originalAmountCents,
      reason: input.reason,
      status: input.status ?? "succeeded",
      createdAtMs: input.createdAtMs ?? Date.now(),
    };
    this.refunds.set(record.refundId, record);
    return { ok: true, idempotent: false, refund: { ...record } };
  }

  openDispute(input: {
    disputeId: string;
    paymentIntentId: string;
    userId: string;
    amountCents: number;
    reason: string;
    evidenceDueByMs?: number | null;
    createdAtMs?: number;
  }): { dispute: DisputeRecord; idempotent: boolean } {
    assertPositiveInt(input.amountCents, "amountCents");
    const existing = this.disputes.get(input.disputeId);
    if (existing) {
      return { dispute: { ...existing }, idempotent: true };
    }

    const nowMs = input.createdAtMs ?? Date.now();
    const record: DisputeRecord = {
      disputeId: input.disputeId,
      paymentIntentId: input.paymentIntentId,
      userId: input.userId,
      amountCents: input.amountCents,
      reason: input.reason,
      status: "needs_response",
      evidenceDueByMs: input.evidenceDueByMs ?? null,
      evidenceSummary: null,
      actionRequired: true,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    this.disputes.set(record.disputeId, record);
    return { dispute: { ...record }, idempotent: false };
  }

  submitDisputeEvidence(input: {
    disputeId: string;
    evidenceSummary: string;
    submittedAtMs?: number;
  }):
    | { ok: true; dispute: DisputeRecord }
    | { ok: false; error: "not_found" | "invalid_transition"; message: string } {
    const dispute = this.disputes.get(input.disputeId);
    if (!dispute) {
      return { ok: false, error: "not_found", message: `Dispute ${input.disputeId} not found.` };
    }
    if (!VALID_DISPUTE_TRANSITIONS[dispute.status].includes("under_review")) {
      return {
        ok: false,
        error: "invalid_transition",
        message: `Cannot submit evidence from status ${dispute.status}.`,
      };
    }
    dispute.evidenceSummary = input.evidenceSummary;
    dispute.status = "under_review";
    dispute.actionRequired = false;
    dispute.updatedAtMs = input.submittedAtMs ?? Date.now();
    return { ok: true, dispute: { ...dispute } };
  }

  updateDisputeStatus(input: {
    disputeId: string;
    status: DisputeStatus;
    updatedAtMs?: number;
  }):
    | { ok: true; dispute: DisputeRecord }
    | { ok: false; error: "not_found" | "invalid_transition"; message: string } {
    const dispute = this.disputes.get(input.disputeId);
    if (!dispute) {
      return { ok: false, error: "not_found", message: `Dispute ${input.disputeId} not found.` };
    }
    if (
      dispute.status !== input.status &&
      !VALID_DISPUTE_TRANSITIONS[dispute.status].includes(input.status)
    ) {
      return {
        ok: false,
        error: "invalid_transition",
        message: `Cannot transition dispute from ${dispute.status} to ${input.status}.`,
      };
    }
    dispute.status = input.status;
    dispute.actionRequired = input.status === "needs_response";
    dispute.updatedAtMs = input.updatedAtMs ?? Date.now();
    return { ok: true, dispute: { ...dispute } };
  }

  getDispute(disputeId: string): DisputeRecord | null {
    const d = this.disputes.get(disputeId);
    return d ? { ...d } : null;
  }

  listRefunds(userId?: string): RefundRecord[] {
    return Array.from(this.refunds.values())
      .filter((r) => !userId || r.userId === userId)
      .map((r) => ({ ...r }));
  }

  listDisputes(filter?: { userId?: string; status?: DisputeStatus }): DisputeRecord[] {
    return Array.from(this.disputes.values())
      .filter((d) => (!filter?.userId || d.userId === filter.userId) && (!filter?.status || d.status === filter.status))
      .map((d) => ({ ...d }));
  }

  getAccountRiskStatus(userId: string): {
    hasOpenDispute: boolean;
    lostDisputeCount: number;
    totalRefundedCents: number;
    totalDisputedCents: number;
    pausePaidAi: boolean;
    coreExportAlwaysAllowed: true;
  } {
    const userRefunds = this.listRefunds(userId).filter((r) => r.status === "succeeded");
    const userDisputes = this.listDisputes({ userId });
    const hasOpenDispute = userDisputes.some(
      (d) => d.status === "needs_response" || d.status === "under_review"
    );
    const lostDisputeCount = userDisputes.filter((d) => d.status === "lost").length;
    const totalRefundedCents = userRefunds.reduce((s, r) => s + r.amountCents, 0);
    const totalDisputedCents = userDisputes.reduce((s, d) => s + d.amountCents, 0);

    return {
      hasOpenDispute,
      lostDisputeCount,
      totalRefundedCents,
      totalDisputedCents,
      pausePaidAi: hasOpenDispute || lostDisputeCount >= 2,
      coreExportAlwaysAllowed: true,
    };
  }

  getSummary(): {
    refundCount: number;
    totalRefundedCents: number;
    openDisputeCount: number;
    wonDisputeCount: number;
    lostDisputeCount: number;
    totalDisputedLostCents: number;
  } {
    const succeededRefunds = Array.from(this.refunds.values()).filter((r) => r.status === "succeeded");
    const allDisputes = Array.from(this.disputes.values());
    const lost = allDisputes.filter((d) => d.status === "lost");
    return {
      refundCount: succeededRefunds.length,
      totalRefundedCents: succeededRefunds.reduce((s, r) => s + r.amountCents, 0),
      openDisputeCount: allDisputes.filter(
        (d) => d.status === "needs_response" || d.status === "under_review"
      ).length,
      wonDisputeCount: allDisputes.filter((d) => d.status === "won").length,
      lostDisputeCount: lost.length,
      totalDisputedLostCents: lost.reduce((s, d) => s + d.amountCents, 0),
    };
  }
}

// ---------------------------------------------------------------------------
// PRJ-5268: Promo codes, launch offers & beta-user grandfathering evaluator
// ---------------------------------------------------------------------------

export interface PromoOffer {
  code: string;
  kind: "percent_off" | "amount_off_cents" | "bonus_credits_cents" | "beta_grandfather";
  value: number;
  label: string;
  startsAtMs?: number;
  endsAtMs?: number;
  maxRedemptions?: number;
  redemptionCount?: number;
  eligibleProductIds?: readonly StripeProductId[];
  firstTimeOnly?: boolean;
  betaCohortOnly?: boolean;
  durationMonths?: number | null;
}

export interface EvaluatePromoInput {
  code?: string | null;
  productId: StripeProductId;
  originalAmountCents?: number;
  nowMs?: number;
  isExistingSubscriber?: boolean;
  isBetaUser?: boolean;
  betaGrandfatheredMonthlyCents?: number;
  catalog?: readonly PromoOffer[];
}

export interface EvaluatePromoResult {
  valid: boolean;
  reason?:
    | "promo_not_found"
    | "promo_not_started"
    | "promo_expired"
    | "promo_exhausted"
    | "product_ineligible"
    | "first_time_only"
    | "beta_cohort_only";
  promoCode: string | null;
  grandfathered: boolean;
  originalAmountCents: number;
  appliedDiscountCents: number;
  bonusCreditsCents: number;
  finalAmountCents: number;
  renewalDisclosure: string;
}

export function evaluatePromoCode(input: EvaluatePromoInput): EvaluatePromoResult {
  const product = STRIPE_CATALOG_CONFIG.products[input.productId];
  const originalAmountCents =
    typeof input.originalAmountCents === "number"
      ? Math.max(0, Math.floor(input.originalAmountCents))
      : product.unitAmountCents;
  const nowMs = input.nowMs ?? Date.now();

  // Always honor beta-user grandfathering on subscription plans even without a promo code.
  if (
    input.isBetaUser &&
    typeof input.betaGrandfatheredMonthlyCents === "number" &&
    input.betaGrandfatheredMonthlyCents >= 0 &&
    product.billingMode === "subscription"
  ) {
    const lockedPrice =
      product.interval === "year"
        ? Math.round(input.betaGrandfatheredMonthlyCents * 10)
        : Math.floor(input.betaGrandfatheredMonthlyCents);
    const grandfatheredPrice = Math.min(originalAmountCents, lockedPrice);
    const appliedDiscountCents = Math.max(0, originalAmountCents - grandfatheredPrice);

    return {
      valid: true,
      promoCode: nonEmpty(input.code)?.toUpperCase() ?? "BETA_GRANDFATHER",
      grandfathered: true,
      originalAmountCents,
      appliedDiscountCents,
      bonusCreditsCents: 0,
      finalAmountCents: grandfatheredPrice,
      renewalDisclosure: `Grandfathered beta price: $${(grandfatheredPrice / 100).toFixed(2)} per ${product.interval}. Cancel anytime from Account Settings.`,
    };
  }

  const rawCode = nonEmpty(input.code);
  if (!rawCode) {
    return {
      valid: false,
      reason: "promo_not_found",
      promoCode: null,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Standard price: $${(originalAmountCents / 100).toFixed(2)}.`,
    };
  }

  const normalized = rawCode.toUpperCase();
  const offer = (input.catalog ?? []).find((p) => p.code.trim().toUpperCase() === normalized);
  if (!offer) {
    return {
      valid: false,
      reason: "promo_not_found",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Standard price: $${(originalAmountCents / 100).toFixed(2)}.`,
    };
  }

  if (typeof offer.startsAtMs === "number" && nowMs < offer.startsAtMs) {
    return {
      valid: false,
      reason: "promo_not_started",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Offer ${normalized} is not active yet.`,
    };
  }

  if (typeof offer.endsAtMs === "number" && nowMs > offer.endsAtMs) {
    return {
      valid: false,
      reason: "promo_expired",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Offer ${normalized} has expired.`,
    };
  }

  if (
    typeof offer.maxRedemptions === "number" &&
    (offer.redemptionCount ?? 0) >= offer.maxRedemptions
  ) {
    return {
      valid: false,
      reason: "promo_exhausted",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Offer ${normalized} has reached its redemption limit.`,
    };
  }

  if (offer.eligibleProductIds && !offer.eligibleProductIds.includes(input.productId)) {
    return {
      valid: false,
      reason: "product_ineligible",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Offer ${normalized} does not apply to ${product.label}.`,
    };
  }

  if (offer.firstTimeOnly && input.isExistingSubscriber) {
    return {
      valid: false,
      reason: "first_time_only",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Offer ${normalized} is for first-time subscribers only.`,
    };
  }

  if (offer.betaCohortOnly && !input.isBetaUser) {
    return {
      valid: false,
      reason: "beta_cohort_only",
      promoCode: normalized,
      grandfathered: false,
      originalAmountCents,
      appliedDiscountCents: 0,
      bonusCreditsCents: 0,
      finalAmountCents: originalAmountCents,
      renewalDisclosure: `Offer ${normalized} is reserved for beta cohort members.`,
    };
  }

  let appliedDiscountCents = 0;
  let bonusCreditsCents = 0;
  let grandfathered = false;

  if (offer.kind === "percent_off") {
    const pct = Math.min(100, Math.max(0, offer.value));
    appliedDiscountCents = Math.round((originalAmountCents * pct) / 100);
  } else if (offer.kind === "amount_off_cents") {
    appliedDiscountCents = Math.min(originalAmountCents, Math.max(0, Math.floor(offer.value)));
  } else if (offer.kind === "bonus_credits_cents") {
    bonusCreditsCents = Math.max(0, Math.floor(offer.value));
  } else if (offer.kind === "beta_grandfather") {
    const locked = Math.min(originalAmountCents, Math.max(0, Math.floor(offer.value)));
    appliedDiscountCents = Math.max(0, originalAmountCents - locked);
    grandfathered = true;
  }

  const finalAmountCents = Math.max(0, originalAmountCents - appliedDiscountCents);
  const renewalDisclosure =
    product.billingMode === "subscription"
      ? offer.durationMonths
        ? `$${(finalAmountCents / 100).toFixed(2)} for ${offer.durationMonths} month(s), then $${(originalAmountCents / 100).toFixed(2)} per ${product.interval}. Cancel anytime.`
        : `$${(finalAmountCents / 100).toFixed(2)} per ${product.interval}. Cancel anytime.`
      : `$${(finalAmountCents / 100).toFixed(2)} one-time payment${bonusCreditsCents > 0 ? ` (+$${(bonusCreditsCents / 100).toFixed(2)} bonus credits)` : ""}.`;

  return {
    valid: true,
    promoCode: normalized,
    grandfathered,
    originalAmountCents,
    appliedDiscountCents,
    bonusCreditsCents,
    finalAmountCents,
    renewalDisclosure,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5269: Limit-moment upgrade prompt evaluator
// ---------------------------------------------------------------------------

export type UpgradeMomentAction =
  | "anonymous_create"
  | "local_edit"
  | "export"
  | "watermark_free_export"
  | "core_template"
  | "saved_memes_limit"
  | "custom_templates_limit"
  | "api_keys_limit"
  | "ai_spend_cap"
  | "batch_cloud_render";

const ALWAYS_FREE_ACTIONS = new Set<UpgradeMomentAction>([
  "anonymous_create",
  "local_edit",
  "export",
  "watermark_free_export",
  "core_template",
]);

export interface EvaluateUpgradePromptInput {
  plan: PricingTierId;
  action: UpgradeMomentAction;
  used?: number;
  limit?: number;
  nowMs?: number;
  lastDismissedAtMs?: number | null;
  cooldownMs?: number;
}

export interface UpgradePromptDecision {
  shouldPrompt: boolean;
  blocked: boolean;
  reason:
    | "core_feature_always_free"
    | "already_on_pro"
    | "within_limit"
    | "cooldown_active"
    | "optional_upgrade_available";
  headline: string | null;
  body: string | null;
  declineLabel: string | null;
  dismissible: true;
  cancelPathNote: string | null;
  darkPatternCheckClean: boolean;
}

export function evaluateUpgradePrompt(
  input: EvaluateUpgradePromptInput
): UpgradePromptDecision {
  if (ALWAYS_FREE_ACTIONS.has(input.action)) {
    return {
      shouldPrompt: false,
      blocked: false,
      reason: "core_feature_always_free",
      headline: null,
      body: null,
      declineLabel: null,
      dismissible: true,
      cancelPathNote: null,
      darkPatternCheckClean: true,
    };
  }

  if (input.plan === "pro" && input.action !== "ai_spend_cap") {
    return {
      shouldPrompt: false,
      blocked: false,
      reason: "already_on_pro",
      headline: null,
      body: null,
      declineLabel: null,
      dismissible: true,
      cancelPathNote: null,
      darkPatternCheckClean: true,
    };
  }

  if (
    typeof input.used === "number" &&
    typeof input.limit === "number" &&
    input.used < input.limit
  ) {
    return {
      shouldPrompt: false,
      blocked: false,
      reason: "within_limit",
      headline: null,
      body: null,
      declineLabel: null,
      dismissible: true,
      cancelPathNote: null,
      darkPatternCheckClean: true,
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const cooldownMs = input.cooldownMs ?? DAY_MS;
  if (
    typeof input.lastDismissedAtMs === "number" &&
    nowMs - input.lastDismissedAtMs < cooldownMs
  ) {
    return {
      shouldPrompt: false,
      blocked: false,
      reason: "cooldown_active",
      headline: null,
      body: null,
      declineLabel: null,
      dismissible: true,
      cancelPathNote: null,
      darkPatternCheckClean: true,
    };
  }

  const copyByAction: Record<Exclude<UpgradeMomentAction, "anonymous_create" | "local_edit" | "export" | "watermark_free_export" | "core_template">, { headline: string; body: string }> = {
    saved_memes_limit: {
      headline: "Optional upgrade for more cloud saves",
      body: "You have reached your plan's cloud save limit. Local editing and watermark-free exports remain $0 forever, or upgrade to Pro ($9/month) for more saved memes.",
    },
    custom_templates_limit: {
      headline: "Optional upgrade for more custom templates",
      body: "You have reached your custom template limit. Creating and exporting memes remains $0 and watermark-free forever, or upgrade to Pro ($9/month) for higher limits.",
    },
    api_keys_limit: {
      headline: "Optional upgrade for more API keys",
      body: "You have reached your active API key limit. Upgrade to Pro ($9/month) for up to 10 API keys. Core creation and exports remain $0 forever.",
    },
    ai_spend_cap: {
      headline: "Optional AI allowance or credit pack",
      body: "Paid AI features require explicit opt-in and respect your hard spend cap. Free deterministic editing and watermark-free exports remain $0 forever.",
    },
    batch_cloud_render: {
      headline: "Optional upgrade for batch cloud renders",
      body: "Single watermark-free exports are always $0. Pro ($9/month) adds optional batch cloud rendering with transparent billing.",
    },
  };

  const copy = copyByAction[input.action as keyof typeof copyByAction];
  const cancelPathNote = "Cancel anytime from Account Settings. No hidden fees.";
  const declineLabel = "Continue free";
  const dpCheck = checkDarkPatterns(
    `${copy.headline} ${copy.body} ${declineLabel} ${cancelPathNote}`
  );

  return {
    shouldPrompt: true,
    blocked: false,
    reason: "optional_upgrade_available",
    headline: copy.headline,
    body: copy.body,
    declineLabel,
    dismissible: true,
    cancelPathNote,
    darkPatternCheckClean: dpCheck.clean,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5270: Revenue & conversion dashboard metrics aggregator
// ---------------------------------------------------------------------------

export interface SubscriptionMetricSnapshot {
  userId: string;
  interval: "month" | "year";
  priceCents: number;
  status: "active" | "past_due" | "cancelled";
  isBetaGrandfathered?: boolean;
}

export interface RevenueDashboardInput {
  subscriptions: readonly SubscriptionMetricSnapshot[];
  creditPackRevenueCents?: number;
  refundedCents?: number;
  disputedLostCents?: number;
  freeUsersCount?: number;
  newPaidSubscribersInPeriod?: number;
  churnedSubscribersInPeriod?: number;
  startingActiveSubscribers?: number;
  priorMrrCents?: number;
  expansionMrrCents?: number;
  contractionMrrCents?: number;
  stripeConfigured?: boolean;
}

export interface RevenueDashboardMetrics {
  activePaidSubscribers: number;
  monthlySubscribers: number;
  annualSubscribers: number;
  activeBetaGrandfatheredCount: number;
  mrrCents: number;
  arrCents: number;
  arpuCents: number;
  creditPackRevenueCents: number;
  grossRevenueCents: number;
  refundedCents: number;
  disputedLostCents: number;
  netRevenueCents: number;
  refundRatePercent: number;
  chargebackRatePercent: number;
  churnRatePercent: number;
  freeToPaidConversionRatePercent: number;
  netDollarRetentionPercent: number | null;
  stripeConfigured: boolean;
}

export function computeRevenueDashboard(
  input: RevenueDashboardInput
): RevenueDashboardMetrics {
  const active = input.subscriptions.filter((s) => s.status === "active" || s.status === "past_due");
  const monthly = active.filter((s) => s.interval === "month");
  const annual = active.filter((s) => s.interval === "year");

  const mrrCents = active.reduce(
    (sum, s) => sum + (s.interval === "year" ? Math.round(s.priceCents / 12) : s.priceCents),
    0
  );
  const arrCents = mrrCents * 12;
  const activePaidSubscribers = active.length;
  const arpuCents = activePaidSubscribers > 0 ? Math.round(mrrCents / activePaidSubscribers) : 0;

  const creditPackRevenueCents = nonNegativeInt(input.creditPackRevenueCents);
  const refundedCents = nonNegativeInt(input.refundedCents);
  const disputedLostCents = nonNegativeInt(input.disputedLostCents);
  const grossRevenueCents = mrrCents + creditPackRevenueCents;
  const netRevenueCents = Math.max(0, grossRevenueCents - refundedCents - disputedLostCents);

  const netDollarRetentionPercent =
    typeof input.priorMrrCents === "number" && input.priorMrrCents > 0
      ? roundPercent(
          input.priorMrrCents +
            nonNegativeInt(input.expansionMrrCents) -
            nonNegativeInt(input.contractionMrrCents),
          input.priorMrrCents
        )
      : null;

  return {
    activePaidSubscribers,
    monthlySubscribers: monthly.length,
    annualSubscribers: annual.length,
    activeBetaGrandfatheredCount: active.filter((s) => s.isBetaGrandfathered).length,
    mrrCents,
    arrCents,
    arpuCents,
    creditPackRevenueCents,
    grossRevenueCents,
    refundedCents,
    disputedLostCents,
    netRevenueCents,
    refundRatePercent: roundPercent(refundedCents, grossRevenueCents),
    chargebackRatePercent: roundPercent(disputedLostCents, grossRevenueCents),
    churnRatePercent: roundPercent(
      nonNegativeInt(input.churnedSubscribersInPeriod),
      nonNegativeInt(input.startingActiveSubscribers, activePaidSubscribers)
    ),
    freeToPaidConversionRatePercent: roundPercent(
      nonNegativeInt(input.newPaidSubscribersInPeriod),
      nonNegativeInt(input.freeUsersCount)
    ),
    netDollarRetentionPercent,
    stripeConfigured: input.stripeConfigured ?? false,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5271: Annual plan / price-change / plan-migration policy helper
// ---------------------------------------------------------------------------

export type MigrationPlanKind =
  | "free_to_pro_monthly"
  | "free_to_pro_annual"
  | "pro_monthly_to_annual"
  | "pro_annual_to_monthly"
  | "pro_to_free"
  | "price_change";

export interface PlanMigrationInput {
  kind: MigrationPlanKind;
  currentPriceCents?: number;
  targetPriceCents?: number;
  nowMs?: number;
  currentPeriodStartMs?: number;
  currentPeriodEndMs?: number;
  isBetaGrandfathered?: boolean;
  minimumNoticeDays?: number;
}

export interface PlanMigrationPolicy {
  kind: MigrationPlanKind;
  effectiveAtMs: number;
  timing: "immediate" | "period_end" | "after_notice" | "unchanged";
  prorationCreditCents: number;
  chargeDueNowCents: number;
  targetRecurringPriceCents: number;
  savingsVsMonthlyAnnualizedCents: number;
  noticeRequiredDays: number;
  requiresExplicitConsent: boolean;
  grandfatheredPricePreserved: boolean;
  coreCreationAndExportPreserved: true;
  cancelPathVisible: true;
  autoRenewDisclosure: string;
}

export function planSubscriptionMigration(input: PlanMigrationInput): PlanMigrationPolicy {
  const nowMs = input.nowMs ?? Date.now();
  const monthlyPrice = STRIPE_CATALOG_CONFIG.products.pro_monthly.unitAmountCents;
  const annualPrice = STRIPE_CATALOG_CONFIG.products.pro_annual.unitAmountCents;
  const periodStart = input.currentPeriodStartMs ?? nowMs;
  const periodEnd = input.currentPeriodEndMs ?? nowMs + 30 * DAY_MS;

  const unusedFraction =
    periodEnd > periodStart
      ? Math.min(1, Math.max(0, (periodEnd - nowMs) / (periodEnd - periodStart)))
      : 0;

  if (input.kind === "free_to_pro_monthly") {
    const price = input.targetPriceCents ?? monthlyPrice;
    return {
      kind: input.kind,
      effectiveAtMs: nowMs,
      timing: "immediate",
      prorationCreditCents: 0,
      chargeDueNowCents: price,
      targetRecurringPriceCents: price,
      savingsVsMonthlyAnnualizedCents: 0,
      noticeRequiredDays: 0,
      requiresExplicitConsent: true,
      grandfatheredPricePreserved: false,
      coreCreationAndExportPreserved: true,
      cancelPathVisible: true,
      autoRenewDisclosure: `Billed $${(price / 100).toFixed(2)}/month. Renews automatically until cancelled anytime in Account Settings.`,
    };
  }

  if (input.kind === "free_to_pro_annual") {
    const price = input.targetPriceCents ?? annualPrice;
    return {
      kind: input.kind,
      effectiveAtMs: nowMs,
      timing: "immediate",
      prorationCreditCents: 0,
      chargeDueNowCents: price,
      targetRecurringPriceCents: price,
      savingsVsMonthlyAnnualizedCents: Math.max(0, monthlyPrice * 12 - price),
      noticeRequiredDays: 0,
      requiresExplicitConsent: true,
      grandfatheredPricePreserved: false,
      coreCreationAndExportPreserved: true,
      cancelPathVisible: true,
      autoRenewDisclosure: `Billed $${(price / 100).toFixed(2)}/year. Renews automatically until cancelled anytime in Account Settings.`,
    };
  }

  if (input.kind === "pro_monthly_to_annual") {
    const current = input.currentPriceCents ?? monthlyPrice;
    const target = input.targetPriceCents ?? annualPrice;
    const prorationCreditCents = Math.round(current * unusedFraction);
    const chargeDueNowCents = Math.max(0, target - prorationCreditCents);
    return {
      kind: input.kind,
      effectiveAtMs: nowMs,
      timing: "immediate",
      prorationCreditCents,
      chargeDueNowCents,
      targetRecurringPriceCents: target,
      savingsVsMonthlyAnnualizedCents: Math.max(0, current * 12 - target),
      noticeRequiredDays: 0,
      requiresExplicitConsent: true,
      grandfatheredPricePreserved: Boolean(input.isBetaGrandfathered),
      coreCreationAndExportPreserved: true,
      cancelPathVisible: true,
      autoRenewDisclosure: `Switch to annual billing: $${(chargeDueNowCents / 100).toFixed(2)} due today after $${(prorationCreditCents / 100).toFixed(2)} unused credit, then $${(target / 100).toFixed(2)}/year. Cancel anytime.`,
    };
  }

  if (input.kind === "pro_annual_to_monthly") {
    const target = input.targetPriceCents ?? monthlyPrice;
    return {
      kind: input.kind,
      effectiveAtMs: periodEnd,
      timing: "period_end",
      prorationCreditCents: 0,
      chargeDueNowCents: 0,
      targetRecurringPriceCents: target,
      savingsVsMonthlyAnnualizedCents: 0,
      noticeRequiredDays: 0,
      requiresExplicitConsent: true,
      grandfatheredPricePreserved: Boolean(input.isBetaGrandfathered),
      coreCreationAndExportPreserved: true,
      cancelPathVisible: true,
      autoRenewDisclosure: `Keeps annual access through period end, then switches to $${(target / 100).toFixed(2)}/month. Cancel anytime.`,
    };
  }

  if (input.kind === "pro_to_free") {
    return {
      kind: input.kind,
      effectiveAtMs: periodEnd,
      timing: "period_end",
      prorationCreditCents: 0,
      chargeDueNowCents: 0,
      targetRecurringPriceCents: 0,
      savingsVsMonthlyAnnualizedCents: 0,
      noticeRequiredDays: 0,
      requiresExplicitConsent: false,
      grandfatheredPricePreserved: false,
      coreCreationAndExportPreserved: true,
      cancelPathVisible: true,
      autoRenewDisclosure: "No further charges. Pro access continues until period end; core creation and watermark-free exports remain $0 forever.",
    };
  }

  // price_change
  const current = input.currentPriceCents ?? monthlyPrice;
  const target = input.targetPriceCents ?? monthlyPrice;
  if (input.isBetaGrandfathered) {
    return {
      kind: "price_change",
      effectiveAtMs: nowMs,
      timing: "unchanged",
      prorationCreditCents: 0,
      chargeDueNowCents: 0,
      targetRecurringPriceCents: current,
      savingsVsMonthlyAnnualizedCents: Math.max(0, (target - current) * 12),
      noticeRequiredDays: 0,
      requiresExplicitConsent: false,
      grandfatheredPricePreserved: true,
      coreCreationAndExportPreserved: true,
      cancelPathVisible: true,
      autoRenewDisclosure: `Grandfathered beta rate preserved at $${(current / 100).toFixed(2)}/month. No price increase applied.`,
    };
  }

  const noticeRequiredDays = target > current ? (input.minimumNoticeDays ?? 30) : 0;
  const effectiveAtMs = nowMs + noticeRequiredDays * DAY_MS;
  return {
    kind: "price_change",
    effectiveAtMs,
    timing: target > current ? "after_notice" : "period_end",
    prorationCreditCents: 0,
    chargeDueNowCents: 0,
    targetRecurringPriceCents: target,
    savingsVsMonthlyAnnualizedCents: Math.max(0, (current - target) * 12),
    noticeRequiredDays,
    requiresExplicitConsent: target > current,
    grandfatheredPricePreserved: false,
    coreCreationAndExportPreserved: true,
    cancelPathVisible: true,
    autoRenewDisclosure:
      target > current
        ? `Price change from $${(current / 100).toFixed(2)} to $${(target / 100).toFixed(2)} requires ${noticeRequiredDays} days notice and explicit opt-in consent. Cancel anytime.`
        : `Price reduced from $${(current / 100).toFixed(2)} to $${(target / 100).toFixed(2)} at next renewal.`,
  };
}

// ---------------------------------------------------------------------------
// PRJ-5278: R2 storage/egress compression & cleanup planner
// ---------------------------------------------------------------------------

export interface R2ObjectRecord {
  key: string;
  sizeBytes: number;
  contentType: string;
  createdAtMs: number;
  lastAccessedAtMs: number;
  referencedBySavedMeme: boolean;
  isCompressed?: boolean;
}

export type StorageCleanupActionKind = "delete" | "compress" | "archive_cold" | "keep";

export interface StorageCleanupAction {
  key: string;
  action: StorageCleanupActionKind;
  reason: string;
  sizeBytesBefore: number;
  estimatedBytesSaved: number;
  targetContentType?: string;
}

export interface StorageCleanupPlanOptions {
  nowMs?: number;
  tmpTtlHours?: number;
  renderCacheTtlDays?: number;
  abandonedUploadTtlDays?: number;
  coldAfterDays?: number;
  minCompressBytes?: number;
}

export interface StorageCleanupPlan {
  actions: StorageCleanupAction[];
  deleteKeys: string[];
  compressKeys: string[];
  archiveKeys: string[];
  totalBytesBefore: number;
  reclaimableDeleteBytes: number;
  estimatedCompressSavingsBytes: number;
  totalEstimatedSavingsBytes: number;
  projectedBytesAfter: number;
  estimatedMonthlyStorageSavingsUsd: number;
  estimatedMonthlyEgressSavingsUsd: number;
}

function estimateCompressionSavingsRatio(contentType: string): number {
  const ct = contentType.toLowerCase();
  if (ct.startsWith("text/") || ct === "application/json" || ct === "image/svg+xml") {
    return 0.55;
  }
  if (ct === "image/png" || ct === "image/bmp" || ct === "image/tiff") {
    return 0.3;
  }
  return 0;
}

export function planStorageCleanup(
  objects: readonly R2ObjectRecord[],
  options: StorageCleanupPlanOptions = {}
): StorageCleanupPlan {
  const nowMs = options.nowMs ?? Date.now();
  const tmpTtlMs = (options.tmpTtlHours ?? 24) * 60 * 60 * 1000;
  const renderCacheTtlMs = (options.renderCacheTtlDays ?? 30) * DAY_MS;
  const abandonedUploadTtlMs = (options.abandonedUploadTtlDays ?? 7) * DAY_MS;
  const coldAfterMs = (options.coldAfterDays ?? 90) * DAY_MS;
  const minCompressBytes = options.minCompressBytes ?? 64 * 1024;

  const actions: StorageCleanupAction[] = [];
  const deleteKeys: string[] = [];
  const compressKeys: string[] = [];
  const archiveKeys: string[] = [];

  let totalBytesBefore = 0;
  let reclaimableDeleteBytes = 0;
  let estimatedCompressSavingsBytes = 0;

  for (const obj of objects) {
    const size = nonNegativeInt(obj.sizeBytes);
    totalBytesBefore += size;
    const ageMs = Math.max(0, nowMs - obj.createdAtMs);
    const idleMs = Math.max(0, nowMs - obj.lastAccessedAtMs);
    const lowerKey = obj.key.toLowerCase();

    // Never delete objects still referenced by a saved meme.
    if (!obj.referencedBySavedMeme) {
      if (lowerKey.startsWith("tmp/") && ageMs >= tmpTtlMs) {
        actions.push({
          key: obj.key,
          action: "delete",
          reason: "expired_tmp_object",
          sizeBytesBefore: size,
          estimatedBytesSaved: size,
        });
        deleteKeys.push(obj.key);
        reclaimableDeleteBytes += size;
        continue;
      }
      if (lowerKey.startsWith("renders/") && idleMs >= renderCacheTtlMs) {
        actions.push({
          key: obj.key,
          action: "delete",
          reason: "stale_render_cache",
          sizeBytesBefore: size,
          estimatedBytesSaved: size,
        });
        deleteKeys.push(obj.key);
        reclaimableDeleteBytes += size;
        continue;
      }
      if (lowerKey.startsWith("uploads/abandoned/") && ageMs >= abandonedUploadTtlMs) {
        actions.push({
          key: obj.key,
          action: "delete",
          reason: "abandoned_upload",
          sizeBytesBefore: size,
          estimatedBytesSaved: size,
        });
        deleteKeys.push(obj.key);
        reclaimableDeleteBytes += size;
        continue;
      }
    }

    const ratio = !obj.isCompressed && size >= minCompressBytes
      ? estimateCompressionSavingsRatio(obj.contentType)
      : 0;
    if (ratio > 0) {
      const saved = Math.floor(size * ratio);
      const targetContentType =
        obj.contentType.toLowerCase().startsWith("image/") && obj.contentType.toLowerCase() !== "image/svg+xml"
          ? "image/webp"
          : obj.contentType;
      actions.push({
        key: obj.key,
        action: "compress",
        reason: "compressible_asset_above_threshold",
        sizeBytesBefore: size,
        estimatedBytesSaved: saved,
        targetContentType,
      });
      compressKeys.push(obj.key);
      estimatedCompressSavingsBytes += saved;
      continue;
    }

    if (obj.referencedBySavedMeme && idleMs >= coldAfterMs) {
      actions.push({
        key: obj.key,
        action: "archive_cold",
        reason: "cold_saved_meme_asset",
        sizeBytesBefore: size,
        estimatedBytesSaved: 0,
      });
      archiveKeys.push(obj.key);
      continue;
    }

    actions.push({
      key: obj.key,
      action: "keep",
      reason: "active_or_already_optimal",
      sizeBytesBefore: size,
      estimatedBytesSaved: 0,
    });
  }

  const totalEstimatedSavingsBytes = reclaimableDeleteBytes + estimatedCompressSavingsBytes;
  const projectedBytesAfter = Math.max(0, totalBytesBefore - totalEstimatedSavingsBytes);
  const savingsGb = totalEstimatedSavingsBytes / BYTES_PER_GB;

  return {
    actions,
    deleteKeys,
    compressKeys,
    archiveKeys,
    totalBytesBefore,
    reclaimableDeleteBytes,
    estimatedCompressSavingsBytes,
    totalEstimatedSavingsBytes,
    projectedBytesAfter,
    estimatedMonthlyStorageSavingsUsd: roundUsd(savingsGb * R2_STORAGE_USD_PER_GB_MONTH),
    estimatedMonthlyEgressSavingsUsd: roundUsd(savingsGb * R2_EGRESS_USD_PER_GB),
  };
}
