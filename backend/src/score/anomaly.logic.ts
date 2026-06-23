import type { InputLog } from '@tmg/shared-types';

/**
 * Pure, side-effect-free heuristic anomaly detection for score submissions
 * (task 5.11, Req 15.1, 15.2, 15.3, 15.4). Kept separate from the service so
 * the rate-limit, score-rate, reaction-time, and score-jump checks — and the
 * combined scoring/decision logic — can be unit and property tested in
 * isolation (Property 33, task 5.12).
 *
 * Unlike the hard validation gate (`score.logic.ts`), these heuristics are
 * *soft*: a borderline submission is FLAGGED (still recorded and accepted onto
 * the board) rather than hard-rejected, so a single noisy signal never silently
 * discards legitimate play. The one exception is the per-player submission rate
 * limit, a hard limit that rejects, since exceeding it indicates automated
 * abuse rather than a skilled play.
 */

/**
 * Heuristic anomaly signals (Req 15.1–15.4):
 *
 * - `RATE_LIMIT_EXCEEDED`  — the player submitted more than the configured
 *   number of scores within the rolling window. HARD signal: forces rejection.
 * - `IMPOSSIBLE_SCORE_RATE`— `score / playTimeSeconds` exceeds the configured
 *   maximum plausible rate for any human session (Req 15.1, 15.2, 15.3).
 * - `SUBHUMAN_REACTION`    — a sustained run of input intervals faster than the
 *   human reaction floor, i.e. inputs no human could produce (Req 15.3).
 * - `SCORE_JUMP`           — the score leaps past the player's personal best by
 *   more than the configured absolute AND multiplicative jump thresholds
 *   (Req 15.1, 15.2).
 */
export type AnomalyReason =
  | 'RATE_LIMIT_EXCEEDED'
  | 'IMPOSSIBLE_SCORE_RATE'
  | 'SUBHUMAN_REACTION'
  | 'SCORE_JUMP';

/** Decision produced by the heuristic evaluator. */
export type AnomalyDecision = 'accept' | 'flag' | 'reject';

/** Tunable thresholds for the heuristics. All callers may override per game. */
export interface AnomalyThresholds {
  /** Rolling window (ms) over which submissions are counted for rate limiting. */
  rateLimitWindowMs: number;
  /** Max accepted submissions allowed per player within the window. */
  rateLimitMaxSubmissions: number;
  /** Max plausible points scored per second of play. */
  maxScorePerSecond: number;
  /** Human reaction-time floor (ms); intervals below this are "sub-human". */
  minHumanReactionMs: number;
  /** How many sub-human intervals constitute a *sustained* (flaggable) run. */
  minReactionSampleSize: number;
  /** Absolute score delta over personal best that counts as a jump. */
  scoreJumpThreshold: number;
  /** Multiplicative factor over personal best that counts as a jump. */
  scoreJumpFactor: number;
  /** Combined anomalyScore at/above which a submission is flagged. */
  flagThreshold: number;
}

/**
 * Default heuristic thresholds. Deliberately generous so honest play passes;
 * per-game tuning can override any field. Kept as a single frozen constant so
 * the decision logic stays pure and reproducible (task 5.12 targets it).
 */
export const DEFAULT_ANOMALY_THRESHOLDS: AnomalyThresholds = {
  rateLimitWindowMs: 60_000, // 1 minute
  rateLimitMaxSubmissions: 10,
  maxScorePerSecond: 1000,
  minHumanReactionMs: 100,
  minReactionSampleSize: 5,
  scoreJumpThreshold: 1000,
  scoreJumpFactor: 5,
  flagThreshold: 0.5,
};

/**
 * Per-reason contribution to the combined `anomalyScore` in `[0, 1]`. The
 * rate-limit signal is weighted to 1 because it is a hard reject; the soft
 * signals each contribute enough to cross the default flag threshold on their
 * own, so any one suspicious signal flags the submission for review.
 */
const REASON_WEIGHTS: Record<AnomalyReason, number> = {
  RATE_LIMIT_EXCEEDED: 1,
  IMPOSSIBLE_SCORE_RATE: 0.5,
  SUBHUMAN_REACTION: 0.5,
  SCORE_JUMP: 0.5,
};

/** Inputs to the (pure) heuristic anomaly evaluation. */
export interface AnomalyInput {
  /** Submitted score value. */
  score: number;
  /** Engine-measured play time in ms. */
  playTimeMs: number;
  /** Player's prior personal best for the game, or `null` if none (Req 6.5). */
  personalBest: number | null;
  /**
   * Epoch-ms timestamps of the player's recent prior submissions (any game),
   * used for rate limiting. Need not be pre-filtered to the window.
   */
  recentSubmissionTimestamps: number[];
  /** Current time (epoch ms) used for the rolling-window rate limit. */
  now: number;
  /** Optional input log for reaction-style timing checks (Req 15.3). */
  inputLog?: InputLog;
  /** Per-call threshold overrides; unset fields fall back to the defaults. */
  thresholds?: Partial<AnomalyThresholds>;
}

/** Outcome of the heuristic anomaly evaluation. */
export interface AnomalyResult {
  /** `reject` for hard limits, `flag` for borderline, `accept` otherwise. */
  decision: AnomalyDecision;
  /** Combined, weight-summed anomaly score in `[0, 1]`. */
  anomalyScore: number;
  /** Every triggered signal, in detection order. */
  reasons: AnomalyReason[];
}

/** Resolves a full threshold set from optional per-call overrides. */
export function resolveThresholds(
  overrides?: Partial<AnomalyThresholds>,
): AnomalyThresholds {
  return { ...DEFAULT_ANOMALY_THRESHOLDS, ...(overrides ?? {}) };
}

/**
 * Counts how many of `timestamps` fall within the rolling window
 * `(now - windowMs, now]`. Pure helper for the rate-limit check.
 */
export function countSubmissionsInWindow(
  timestamps: number[],
  now: number,
  windowMs: number,
): number {
  if (!Array.isArray(timestamps)) {
    return 0;
  }
  const cutoff = now - windowMs;
  let count = 0;
  for (const t of timestamps) {
    if (Number.isFinite(t) && t > cutoff && t <= now) {
      count += 1;
    }
  }
  return count;
}

/**
 * True when accepting the current submission would push the player past the
 * configured max submissions within the window (the current attempt counts as
 * one alongside the recent timestamps).
 */
export function exceedsRateLimit(
  recentSubmissionTimestamps: number[],
  now: number,
  windowMs: number,
  maxSubmissions: number,
): boolean {
  const priorInWindow = countSubmissionsInWindow(
    recentSubmissionTimestamps,
    now,
    windowMs,
  );
  // +1 for the in-flight submission being evaluated.
  return priorInWindow + 1 > maxSubmissions;
}

/**
 * Points scored per second of play. Returns `Infinity` when a positive score is
 * claimed for non-positive play time (an impossible, instantaneous score).
 */
export function scorePerSecond(score: number, playTimeMs: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(playTimeMs)) {
    return Infinity;
  }
  if (playTimeMs <= 0) {
    return score > 0 ? Infinity : 0;
  }
  return score / (playTimeMs / 1000);
}

/** True when the score-per-second exceeds the configured plausible maximum. */
export function exceedsScoreRate(
  score: number,
  playTimeMs: number,
  maxScorePerSecond: number,
): boolean {
  return scorePerSecond(score, playTimeMs) > maxScorePerSecond;
}

/**
 * Counts intervals in an input log that are faster than the human reaction
 * floor. Intervals are gaps between consecutive timestamps plus the latency of
 * the very first input from session start; only strictly-positive scenarios are
 * considered (a zero gap means simultaneous logged events, not a reaction).
 */
export function countSubHumanIntervals(
  inputLog: InputLog | undefined,
  minHumanReactionMs: number,
): number {
  if (!Array.isArray(inputLog) || inputLog.length === 0) {
    return 0;
  }
  let prev = 0;
  let count = 0;
  for (const event of inputLog) {
    if (!event || !Number.isFinite(event.t)) {
      continue;
    }
    const interval = event.t - prev;
    if (interval > 0 && interval < minHumanReactionMs) {
      count += 1;
    }
    prev = event.t;
  }
  return count;
}

/**
 * True when a *sustained* run (>= `minReactionSampleSize`) of sub-human
 * intervals appears in the input log — inputs no human could produce (Req 15.3).
 */
export function hasSubHumanReactions(
  inputLog: InputLog | undefined,
  minHumanReactionMs: number,
  minReactionSampleSize: number,
): boolean {
  return (
    countSubHumanIntervals(inputLog, minHumanReactionMs) >=
    minReactionSampleSize
  );
}

/**
 * True when the score leaps past the player's personal best by more than BOTH
 * the absolute jump threshold AND the multiplicative factor. Requiring both
 * avoids flagging early small-magnitude games (absolute) and high-magnitude
 * games where a large delta is proportionally normal (factor). With no prior
 * best the player has no baseline, so the first score is never a jump.
 */
export function exceedsScoreJump(
  score: number,
  personalBest: number | null,
  scoreJumpThreshold: number,
  scoreJumpFactor: number,
): boolean {
  if (personalBest === null || !Number.isFinite(score)) {
    return false;
  }
  const delta = score - personalBest;
  if (delta <= scoreJumpThreshold) {
    return false;
  }
  // A positive prior best must be exceeded multiplicatively; a zero/negative
  // prior best has no meaningful ratio, so the absolute threshold alone governs.
  if (personalBest > 0) {
    return score > personalBest * scoreJumpFactor;
  }
  return true;
}

/**
 * Evaluates all heuristic anomaly signals for a submission and produces a
 * combined `anomalyScore`, the set of triggered `reasons`, and a `decision`
 * (Req 15.1–15.4):
 *
 *   - `reject` — a hard limit fired (rate limit exceeded).
 *   - `flag`   — no hard limit, but `anomalyScore >= flagThreshold`; the score
 *                is still accepted/persisted but recorded for review.
 *   - `accept` — nothing suspicious.
 *
 * Pure and deterministic: callers resolve the player's recent submission
 * timestamps and personal best, then pass them in. Thresholds are fully
 * configurable per call so task 5.12 can target the decision boundaries.
 */
export function evaluateAnomaly(input: AnomalyInput): AnomalyResult {
  const t = resolveThresholds(input.thresholds);
  const reasons: AnomalyReason[] = [];

  const rateLimited = exceedsRateLimit(
    input.recentSubmissionTimestamps,
    input.now,
    t.rateLimitWindowMs,
    t.rateLimitMaxSubmissions,
  );
  if (rateLimited) {
    reasons.push('RATE_LIMIT_EXCEEDED');
  }

  if (exceedsScoreRate(input.score, input.playTimeMs, t.maxScorePerSecond)) {
    reasons.push('IMPOSSIBLE_SCORE_RATE');
  }

  if (
    hasSubHumanReactions(
      input.inputLog,
      t.minHumanReactionMs,
      t.minReactionSampleSize,
    )
  ) {
    reasons.push('SUBHUMAN_REACTION');
  }

  if (
    exceedsScoreJump(
      input.score,
      input.personalBest,
      t.scoreJumpThreshold,
      t.scoreJumpFactor,
    )
  ) {
    reasons.push('SCORE_JUMP');
  }

  const anomalyScore = Math.min(
    1,
    reasons.reduce((sum, reason) => sum + REASON_WEIGHTS[reason], 0),
  );

  let decision: AnomalyDecision;
  if (rateLimited) {
    decision = 'reject';
  } else if (anomalyScore >= t.flagThreshold) {
    decision = 'flag';
  } else {
    decision = 'accept';
  }

  return { decision, anomalyScore, reasons };
}
