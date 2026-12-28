import { describe, expect, it } from "vitest";
import {
  REDACTED_FIELDS,
  createRequestId,
  createStructuredLog,
  redactLogPayload,
  shouldSampleLog,
} from "./lib/logger";

describe("REDACTED_FIELDS", () => {
  it("contains all required sensitive field names", () => {
    expect(REDACTED_FIELDS).toEqual([
      "password",
      "passwordHash",
      "password_hash",
      "authorization",
      "cookie",
      "set-cookie",
      "token",
      "tokenHash",
      "apiKey",
      "key_hash",
      "secret",
      "email",
      "ip",
      "rawCaption",
    ]);
  });
});

describe("redactLogPayload", () => {
  it("recursively redacts sensitive keys without mutating the input", () => {
    const input = {
      userId: "usr_123",
      password: "super-secret-password",
      Authorization: "Bearer secret-token",
      nested: {
        passwordHash: "hash_1",
        password_hash: "hash_2",
        cookie: "sid=abc",
        "Set-Cookie": "sid=abc; HttpOnly",
        token: "tok_1",
        tokenHash: "th_1",
        apiKey: "mk_live_123",
        key_hash: "kh_1",
        secret: "sec_1",
        email: "alice@example.com",
        ip: "203.0.113.42",
        rawCaption: "user typed private caption",
        safe: "keep-me",
      },
      items: [{ token: "arr_tok", label: "ok" }],
    };

    const snapshot = JSON.stringify(input);
    const redacted = redactLogPayload(input);

    // Input must remain completely unmutated
    expect(JSON.stringify(input)).toBe(snapshot);

    expect(redacted.userId).toBe("usr_123");
    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.Authorization).toBe("[REDACTED]");
    expect(redacted.nested.passwordHash).toBe("[REDACTED]");
    expect(redacted.nested.password_hash).toBe("[REDACTED]");
    expect(redacted.nested.cookie).toBe("[REDACTED]");
    expect(redacted.nested["Set-Cookie"]).toBe("[REDACTED]");
    expect(redacted.nested.token).toBe("[REDACTED]");
    expect(redacted.nested.tokenHash).toBe("[REDACTED]");
    expect(redacted.nested.apiKey).toBe("[REDACTED]");
    expect(redacted.nested.key_hash).toBe("[REDACTED]");
    expect(redacted.nested.secret).toBe("[REDACTED]");
    expect(redacted.nested.email).toBe("[REDACTED]");
    expect(redacted.nested.ip).toBe("[REDACTED]");
    expect(redacted.nested.rawCaption).toBe("[REDACTED]");
    expect(redacted.nested.safe).toBe("keep-me");
    expect(redacted.items).toEqual([{ token: "[REDACTED]", label: "ok" }]);
  });

  it("masks email-like substrings inside strings and arrays", () => {
    const redacted = redactLogPayload({
      note: "Invite sent to alice+tag@example.com and bob@sub.domain.org.",
      list: ["plain text", "contact: carol@company.io"],
    });

    expect(redacted.note).toBe("Invite sent to [REDACTED] and [REDACTED].");
    expect(redacted.list).toEqual(["plain text", "contact: [REDACTED]"]);
  });

  it("handles circular references safely", () => {
    const node: Record<string, unknown> = { name: "root" };
    node.self = node;

    const redacted = redactLogPayload(node);
    expect(redacted.name).toBe("root");
    expect(redacted.self).toBe("[Circular]");
  });
});

describe("createRequestId", () => {
  it("reuses valid safe x-request-id headers", () => {
    expect(createRequestId("abc-123_XYZ")).toBe("abc-123_XYZ");
    expect(createRequestId("  req_valid-id_42  ")).toBe("req_valid-id_42");
    const maxLen = "a".repeat(64);
    expect(createRequestId(maxLen)).toBe(maxLen);
  });

  it("generates req_<random> for missing, unsafe, or oversized headers", () => {
    const fallbackEmpty = createRequestId("");
    const fallbackMissing = createRequestId(undefined);
    const fallbackNull = createRequestId(null);
    const fallbackTooLong = createRequestId("a".repeat(65));
    const fallbackUnsafe = createRequestId("bad id\r\nInjected: 1");

    for (const id of [
      fallbackEmpty,
      fallbackMissing,
      fallbackNull,
      fallbackTooLong,
      fallbackUnsafe,
    ]) {
      expect(id).toMatch(/^req_[A-Za-z0-9]+$/);
      expect(id.length).toBeLessThanOrEqual(64);
    }
    expect(fallbackEmpty).not.toBe(fallbackMissing);
  });
});

describe("shouldSampleLog", () => {
  it("always keeps error and warn logs at 100%", () => {
    expect(shouldSampleLog("error", 0, 0.99)).toBe(true);
    expect(shouldSampleLog("warn", 0, 0.99)).toBe(true);
    expect(shouldSampleLog("error", 0.25, 1)).toBe(true);
    expect(shouldSampleLog("warn", 0.25, 1)).toBe(true);
  });

  it("samples info and debug logs using sampleRate and roll", () => {
    expect(shouldSampleLog("info", 0.25, 0.1)).toBe(true);
    expect(shouldSampleLog("info", 0.25, 0.25)).toBe(false);
    expect(shouldSampleLog("debug", 0.25, 0.24)).toBe(true);
    expect(shouldSampleLog("debug", 0.25, 0.9)).toBe(false);
    expect(shouldSampleLog("info", 0, 0)).toBe(false);
    expect(shouldSampleLog("debug", 1, 0.99)).toBe(true);
  });
});

describe("createStructuredLog", () => {
  it("emits a compact JSON log record with ISO timestamp, requestId, and redacted context", () => {
    const raw = createStructuredLog({
      level: "info",
      event: "meme.created",
      requestId: "req_client_001",
      context: {
        memeId: "m_1",
        email: "creator@example.com",
        message: "Created by creator@example.com",
        authorization: "Bearer xyz",
      },
    });

    expect(raw.includes("\n")).toBe(false);

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(typeof parsed.timestamp).toBe("string");
    expect(Number.isFinite(Date.parse(parsed.timestamp as string))).toBe(true);
    expect(parsed.level).toBe("info");
    expect(parsed.event).toBe("meme.created");
    expect(parsed.requestId).toBe("req_client_001");
    expect(parsed.context).toEqual({
      memeId: "m_1",
      email: "[REDACTED]",
      message: "Created by [REDACTED]",
      authorization: "[REDACTED]",
    });
  });

  it("generates a fallback requestId when omitted or unsafe", () => {
    const raw = createStructuredLog({
      level: "error",
      event: "db.error",
      requestId: "invalid/req/id",
    });

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.level).toBe("error");
    expect(parsed.event).toBe("db.error");
    expect(String(parsed.requestId)).toMatch(/^req_[A-Za-z0-9]+$/);
    expect("context" in parsed).toBe(false);
  });
});
