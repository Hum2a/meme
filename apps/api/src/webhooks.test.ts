import { describe, expect, it } from "vitest";
import {
  signWebhookPayload,
  validateWebhookTargetUrl,
  verifyWebhookSignature,
} from "./lib/webhooks";

describe("validateWebhookTargetUrl (PRJ-4868 SSRF guard)", () => {
  it("allows valid public HTTPS webhook URLs", () => {
    const result = validateWebhookTargetUrl("https://hooks.example.com/v1/memes");
    expect(result).toEqual({
      ok: true,
      url: "https://hooks.example.com/v1/memes",
    });
  });

  it("blocks non-HTTPS schemes", () => {
    for (const url of [
      "http://hooks.example.com/webhook",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/plain,hi",
    ]) {
      const result = validateWebhookTargetUrl(url);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("insecure_protocol");
      }
    }
  });

  it("blocks localhost, loopback, unspecified, and cloud metadata IPs", () => {
    for (const url of [
      "https://localhost/hook",
      "https://sub.localhost/hook",
      "https://127.0.0.1/hook",
      "https://127.0.1.5/hook",
      "https://[::1]/hook",
      "https://0.0.0.0/hook",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::ffff:169.254.169.254]/latest/meta-data/",
      "https://[::ffff:127.0.0.1]/hook",
    ]) {
      const result = validateWebhookTargetUrl(url);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("ssrf_blocked");
      }
    }
  });

  it("blocks RFC1918 private IPv4 ranges", () => {
    for (const url of [
      "https://10.0.0.1/hook",
      "https://10.255.255.254/hook",
      "https://192.168.0.1/hook",
      "https://192.168.1.50/hook",
      "https://172.16.0.1/hook",
      "https://172.31.255.255/hook",
    ]) {
      const result = validateWebhookTargetUrl(url);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBe("ssrf_blocked");
      }
    }
  });

  it("allows public 172.x addresses outside 172.16-31", () => {
    expect(validateWebhookTargetUrl("https://172.15.0.1/hook").ok).toBe(true);
    expect(validateWebhookTargetUrl("https://172.32.0.1/hook").ok).toBe(true);
  });

  it("rejects embedded credentials and malformed URLs", () => {
    const creds = validateWebhookTargetUrl("https://user:pass@hooks.example.com/hook");
    expect(creds.ok).toBe(false);
    if (!creds.ok) {
      expect(creds.error).toBe("credentials_not_allowed");
    }

    const malformed = validateWebhookTargetUrl("not-a-url");
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) {
      expect(malformed.error).toBe("invalid_url");
    }
  });
});

describe("signWebhookPayload & verifyWebhookSignature", () => {
  const secret = "whsec_test_secret_key_123456";
  const body = JSON.stringify({ event: "meme.published", slug: "drake-123" });
  const ts = 1_700_000_000;

  it("round-trips a valid HMAC-SHA256 signature within the replay window", async () => {
    const header = await signWebhookPayload(secret, ts, body);
    expect(header).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);

    const verified = await verifyWebhookSignature({
      secret,
      header,
      body,
      toleranceSec: 300,
      nowSec: ts + 120,
    });
    expect(verified).toEqual({ ok: true, timestampSec: ts });
  });

  it("rejects a tampered body", async () => {
    const header = await signWebhookPayload(secret, ts, body);
    const tampered = JSON.stringify({ event: "meme.published", slug: "evil-999" });

    const verified = await verifyWebhookSignature({
      secret,
      header,
      body: tampered,
      nowSec: ts,
    });
    expect(verified.ok).toBe(false);
    if (!verified.ok) {
      expect(verified.error).toBe("invalid_signature");
    }
  });

  it("rejects an expired or future-skewed timestamp outside the replay window", async () => {
    const header = await signWebhookPayload(secret, ts, body);

    const expired = await verifyWebhookSignature({
      secret,
      header,
      body,
      toleranceSec: 300,
      nowSec: ts + 301,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.error).toBe("timestamp_out_of_range");
    }

    const future = await verifyWebhookSignature({
      secret,
      header,
      body,
      toleranceSec: 300,
      nowSec: ts - 301,
    });
    expect(future.ok).toBe(false);
    if (!future.ok) {
      expect(future.error).toBe("timestamp_out_of_range");
    }
  });

  it("rejects malformed signature headers", async () => {
    const missingTs = await verifyWebhookSignature({
      secret,
      header: "v1=deadbeef",
      body,
      nowSec: ts,
    });
    expect(missingTs.ok).toBe(false);
    if (!missingTs.ok) {
      expect(missingTs.error).toBe("invalid_header");
    }

    const missingSig = await verifyWebhookSignature({
      secret,
      header: `t=${ts}`,
      body,
      nowSec: ts,
    });
    expect(missingSig.ok).toBe(false);
    if (!missingSig.ok) {
      expect(missingSig.error).toBe("missing_signature");
    }
  });
});
