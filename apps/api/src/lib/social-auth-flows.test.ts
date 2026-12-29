import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetSignupVelocity } from "./abuse-guard";
import {
  AccountIdentityLinker,
  buildOAuthAuthUrl,
  buildSocialAuthDataExport,
  checkOAuthProviderEnv,
  evaluateAuthAbuseStepUp,
  InMemoryDeviceSessionStore,
  InMemoryGuestClaimStore,
  InMemoryMagicLinkStore,
  listSessions,
  logoutEverywhere,
  planAccountDisposition,
  revokeSession,
  verifyOAuthCallback,
  type OAuthEnvConfig,
} from "./social-auth-flows";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("InMemoryGuestClaimStore", () => {
  it("creates guest memes and atomically claims them on signup with single-use token", async () => {
    const store = new InMemoryGuestClaimStore({ defaultTtlMs: 60_000 });
    const now = 1_000_000;

    const m1 = store.createGuestMeme({
      guestId: "guest_1",
      title: "First draft",
      slug: "first-draft",
      metadata: { template: "drake", secret: "must-not-persist" },
      nowMs: now,
    });
    const m2 = store.createGuestMeme({
      guestId: "guest_1",
      title: "Second draft",
      nowMs: now + 100,
    });

    expect(m1.metadata).toEqual({ template: "drake" });
    expect(store.listGuestMemes("guest_1", now + 200)).toHaveLength(2);

    const handoff = await store.createClaimToken("guest_1", now + 200);
    expect(handoff.memeCount).toBe(2);
    expect(handoff.claimToken.length).toBeGreaterThanOrEqual(32);

    const claim = await store.claimForUser(handoff.claimToken, "user_42", now + 500);
    expect(claim.ok).toBe(true);
    if (claim.ok) {
      expect(claim.claimedCount).toBe(2);
      expect(claim.userId).toBe("user_42");
      expect(claim.claimedMemes.map((m) => m.id)).toEqual([m1.id, m2.id]);
      expect(claim.claimedMemes.every((m) => m.claimedByUserId === "user_42")).toBe(true);
    }

    // No unclaimed drafts left for guest
    expect(store.listGuestMemes("guest_1", now + 600)).toHaveLength(0);

    // Replay must fail closed
    const replay = await store.claimForUser(handoff.claimToken, "user_99", now + 700);
    expect(replay).toEqual({ ok: false, error: "already_claimed" });
  });

  it("rejects invalid, expired, and blank claim tokens and prunes expired items", async () => {
    const store = new InMemoryGuestClaimStore({ defaultTtlMs: 1_000 });
    store.createGuestMeme({ guestId: "guest_exp", title: "Temp", nowMs: 100 });
    const handoff = await store.createClaimToken("guest_exp", 100, 500);

    expect(await store.claimForUser("", "user_1", 200)).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(await store.claimForUser("wrong_token", "user_1", 200)).toEqual({
      ok: false,
      error: "invalid_token",
    });
    expect(await store.claimForUser(handoff.claimToken, "user_1", 600)).toEqual({
      ok: false,
      error: "expired",
    });

    const removed = store.pruneExpired(2_000);
    expect(removed).toBe(2);
  });

  it("throws on blank guestId or title", () => {
    const store = new InMemoryGuestClaimStore();
    expect(() => store.createGuestMeme({ guestId: "  ", title: "Hi" })).toThrow();
    expect(() => store.createGuestMeme({ guestId: "g1", title: " " })).toThrow();
  });
});

describe("InMemoryMagicLinkStore", () => {
  it("issues, verifies once, and enforces resend cooldown", async () => {
    const store = new InMemoryMagicLinkStore({
      ttlMs: 10_000,
      resendCooldownMs: 5_000,
    });

    const first = await store.issue({
      email: "Alice@Example.com",
      redirectTo: "/studio",
      nowMs: 1_000,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.email).toBe("alice@example.com");

    // Cooldown rejects rapid resend
    const tooSoon = await store.issue({
      email: "alice@example.com",
      nowMs: 3_000,
    });
    expect(tooSoon).toEqual({
      ok: false,
      error: "cooldown",
      retryAfterMs: 3_000,
      nextResendAllowedAtMs: 6_000,
    });

    // After cooldown, issuing supersedes the first token
    const second = await store.issue({
      email: "alice@example.com",
      nowMs: 6_000,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(await store.verify(first.token, 6_500)).toEqual({
      ok: false,
      error: "superseded",
    });

    const verified = await store.verify(second.token, 7_000);
    expect(verified).toEqual({
      ok: true,
      email: "alice@example.com",
      issuedAtMs: 6_000,
    });

    // Single-use enforced
    expect(await store.verify(second.token, 7_100)).toEqual({
      ok: false,
      error: "already_used",
    });
  });

  it("rejects invalid emails, bad tokens, and expired links", async () => {
    const store = new InMemoryMagicLinkStore({ ttlMs: 1_000, resendCooldownMs: 0 });
    expect(await store.issue({ email: "not-an-email" })).toEqual({
      ok: false,
      error: "invalid_email",
    });

    const issued = await store.issue({ email: "bob@example.com", nowMs: 100 });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(await store.verify("bad-token", 200)).toEqual({
      ok: false,
      error: "invalid_token",
    });
    expect(await store.verify(issued.token, 1_100)).toEqual({
      ok: false,
      error: "expired",
    });
  });
});

describe("OAuth PKCE/state adapters (google, discord, github)", () => {
  const fullEnv: OAuthEnvConfig = {
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    DISCORD_CLIENT_ID: "discord-id",
    DISCORD_CLIENT_SECRET: "discord-secret",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
  };

  it("fails closed with not_configured and missingEnv when secrets are absent", async () => {
    expect(checkOAuthProviderEnv("google", {})).toEqual({
      configured: false,
      provider: "google",
      missingEnv: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    });

    const authRes = await buildOAuthAuthUrl({
      provider: "discord",
      env: { DISCORD_CLIENT_ID: "only-id" },
      redirectUri: "https://app.example.com/auth/discord/callback",
    });
    expect(authRes).toEqual({
      ok: false,
      provider: "discord",
      error: "not_configured",
      missingEnv: ["DISCORD_CLIENT_SECRET"],
    });

    const cbRes = await verifyOAuthCallback({
      provider: "github",
      env: {},
      code: "abc",
      state: "xyz",
      expected: {
        state: "xyz",
        codeVerifier: "verifier",
        redirectUri: "https://app.example.com/auth/github/callback",
        expiresAtMs: Date.now() + 60_000,
      },
    });
    expect(cbRes).toEqual({
      ok: false,
      provider: "github",
      error: "not_configured",
      missingEnv: ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    });
  });

  it("builds valid S256 PKCE authorization URLs and rejects insecure redirect URIs", async () => {
    const insecure = await buildOAuthAuthUrl({
      provider: "google",
      env: fullEnv,
      redirectUri: "http://evil.example.com/callback",
    });
    expect(insecure).toEqual({
      ok: false,
      provider: "google",
      error: "invalid_redirect_uri",
    });

    const built = await buildOAuthAuthUrl({
      provider: "google",
      env: fullEnv,
      redirectUri: "https://app.example.com/auth/google/callback",
      nowMs: 10_000,
      stateTtlMs: 60_000,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const url = new URL(built.url);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("client_id")).toBe("google-id");
    expect(url.searchParams.get("state")).toBe(built.state);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(built.codeChallenge);
    expect(url.searchParams.get("code_challenge")).not.toBe(built.codeVerifier);
    expect(built.expiresAtMs).toBe(70_000);
  });

  it("rejects provider errors, missing params, expired state, and state mismatch", async () => {
    const expected = {
      state: "expected-state",
      codeVerifier: "expected-verifier",
      redirectUri: "https://app.example.com/cb",
      expiresAtMs: 5_000,
    };

    expect(
      await verifyOAuthCallback({
        provider: "google",
        env: fullEnv,
        providerError: "access_denied",
        providerErrorDescription: "User cancelled",
        expected,
        nowMs: 1_000,
      })
    ).toEqual({
      ok: false,
      provider: "google",
      error: "provider_error",
      message: "User cancelled",
    });

    expect(
      await verifyOAuthCallback({
        provider: "google",
        env: fullEnv,
        state: "expected-state",
        expected,
        nowMs: 1_000,
      })
    ).toEqual({ ok: false, provider: "google", error: "missing_params" });

    expect(
      await verifyOAuthCallback({
        provider: "google",
        env: fullEnv,
        code: "code123",
        state: "expected-state",
        expected,
        nowMs: 5_000,
      })
    ).toEqual({ ok: false, provider: "google", error: "state_expired" });

    expect(
      await verifyOAuthCallback({
        provider: "google",
        env: fullEnv,
        code: "code123",
        state: "wrong-state",
        expected,
        nowMs: 1_000,
      })
    ).toEqual({ ok: false, provider: "google", error: "state_mismatch" });
  });

  it("exchanges code with PKCE verifier and maps google, discord, and github profiles", async () => {
    const expected = {
      state: "st-1",
      codeVerifier: "ver-1",
      redirectUri: "http://localhost:3000/cb",
      expiresAtMs: 100_000,
    };

    // Google
    const googleFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ access_token: "g-tok" }))
      .mockResolvedValueOnce(
        jsonResponse({
          sub: "g-sub-1",
          email: "Alice@Example.com",
          email_verified: true,
          name: "Alice",
          picture: "https://lh3.example.com/a.png",
        })
      );
    const gRes = await verifyOAuthCallback({
      provider: "google",
      env: fullEnv,
      code: "g-code",
      state: "st-1",
      expected,
      nowMs: 1_000,
      fetchImpl: googleFetch,
    });
    expect(gRes).toEqual({
      ok: true,
      provider: "google",
      profile: {
        provider: "google",
        providerAccountId: "g-sub-1",
        email: "alice@example.com",
        emailVerified: true,
        name: "Alice",
        avatarUrl: "https://lh3.example.com/a.png",
      },
    });
    const tokenReqBody = String(googleFetch.mock.calls[0][1]?.body ?? "");
    expect(tokenReqBody).toContain("code_verifier=ver-1");
    expect(JSON.stringify(gRes)).not.toContain("g-tok");

    // Discord
    const discordFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ access_token: "d-tok" }))
      .mockResolvedValueOnce(
        jsonResponse({
          id: "998877",
          username: "memer",
          global_name: "Meme Lord",
          email: "memer@example.com",
          verified: true,
          avatar: "abc123",
        })
      );
    const dRes = await verifyOAuthCallback({
      provider: "discord",
      env: fullEnv,
      code: "d-code",
      state: "st-1",
      expected,
      nowMs: 1_000,
      fetchImpl: discordFetch,
    });
    expect(dRes).toEqual({
      ok: true,
      provider: "discord",
      profile: {
        provider: "discord",
        providerAccountId: "998877",
        email: "memer@example.com",
        emailVerified: true,
        name: "Meme Lord",
        avatarUrl: "https://cdn.discordapp.com/avatars/998877/abc123.png",
      },
    });

    // GitHub with private email fallback via /user/emails
    const githubFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ access_token: "gh-tok" }))
      .mockResolvedValueOnce(
        jsonResponse({
          id: 4242,
          login: "octocat",
          name: "The Octocat",
          email: null,
          avatar_url: "https://avatars.githubusercontent.com/u/4242",
        })
      )
      .mockResolvedValueOnce(
        jsonResponse([
          { email: "secondary@example.com", primary: false, verified: true },
          { email: "Primary@Example.com", primary: true, verified: true },
        ])
      );
    const ghRes = await verifyOAuthCallback({
      provider: "github",
      env: fullEnv,
      code: "gh-code",
      state: "st-1",
      expected,
      nowMs: 1_000,
      fetchImpl: githubFetch,
    });
    expect(ghRes).toEqual({
      ok: true,
      provider: "github",
      profile: {
        provider: "github",
        providerAccountId: "4242",
        email: "primary@example.com",
        emailVerified: true,
        name: "The Octocat",
        avatarUrl: "https://avatars.githubusercontent.com/u/4242",
      },
    });
  });

  it("handles token exchange failure and network errors cleanly without throwing", async () => {
    const expected = {
      state: "st-1",
      codeVerifier: "ver-1",
      redirectUri: "https://app.example.com/cb",
      expiresAtMs: 100_000,
    };

    const failTokenFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ error: "bad_code" }, 400));
    expect(
      await verifyOAuthCallback({
        provider: "google",
        env: fullEnv,
        code: "bad",
        state: "st-1",
        expected,
        nowMs: 1_000,
        fetchImpl: failTokenFetch,
      })
    ).toEqual({ ok: false, provider: "google", error: "token_exchange_failed" });

    const throwFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("boom"));
    expect(
      await verifyOAuthCallback({
        provider: "discord",
        env: fullEnv,
        code: "c",
        state: "st-1",
        expected,
        nowMs: 1_000,
        fetchImpl: throwFetch,
      })
    ).toEqual({ ok: false, provider: "discord", error: "network_error" });
  });
});

describe("AccountIdentityLinker", () => {
  it("links multiple providers, blocks cross-user takeover, and prevents last-method lockout", () => {
    const linker = new AccountIdentityLinker();

    const gLink = linker.link({
      userId: "user_1",
      provider: "google",
      providerAccountId: "g-1",
      email: "user1@example.com",
      verified: true,
      nowMs: 100,
    });
    expect(gLink.ok).toBe(true);

    // Duplicate link on same user
    expect(
      linker.link({
        userId: "user_1",
        provider: "google",
        providerAccountId: "g-1",
      })
    ).toEqual({ ok: false, error: "already_linked" });

    // Takeover attempt on another user
    expect(
      linker.link({
        userId: "user_2",
        provider: "google",
        providerAccountId: "g-1",
      })
    ).toEqual({ ok: false, error: "already_linked_to_other_user" });

    // Cannot unlink last remaining method
    expect(linker.canUnlink("user_1", "google")).toBe(false);
    expect(linker.unlink("user_1", "google")).toEqual({
      ok: false,
      error: "cannot_unlink_last_method",
      remainingCount: 1,
    });

    // Add second provider, then unlinking first succeeds
    linker.link({
      userId: "user_1",
      provider: "github",
      providerAccountId: "gh-1",
      verified: true,
    });
    expect(linker.countMethods("user_1")).toBe(2);
    expect(linker.canUnlink("user_1", "google")).toBe(true);
    expect(linker.findUserByMethod("github", "gh-1")).toBe("user_1");

    const unlinked = linker.unlink("user_1", "google");
    expect(unlinked.ok).toBe(true);
    if (unlinked.ok) {
      expect(unlinked.remainingCount).toBe(1);
    }

    // Now github is last method and cannot be removed
    expect(linker.unlink("user_1", "github")).toEqual({
      ok: false,
      error: "cannot_unlink_last_method",
      remainingCount: 1,
    });
    expect(linker.findUserByMethod("google", "g-1")).toBeNull();
  });
});

describe("Device Session Manager", () => {
  it("creates, lists without token hashes, enforces ownership on revoke, and logs out everywhere", async () => {
    const store = new InMemoryDeviceSessionStore();
    const s1 = await store.createSession({
      userId: "user_1",
      deviceLabel: "MacBook Chrome",
      userAgent: "Chrome/130",
      ip: "192.168.1.44",
      nowMs: 1_000,
    });
    const s2 = await store.createSession({
      userId: "user_1",
      deviceLabel: "iPhone Safari",
      userAgent: "Safari/18",
      ip: "2001:db8:abcd:0012::1",
      nowMs: 2_000,
    });
    const sOther = await store.createSession({
      userId: "user_2",
      deviceLabel: "Other PC",
      nowMs: 3_000,
    });

    const active = listSessions(store.allRecords(), "user_1", {
      currentSessionId: s2.session.id,
      nowMs: 4_000,
    });
    expect(active).toHaveLength(2);
    expect(active[0].id).toBe(s2.session.id);
    expect(active[0].current).toBe(true);
    expect(active[0].ipMasked).toBe("2001:db8:abcd::");
    expect(active[1].ipMasked).toBe("192.168.1.0");
    expect("tokenHash" in active[0]).toBe(false);

    // Ownership guard
    expect(revokeSession(store.allRecords(), "user_1", sOther.session.id, 5_000)).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(revokeSession(store.allRecords(), "user_1", "missing", 5_000)).toEqual({
      ok: false,
      error: "not_found",
    });

    // Verify token works before revoke and fails after
    expect(await store.verifyToken(s1.sessionToken, 4_500)).not.toBeNull();
    expect(store.revokeSession("user_1", s1.session.id, 5_000)).toEqual({
      ok: true,
      sessionId: s1.session.id,
      alreadyRevoked: false,
    });
    expect(store.revokeSession("user_1", s1.session.id, 5_100)).toEqual({
      ok: true,
      sessionId: s1.session.id,
      alreadyRevoked: true,
    });
    expect(await store.verifyToken(s1.sessionToken, 5_200)).toBeNull();

    // Add a third session and logout everywhere except current
    const s3 = await store.createSession({ userId: "user_1", deviceLabel: "iPad", nowMs: 6_000 });
    const logoutRes = logoutEverywhere(store.allRecords(), "user_1", {
      exceptSessionId: s3.session.id,
      nowMs: 7_000,
    });
    expect(logoutRes).toEqual({
      revokedCount: 1, // only s2 was active besides s3
      keptSessionId: s3.session.id,
    });
    expect(store.listSessions("user_1", { nowMs: 7_100 })).toHaveLength(1);
    expect(store.listSessions("user_2", { nowMs: 7_100 })).toHaveLength(1);
  });
});

describe("Account export bundle & disposition planner", () => {
  it("strips all password/OAuth/session secrets from export bundle", async () => {
    const store = new InMemoryDeviceSessionStore();
    const s = await store.createSession({
      userId: "user_1",
      deviceLabel: "Laptop",
      nowMs: 1_000,
    });
    const bundle = buildSocialAuthDataExport({
      user: {
        id: "user_1",
        email: "alice@example.com",
        password_hash: "pbkdf2$secret",
        accessToken: "oauth-access-token",
        nested: { refresh_token: "oauth-refresh", bio: "hello" },
      },
      identities: [
        {
          userId: "user_1",
          provider: "google",
          providerAccountId: "g-1",
          email: "alice@example.com",
          verified: true,
          linkedAtMs: 500,
        },
      ],
      sessions: [s.session],
      memes: [{ slug: "cool-meme", title: "Cool", tokenHash: "hidden" }],
      apiKeys: [{ id: "k1", prefix: "meme_abc", key_hash: "secret-hash" }],
      socialActivity: [{ type: "like", target: "m2", secret: "drop-me" }],
      exportedAt: "2026-12-29T00:00:00.000Z",
    });

    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain("pbkdf2$secret");
    expect(serialized).not.toContain("oauth-access-token");
    expect(serialized).not.toContain("oauth-refresh");
    expect(serialized).not.toContain("secret-hash");
    expect(serialized).not.toContain("tokenHash");
    expect(bundle.counts).toEqual({
      identities: 1,
      sessions: 1,
      memes: 1,
      apiKeys: 1,
      queueItems: 0,
      socialActivity: 1,
    });
  });

  it("plans delete and anonymize dispositions with explicit confirmation checks", async () => {
    expect(
      await planAccountDisposition({
        userId: " ",
        disposition: "delete",
        confirmText: "DELETE",
        memeSlugs: [],
        sessionCount: 1,
        identityCount: 1,
        apiKeyCount: 0,
      })
    ).toMatchObject({ ok: false, error: "invalid_user_id" });

    expect(
      await planAccountDisposition({
        userId: "user_1",
        disposition: "delete",
        confirmText: "delete",
        memeSlugs: ["m1"],
        sessionCount: 1,
        identityCount: 1,
        apiKeyCount: 0,
      })
    ).toMatchObject({ ok: false, error: "confirmation_required" });

    expect(
      await planAccountDisposition({
        userId: "user_1",
        disposition: "anonymize",
        confirmText: "DELETE",
        memeSlugs: ["m1"],
        sessionCount: 1,
        identityCount: 1,
        apiKeyCount: 0,
      })
    ).toMatchObject({ ok: false, error: "confirmation_required" });

    const del = await planAccountDisposition({
      userId: "user_1",
      disposition: "delete",
      confirmText: "DELETE",
      memeSlugs: ["m1", "m1", "m2"],
      hasAvatar: true,
      sessionCount: 2,
      identityCount: 1,
      apiKeyCount: 3,
      socialActivityCount: 4,
    });
    expect(del.ok).toBe(true);
    if (del.ok) {
      expect(del.plan.r2DeleteKeys).toEqual([
        "memes/m1.png",
        "memes/m2.png",
        "avatars/user_1.png",
      ]);
      expect(del.plan.r2RetainedKeys).toEqual([]);
      expect(del.plan.totals.d1AffectedRows).toBe(2 + 1 + 3 + 4 + 2 + 1);
      expect(del.plan.steps[del.plan.steps.length - 1].table).toBe("users");
    }

    const anon = await planAccountDisposition({
      userId: "user_1",
      disposition: "anonymize",
      confirmText: "ANONYMIZE",
      memeSlugs: ["m1", "m2"],
      hasAvatar: true,
      sessionCount: 2,
      identityCount: 1,
      apiKeyCount: 1,
      socialActivityCount: 3,
    });
    expect(anon.ok).toBe(true);
    if (anon.ok) {
      expect(anon.plan.anonymizedHandle).toMatch(/^deleted_[0-9a-f]{12}$/);
      expect(anon.plan.r2DeleteKeys).toEqual(["avatars/user_1.png"]);
      expect(anon.plan.r2RetainedKeys).toEqual(["memes/m1.png", "memes/m2.png"]);
      expect(anon.plan.steps.some((s) => s.table === "users" && s.operation === "anonymize")).toBe(true);
      expect(anon.plan.steps.some((s) => s.table === "sessions" && s.operation === "delete")).toBe(true);
    }
  });
});

describe("evaluateAuthAbuseStepUp", () => {
  beforeEach(() => {
    resetSignupVelocity();
  });

  it("allows clean signups and steps up disposable emails for Turnstile", () => {
    const clean = evaluateAuthAbuseStepUp({
      action: "signup",
      ip: "203.0.113.10",
      email: "alice@example.com",
      nowMs: 1_000,
    });
    expect(clean.decision).toBe("allow");
    expect(clean.requireTurnstile).toBe(false);
    expect(clean.disposableEmail).toBe(false);

    const disposable = evaluateAuthAbuseStepUp({
      action: "signup",
      ip: "203.0.113.11",
      email: "burner@mailinator.com",
      nowMs: 1_000,
    });
    expect(disposable.decision).toBe("step_up_turnstile");
    expect(disposable.disposableEmail).toBe(true);
    expect(disposable.requireTurnstile).toBe(true);
    expect(disposable.requireEmailVerification).toBe(true);
    expect(disposable.reasons).toContain("disposable_email");
  });

  it("blocks when IP signup velocity exceeds limit", () => {
    for (let i = 0; i < 2; i++) {
      const ok = evaluateAuthAbuseStepUp({
        action: "signup",
        ip: "198.51.100.5",
        email: `user${i}@example.com`,
        nowMs: 10_000 + i,
        velocityOptions: { maxPerHour: 2, windowMs: 60_000 },
      });
      expect(ok.decision).toBe("allow");
    }

    const blocked = evaluateAuthAbuseStepUp({
      action: "signup",
      ip: "198.51.100.5",
      email: "user3@example.com",
      nowMs: 10_500,
      velocityOptions: { maxPerHour: 2, windowMs: 60_000 },
    });
    expect(blocked.decision).toBe("block");
    expect(blocked.reasons).toContain("signup_velocity_exceeded");
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("steps up login on repeated failures or combined device/country change", () => {
    const stepped = evaluateAuthAbuseStepUp({
      action: "login",
      ip: "192.0.2.1",
      isNewDevice: true,
      countryChanged: true,
    });
    expect(stepped.decision).toBe("step_up_turnstile");
    expect(stepped.velocity).toBeNull();
    expect(stepped.reasons).toEqual(["new_device", "country_changed"]);

    const failures = evaluateAuthAbuseStepUp({
      action: "login",
      ip: "192.0.2.2",
      failedLoginAttempts: 5,
    });
    expect(failures.decision).toBe("step_up_turnstile");
    expect(failures.reasons).toContain("repeated_login_failures");
  });
});
