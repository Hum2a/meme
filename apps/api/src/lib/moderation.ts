/**
 * In-memory moderation queue for content reports, reviews, appeals, and DMCA triage.
 *
 * Covers:
 * - PRJ-5254: Moderation queue, reports & appeals
 * - PRJ-4754: DMCA / copyright takedown prioritization
 *
 * Edge-safe (no Node-only APIs).
 */

export type ReportCategory =
  | "spam"
  | "harassment"
  | "copyright_dmca"
  | "impersonation"
  | "explicit"
  | "other";

export type ReportPriority = "high" | "medium" | "normal";

export type ReportStatus =
  | "open"
  | "under_review"
  | "actioned"
  | "appealed"
  | "dismissed";

export type ReviewDecision = "dismiss" | "hide" | "takedown";

export interface SubmitReportInput {
  targetSlug: string;
  category: ReportCategory;
  details: string;
  reporterId?: string;
}

export interface ReviewReportInput {
  reportId: string;
  decision: ReviewDecision;
  reviewerId: string;
  note: string;
}

export interface SubmitAppealInput {
  reportId: string;
  appellantId: string;
  statement: string;
}

export interface ModerationAppeal {
  appellantId: string;
  statement: string;
  submittedAt: string;
}

export interface ModerationReport {
  id: string;
  targetSlug: string;
  category: ReportCategory;
  priority: ReportPriority;
  details: string;
  reporterId?: string;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
  decision?: ReviewDecision;
  reviewerId?: string;
  reviewNote?: string;
  reviewedAt?: string;
  appeal?: ModerationAppeal;
}

export interface ModerationQueueCounts {
  open: number;
  underReview: number;
  actioned: number;
  appealed: number;
  dismissed: number;
}

export function getReportPriority(category: ReportCategory): ReportPriority {
  if (category === "copyright_dmca" || category === "explicit") {
    return "high";
  }
  if (category === "harassment" || category === "impersonation") {
    return "medium";
  }
  return "normal";
}

function cloneReport(report: ModerationReport): ModerationReport {
  return {
    ...report,
    ...(report.appeal ? { appeal: { ...report.appeal } } : {}),
  };
}

export class InMemoryModerationQueue {
  private readonly reports = new Map<string, ModerationReport>();
  private readonly now: () => number;
  private nextSeq = 1;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  submitReport(input: SubmitReportInput): ModerationReport {
    const targetSlug = input.targetSlug.trim();
    const details = input.details.trim();
    if (!targetSlug) {
      throw new Error("targetSlug must be non-empty");
    }
    if (!details) {
      throw new Error("details must be non-empty");
    }

    const timestamp = new Date(this.now()).toISOString();
    const id = `rpt_${this.nextSeq++}`;
    const reporterId = input.reporterId?.trim();

    const report: ModerationReport = {
      id,
      targetSlug,
      category: input.category,
      priority: getReportPriority(input.category),
      details,
      ...(reporterId ? { reporterId } : {}),
      status: "open",
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.reports.set(id, report);
    return cloneReport(report);
  }

  reviewReport(input: ReviewReportInput): ModerationReport {
    const report = this.reports.get(input.reportId);
    if (!report) {
      throw new Error(`Report not found: ${input.reportId}`);
    }

    const reviewerId = input.reviewerId.trim();
    if (!reviewerId) {
      throw new Error("reviewerId must be non-empty");
    }

    const timestamp = new Date(this.now()).toISOString();
    report.decision = input.decision;
    report.reviewerId = reviewerId;
    report.reviewNote = input.note.trim();
    report.reviewedAt = timestamp;
    report.updatedAt = timestamp;
    report.status = input.decision === "dismiss" ? "dismissed" : "actioned";

    return cloneReport(report);
  }

  submitAppeal(input: SubmitAppealInput): ModerationReport {
    const report = this.reports.get(input.reportId);
    if (!report) {
      throw new Error(`Report not found: ${input.reportId}`);
    }

    const appellantId = input.appellantId.trim();
    const statement = input.statement.trim();
    if (!appellantId) {
      throw new Error("appellantId must be non-empty");
    }
    if (!statement) {
      throw new Error("statement must be non-empty");
    }

    if (
      report.status !== "actioned" ||
      (report.decision !== "hide" && report.decision !== "takedown")
    ) {
      throw new Error(
        `Appeals are only allowed on hide/takedown reports (current status: ${report.status})`
      );
    }

    const timestamp = new Date(this.now()).toISOString();
    report.appeal = {
      appellantId,
      statement,
      submittedAt: timestamp,
    };
    report.status = "appealed";
    report.updatedAt = timestamp;

    return cloneReport(report);
  }

  getCounts(): ModerationQueueCounts {
    const counts: ModerationQueueCounts = {
      open: 0,
      underReview: 0,
      actioned: 0,
      appealed: 0,
      dismissed: 0,
    };

    for (const report of this.reports.values()) {
      switch (report.status) {
        case "open":
          counts.open += 1;
          break;
        case "under_review":
          counts.underReview += 1;
          break;
        case "actioned":
          counts.actioned += 1;
          break;
        case "appealed":
          counts.appealed += 1;
          break;
        case "dismissed":
          counts.dismissed += 1;
          break;
      }
    }

    return counts;
  }
}
