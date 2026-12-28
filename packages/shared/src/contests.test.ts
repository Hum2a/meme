import { describe, expect, it } from "vitest";
import {
  buildContestArchiveSnapshot,
  buildWinnersAnnouncement,
  canTransitionContest,
  checkEntryEligibility,
  computeChallengeStreak,
  CONTEST_BADGES,
  CONTEST_TRANSITIONS,
  createContest,
  createVotingStore,
  DEFAULT_JUDGING_RUBRIC,
  DEFAULT_VOTING_POLICY,
  evaluateVote,
  generateShortlist,
  scoreEntryByRubric,
  submitContestEntry,
  tallyContestVotes,
  transitionContest,
  withdrawContestEntry,
  type Contest,
  type ContestEntry,
  type JudgeScorecard,
  type VoteRecord,
} from "./contests";

const DAY_MS = 86_400_000;
const BASE_MS = Date.UTC(2026, 5, 1, 12, 0, 0); // 2026-06-01T12:00:00Z (Monday)

function makeDraftContest(overrides?: Partial<Parameters<typeof createContest>[0]>): Contest {
  return createContest({
    id: "contest-1",
    title: "Summer Reaction Challenge",
    description: "Best reaction meme using approved templates.",
    promptId: "prompt-summer",
    createdBy: "admin-1",
    createdAtMs: BASE_MS,
    schedule: {
      opensAtMs: BASE_MS,
      submissionDeadlineMs: BASE_MS + 7 * DAY_MS,
      votingClosesAtMs: BASE_MS + 10 * DAY_MS,
      judgingClosesAtMs: BASE_MS + 12 * DAY_MS,
    },
    eligibility: {
      allowedTemplateIds: ["tpl-drake", "tpl-distracted"],
      allowedRights: ["original", "licensed", "byo"],
      requireRightsDeclaration: true,
      maxEntriesPerCreator: 2,
    },
    ...overrides,
  });
}

function makeOpenContest(overrides?: Partial<Parameters<typeof createContest>[0]>): Contest {
  const draft = makeDraftContest(overrides);
  const res = transitionContest(draft, "open", {
    atMs: BASE_MS + 1000,
    actorId: "admin-1",
    reason: "Launch contest",
  });
  if (!res.ok) throw new Error(res.error);
  return res.contest;
}

describe("@meme/shared contests & prompt challenges", () => {
  describe("lifecycle state machine (PRJ-4922)", () => {
    it("creates a contest in draft state with initial history event", () => {
      const contest = makeDraftContest();
      expect(contest.status).toBe("draft");
      expect(contest.history).toEqual([
        { from: null, to: "draft", atMs: BASE_MS, actorId: "admin-1" },
      ]);
      expect(CONTEST_TRANSITIONS.closed).toEqual([]);
    });

    it("validates contest creation inputs and schedule bounds", () => {
      expect(() => makeDraftContest({ id: "   " })).toThrow(/id is required/i);
      expect(() => makeDraftContest({ title: "" })).toThrow(/title is required/i);
      expect(() => makeDraftContest({ createdBy: "" })).toThrow(/createdBy is required/i);
      expect(() =>
        makeDraftContest({
          schedule: {
            opensAtMs: BASE_MS + 1000,
            submissionDeadlineMs: BASE_MS,
          },
        }),
      ).toThrow(/submissionDeadlineMs/i);
      expect(() =>
        makeDraftContest({
          schedule: {
            opensAtMs: BASE_MS,
            submissionDeadlineMs: BASE_MS + DAY_MS,
            votingClosesAtMs: BASE_MS + 1000,
          },
        }),
      ).toThrow(/votingClosesAtMs/i);
      expect(() =>
        makeDraftContest({
          schedule: {
            opensAtMs: BASE_MS,
            submissionDeadlineMs: BASE_MS + DAY_MS,
            votingClosesAtMs: BASE_MS + 2 * DAY_MS,
            judgingClosesAtMs: BASE_MS + DAY_MS,
          },
        }),
      ).toThrow(/judgingClosesAtMs/i);
    });

    it("allows valid lifecycle transitions draft -> open -> voting -> judging -> closed", () => {
      expect(canTransitionContest("draft", "open")).toBe(true);
      expect(canTransitionContest("open", "voting")).toBe(true);
      expect(canTransitionContest("open", "judging")).toBe(true);
      expect(canTransitionContest("voting", "judging")).toBe(true);
      expect(canTransitionContest("judging", "closed")).toBe(true);

      const draft = makeDraftContest();
      const t1 = transitionContest(draft, "open", { atMs: BASE_MS + 1 });
      expect(t1.ok).toBe(true);
      if (!t1.ok) return;

      const t2 = transitionContest(t1.contest, "voting", { atMs: BASE_MS + 2 });
      expect(t2.ok).toBe(true);
      if (!t2.ok) return;

      const t3 = transitionContest(t2.contest, "judging", { atMs: BASE_MS + 3 });
      expect(t3.ok).toBe(true);
      if (!t3.ok) return;

      const t4 = transitionContest(t3.contest, "closed", { atMs: BASE_MS + 4 });
      expect(t4.ok).toBe(true);
      if (!t4.ok) return;

      expect(t4.contest.status).toBe("closed");
      expect(t4.contest.history).toHaveLength(5);
      // Ensure immutability
      expect(draft.status).toBe("draft");
      expect(draft.history).toHaveLength(1);
    });

    it("rejects invalid and same-status transitions", () => {
      const draft = makeDraftContest();
      const same = transitionContest(draft, "draft", { atMs: BASE_MS + 10 });
      expect(same).toMatchObject({ ok: false, code: "SAME_STATUS" });

      const skipToVoting = transitionContest(draft, "voting", { atMs: BASE_MS + 10 });
      expect(skipToVoting).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });

      const closed = transitionContest(draft, "closed", { atMs: BASE_MS + 10 });
      expect(closed.ok).toBe(true);
      if (!closed.ok) return;

      const reopen = transitionContest(closed.contest, "open", { atMs: BASE_MS + 20 });
      expect(reopen).toMatchObject({ ok: false, code: "INVALID_TRANSITION" });
    });
  });

  describe("entry submission, eligibility & withdrawal (PRJ-4923)", () => {
    it("accepts eligible entries with original, licensed, or BYO rights", () => {
      const contest = makeOpenContest({
        eligibility: {
          allowedTemplateIds: ["tpl-drake"],
          maxEntriesPerCreator: 3,
        },
      });

      const original = submitContestEntry(contest, [], {
        id: "e-1",
        creatorId: "u-1",
        memeId: "m-1",
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS + DAY_MS,
      });
      const licensed = submitContestEntry(contest, original.ok ? [original.entry] : [], {
        id: "e-2",
        creatorId: "u-1",
        memeId: "m-2",
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "licensed",
        rightsNote: "CC-BY-4.0",
        submittedAtMs: BASE_MS + DAY_MS + 1,
      });
      const byo = submitContestEntry(
        contest,
        original.ok && licensed.ok ? [original.entry, licensed.entry] : [],
        {
          id: "e-3",
          creatorId: "u-1",
          memeId: "m-3",
          templateId: "tpl-drake",
          rightsDeclared: true,
          rightsBasis: "byo",
          submittedAtMs: BASE_MS + DAY_MS + 2,
        },
      );

      expect(original.ok).toBe(true);
      expect(licensed.ok).toBe(true);
      expect(byo.ok).toBe(true);
    });

    it("collects all eligibility failure reasons accurately", () => {
      const draft = makeDraftContest({
        eligibility: {
          allowedTemplateIds: ["tpl-drake"],
          allowedRights: ["original"],
          requireRightsDeclaration: true,
          maxEntriesPerCreator: 1,
        },
      });

      const existing: ContestEntry[] = [
        {
          id: "e-existing",
          contestId: draft.id,
          creatorId: "u-1",
          memeId: "m-existing",
          templateId: "tpl-drake",
          rightsDeclared: true,
          rightsBasis: "original",
          submittedAtMs: BASE_MS + 1000,
          status: "active",
        },
      ];

      const check = checkEntryEligibility(
        draft,
        {
          creatorId: "u-1",
          templateId: "tpl-wrong",
          rightsDeclared: false,
          rightsBasis: "byo",
          submittedAtMs: BASE_MS + 30 * DAY_MS,
        },
        existing,
      );

      expect(check.eligible).toBe(false);
      if (check.eligible) return;
      expect(check.reasons).toEqual([
        "CONTEST_NOT_OPEN",
        "DEADLINE_PASSED",
        "TEMPLATE_MISMATCH",
        "RIGHTS_DECLARATION_REQUIRED",
        "RIGHTS_BASIS_DISALLOWED",
        "MAX_ENTRIES_EXCEEDED",
      ]);
    });

    it("rejects submissions before opening timestamp", () => {
      const contest = makeOpenContest();
      const res = submitContestEntry(contest, [], {
        id: "e-early",
        creatorId: "u-1",
        memeId: "m-early",
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS - 1,
      });

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.reasons).toContain("BEFORE_OPENING");
    });

    it("allows creator or moderator withdrawal and frees per-creator slot", () => {
      const contest = makeOpenContest({
        eligibility: { allowedTemplateIds: ["tpl-drake"], maxEntriesPerCreator: 1 },
      });
      const sub = submitContestEntry(contest, [], {
        id: "e-1",
        creatorId: "u-1",
        memeId: "m-1",
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS + 1000,
      });
      expect(sub.ok).toBe(true);
      if (!sub.ok) return;

      const unauthorized = withdrawContestEntry([sub.entry], "e-1", "u-other", BASE_MS + 2000);
      expect(unauthorized).toMatchObject({ ok: false, code: "UNAUTHORIZED" });

      const missing = withdrawContestEntry([sub.entry], "e-missing", "u-1", BASE_MS + 2000);
      expect(missing).toMatchObject({ ok: false, code: "ENTRY_NOT_FOUND" });

      const withdrawn = withdrawContestEntry([sub.entry], "e-1", "u-1", BASE_MS + 3000, {
        reason: "Uploaded wrong cut",
      });
      expect(withdrawn.ok).toBe(true);
      if (!withdrawn.ok) return;
      expect(withdrawn.entry.status).toBe("withdrawn");
      expect(withdrawn.entry.withdrawalReason).toBe("Uploaded wrong cut");

      const again = withdrawContestEntry(withdrawn.entries, "e-1", "mod-1", BASE_MS + 4000, {
        isModerator: true,
      });
      expect(again).toMatchObject({ ok: false, code: "ALREADY_WITHDRAWN" });

      // Creator can resubmit after withdrawal
      const resub = submitContestEntry(contest, withdrawn.entries, {
        id: "e-2",
        creatorId: "u-1",
        memeId: "m-2",
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS + 5000,
      });
      expect(resub.ok).toBe(true);
    });
  });

  describe("voting store & anti-brigading guards (PRJ-4924)", () => {
    function setupVoting() {
      const open = makeOpenContest({
        votingPolicy: { maxVotesPerWindow: 2, windowMs: 10_000, allowSelfVote: false },
      });
      const votingRes = transitionContest(open, "voting", { atMs: BASE_MS + 8 * DAY_MS });
      if (!votingRes.ok) throw new Error(votingRes.error);
      const entries: ContestEntry[] = ["u-1", "u-2", "u-3", "u-4"].map((creatorId, i) => ({
        id: `e-${i + 1}`,
        contestId: votingRes.contest.id,
        creatorId,
        memeId: `m-${i + 1}`,
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS + DAY_MS + i,
        status: "active",
      }));
      return { contest: votingRes.contest, entries };
    }

    it("rejects votes when contest is not in voting status", () => {
      const open = makeOpenContest();
      const res = evaluateVote(open, [], [], {
        id: "v-1",
        contestId: open.id,
        entryId: "e-1",
        voterId: "voter-1",
        castAtMs: BASE_MS + 1000,
      });
      expect(res).toMatchObject({ ok: false, reason: "CONTEST_NOT_VOTING" });
    });

    it("blocks self-votes, duplicate votes, and inactive entries", () => {
      const { contest, entries } = setupVoting();
      const withdrawnEntries = entries.map((e, i) =>
        i === 3 ? { ...e, status: "withdrawn" as const } : e,
      );
      const store = createVotingStore();

      const selfVote = store.castVote(contest, withdrawnEntries, {
        id: "v-self",
        contestId: contest.id,
        entryId: "e-1",
        voterId: "u-1",
        castAtMs: BASE_MS + 8 * DAY_MS + 100,
      });
      expect(selfVote).toMatchObject({ ok: false, reason: "SELF_VOTE_FORBIDDEN" });

      const inactiveVote = store.castVote(contest, withdrawnEntries, {
        id: "v-inactive",
        contestId: contest.id,
        entryId: "e-4",
        voterId: "voter-1",
        castAtMs: BASE_MS + 8 * DAY_MS + 100,
      });
      expect(inactiveVote).toMatchObject({ ok: false, reason: "ENTRY_NOT_ACTIVE" });

      const valid = store.castVote(contest, withdrawnEntries, {
        id: "v-1",
        contestId: contest.id,
        entryId: "e-1",
        voterId: "voter-1",
        castAtMs: BASE_MS + 8 * DAY_MS + 100,
      });
      expect(valid.ok).toBe(true);

      const dup = store.castVote(contest, withdrawnEntries, {
        id: "v-dup",
        contestId: contest.id,
        entryId: "e-1",
        voterId: "voter-1",
        castAtMs: BASE_MS + 8 * DAY_MS + 200,
      });
      expect(dup).toMatchObject({ ok: false, reason: "DUPLICATE_VOTE" });
    });

    it("enforces velocity cap per time window and resets once window expires", () => {
      const { contest, entries } = setupVoting();
      const store = createVotingStore();
      const t0 = BASE_MS + 8 * DAY_MS;

      expect(DEFAULT_VOTING_POLICY.allowSelfVote).toBe(false);
      expect(
        store.castVote(contest, entries, {
          id: "v-1",
          contestId: contest.id,
          entryId: "e-1",
          voterId: "voter-1",
          castAtMs: t0 + 1000,
        }).ok,
      ).toBe(true);
      expect(
        store.castVote(contest, entries, {
          id: "v-2",
          contestId: contest.id,
          entryId: "e-2",
          voterId: "voter-1",
          castAtMs: t0 + 2000,
        }).ok,
      ).toBe(true);

      const capped = store.castVote(contest, entries, {
        id: "v-3",
        contestId: contest.id,
        entryId: "e-3",
        voterId: "voter-1",
        castAtMs: t0 + 5000,
      });
      expect(capped).toMatchObject({ ok: false, reason: "VELOCITY_CAP_EXCEEDED" });

      // After 10s window elapses past v-1 (t0 + 1000), a new vote is allowed
      const afterWindow = store.castVote(contest, entries, {
        id: "v-4",
        contestId: contest.id,
        entryId: "e-3",
        voterId: "voter-1",
        castAtMs: t0 + 11_000,
      });
      expect(afterWindow.ok).toBe(true);

      const tallies = store.getTallies(contest.id, entries);
      expect(tallies.map((t) => ({ entryId: t.entryId, voteCount: t.voteCount }))).toEqual([
        { entryId: "e-1", voteCount: 1 },
        { entryId: "e-2", voteCount: 1 },
        { entryId: "e-3", voteCount: 1 },
        { entryId: "e-4", voteCount: 0 },
      ]);
    });

    it("tallies active entries sorted by vote count desc then entryId asc", () => {
      const { entries } = setupVoting();
      const votes: VoteRecord[] = [
        { id: "v1", contestId: "contest-1", entryId: "e-2", voterId: "a", castAtMs: 1 },
        { id: "v2", contestId: "contest-1", entryId: "e-2", voterId: "b", castAtMs: 2 },
        { id: "v3", contestId: "contest-1", entryId: "e-3", voterId: "a", castAtMs: 3 },
      ];
      expect(tallyContestVotes(votes, entries).map((t) => t.entryId)).toEqual([
        "e-2",
        "e-3",
        "e-1",
        "e-4",
      ]);
    });
  });

  describe("judging rubric scorer & shortlist generator (PRJ-4925)", () => {
    it("computes weighted normalized score (0-100) and clamps out-of-range inputs", () => {
      const scorecards: JudgeScorecard[] = [
        {
          contestId: "contest-1",
          entryId: "e-1",
          judgeId: "j-1",
          scores: { humor: 12, originality: 8, craft: 6, prompt_fit: -5 }, // clamped: 10, 8, 6, 0 -> 40+24+12+0 = 76
          submittedAtMs: BASE_MS,
        },
        {
          contestId: "contest-1",
          entryId: "e-1",
          judgeId: "j-2",
          scores: { humor: 10, originality: 10, craft: 10, prompt_fit: 10 }, // 100
          submittedAtMs: BASE_MS,
        },
      ];

      const summary = scoreEntryByRubric(DEFAULT_JUDGING_RUBRIC, scorecards, "e-1");
      expect(summary.judgeCount).toBe(2);
      expect(summary.normalizedScore).toBe(88);
      expect(summary.criterionAverages).toEqual({
        humor: 10,
        originality: 9,
        craft: 8,
        prompt_fit: 5,
      });
    });

    it("generates deterministic shortlist respecting minJudges and size", () => {
      const contest = makeOpenContest();
      const entries: ContestEntry[] = ["e-1", "e-2", "e-3"].map((id, i) => ({
        id,
        contestId: contest.id,
        creatorId: `u-${i}`,
        memeId: `m-${i}`,
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS + i,
        status: "active",
      }));

      const scorecards: JudgeScorecard[] = [
        {
          contestId: contest.id,
          entryId: "e-1",
          judgeId: "j-1",
          scores: { humor: 10, originality: 10, craft: 10, prompt_fit: 10 }, // only 1 judge
          submittedAtMs: BASE_MS,
        },
        {
          contestId: contest.id,
          entryId: "e-2",
          judgeId: "j-1",
          scores: { humor: 7, originality: 7, craft: 7, prompt_fit: 7 },
          submittedAtMs: BASE_MS,
        },
        {
          contestId: contest.id,
          entryId: "e-2",
          judgeId: "j-2",
          scores: { humor: 7, originality: 7, craft: 7, prompt_fit: 7 },
          submittedAtMs: BASE_MS,
        },
        {
          contestId: contest.id,
          entryId: "e-3",
          judgeId: "j-1",
          scores: { humor: 9, originality: 9, craft: 9, prompt_fit: 9 },
          submittedAtMs: BASE_MS,
        },
        {
          contestId: contest.id,
          entryId: "e-3",
          judgeId: "j-2",
          scores: { humor: 9, originality: 9, craft: 9, prompt_fit: 9 },
          submittedAtMs: BASE_MS,
        },
      ];

      const shortlist = generateShortlist(contest, entries, DEFAULT_JUDGING_RUBRIC, scorecards, {
        minJudges: 2,
        size: 2,
      });

      expect(shortlist.map((s) => ({ entryId: s.entryId, score: s.normalizedScore }))).toEqual([
        { entryId: "e-3", score: 90 },
        { entryId: "e-2", score: 70 },
      ]);
    });
  });

  describe("winners announcement, badges & archive snapshot (PRJ-4926)", () => {
    it("awards placement and people's choice badges and builds frozen snapshot", () => {
      const contest = makeOpenContest();
      const entries: ContestEntry[] = ["e-1", "e-2", "e-3", "e-4"].map((id, i) => ({
        id,
        contestId: contest.id,
        creatorId: `u-${i}`,
        memeId: `m-${i}`,
        templateId: "tpl-drake",
        rightsDeclared: true,
        rightsBasis: "original",
        submittedAtMs: BASE_MS + i,
        status: "active",
      }));

      const votes: VoteRecord[] = [
        { id: "v1", contestId: contest.id, entryId: "e-4", voterId: "x1", castAtMs: BASE_MS },
        { id: "v2", contestId: contest.id, entryId: "e-4", voterId: "x2", castAtMs: BASE_MS },
      ];

      const shortlist = [
        { entryId: "e-1", judgeCount: 2, normalizedScore: 95, criterionAverages: {}, judgeScores: [] },
        { entryId: "e-2", judgeCount: 2, normalizedScore: 88, criterionAverages: {}, judgeScores: [] },
        { entryId: "e-3", judgeCount: 2, normalizedScore: 80, criterionAverages: {}, judgeScores: [] },
      ];

      const announcement = buildWinnersAnnouncement(contest, entries, votes, shortlist, {
        announcedAtMs: BASE_MS + 13 * DAY_MS,
      });

      expect(announcement.peoplesChoiceEntryId).toBe("e-4");
      expect(announcement.winners.map((w) => ({ entryId: w.entryId, placement: w.placement }))).toEqual([
        { entryId: "e-1", placement: "winner" },
        { entryId: "e-2", placement: "runner_up" },
        { entryId: "e-3", placement: "third_place" },
        { entryId: "e-4", placement: "peoples_choice" },
      ]);
      expect(announcement.winners[0].badges).toEqual([CONTEST_BADGES.contest_winner]);
      expect(announcement.winners[3].badges).toEqual([CONTEST_BADGES.peoples_choice]);

      const snapshot = buildContestArchiveSnapshot(contest, entries, votes, shortlist, announcement, {
        snapshotId: "snap-1",
        archivedAtMs: BASE_MS + 14 * DAY_MS,
      });

      expect(snapshot.totalVotes).toBe(2);
      expect(Object.isFrozen(snapshot)).toBe(true);
      expect(Object.isFrozen(snapshot.entries)).toBe(true);
      expect(Object.isFrozen(snapshot.voteTallies)).toBe(true);
      expect(Object.isFrozen(snapshot.announcement)).toBe(true);

      // Mutating caller input must not affect snapshot
      entries[0].status = "withdrawn";
      expect(snapshot.entries[0].status).toBe("active");
    });
  });

  describe("computeChallengeStreak (PRJ-4927)", () => {
    it("computes active daily streak, deduplicates same-day submissions, and ignores future stamps", () => {
      const nowMs = Date.UTC(2026, 5, 10, 15, 0, 0);
      const result = computeChallengeStreak(
        [
          { promptId: "p1", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 10, 9, 0, 0) },
          { promptId: "p1", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 10, 11, 0, 0) }, // duplicate day
          { promptId: "p2", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 9, 20, 0, 0) },
          { promptId: "p3", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 8, 8, 0, 0) },
          { promptId: "p-gap", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 5, 8, 0, 0) },
          { promptId: "p-future", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 11, 8, 0, 0) }, // ignored
          { promptId: "p-other", creatorId: "u-2", submittedAtMs: Date.UTC(2026, 5, 7, 8, 0, 0) }, // wrong user
        ],
        { cadence: "daily", nowMs, creatorId: "u-1" },
      );

      expect(result).toEqual({
        cadence: "daily",
        currentStreak: 3,
        longestStreak: 3,
        totalCompletedPeriods: 4,
        isActive: true,
        lastCompletedPeriodKey: "2026-06-10",
      });
    });

    it("keeps streak active when yesterday was completed and today is still open", () => {
      const nowMs = Date.UTC(2026, 5, 10, 10, 0, 0);
      const result = computeChallengeStreak(
        [
          { promptId: "p1", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 9, 10, 0, 0) },
          { promptId: "p2", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 8, 10, 0, 0) },
        ],
        { cadence: "daily", nowMs },
      );

      expect(result.currentStreak).toBe(2);
      expect(result.isActive).toBe(true);
      expect(result.lastCompletedPeriodKey).toBe("2026-06-09");
    });

    it("reports broken current streak while preserving historical longestStreak", () => {
      const nowMs = Date.UTC(2026, 5, 20, 10, 0, 0);
      const result = computeChallengeStreak(
        [
          { promptId: "p1", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 1, 10, 0, 0) },
          { promptId: "p2", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 2, 10, 0, 0) },
          { promptId: "p3", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 3, 10, 0, 0) },
          { promptId: "p4", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 4, 10, 0, 0) },
        ],
        { cadence: "daily", nowMs },
      );

      expect(result.currentStreak).toBe(0);
      expect(result.longestStreak).toBe(4);
      expect(result.isActive).toBe(false);
    });

    it("calculates weekly streaks aligned to Monday UTC boundaries", () => {
      // 2026-06-01 is Monday, 2026-06-08 is Monday, 2026-06-15 is Monday
      const nowMs = Date.UTC(2026, 5, 17, 12, 0, 0); // Wed week of 2026-06-15
      const result = computeChallengeStreak(
        [
          { promptId: "w1", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 1, 8, 0, 0) },
          { promptId: "w2", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 10, 8, 0, 0) },
          { promptId: "w3", creatorId: "u-1", submittedAtMs: Date.UTC(2026, 5, 16, 8, 0, 0) },
        ],
        { cadence: "weekly", nowMs },
      );

      expect(result).toEqual({
        cadence: "weekly",
        currentStreak: 3,
        longestStreak: 3,
        totalCompletedPeriods: 3,
        isActive: true,
        lastCompletedPeriodKey: "week-2026-06-15",
      });
    });

    it("returns zeroes when there are no eligible submissions", () => {
      expect(
        computeChallengeStreak([], { cadence: "daily", nowMs: BASE_MS }),
      ).toEqual({
        cadence: "daily",
        currentStreak: 0,
        longestStreak: 0,
        totalCompletedPeriods: 0,
        isActive: false,
        lastCompletedPeriodKey: null,
      });
    });
  });
});
