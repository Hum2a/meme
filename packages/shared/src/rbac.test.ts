import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  ALL_USER_ROLES,
  ROLE_PERMISSIONS,
  STEP_UP_FAILED_ATTEMPT_THRESHOLD,
  buildDefaultPublicProfile,
  hasPermission,
  requiresStepUpChallenge,
  resolveScheduledPostOnAccountDeletion,
  type Permission,
  type UserRole,
} from "./rbac";

describe("@meme/shared rbac", () => {
  describe("ROLE_PERMISSIONS and hasPermission", () => {
    it("defines explicit permissions for all 6 roles", () => {
      expect(ALL_USER_ROLES).toEqual([
        "guest",
        "registered",
        "curator",
        "admin",
        "owner",
        "agent",
      ]);

      for (const role of ALL_USER_ROLES) {
        expect(Array.isArray(ROLE_PERMISSIONS[role])).toBe(true);
      }
    });

    it("guarantees guest can create and export memes anonymously without elevated rights", () => {
      expect(hasPermission("guest", "meme:create")).toBe(true);
      expect(hasPermission("guest", "meme:export")).toBe(true);

      const deniedForGuest: Permission[] = [
        "meme:publish",
        "queue:propose",
        "queue:approve",
        "moderation:review",
        "flags:toggle",
        "admin:view",
        "keys:manage",
      ];
      for (const permission of deniedForGuest) {
        expect(hasPermission("guest", permission)).toBe(false);
      }
    });

    it("matches the expected permission matrix for every role", () => {
      const expected: Record<UserRole, Permission[]> = {
        guest: ["meme:create", "meme:export"],
        registered: [
          "meme:create",
          "meme:export",
          "meme:publish",
          "queue:propose",
        ],
        curator: [
          "meme:create",
          "meme:export",
          "meme:publish",
          "queue:propose",
          "queue:approve",
          "moderation:review",
        ],
        admin: [
          "meme:create",
          "meme:export",
          "meme:publish",
          "queue:propose",
          "queue:approve",
          "moderation:review",
          "flags:toggle",
          "admin:view",
        ],
        owner: [...ALL_PERMISSIONS],
        agent: ["meme:create", "meme:export", "queue:propose"],
      };

      for (const role of ALL_USER_ROLES) {
        for (const permission of ALL_PERMISSIONS) {
          expect(hasPermission(role, permission)).toBe(
            expected[role].includes(permission)
          );
        }
      }
    });
  });

  describe("buildDefaultPublicProfile", () => {
    it("creates a pseudonymous opt-in profile with no email or real name", () => {
      const profile = buildDefaultPublicProfile("alice@example.com");

      expect(profile.userId).toBe("alice@example.com");
      expect(profile.publicOptIn).toBe(false);
      expect(profile.email).toBeNull();
      expect(profile.realName).toBeNull();
      expect(profile.handle).toMatch(/^creator_[a-z0-9]{6}$/);
      expect(profile.handle).not.toContain("alice");
      expect(profile.handle).not.toContain("@");
      expect(profile.displayName).not.toContain("alice");
      expect(profile.displayName).not.toContain("@");
    });

    it("is deterministic for the same userId and distinct for different IDs", () => {
      const first = buildDefaultPublicProfile("usr_12345");
      const second = buildDefaultPublicProfile("usr_12345");
      const other = buildDefaultPublicProfile("usr_99999");

      expect(first).toEqual(second);
      expect(first.handle).not.toBe(other.handle);
    });
  });

  describe("resolveScheduledPostOnAccountDeletion", () => {
    it("cancels scheduled and draft posts by default while retaining published posts", () => {
      expect(
        resolveScheduledPostOnAccountDeletion({ status: "scheduled" })
      ).toBe("cancelled");
      expect(resolveScheduledPostOnAccountDeletion({ status: "draft" })).toBe(
        "cancelled"
      );
      expect(
        resolveScheduledPostOnAccountDeletion({ status: "published" })
      ).toBe("retained");
    });

    it("supports anonymize and retain_if_published policies", () => {
      expect(
        resolveScheduledPostOnAccountDeletion({
          status: "scheduled",
          policy: "anonymize",
        })
      ).toBe("anonymized");
      expect(
        resolveScheduledPostOnAccountDeletion({
          status: "published",
          policy: "anonymize",
        })
      ).toBe("anonymized");
      expect(
        resolveScheduledPostOnAccountDeletion({
          status: "scheduled",
          policy: "retain_if_published",
        })
      ).toBe("cancelled");
      expect(
        resolveScheduledPostOnAccountDeletion({
          status: "published",
          policy: "retain_if_published",
        })
      ).toBe("retained");
    });
  });

  describe("requiresStepUpChallenge", () => {
    it("returns false for low-risk actions from known IPs below threshold", () => {
      expect(
        requiresStepUpChallenge({
          failedAttempts: 0,
          isNewIp: false,
          action: "meme:publish",
        })
      ).toBe(false);

      expect(
        requiresStepUpChallenge({
          failedAttempts: STEP_UP_FAILED_ATTEMPT_THRESHOLD - 1,
          isNewIp: false,
          action: "queue:propose",
        })
      ).toBe(false);
    });

    it("triggers on failed attempts at or above threshold", () => {
      expect(
        requiresStepUpChallenge({
          failedAttempts: STEP_UP_FAILED_ATTEMPT_THRESHOLD,
          isNewIp: false,
          action: "meme:create",
        })
      ).toBe(true);
    });

    it("triggers on new IP addresses", () => {
      expect(
        requiresStepUpChallenge({
          failedAttempts: 0,
          isNewIp: true,
          action: "meme:publish",
        })
      ).toBe(true);
    });

    it("triggers for sensitive actions even with zero failed attempts and known IP", () => {
      for (const action of [
        "keys:manage",
        "flags:toggle",
        "account:delete",
        "role:change",
      ]) {
        expect(
          requiresStepUpChallenge({
            failedAttempts: 0,
            isNewIp: false,
            action,
          })
        ).toBe(true);
      }
    });
  });
});
