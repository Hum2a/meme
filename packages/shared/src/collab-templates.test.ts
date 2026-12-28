import { describe, expect, it } from "vitest";
import {
  ALLOWED_RIGHTS_DECLARATIONS,
  COLLAB_ROLE_PERMISSIONS,
  COLLAB_ROLE_RANK,
  addCollaborator,
  canCollabAction,
  checkSvgSafety,
  createCollabThread,
  createTemplateVersionRecord,
  deprecateTemplate,
  formatCoAuthorCredits,
  removeCollaborator,
  reopenCollabThread,
  replyToCollabThread,
  resolveCollabThread,
  validateTemplateSubmission,
  type Collaborator,
  type ExistingTemplateRef,
  type TemplateSubmissionInput,
} from "./collab-templates";

describe("collab permissions & invites", () => {
  const owner: Collaborator = {
    userId: "u-owner",
    displayName: "Alice",
    role: "owner",
    invitedAtMs: 1000,
  };
  const editor: Collaborator = {
    userId: "u-editor",
    displayName: "Bob",
    role: "editor",
    invitedAtMs: 2000,
  };
  const commenter: Collaborator = {
    userId: "u-commenter",
    displayName: "Carol",
    role: "commenter",
    invitedAtMs: 3000,
  };
  const viewer: Collaborator = {
    userId: "u-viewer",
    displayName: "Dave",
    role: "viewer",
    invitedAtMs: 4000,
  };

  it("enforces role permissions matrix", () => {
    expect(COLLAB_ROLE_RANK.owner).toBeGreaterThan(COLLAB_ROLE_RANK.editor);
    expect(COLLAB_ROLE_RANK.editor).toBeGreaterThan(COLLAB_ROLE_RANK.commenter);
    expect(COLLAB_ROLE_RANK.commenter).toBeGreaterThan(COLLAB_ROLE_RANK.viewer);

    expect(canCollabAction("viewer", "view")).toBe(true);
    expect(canCollabAction("viewer", "comment")).toBe(false);
    expect(canCollabAction("viewer", "edit")).toBe(false);

    expect(canCollabAction("commenter", "comment")).toBe(true);
    expect(canCollabAction("commenter", "edit")).toBe(false);

    expect(canCollabAction("editor", "edit")).toBe(true);
    expect(canCollabAction("editor", "invite")).toBe(true);
    expect(canCollabAction("editor", "remove")).toBe(false);
    expect(canCollabAction("editor", "publish")).toBe(false);

    for (const action of COLLAB_ROLE_PERMISSIONS.owner) {
      expect(canCollabAction("owner", action)).toBe(true);
    }
  });

  it("adds and updates collaborators without mutating input", () => {
    const initial = [owner];
    const withEditor = addCollaborator(initial, editor, "owner");
    expect(initial).toHaveLength(1);
    expect(withEditor).toHaveLength(2);
    expect(withEditor[1].status).toBe("active");

    const updated = addCollaborator(
      withEditor,
      { ...editor, displayName: "Bobby", role: "commenter" },
      "editor"
    );
    expect(updated).toHaveLength(2);
    expect(updated[1].displayName).toBe("Bobby");
    expect(updated[1].role).toBe("commenter");
  });

  it("blocks unauthorized invites and owner escalation", () => {
    expect(() => addCollaborator([owner], viewer, "viewer")).toThrow();
    expect(() => addCollaborator([owner], viewer, "commenter")).toThrow();
    expect(() =>
      addCollaborator([owner], { ...editor, role: "owner" }, "editor")
    ).toThrow();
    expect(() =>
      addCollaborator([owner, editor], { ...owner, displayName: "Mallory" }, "editor")
    ).toThrow();
  });

  it("removes collaborators and protects the last owner", () => {
    const list = [owner, editor, viewer];
    const removed = removeCollaborator(list, "u-editor", "owner");
    expect(removed.map((c) => c.userId)).toEqual(["u-owner", "u-viewer"]);
    expect(list).toHaveLength(3);

    expect(() => removeCollaborator(list, "u-viewer", "editor")).toThrow();
    expect(() => removeCollaborator([owner, editor], "u-owner", "owner")).toThrow();

    const coOwners = [owner, { ...editor, role: "owner" as const }];
    expect(removeCollaborator(coOwners, "u-owner", "owner")).toHaveLength(1);
  });

  it("formats co-author credits cleanly", () => {
    expect(formatCoAuthorCredits([])).toBe("");
    expect(formatCoAuthorCredits([owner])).toBe("Alice");
    expect(formatCoAuthorCredits([editor, owner])).toBe("Alice & Bob");
    expect(formatCoAuthorCredits([owner, editor, commenter])).toBe("Alice & Bob");
    expect(
      formatCoAuthorCredits([owner, editor, commenter], {
        roles: ["owner", "editor", "commenter"],
      })
    ).toBe("Alice, Bob & Carol");
    expect(
      formatCoAuthorCredits([owner, editor, commenter, viewer], {
        includeViewers: true,
        maxNames: 2,
      })
    ).toBe("Alice, Bob +2 others");
    expect(
      formatCoAuthorCredits([owner, editor, commenter], {
        includeViewers: true,
        maxNames: 2,
      })
    ).toBe("Alice, Bob +1 other");
    expect(
      formatCoAuthorCredits([owner, { ...editor, status: "pending" }])
    ).toBe("Alice");
    expect(
      formatCoAuthorCredits([owner, { ...editor, status: "pending" }], {
        includePending: true,
      })
    ).toBe("Alice & Bob");
  });
});

describe("canvas-pinned collab comment threads", () => {
  it("creates, replies, resolves, and reopens threads immutably", () => {
    const thread = createCollabThread({
      id: "t-1",
      docId: "doc-42",
      x: 0.25,
      y: 0.75,
      authorId: "u-1",
      authorName: "Alice",
      body: "Shift top text down slightly",
      createdAtMs: 1000,
    });

    expect(thread.status).toBe("open");
    expect(thread.position).toEqual({ x: 0.25, y: 0.75 });
    expect(thread.replies).toHaveLength(0);

    const replied = replyToCollabThread(thread, {
      id: "r-1",
      authorId: "u-2",
      authorName: "Bob",
      body: "Good catch, updated!",
      createdAtMs: 2000,
    });
    expect(thread.replies).toHaveLength(0);
    expect(replied.replies).toHaveLength(1);
    expect(replied.updatedAtMs).toBe(2000);

    const resolved = resolveCollabThread(replied, "u-1", 3000);
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolvedBy).toBe("u-1");
    expect(resolved.resolvedAtMs).toBe(3000);

    const reopened = reopenCollabThread(resolved, "u-2", 4000);
    expect(reopened.status).toBe("open");
    expect(reopened.resolvedBy).toBeUndefined();
    expect(reopened.resolvedAtMs).toBeUndefined();
    expect(reopened.reopenedBy).toBe("u-2");
    expect(reopened.reopenedAtMs).toBe(4000);
    expect(reopened.updatedAtMs).toBe(4000);
  });

  it("rejects out-of-bounds normalized coordinates", () => {
    const base = {
      id: "t-bad",
      docId: "doc-1",
      authorId: "u-1",
      authorName: "Alice",
      body: "Pin",
      createdAtMs: 1000,
    };
    expect(() => createCollabThread({ ...base, x: -0.01, y: 0.5 })).toThrow(
      RangeError
    );
    expect(() => createCollabThread({ ...base, x: 0.5, y: 1.01 })).toThrow(
      RangeError
    );
    expect(() => createCollabThread({ ...base, x: Number.NaN, y: 0.5 })).toThrow(
      RangeError
    );
    expect(() => createCollabThread({ ...base, x: 0, y: 1 })).not.toThrow();
  });
});

describe("community template submission validator", () => {
  const existing: ExistingTemplateRef[] = [
    { id: "tpl-1", slug: "drake-hotline", title: "Drake Hotline Bling" },
  ];

  const validSubmission: TemplateSubmissionInput = {
    title: "Two Buttons Dilemma",
    slug: "two-buttons-dilemma",
    authorId: "creator-1",
    rights: "original",
    artworkSvg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800"><rect width="800" height="800" fill="#fff"/></svg>',
    textBoxes: [
      { id: "top", x: 0.1, y: 0.05, width: 0.8, height: 0.2 },
      { id: "bottom", x: 0.1, y: 0.75, width: 0.8, height: 0.2 },
    ],
  };

  it("accepts all allowed rights declarations", () => {
    expect(ALLOWED_RIGHTS_DECLARATIONS).toEqual([
      "original",
      "cc0",
      "licensed",
      "byo",
    ]);

    for (const rights of ALLOWED_RIGHTS_DECLARATIONS) {
      const result = validateTemplateSubmission(
        { ...validSubmission, rights },
        existing
      );
      expect(result.valid).toBe(true);
      expect(result.reviewQueueStatus).toBe("ready");
    }
  });

  it("warns when licensed template omits attribution", () => {
    const result = validateTemplateSubmission({
      ...validSubmission,
      rights: "licensed",
    });
    expect(result.valid).toBe(true);
    expect(result.warnings.some((w) => w.code === "MISSING_ATTRIBUTION")).toBe(
      true
    );
  });

  it("rejects invalid rights declarations", () => {
    const result = validateTemplateSubmission({
      ...validSubmission,
      rights: "scraped",
    });
    expect(result.valid).toBe(false);
    expect(result.reviewQueueStatus).toBe("rejected");
    expect(result.errors.some((e) => e.code === "INVALID_RIGHTS")).toBe(true);
  });

  it("flags duplicate slug and title for review changes", () => {
    const result = validateTemplateSubmission(
      {
        ...validSubmission,
        slug: "drake-hotline",
        title: "  drake   hotline bling ",
      },
      existing
    );
    expect(result.valid).toBe(false);
    expect(result.reviewQueueStatus).toBe("needs_changes");
    expect(result.errors.map((e) => e.code)).toContain("DUPLICATE_SLUG");
    expect(result.errors.map((e) => e.code)).toContain("DUPLICATE_TITLE");
  });

  it("validates normalized text-box bounds and duplicate ids", () => {
    const result = validateTemplateSubmission({
      ...validSubmission,
      textBoxes: [
        { id: "a", x: 0.6, y: 0.1, width: 0.5, height: 0.2 },
        { id: "a", x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
      ],
    });
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.code)).toContain("TEXT_BOX_OUT_OF_BOUNDS");
    expect(result.errors.map((e) => e.code)).toContain("DUPLICATE_TEXT_BOX_ID");
  });

  it("rejects unsafe SVG payloads", () => {
    const unsafe = [
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="alert(1)"></svg>',
      '<svg><a href="javascript:alert(1)">x</a></svg>',
      '<svg><foreignObject><div>hi</div></foreignObject></svg>',
      '<svg><image href="https://evil.example/a.png"/></svg>',
      '<svg><style>@import url(https://evil.example/a.css);</style></svg>',
    ];

    for (const svg of unsafe) {
      expect(checkSvgSafety(svg).length).toBeGreaterThan(0);
      const res = validateTemplateSubmission({
        ...validSubmission,
        artworkSvg: svg,
      });
      expect(res.valid).toBe(false);
      expect(res.reviewQueueStatus).toBe("rejected");
    }
  });
});

describe("template versioning, deprecation & repair patches", () => {
  it("creates initial and repair version records", () => {
    const v1 = createTemplateVersionRecord({
      templateId: "tpl-two-buttons",
      version: 1,
      changelog: "Initial community submission",
      authorId: "creator-1",
      createdAtMs: 1000,
    });
    expect(v1.kind).toBe("initial");
    expect(v1.previousVersion).toBeNull();
    expect(v1.schemaVersion).toBe(1);

    const v2 = createTemplateVersionRecord({
      templateId: "tpl-two-buttons",
      version: 2,
      previousVersion: 1,
      changelog: "Fix bottom box overflow on square exports",
      authorId: "mod-1",
      createdAtMs: 2000,
      checksum: "sha256:abc123",
      repairPatch: {
        patchId: "patch-1",
        summary: "Clamped bottom text box height to 0.2",
        fixedIssues: ["TEXT_BOX_OUT_OF_BOUNDS"],
        appliedAtMs: 2000,
        appliedBy: "mod-1",
      },
    });
    expect(v2.kind).toBe("repair");
    expect(v2.repairPatch?.fixedIssues).toEqual(["TEXT_BOX_OUT_OF_BOUNDS"]);
    expect(v2.checksum).toBe("sha256:abc123");
  });

  it("rejects invalid version numbers", () => {
    expect(() =>
      createTemplateVersionRecord({
        templateId: "tpl-1",
        version: 0,
        changelog: "bad",
        authorId: "u-1",
        createdAtMs: 1000,
      })
    ).toThrow(RangeError);

    expect(() =>
      createTemplateVersionRecord({
        templateId: "tpl-1",
        version: 2,
        previousVersion: 2,
        changelog: "bad",
        authorId: "u-1",
        createdAtMs: 1000,
      })
    ).toThrow(RangeError);
  });

  it("creates deprecation notices and rejects invalid transitions", () => {
    const notice = deprecateTemplate({
      templateId: "tpl-old",
      reason: "Replaced with higher-resolution vector artwork",
      deprecatedBy: "mod-1",
      deprecatedAtMs: 5000,
      replacementTemplateId: "tpl-new",
      sunsetAtMs: 9000,
      migrationNotes: "Map top_text -> header",
    });

    expect(notice.deprecated).toBe(true);
    expect(notice.replacementTemplateId).toBe("tpl-new");
    expect(notice.sunsetAtMs).toBe(9000);

    expect(() =>
      deprecateTemplate({
        templateId: "tpl-old",
        reason: "Self reference",
        deprecatedBy: "mod-1",
        deprecatedAtMs: 5000,
        replacementTemplateId: "tpl-old",
      })
    ).toThrow();

    expect(() =>
      deprecateTemplate({
        templateId: "tpl-old",
        reason: "Backdated sunset",
        deprecatedBy: "mod-1",
        deprecatedAtMs: 5000,
        sunsetAtMs: 4000,
      })
    ).toThrow(RangeError);
  });
});
