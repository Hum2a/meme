import { describe, expect, it } from "vitest";
import {
  buildHardenedCookieAttributes,
  checkObjectAccess,
  detectRasterMimeFromBytes,
  evaluateSessionValidity,
  hasExifOrGpsMarker,
  InMemoryLoginThrottle,
  verifyCsrfRequest,
} from "./auth-security";

function concatBytes(...parts: Array<Uint8Array | number[]>): Uint8Array {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length, false);
  const crc = new Uint8Array(4); // placeholder CRC
  return concatBytes(len, ascii(type), data, crc);
}

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe("verifyCsrfRequest", () => {
  const allowedOrigins = ["https://app.example.com", "https://studio.example.com"];

  it("allows safe HTTP methods without origin or token", () => {
    for (const method of ["GET", "HEAD", "OPTIONS", "get"]) {
      const result = verifyCsrfRequest({ method, allowedOrigins });
      expect(result).toEqual({ ok: true, reason: "safe_method" });
    }
  });

  it("accepts matching Origin for state-changing requests", () => {
    const result = verifyCsrfRequest({
      method: "POST",
      origin: "https://app.example.com",
      allowedOrigins,
    });
    expect(result).toEqual({
      ok: true,
      reason: "origin_verified",
      origin: "https://app.example.com",
    });
  });

  it("falls back to Referer when Origin is absent", () => {
    const result = verifyCsrfRequest({
      method: "DELETE",
      referer: "https://studio.example.com/memes/123?tab=edit",
      allowedOrigins,
    });
    expect(result).toEqual({
      ok: true,
      reason: "origin_verified",
      origin: "https://studio.example.com",
    });
  });

  it("rejects missing Origin and Referer", () => {
    expect(
      verifyCsrfRequest({ method: "POST", allowedOrigins })
    ).toEqual({ ok: false, reason: "missing_origin" });
  });

  it("rejects malformed Origin or non-http(s) Origin", () => {
    expect(
      verifyCsrfRequest({ method: "POST", origin: "null", allowedOrigins })
    ).toEqual({ ok: false, reason: "invalid_origin" });

    expect(
      verifyCsrfRequest({ method: "POST", origin: "javascript:alert(1)", allowedOrigins })
    ).toEqual({ ok: false, reason: "invalid_origin" });
  });

  it("rejects disallowed Origin", () => {
    expect(
      verifyCsrfRequest({
        method: "PATCH",
        origin: "https://evil.example.com",
        allowedOrigins,
      })
    ).toEqual({
      ok: false,
      reason: "origin_mismatch",
      origin: "https://evil.example.com",
    });
  });

  it("validates double-submit CSRF token when required or provided", () => {
    expect(
      verifyCsrfRequest({
        method: "POST",
        origin: "https://app.example.com",
        allowedOrigins,
        requireDoubleSubmit: true,
      })
    ).toEqual({
      ok: false,
      reason: "missing_csrf_token",
      origin: "https://app.example.com",
    });

    expect(
      verifyCsrfRequest({
        method: "POST",
        origin: "https://app.example.com",
        allowedOrigins,
        csrfCookieToken: "tok_abc",
        csrfHeaderToken: "tok_xyz",
      })
    ).toEqual({
      ok: false,
      reason: "csrf_token_mismatch",
      origin: "https://app.example.com",
    });

    expect(
      verifyCsrfRequest({
        method: "POST",
        origin: "https://app.example.com",
        allowedOrigins,
        csrfCookieToken: "tok_abc123",
        csrfHeaderToken: "tok_abc123",
        requireDoubleSubmit: true,
      })
    ).toEqual({
      ok: true,
      reason: "origin_and_token_verified",
      origin: "https://app.example.com",
    });
  });
});

describe("checkObjectAccess", () => {
  const privateResource = {
    ownerId: "user_owner",
    collaboratorIds: ["user_collab"],
    visibility: "private" as const,
  };

  it("allows admins for all actions", () => {
    for (const action of ["read", "write", "delete", "admin"] as const) {
      expect(
        checkObjectAccess({
          actor: { id: "user_admin", role: "admin" },
          resource: privateResource,
          action,
        })
      ).toEqual({ allowed: true, reason: "admin" });
    }
  });

  it("allows owner for all actions", () => {
    for (const action of ["read", "write", "delete", "admin"] as const) {
      expect(
        checkObjectAccess({
          actor: { id: "user_owner" },
          resource: privateResource,
          action,
        })
      ).toEqual({ allowed: true, reason: "owner" });
    }
  });

  it("allows collaborator read/write but denies delete/admin", () => {
    expect(
      checkObjectAccess({
        actor: { id: "user_collab" },
        resource: privateResource,
        action: "read",
      })
    ).toEqual({ allowed: true, reason: "collaborator" });

    expect(
      checkObjectAccess({
        actor: { id: "user_collab" },
        resource: privateResource,
        action: "write",
      })
    ).toEqual({ allowed: true, reason: "collaborator" });

    expect(
      checkObjectAccess({
        actor: { id: "user_collab" },
        resource: privateResource,
        action: "delete",
      })
    ).toEqual({ allowed: false, reason: "insufficient_role" });

    expect(
      checkObjectAccess({
        actor: { id: "user_collab" },
        resource: privateResource,
        action: "admin",
      })
    ).toEqual({ allowed: false, reason: "insufficient_role" });
  });

  it("allows unauthenticated read only for public resources", () => {
    expect(
      checkObjectAccess({
        actor: null,
        resource: { ownerId: "user_owner", visibility: "public" },
        action: "read",
      })
    ).toEqual({ allowed: true, reason: "public" });

    expect(
      checkObjectAccess({
        actor: null,
        resource: { ownerId: "user_owner", visibility: "public" },
        action: "write",
      })
    ).toEqual({ allowed: false, reason: "unauthenticated" });

    expect(
      checkObjectAccess({
        actor: null,
        resource: privateResource,
        action: "read",
      })
    ).toEqual({ allowed: false, reason: "unauthenticated" });
  });

  it("forbids unrelated authenticated users on private resources", () => {
    expect(
      checkObjectAccess({
        actor: { id: "user_other" },
        resource: privateResource,
        action: "read",
      })
    ).toEqual({ allowed: false, reason: "forbidden" });
  });
});

describe("buildHardenedCookieAttributes", () => {
  it("produces secure hardened defaults", () => {
    expect(buildHardenedCookieAttributes()).toBe(
      "Path=/; HttpOnly; Secure; SameSite=Lax"
    );
  });

  it("formats optional attributes cleanly", () => {
    expect(
      buildHardenedCookieAttributes({
        maxAgeSeconds: 3600.9,
        domain: "example.com",
        sameSite: "Strict",
        partitioned: true,
      })
    ).toBe(
      "Path=/; Domain=example.com; Max-Age=3600; HttpOnly; Secure; SameSite=Strict; Partitioned"
    );
  });

  it("rejects SameSite=None without Secure", () => {
    expect(() =>
      buildHardenedCookieAttributes({ sameSite: "None", secure: false })
    ).toThrow("SameSite=None requires Secure=true");
  });

  it("rejects header injection characters and negative max-age", () => {
    expect(() => buildHardenedCookieAttributes({ path: "/; Evil=1" })).toThrow();
    expect(() =>
      buildHardenedCookieAttributes({ domain: "example.com\r\nX-Test: 1" })
    ).toThrow();
    expect(() =>
      buildHardenedCookieAttributes({ maxAgeSeconds: -1 })
    ).toThrow();
  });
});

describe("evaluateSessionValidity", () => {
  it("accepts active session and reports remaining windows", () => {
    const res = evaluateSessionValidity(
      { createdAtMs: 1_000, lastSeenAtMs: 5_000 },
      { nowMs: 6_000, idleTimeoutMs: 10_000, absoluteTimeoutMs: 20_000 }
    );
    expect(res).toEqual({
      valid: true,
      reason: "active",
      idleRemainingMs: 9_000,
      absoluteRemainingMs: 15_000,
    });
  });

  it("rejects revoked session", () => {
    expect(
      evaluateSessionValidity(
        { createdAtMs: 1_000, lastSeenAtMs: 5_000, revoked: true },
        { nowMs: 5_500 }
      )
    ).toEqual({
      valid: false,
      reason: "revoked",
      idleRemainingMs: 0,
      absoluteRemainingMs: 0,
    });
  });

  it("rejects idle-expired session", () => {
    const res = evaluateSessionValidity(
      { createdAtMs: 0, lastSeenAtMs: 1_000 },
      { nowMs: 11_000, idleTimeoutMs: 10_000, absoluteTimeoutMs: 50_000 }
    );
    expect(res).toEqual({
      valid: false,
      reason: "idle_expired",
      idleRemainingMs: 0,
      absoluteRemainingMs: 39_000,
    });
  });

  it("rejects absolute-expired session even when recently active", () => {
    const res = evaluateSessionValidity(
      { createdAtMs: 0, lastSeenAtMs: 19_500 },
      { nowMs: 20_000, idleTimeoutMs: 10_000, absoluteTimeoutMs: 20_000 }
    );
    expect(res).toEqual({
      valid: false,
      reason: "absolute_expired",
      idleRemainingMs: 9_500,
      absoluteRemainingMs: 0,
    });
  });

  it("rejects invalid timestamps", () => {
    expect(
      evaluateSessionValidity(
        { createdAtMs: Number.NaN, lastSeenAtMs: 1_000 },
        { nowMs: 2_000 }
      ).reason
    ).toBe("invalid_timestamp");
  });
});

describe("InMemoryLoginThrottle", () => {
  it("applies exponential backoff once maxAttempts is reached", () => {
    const throttle = new InMemoryLoginThrottle({
      maxAttempts: 3,
      baseBackoffMs: 1_000,
      maxBackoffMs: 4_000,
      windowMs: 60_000,
    });

    expect(throttle.recordFailure("User@Example.com", 0)).toMatchObject({
      allowed: true,
      attempts: 1,
      retryAfterMs: 0,
    });
    expect(throttle.recordFailure("user@example.com", 100)).toMatchObject({
      allowed: true,
      attempts: 2,
      retryAfterMs: 0,
    });

    // 3rd failure triggers 1s backoff
    expect(throttle.recordFailure("user@example.com", 200)).toMatchObject({
      allowed: false,
      attempts: 3,
      retryAfterMs: 1_000,
      lockedUntilMs: 1_200,
    });
    expect(throttle.check("user@example.com", 700)).toMatchObject({
      allowed: false,
      retryAfterMs: 500,
    });

    // 4th failure triggers 2s backoff
    expect(throttle.recordFailure("user@example.com", 1_200)).toMatchObject({
      allowed: false,
      attempts: 4,
      retryAfterMs: 2_000,
    });

    // 5th failure triggers 4s backoff
    expect(throttle.recordFailure("user@example.com", 3_200)).toMatchObject({
      allowed: false,
      attempts: 5,
      retryAfterMs: 4_000,
    });

    // 6th failure stays capped at 4s
    expect(throttle.recordFailure("user@example.com", 7_200)).toMatchObject({
      allowed: false,
      attempts: 6,
      retryAfterMs: 4_000,
    });
  });

  it("clears state on success or after idle window expires", () => {
    const throttle = new InMemoryLoginThrottle({
      maxAttempts: 2,
      baseBackoffMs: 500,
      maxBackoffMs: 5_000,
      windowMs: 10_000,
    });

    throttle.recordFailure("a@b.com", 0);
    throttle.recordFailure("a@b.com", 100);
    expect(throttle.check("a@b.com", 200).allowed).toBe(false);

    throttle.recordSuccess("a@b.com");
    expect(throttle.check("a@b.com", 200)).toEqual({
      allowed: true,
      attempts: 0,
      retryAfterMs: 0,
      lockedUntilMs: 0,
    });

    throttle.recordFailure("c@d.com", 0);
    throttle.recordFailure("c@d.com", 100);
    expect(throttle.check("c@d.com", 10_200)).toEqual({
      allowed: true,
      attempts: 0,
      retryAfterMs: 0,
      lockedUntilMs: 0,
    });
  });
});

describe("detectRasterMimeFromBytes", () => {
  it("detects PNG, JPEG, WebP, and GIF strictly from magic bytes", () => {
    expect(detectRasterMimeFromBytes(Uint8Array.from(PNG_HEADER))).toBe("image/png");
    expect(detectRasterMimeFromBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectRasterMimeFromBytes(ascii("GIF87a..."))).toBe("image/gif");
    expect(detectRasterMimeFromBytes(ascii("GIF89a..."))).toBe("image/gif");
    expect(
      detectRasterMimeFromBytes(concatBytes(ascii("RIFF"), [0, 0, 0, 0], ascii("WEBP")))
    ).toBe("image/webp");
    expect(detectRasterMimeFromBytes(Uint8Array.from(PNG_HEADER).buffer)).toBe("image/png");
  });

  it("rejects non-raster payloads and truncated headers", () => {
    expect(detectRasterMimeFromBytes(ascii("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(detectRasterMimeFromBytes(ascii("<!doctype html>"))).toBeNull();
    expect(detectRasterMimeFromBytes(ascii("%PDF-1.7"))).toBeNull();
    expect(detectRasterMimeFromBytes(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectRasterMimeFromBytes(new Uint8Array())).toBeNull();
  });
});

describe("hasExifOrGpsMarker", () => {
  it("detects JPEG APP1 Exif\\0\\0 marker", () => {
    // SOI + APP1(len=10, "Exif\0\0" + 2 bytes) + SOS + EOI
    const jpegWithExif = concatBytes(
      [0xff, 0xd8],
      [0xff, 0xe1, 0x00, 0x0a],
      ascii("Exif\0\0"),
      [0x49, 0x49],
      [0xff, 0xda, 0x00, 0x02],
      [0xff, 0xd9]
    );
    expect(hasExifOrGpsMarker(jpegWithExif)).toBe(true);
  });

  it("returns false for clean JPEG and ignores Exif bytes after SOS", () => {
    // SOI + APP0(len=4, 2 bytes) + SOS + payload containing "Exif\0\0" + EOI
    const cleanJpeg = concatBytes(
      [0xff, 0xd8],
      [0xff, 0xe0, 0x00, 0x04, 0x01, 0x02],
      [0xff, 0xda, 0x00, 0x02],
      ascii("Exif\0\0"),
      [0xff, 0xd9]
    );
    expect(hasExifOrGpsMarker(cleanJpeg)).toBe(false);
  });

  it("detects PNG eXIf chunk and returns false for clean PNG", () => {
    const pngWithExif = concatBytes(
      PNG_HEADER,
      pngChunk("IHDR", new Uint8Array(13)),
      pngChunk("eXIf", ascii("II*\0")),
      pngChunk("IEND", new Uint8Array(0))
    );
    expect(hasExifOrGpsMarker(pngWithExif)).toBe(true);

    const cleanPng = concatBytes(
      PNG_HEADER,
      pngChunk("IHDR", new Uint8Array(13)),
      pngChunk("IDAT", ascii("eXIf")), // bytes inside IDAT should not trigger
      pngChunk("IEND", new Uint8Array(0))
    );
    expect(hasExifOrGpsMarker(cleanPng)).toBe(false);
  });

  it("handles non-JPEG/PNG and malformed truncated buffers safely", () => {
    expect(hasExifOrGpsMarker(ascii("not an image"))).toBe(false);
    expect(hasExifOrGpsMarker(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00]))).toBe(false);
    expect(hasExifOrGpsMarker(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01]))).toBe(false);
  });
});
