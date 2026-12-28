/**
 * Contests & Prompt Challenges Engine.
 *
 * Edge-safe, zero Node-only dependencies.
 * Covers:
 * - PRJ-4922: Contest creation & lifecycle state machine
 * - PRJ-4923: Entry submission, eligibility validation & withdrawal
 * - PRJ-4924: Voting store & evaluator with anti-brigading guards
 * - PRJ-4925: Judging panel rubric scorer & shortlist generator
 * - PRJ-4926: Winners announcement, badge definitions & archive snapshots
 * - PRJ-4927: Daily/weekly prompt challenge streak calculator
 */

// ---------------------------------------------------------------------------
// 1. Contest Creation & Lifecycle State Machine (PRJ-4922)
// ---------------------------------------------------------------------------

export type ContestStatus = "draft" | "open" | "voting" | "judging" | "closed";

export type RightsBasis = "original" | "licensed" | "byo";

export const DEFAULT_ALLOWED_RIGHTS: readonly RightsBasis[] = [
  "original",
  "licensed",
  "byo",
] as const;

export const CONTEST_TRANSITIONS: Readonly<Record<ContestStatus, readonly ContestStatus[]>> = {
  draft: ["open", "closed"],
  open: ["voting", "judging", "closed"],
  voting: ["judging", "closed"],
  judging: ["closed"],
  closed: [],
};

export interface ContestSchedule {
  opensAtMs: number;
  submissionDeadlineMs: number;
  votingClosesAtMs?: number;
  judgingClosesAtMs?: number;
}

export interface ContestEligibilityRules {
  allowedTemplateIds?: readonly string[];
  allowedRights?: readonly RightsBasis[];
  requireRightsDeclaration?: boolean;
  maxEntriesPerCreator?: number;
}

export interface ContestTransitionEvent {
  from: ContestStatus | null;
  to: ContestStatus;
  atMs: number;
  actorId?: string;
  reason?: string;
}

export interface VotingPolicy {
  maxVotesPerWindow: number;
  windowMs: number;
  allowSelfVote?: boolean;
}

export interface JudgingCriterion {
  id: string;
  label: string;
  weight: number;
  maxScore: number;
}

export interface Contest {
  id: string;
  title: string;
  description: string;
  promptId?: string;
  status: ContestStatus;
  createdBy: string;
  createdAtMs: number;
  updatedAtMs: number;
  schedule: ContestSchedule;
  eligibility: ContestEligibilityRules;
  votingPolicy?: VotingPolicy;
  rubric?: readonly JudgingCriterion[];
  history: readonly ContestTransitionEvent[];
}

export interface CreateContestInput {
  id: string;
  title: string;
  description?: string;
  promptId?: string;
  createdBy: string;
  createdAtMs: number;
  schedule: ContestSchedule;
  eligibility?: ContestEligibilityRules;
  votingPolicy?: VotingPolicy;
  rubric?: readonly JudgingCriterion[];
}

export type ContestTransitionResult =
  | { ok: true; contest: Contest }
  | { ok: false; code: "SAME_STATUS" | "INVALID_TRANSITION"; error: string };

/**
 * Validates whether a contest status transition is allowed by the lifecycle state machine.
 */
export function canTransitionContest(from: ContestStatus, to: ContestStatus): boolean {
  return CONTEST_TRANSITIONS[from].includes(to);
}

/**
 * Creates a new contest in the `draft` state with validated schedule bounds.
 */
export function createContest(input: CreateContestInput): Contest {
  const id = input.id.trim();
  const title = input.title.trim();
  const createdBy = input.createdBy.trim();

  if (!id) throw new Error("Contest id is required");
  if (!title) throw new Error("Contest title is required");
  if (!createdBy) throw new Error("Contest createdBy is required");

  const { opensAtMs, submissionDeadlineMs, votingClosesAtMs, judgingClosesAtMs } = input.schedule;
  if (!Number.isFinite(opensAtMs) || !Number.isFinite(submissionDeadlineMs)) {
    throw new Error("Contest schedule timestamps must be finite numbers");
  }
  if (submissionDeadlineMs <= opensAtMs) {
    throw new Error("submissionDeadlineMs must be greater than opensAtMs");
  }
  if (votingClosesAtMs !== undefined) {
    if (!Number.isFinite(votingClosesAtMs) || votingClosesAtMs < submissionDeadlineMs) {
      throw new Error("votingClosesAtMs must be >= submissionDeadlineMs");
    }
  }
  if (judgingClosesAtMs !== undefined) {
    const earliestJudgingClose = votingClosesAtMs ?? submissionDeadlineMs;
    if (!Number.isFinite(judgingClosesAtMs) || judgingClosesAtMs < earliestJudgingClose) {
      throw new Error("judgingClosesAtMs must be >= votingClosesAtMs (or submissionDeadlineMs)");
    }
  }

  return {
    id,
    title,
    description: input.description ?? "",
    promptId: input.promptId,
    status: "draft",
    createdBy,
    createdAtMs: input.createdAtMs,
    updatedAtMs: input.createdAtMs,
    schedule: {
      opensAtMs,
      submissionDeadlineMs,
      votingClosesAtMs,
      judgingClosesAtMs,
    },
    eligibility: {
      allowedTemplateIds: input.eligibility?.allowedTemplateIds
        ? [...input.eligibility.allowedTemplateIds]
        : undefined,
      allowedRights: input.eligibility?.allowedRights
        ? [...input.eligibility.allowedRights]
        : [...DEFAULT_ALLOWED_RIGHTS],
      requireRightsDeclaration: input.eligibility?.requireRightsDeclaration ?? true,
      maxEntriesPerCreator: input.eligibility?.maxEntriesPerCreator,
    },
    votingPolicy: input.votingPolicy ? { ...input.votingPolicy } : undefined,
    rubric: input.rubric ? input.rubric.map((c) => ({ ...c })) : undefined,
    history: [
      {
        from: null,
        to: "draft",
        atMs: input.createdAtMs,
        actorId: createdBy,
      },
    ],
  };
}

/**
 * Transitions a contest to a new lifecycle status without mutating the original contest.
 */
export function transitionContest(
  contest: Contest,
  to: ContestStatus,
  options: { atMs: number; actorId?: string; reason?: string },
): ContestTransitionResult {
  if (contest.status === to) {
    return {
      ok: false,
      code: "SAME_STATUS",
      error: `Contest "${contest.id}" is already in status "${to}"`,
    };
  }

  if (!canTransitionContest(contest.status, to)) {
    return {
      ok: false,
      code: "INVALID_TRANSITION",
      error: `Cannot transition contest "${contest.id}" from "${contest.status}" to "${to}"`,
    };
  }

  const event: ContestTransitionEvent = {
    from: contest.status,
    to,
    atMs: options.atMs,
    actorId: options.actorId,
    reason: options.reason,
  };

  return {
    ok: true,
    contest: {
      ...contest,
      status: to,
      updatedAtMs: options.atMs,
      history: [...contest.history, event],
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Contest Entry Submission, Eligibility & Withdrawal (PRJ-4923)
// ---------------------------------------------------------------------------

export type EntryStatus = "active" | "withdrawn" | "disqualified";

export interface ContestEntry {
  id: string;
  contestId: string;
  creatorId: string;
  memeId: string;
  templateId: string;
  rightsDeclared: boolean;
  rightsBasis: RightsBasis;
  rightsNote?: string;
  title?: string;
  submittedAtMs: number;
  status: EntryStatus;
  withdrawnAtMs?: number;
  withdrawalReason?: string;
}

export interface SubmitEntryInput {
  id: string;
  creatorId: string;
  memeId: string;
  templateId: string;
  rightsDeclared: boolean;
  rightsBasis: RightsBasis;
  rightsNote?: string;
  title?: string;
  submittedAtMs: number;
}

export type EntryEligibilityReason =
  | "CONTEST_NOT_OPEN"
  | "BEFORE_OPENING"
  | "DEADLINE_PASSED"
  | "TEMPLATE_MISMATCH"
  | "RIGHTS_DECLARATION_REQUIRED"
  | "RIGHTS_BASIS_DISALLOWED"
  | "MAX_ENTRIES_EXCEEDED";

export type EntryEligibilityResult =
  | { eligible: true }
  | { eligible: false; reasons: EntryEligibilityReason[] };

export type SubmitEntryResult =
  | { ok: true; entry: ContestEntry }
  | { ok: false; reasons: EntryEligibilityReason[]; error: string };

export type WithdrawEntryResult =
  | { ok: true; entry: ContestEntry; entries: ContestEntry[] }
  | { ok: false; code: "ENTRY_NOT_FOUND" | "ALREADY_WITHDRAWN" | "UNAUTHORIZED"; error: string };

/**
 * Checks whether a candidate submission satisfies contest status, deadline,
 * template matching, rights declaration, and per-creator limit rules.
 */
export function checkEntryEligibility(
  contest: Contest,
  input: Pick<
    SubmitEntryInput,
    "creatorId" | "templateId" | "rightsDeclared" | "rightsBasis" | "submittedAtMs"
  >,
  existingEntries: readonly ContestEntry[] = [],
): EntryEligibilityResult {
  const reasons: EntryEligibilityReason[] = [];

  if (contest.status !== "open") {
    reasons.push("CONTEST_NOT_OPEN");
  }

  if (input.submittedAtMs < contest.schedule.opensAtMs) {
    reasons.push("BEFORE_OPENING");
  }

  if (input.submittedAtMs > contest.schedule.submissionDeadlineMs) {
    reasons.push("DEADLINE_PASSED");
  }

  const allowedTemplates = contest.eligibility.allowedTemplateIds;
  if (allowedTemplates && allowedTemplates.length > 0) {
    if (!allowedTemplates.includes(input.templateId)) {
      reasons.push("TEMPLATE_MISMATCH");
    }
  }

  const requireRights = contest.eligibility.requireRightsDeclaration ?? true;
  if (requireRights && !input.rightsDeclared) {
    reasons.push("RIGHTS_DECLARATION_REQUIRED");
  }

  const allowedRights = contest.eligibility.allowedRights ?? DEFAULT_ALLOWED_RIGHTS;
  if (!allowedRights.includes(input.rightsBasis)) {
    reasons.push("RIGHTS_BASIS_DISALLOWED");
  }

  const maxPerCreator = contest.eligibility.maxEntriesPerCreator;
  if (maxPerCreator !== undefined && Number.isFinite(maxPerCreator) && maxPerCreator >= 0) {
    const activeCount = existingEntries.filter(
      (e) =>
        e.contestId === contest.id &&
        e.creatorId === input.creatorId &&
        e.status === "active",
    ).length;
    if (activeCount >= maxPerCreator) {
      reasons.push("MAX_ENTRIES_EXCEEDED");
    }
  }

  if (reasons.length > 0) {
    return { eligible: false, reasons };
  }

  return { eligible: true };
}

/**
 * Validates and constructs a new active contest entry.
 */
export function submitContestEntry(
  contest: Contest,
  existingEntries: readonly ContestEntry[],
  input: SubmitEntryInput,
): SubmitEntryResult {
  const check = checkEntryEligibility(contest, input, existingEntries);
  if (!check.eligible) {
    return {
      ok: false,
      reasons: check.reasons,
      error: `Entry ineligible: ${check.reasons.join(", ")}`,
    };
  }

  const entry: ContestEntry = {
    id: input.id,
    contestId: contest.id,
    creatorId: input.creatorId,
    memeId: input.memeId,
    templateId: input.templateId,
    rightsDeclared: input.rightsDeclared,
    rightsBasis: input.rightsBasis,
    rightsNote: input.rightsNote,
    title: input.title,
    submittedAtMs: input.submittedAtMs,
    status: "active",
  };

  return { ok: true, entry };
}

/**
 * Withdraws an existing contest entry. Only the entry creator or a moderator may withdraw.
 */
export function withdrawContestEntry(
  entries: readonly ContestEntry[],
  entryId: string,
  actorId: string,
  atMs: number,
  options?: { isModerator?: boolean; reason?: string },
): WithdrawEntryResult {
  const index = entries.findIndex((e) => e.id === entryId);
  if (index === -1) {
    return {
      ok: false,
      code: "ENTRY_NOT_FOUND",
      error: `Entry "${entryId}" not found`,
    };
  }

  const target = entries[index];
  if (target.status === "withdrawn") {
    return {
      ok: false,
      code: "ALREADY_WITHDRAWN",
      error: `Entry "${entryId}" is already withdrawn`,
    };
  }

  const isOwner = actorId.length > 0 && target.creatorId === actorId;
  const isModerator = Boolean(options?.isModerator);
  if (!isOwner && !isModerator) {
    return {
      ok: false,
      code: "UNAUTHORIZED",
      error: `Actor "${actorId}" is not authorized to withdraw entry "${entryId}"`,
    };
  }

  const updated: ContestEntry = {
    ...target,
    status: "withdrawn",
    withdrawnAtMs: atMs,
    withdrawalReason: options?.reason,
  };

  const nextEntries = [...entries];
  nextEntries[index] = updated;

  return { ok: true, entry: updated, entries: nextEntries };
}

// ---------------------------------------------------------------------------
// 3. Voting Store & Anti-Brigading Guards (PRJ-4924)
// ---------------------------------------------------------------------------

export const DEFAULT_VOTING_POLICY: VotingPolicy = {
  maxVotesPerWindow: 10,
  windowMs: 60_000,
  allowSelfVote: false,
};

export interface VoteRecord {
  id: string;
  contestId: string;
  entryId: string;
  voterId: string;
  castAtMs: number;
}

export type VoteRejectionReason =
  | "CONTEST_NOT_VOTING"
  | "ENTRY_NOT_FOUND"
  | "ENTRY_NOT_ACTIVE"
  | "SELF_VOTE_FORBIDDEN"
  | "DUPLICATE_VOTE"
  | "VELOCITY_CAP_EXCEEDED";

export type CastVoteResult =
  | { ok: true; vote: VoteRecord }
  | { ok: false; reason: VoteRejectionReason; error: string };

export interface VoteTally {
  entryId: string;
  creatorId: string;
  voteCount: number;
}

/**
 * Pure vote evaluator enforcing contest voting status, active entry check,
 * no self-votes, one vote per voter per entry, and per-window velocity cap.
 */
export function evaluateVote(
  contest: Contest,
  entries: readonly ContestEntry[],
  existingVotes: readonly VoteRecord[],
  candidate: VoteRecord,
  policyOverride?: Partial<VotingPolicy>,
): CastVoteResult {
  if (contest.status !== "voting") {
    return {
      ok: false,
      reason: "CONTEST_NOT_VOTING",
      error: `Contest "${contest.id}" is not open for voting (status: "${contest.status}")`,
    };
  }

  const entry = entries.find((e) => e.id === candidate.entryId && e.contestId === contest.id);
  if (!entry) {
    return {
      ok: false,
      reason: "ENTRY_NOT_FOUND",
      error: `Entry "${candidate.entryId}" not found in contest "${contest.id}"`,
    };
  }

  if (entry.status !== "active") {
    return {
      ok: false,
      reason: "ENTRY_NOT_ACTIVE",
      error: `Entry "${candidate.entryId}" is not active (status: "${entry.status}")`,
    };
  }

  const policy: VotingPolicy = {
    ...DEFAULT_VOTING_POLICY,
    ...contest.votingPolicy,
    ...policyOverride,
  };

  if (!policy.allowSelfVote && entry.creatorId === candidate.voterId) {
    return {
      ok: false,
      reason: "SELF_VOTE_FORBIDDEN",
      error: `Voter "${candidate.voterId}" cannot vote for their own entry "${candidate.entryId}"`,
    };
  }

  const alreadyVoted = existingVotes.some(
    (v) =>
      v.contestId === contest.id &&
      v.entryId === candidate.entryId &&
      v.voterId === candidate.voterId,
  );
  if (alreadyVoted) {
    return {
      ok: false,
      reason: "DUPLICATE_VOTE",
      error: `Voter "${candidate.voterId}" has already voted for entry "${candidate.entryId}"`,
    };
  }

  const windowStart = candidate.castAtMs - policy.windowMs;
  const recentVotesByVoter = existingVotes.filter(
    (v) =>
      v.contestId === contest.id &&
      v.voterId === candidate.voterId &&
      v.castAtMs > windowStart &&
      v.castAtMs <= candidate.castAtMs,
  ).length;

  if (recentVotesByVoter >= policy.maxVotesPerWindow) {
    return {
      ok: false,
      reason: "VELOCITY_CAP_EXCEEDED",
      error: `Voter "${candidate.voterId}" exceeded velocity cap of ${policy.maxVotesPerWindow} votes per ${policy.windowMs}ms`,
    };
  }

  return { ok: true, vote: { ...candidate } };
}

/**
 * Tallies votes per active entry, sorted descending by vote count then entryId ascending.
 */
export function tallyContestVotes(
  votes: readonly VoteRecord[],
  entries: readonly ContestEntry[],
): VoteTally[] {
  const counts = new Map<string, number>();
  for (const vote of votes) {
    counts.set(vote.entryId, (counts.get(vote.entryId) ?? 0) + 1);
  }

  return entries
    .filter((e) => e.status === "active")
    .map((e) => ({
      entryId: e.id,
      creatorId: e.creatorId,
      voteCount: counts.get(e.id) ?? 0,
    }))
    .sort((a, b) => {
      if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
      return a.entryId.localeCompare(b.entryId);
    });
}

export interface VotingStore {
  castVote: (
    contest: Contest,
    entries: readonly ContestEntry[],
    candidate: VoteRecord,
  ) => CastVoteResult;
  getVotes: (contestId?: string) => VoteRecord[];
  getTallies: (contestId: string, entries: readonly ContestEntry[]) => VoteTally[];
}

/**
 * Creates an edge-safe in-memory voting store backed by `evaluateVote`.
 */
export function createVotingStore(
  initialVotes: readonly VoteRecord[] = [],
  policyOverride?: Partial<VotingPolicy>,
): VotingStore {
  const votes: VoteRecord[] = initialVotes.map((v) => ({ ...v }));

  return {
    castVote(contest, entries, candidate) {
      const result = evaluateVote(contest, entries, votes, candidate, policyOverride);
      if (result.ok) {
        votes.push(result.vote);
      }
      return result;
    },
    getVotes(contestId) {
      const filtered = contestId ? votes.filter((v) => v.contestId === contestId) : votes;
      return filtered.map((v) => ({ ...v }));
    },
    getTallies(contestId, entries) {
      const contestVotes = votes.filter((v) => v.contestId === contestId);
      return tallyContestVotes(contestVotes, entries);
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Judging Panel Rubric Scorer & Shortlist Generator (PRJ-4925)
// ---------------------------------------------------------------------------

export const DEFAULT_JUDGING_RUBRIC: readonly JudgingCriterion[] = [
  { id: "humor", label: "Humor", weight: 0.4, maxScore: 10 },
  { id: "originality", label: "Originality", weight: 0.3, maxScore: 10 },
  { id: "craft", label: "Craft & Timing", weight: 0.2, maxScore: 10 },
  { id: "prompt_fit", label: "Prompt Fit", weight: 0.1, maxScore: 10 },
] as const;

export interface JudgeScorecard {
  contestId: string;
  entryId: string;
  judgeId: string;
  scores: Readonly<Record<string, number>>;
  notes?: string;
  submittedAtMs: number;
}

export interface NormalizedJudgeScore {
  judgeId: string;
  normalizedScore: number;
  criterionBreakdown: Readonly<Record<string, number>>;
}

export interface EntryJudgingSummary {
  entryId: string;
  judgeCount: number;
  normalizedScore: number;
  criterionAverages: Readonly<Record<string, number>>;
  judgeScores: readonly NormalizedJudgeScore[];
}

export interface ShortlistOptions {
  size?: number;
  minJudges?: number;
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Scores a single contest entry using a weighted rubric.
 * Each judge's raw scores are clamped to `[0, criterion.maxScore]` and combined
 * into a 0–100 normalized score based on criterion weights.
 */
export function scoreEntryByRubric(
  rubric: readonly JudgingCriterion[],
  scorecards: readonly JudgeScorecard[],
  entryId: string,
): EntryJudgingSummary {
  const validRubric = rubric.filter((c) => Number.isFinite(c.weight) && c.weight > 0 && Number.isFinite(c.maxScore) && c.maxScore > 0);
  const totalWeight = validRubric.reduce((sum, c) => sum + c.weight, 0);

  const relevant = scorecards.filter((s) => s.entryId === entryId);
  if (relevant.length === 0 || totalWeight <= 0) {
    const emptyAverages: Record<string, number> = {};
    for (const c of validRubric) {
      emptyAverages[c.id] = 0;
    }
    return {
      entryId,
      judgeCount: relevant.length,
      normalizedScore: 0,
      criterionAverages: emptyAverages,
      judgeScores: [],
    };
  }

  const criterionTotals: Record<string, number> = {};
  for (const c of validRubric) {
    criterionTotals[c.id] = 0;
  }

  const judgeScores: NormalizedJudgeScore[] = relevant.map((card) => {
    let weightedSum = 0;
    const breakdown: Record<string, number> = {};

    for (const c of validRubric) {
      const raw = card.scores[c.id] ?? 0;
      const clamped = clamp(raw, 0, c.maxScore);
      breakdown[c.id] = clamped;
      criterionTotals[c.id] += clamped;
      weightedSum += (clamped / c.maxScore) * c.weight;
    }

    return {
      judgeId: card.judgeId,
      normalizedScore: roundTo2((weightedSum / totalWeight) * 100),
      criterionBreakdown: breakdown,
    };
  });

  const meanScore =
    judgeScores.reduce((sum, js) => sum + js.normalizedScore, 0) / judgeScores.length;

  const criterionAverages: Record<string, number> = {};
  for (const c of validRubric) {
    criterionAverages[c.id] = roundTo2(criterionTotals[c.id] / judgeScores.length);
  }

  return {
    entryId,
    judgeCount: judgeScores.length,
    normalizedScore: roundTo2(meanScore),
    criterionAverages,
    judgeScores,
  };
}

/**
 * Generates a ranked shortlist of active contest entries scored by the judging rubric.
 */
export function generateShortlist(
  contest: Contest,
  entries: readonly ContestEntry[],
  rubric: readonly JudgingCriterion[],
  scorecards: readonly JudgeScorecard[],
  options: ShortlistOptions = {},
): EntryJudgingSummary[] {
  const minJudges = options.minJudges ?? 1;
  const size = options.size ?? 10;
  if (!Number.isFinite(size) || size <= 0) return [];

  const contestCards = scorecards.filter((s) => s.contestId === contest.id);
  const activeEntries = entries.filter((e) => e.contestId === contest.id && e.status === "active");

  return activeEntries
    .map((entry) => scoreEntryByRubric(rubric, contestCards, entry.id))
    .filter((summary) => summary.judgeCount >= minJudges)
    .sort((a, b) => {
      if (b.normalizedScore !== a.normalizedScore) return b.normalizedScore - a.normalizedScore;
      if (b.judgeCount !== a.judgeCount) return b.judgeCount - a.judgeCount;
      return a.entryId.localeCompare(b.entryId);
    })
    .slice(0, Math.floor(size));
}

// ---------------------------------------------------------------------------
// 5. Winners Announcement, Badges & Archive Snapshots (PRJ-4926)
// ---------------------------------------------------------------------------

export type BadgeTier = "gold" | "silver" | "bronze" | "community" | "special";

export interface BadgeDefinition {
  id: string;
  label: string;
  description: string;
  tier: BadgeTier;
}

export const CONTEST_BADGES: Readonly<Record<string, BadgeDefinition>> = {
  contest_winner: {
    id: "contest_winner",
    label: "Contest Winner",
    description: "First place finish in an official meme contest.",
    tier: "gold",
  },
  contest_runner_up: {
    id: "contest_runner_up",
    label: "Runner-Up",
    description: "Second place finish in an official meme contest.",
    tier: "silver",
  },
  contest_third_place: {
    id: "contest_third_place",
    label: "Third Place",
    description: "Third place finish in an official meme contest.",
    tier: "bronze",
  },
  peoples_choice: {
    id: "peoples_choice",
    label: "People's Choice",
    description: "Highest community vote count in a contest.",
    tier: "community",
  },
  finalist: {
    id: "finalist",
    label: "Contest Finalist",
    description: "Selected for the official judging shortlist.",
    tier: "special",
  },
  streak_7: {
    id: "streak_7",
    label: "7-Period Streak",
    description: "Completed 7 consecutive prompt challenges.",
    tier: "bronze",
  },
  streak_30: {
    id: "streak_30",
    label: "30-Period Streak",
    description: "Completed 30 consecutive prompt challenges.",
    tier: "gold",
  },
};

export type ContestPlacement =
  | "winner"
  | "runner_up"
  | "third_place"
  | "peoples_choice"
  | "finalist";

export interface WinnerRecord {
  entryId: string;
  creatorId: string;
  memeId: string;
  placement: ContestPlacement;
  rank: number;
  judgingScore?: number;
  voteCount: number;
  badges: readonly BadgeDefinition[];
}

export interface WinnerAnnouncement {
  contestId: string;
  contestTitle: string;
  announcedAtMs: number;
  winners: readonly WinnerRecord[];
  peoplesChoiceEntryId: string | null;
}

export interface ContestArchiveSnapshot {
  readonly snapshotId: string;
  readonly archivedAtMs: number;
  readonly contest: Readonly<Contest>;
  readonly entries: readonly Readonly<ContestEntry>[];
  readonly voteTallies: readonly Readonly<VoteTally>[];
  readonly totalVotes: number;
  readonly judgingResults: readonly Readonly<EntryJudgingSummary>[];
  readonly announcement: Readonly<WinnerAnnouncement>;
}

/**
 * Builds a structured winners announcement with awarded badges for top placements,
 * People's Choice, and finalists.
 */
export function buildWinnersAnnouncement(
  contest: Contest,
  entries: readonly ContestEntry[],
  votes: readonly VoteRecord[],
  judgingShortlist: readonly EntryJudgingSummary[],
  options: { announcedAtMs: number; finalistLimit?: number },
): WinnerAnnouncement {
  const contestEntries = entries.filter((e) => e.contestId === contest.id);
  const entryMap = new Map(contestEntries.map((e) => [e.id, e]));
  const contestVotes = votes.filter((v) => v.contestId === contest.id);
  const tallies = tallyContestVotes(contestVotes, contestEntries);
  const voteMap = new Map(tallies.map((t) => [t.entryId, t.voteCount]));

  const topTally = tallies[0];
  const peoplesChoiceEntryId = topTally && topTally.voteCount > 0 ? topTally.entryId : null;

  const finalistLimit = options.finalistLimit ?? 10;
  const rankedSummaries = judgingShortlist.slice(0, Math.max(0, Math.floor(finalistLimit)));

  const winners: WinnerRecord[] = [];
  const includedIds = new Set<string>();

  rankedSummaries.forEach((summary, idx) => {
    const entry = entryMap.get(summary.entryId);
    if (!entry || entry.status !== "active") return;

    const rank = idx + 1;
    const badges: BadgeDefinition[] = [];
    let placement: ContestPlacement = "finalist";

    if (rank === 1) {
      placement = "winner";
      badges.push(CONTEST_BADGES.contest_winner);
    } else if (rank === 2) {
      placement = "runner_up";
      badges.push(CONTEST_BADGES.contest_runner_up);
    } else if (rank === 3) {
      placement = "third_place";
      badges.push(CONTEST_BADGES.contest_third_place);
    } else {
      placement = "finalist";
      badges.push(CONTEST_BADGES.finalist);
    }

    if (peoplesChoiceEntryId === entry.id) {
      badges.push(CONTEST_BADGES.peoples_choice);
    }

    includedIds.add(entry.id);
    winners.push({
      entryId: entry.id,
      creatorId: entry.creatorId,
      memeId: entry.memeId,
      placement,
      rank,
      judgingScore: summary.normalizedScore,
      voteCount: voteMap.get(entry.id) ?? 0,
      badges,
    });
  });

  if (peoplesChoiceEntryId && !includedIds.has(peoplesChoiceEntryId)) {
    const pcEntry = entryMap.get(peoplesChoiceEntryId);
    if (pcEntry && pcEntry.status === "active") {
      winners.push({
        entryId: pcEntry.id,
        creatorId: pcEntry.creatorId,
        memeId: pcEntry.memeId,
        placement: "peoples_choice",
        rank: winners.length + 1,
        voteCount: voteMap.get(pcEntry.id) ?? 0,
        badges: [CONTEST_BADGES.peoples_choice],
      });
    }
  }

  return {
    contestId: contest.id,
    contestTitle: contest.title,
    announcedAtMs: options.announcedAtMs,
    winners,
    peoplesChoiceEntryId,
  };
}

function deepCloneAndFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return Object.freeze(new Date(value.getTime())) as unknown as T;
  }

  if (seen.has(value)) {
    return value;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const cloned = value.map((item) => deepCloneAndFreeze(item, seen));
    return Object.freeze(cloned) as unknown as T;
  }

  const cloned: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    cloned[key] = deepCloneAndFreeze((value as Record<string, unknown>)[key], seen);
  }
  return Object.freeze(cloned) as T;
}

/**
 * Produces an immutable archive snapshot of a contest, its entries, vote tallies,
 * judging summaries, and winners announcement.
 */
export function buildContestArchiveSnapshot(
  contest: Contest,
  entries: readonly ContestEntry[],
  votes: readonly VoteRecord[],
  judgingResults: readonly EntryJudgingSummary[],
  announcement: WinnerAnnouncement,
  options: { snapshotId: string; archivedAtMs: number },
): ContestArchiveSnapshot {
  const contestEntries = entries.filter((e) => e.contestId === contest.id);
  const contestVotes = votes.filter((v) => v.contestId === contest.id);
  const voteTallies = tallyContestVotes(contestVotes, contestEntries);

  const snapshot: ContestArchiveSnapshot = {
    snapshotId: options.snapshotId,
    archivedAtMs: options.archivedAtMs,
    contest,
    entries: contestEntries,
    voteTallies,
    totalVotes: contestVotes.length,
    judgingResults,
    announcement,
  };

  return deepCloneAndFreeze(snapshot);
}

// ---------------------------------------------------------------------------
// 6. Daily / Weekly Prompt Challenge Streak Calculator (PRJ-4927)
// ---------------------------------------------------------------------------

export type ChallengeCadence = "daily" | "weekly";

export interface ChallengeSubmission {
  promptId: string;
  creatorId: string;
  submittedAtMs: number;
}

export interface StreakOptions {
  cadence: ChallengeCadence;
  nowMs: number;
  creatorId?: string;
}

export interface StreakResult {
  cadence: ChallengeCadence;
  currentStreak: number;
  longestStreak: number;
  totalCompletedPeriods: number;
  isActive: boolean;
  lastCompletedPeriodKey: string | null;
}

const MS_PER_DAY = 86_400_000;

function toUtcDayIndex(ms: number): number {
  return Math.floor(ms / MS_PER_DAY);
}

function toUtcWeekIndex(ms: number): number {
  // 1970-01-01 (day 0) was a Thursday; shifting by +3 aligns index boundaries to Monday UTC.
  return Math.floor((toUtcDayIndex(ms) + 3) / 7);
}

function toPeriodIndex(ms: number, cadence: ChallengeCadence): number {
  return cadence === "daily" ? toUtcDayIndex(ms) : toUtcWeekIndex(ms);
}

function formatUtcDate(dayIndex: number): string {
  const d = new Date(dayIndex * MS_PER_DAY);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatPeriodKey(periodIndex: number, cadence: ChallengeCadence): string {
  if (cadence === "daily") {
    return formatUtcDate(periodIndex);
  }
  // Format weekly key as the Monday UTC date of that week (`week-YYYY-MM-DD`).
  const mondayDayIndex = periodIndex * 7 - 3;
  return `week-${formatUtcDate(mondayDayIndex)}`;
}

/**
 * Calculates current and longest daily or weekly prompt challenge streaks in UTC.
 * Multiple submissions within the same period count as one completed period.
 * Submissions after `nowMs` are ignored so future timestamps cannot inflate streaks.
 */
export function computeChallengeStreak(
  submissions: readonly ChallengeSubmission[],
  options: StreakOptions,
): StreakResult {
  const { cadence, nowMs, creatorId } = options;
  const currentPeriod = toPeriodIndex(nowMs, cadence);

  const completedPeriods = new Set<number>();
  for (const sub of submissions) {
    if (creatorId !== undefined && sub.creatorId !== creatorId) continue;
    if (!Number.isFinite(sub.submittedAtMs) || sub.submittedAtMs > nowMs) continue;
    completedPeriods.add(toPeriodIndex(sub.submittedAtMs, cadence));
  }

  if (completedPeriods.size === 0) {
    return {
      cadence,
      currentStreak: 0,
      longestStreak: 0,
      totalCompletedPeriods: 0,
      isActive: false,
      lastCompletedPeriodKey: null,
    };
  }

  const sortedPeriods = Array.from(completedPeriods).sort((a, b) => a - b);
  const lastCompleted = sortedPeriods[sortedPeriods.length - 1];

  let longestStreak = 1;
  let running = 1;
  for (let i = 1; i < sortedPeriods.length; i++) {
    if (sortedPeriods[i] === sortedPeriods[i - 1] + 1) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 1;
    }
  }

  let currentStreak = 0;
  let anchor: number | null = null;
  if (completedPeriods.has(currentPeriod)) {
    anchor = currentPeriod;
  } else if (completedPeriods.has(currentPeriod - 1)) {
    anchor = currentPeriod - 1;
  }

  if (anchor !== null) {
    let cursor = anchor;
    while (completedPeriods.has(cursor)) {
      currentStreak += 1;
      cursor -= 1;
    }
  }

  return {
    cadence,
    currentStreak,
    longestStreak,
    totalCompletedPeriods: completedPeriods.size,
    isActive: currentStreak > 0,
    lastCompletedPeriodKey: formatPeriodKey(lastCompleted, cadence),
  };
}
