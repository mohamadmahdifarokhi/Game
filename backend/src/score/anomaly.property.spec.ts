import fc from 'fast-check';
import type { InputLog } from '@tmg/shared-types';
import {
  AnomalyThresholds,
  evaluateAnomaly,
  resolveThresholds,
} from './anomaly.logic';

/**
 * Property-based tests for the heuristic anomaly detection logic (task 5.12,
 * Req 15.1–15.4). Property 33 is the soft anti-cheat counterpart to the hard
 * validation gate: submissions that exceed the configured per-player rate
 * limit are hard-REJECTED, submissions that trip a soft signal (impossible
 * score-per-second, sustained sub-human reactions, or a score jump beyond both
 * the absolute and multiplicative thresholds) are FLAGGED, and otherwise
 * legitimate play is ACCEPTED with no reasons.
 *
 * The generators below draw fully-configurable thresholds and then construct
 * inputs that sit deterministically on one side of a single boundary so each
 * decision is attributable to the signal under test. Legitimate inputs keep
 * every signal comfortably clear so a clean ACCEPT is guaranteed by
 * construction.
 */

/** A configurable-but-sane set of thresholds so boundaries are exercised. */
const thresholdsArb: fc.Arbitrary<AnomalyThresholds> = fc.record({
  rateLimitWindowMs: fc.integer({ min: 1_000, max: 120_000 }),
  rateLimitMaxSubmissions: fc.integer({ min: 1, max: 20 }),
  maxScorePerSecond: fc.integer({ min: 10, max: 5_000 }),
  minHumanReactionMs: fc.integer({ min: 50, max: 300 }),
  minReactionSampleSize: fc.integer({ min: 2, max: 8 }),
  scoreJumpThreshold: fc.integer({ min: 100, max: 5_000 }),
  scoreJumpFactor: fc.integer({ min: 2, max: 10 }),
  flagThreshold: fc.constant(0.5),
});

/** A fixed "now" so generated timestamps stay easy to reason about. */
const NOW = 10_000_000;

/**
 * Builds `count` submission timestamps that all fall strictly inside the
 * rolling window `(now - windowMs, now]`, spread across the window.
 */
function timestampsInWindow(
  count: number,
  now: number,
  windowMs: number,
): number[] {
  if (count <= 0) {
    return [];
  }
  const step = Math.max(1, Math.floor(windowMs / (count + 1)));
  return Array.from({ length: count }, (_, i) => now - step * (i + 1)).filter(
    (t) => t > now - windowMs && t <= now,
  );
}

/**
 * Builds an input log whose first `subHumanCount` intervals are sub-human
 * (strictly below `minHumanReactionMs`), followed by comfortably human gaps.
 */
function buildLog(
  subHumanCount: number,
  minHumanReactionMs: number,
  total: number,
): InputLog {
  const fastGap = Math.max(1, Math.floor(minHumanReactionMs / 2));
  const slowGap = minHumanReactionMs + 500;
  const log: InputLog = [];
  let t = 0;
  for (let i = 0; i < total; i += 1) {
    t += i < subHumanCount ? fastGap : slowGap;
    log.push({ t });
  }
  return log;
}

describe('anomaly heuristics (Property 33)', () => {
  // Feature: telegram-mini-game-platform, Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes.
  it('ACCEPTS legitimate play (within rate limit, plausible score rate, human reactions, no score jump) with no reasons', () => {
    fc.assert(
      fc.property(
        thresholdsArb,
        // A personal best, and a delta within the absolute jump threshold so
        // the score-jump signal can never fire (it needs delta > threshold).
        fc.integer({ min: 0, max: 100_000 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (thresholds, personalBest, deltaFraction) => {
          const delta = Math.floor(
            thresholds.scoreJumpThreshold * deltaFraction,
          );
          const score = personalBest + delta;
          // Size play time so the per-second rate stays safely below the max
          // (score / seconds <= max), keeping the score-rate signal clear.
          const playTimeMs = Math.max(
            1_000,
            Math.ceil((score / thresholds.maxScorePerSecond) * 1000) + 1_000,
          );
          // Submissions strictly fewer than the limit (limit includes the
          // in-flight one), so the rate limit cannot fire.
          const priorCount = Math.max(
            0,
            thresholds.rateLimitMaxSubmissions - 1,
          );
          const recentSubmissionTimestamps = timestampsInWindow(
            priorCount,
            NOW,
            thresholds.rateLimitWindowMs,
          );
          // A log with no sustained sub-human run.
          const inputLog = buildLog(
            thresholds.minReactionSampleSize - 1,
            thresholds.minHumanReactionMs,
            thresholds.minReactionSampleSize + 2,
          );

          const result = evaluateAnomaly({
            score,
            playTimeMs,
            personalBest,
            recentSubmissionTimestamps,
            now: NOW,
            inputLog,
            thresholds,
          });

          expect(result.reasons).toEqual([]);
          expect(result.decision).toBe('accept');
          expect(result.anomalyScore).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes.
  it('REJECTS submissions that exceed the per-player rate limit (RATE_LIMIT_EXCEEDED, hard limit)', () => {
    fc.assert(
      fc.property(
        thresholdsArb,
        // How many submissions over the limit (the in-flight one alone may
        // already breach it, so >= 0 prior beyond the cap suffices).
        fc.integer({ min: 0, max: 10 }),
        (thresholds, over) => {
          // Need >= max prior submissions in-window so prior + in-flight > max.
          const priorCount = thresholds.rateLimitMaxSubmissions + over;
          const recentSubmissionTimestamps = timestampsInWindow(
            priorCount,
            NOW,
            thresholds.rateLimitWindowMs,
          );
          // Ensure enough actually landed inside the window to breach the cap.
          fc.pre(
            recentSubmissionTimestamps.length >=
              thresholds.rateLimitMaxSubmissions,
          );

          const result = evaluateAnomaly({
            score: 1,
            playTimeMs: 60_000,
            personalBest: null,
            recentSubmissionTimestamps,
            now: NOW,
            thresholds,
          });

          expect(result.decision).toBe('reject');
          expect(result.reasons).toContain('RATE_LIMIT_EXCEEDED');
          expect(result.anomalyScore).toBe(1);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes.
  it('FLAGS (not rejects) an impossible score-per-second when no hard limit fires (IMPOSSIBLE_SCORE_RATE)', () => {
    fc.assert(
      fc.property(
        thresholdsArb,
        fc.integer({ min: 1_000, max: 600_000 }),
        // A multiplier strictly above the max rate.
        fc.double({ min: 1.5, max: 50, noNaN: true }),
        (thresholds, playTimeMs, overFactor) => {
          const seconds = playTimeMs / 1000;
          // Strictly above the ceiling: ceil + 1 guards against rounding down.
          const score =
            Math.ceil(thresholds.maxScorePerSecond * overFactor * seconds) + 1;
          // Stay within the rate limit so only the soft signal fires.
          const recentSubmissionTimestamps = timestampsInWindow(
            Math.max(0, thresholds.rateLimitMaxSubmissions - 1),
            NOW,
            thresholds.rateLimitWindowMs,
          );

          const result = evaluateAnomaly({
            score,
            playTimeMs,
            // No prior best so the jump signal can't also fire.
            personalBest: null,
            recentSubmissionTimestamps,
            now: NOW,
            thresholds,
          });

          expect(result.reasons).toContain('IMPOSSIBLE_SCORE_RATE');
          expect(result.reasons).not.toContain('RATE_LIMIT_EXCEEDED');
          expect(result.decision).toBe('flag');
          expect(result.anomalyScore).toBeGreaterThanOrEqual(
            thresholds.flagThreshold,
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes.
  it('FLAGS (not rejects) sustained sub-human reaction intervals when no hard limit fires (SUBHUMAN_REACTION)', () => {
    fc.assert(
      fc.property(
        thresholdsArb,
        // Extra sub-human intervals beyond the sustained-run threshold.
        fc.integer({ min: 0, max: 5 }),
        (thresholds, extra) => {
          const subHumanCount = thresholds.minReactionSampleSize + extra;
          const inputLog = buildLog(
            subHumanCount,
            thresholds.minHumanReactionMs,
            subHumanCount + 1,
          );
          const recentSubmissionTimestamps = timestampsInWindow(
            Math.max(0, thresholds.rateLimitMaxSubmissions - 1),
            NOW,
            thresholds.rateLimitWindowMs,
          );

          const result = evaluateAnomaly({
            // Keep score rate plausible and no prior best -> only reaction fires.
            score: 1,
            playTimeMs: 600_000,
            personalBest: null,
            recentSubmissionTimestamps,
            now: NOW,
            inputLog,
            thresholds,
          });

          expect(result.reasons).toContain('SUBHUMAN_REACTION');
          expect(result.reasons).not.toContain('RATE_LIMIT_EXCEEDED');
          expect(result.decision).toBe('flag');
          expect(result.anomalyScore).toBeGreaterThanOrEqual(
            thresholds.flagThreshold,
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes.
  it('FLAGS (not rejects) a score jump beyond BOTH the absolute and factor thresholds when no hard limit fires (SCORE_JUMP)', () => {
    fc.assert(
      fc.property(
        thresholdsArb,
        // A positive prior best so the multiplicative factor is meaningful.
        fc.integer({ min: 1, max: 10_000 }),
        (thresholds, personalBest) => {
          // Exceed both the absolute delta AND the factor, with margin.
          const byAbsolute = personalBest + thresholds.scoreJumpThreshold + 1;
          const byFactor = personalBest * thresholds.scoreJumpFactor + 1;
          const score = Math.max(byAbsolute, byFactor);

          // Keep the per-second rate plausible by giving generous play time.
          const playTimeMs = Math.max(
            60_000,
            Math.ceil((score / thresholds.maxScorePerSecond) * 1000) + 1_000,
          );
          const recentSubmissionTimestamps = timestampsInWindow(
            Math.max(0, thresholds.rateLimitMaxSubmissions - 1),
            NOW,
            thresholds.rateLimitWindowMs,
          );

          const result = evaluateAnomaly({
            score,
            playTimeMs,
            personalBest,
            recentSubmissionTimestamps,
            now: NOW,
            thresholds,
          });

          expect(result.reasons).toContain('SCORE_JUMP');
          expect(result.reasons).not.toContain('RATE_LIMIT_EXCEEDED');
          expect(result.reasons).not.toContain('IMPOSSIBLE_SCORE_RATE');
          expect(result.decision).toBe('flag');
          expect(result.anomalyScore).toBeGreaterThanOrEqual(
            thresholds.flagThreshold,
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 33: Submissions exceeding configured rate, reaction-time, or score-jump thresholds are flagged or rejected while legitimate play passes.
  it('always REJECTS when the rate limit fires regardless of which soft signals also trip', () => {
    fc.assert(
      fc.property(
        thresholdsArb,
        fc.boolean(),
        fc.boolean(),
        (thresholds, withScoreRate, withReactions) => {
          const t = resolveThresholds(thresholds);
          const recentSubmissionTimestamps = timestampsInWindow(
            t.rateLimitMaxSubmissions + 1,
            NOW,
            t.rateLimitWindowMs,
          );
          fc.pre(
            recentSubmissionTimestamps.length >= t.rateLimitMaxSubmissions,
          );

          const playTimeMs = 60_000;
          const score = withScoreRate
            ? t.maxScorePerSecond * (playTimeMs / 1000) * 10
            : 1;
          const inputLog = withReactions
            ? buildLog(
                t.minReactionSampleSize + 1,
                t.minHumanReactionMs,
                t.minReactionSampleSize + 2,
              )
            : undefined;

          const result = evaluateAnomaly({
            score,
            playTimeMs,
            personalBest: null,
            recentSubmissionTimestamps,
            now: NOW,
            inputLog,
            thresholds,
          });

          // The hard rate limit dominates: decision is always reject.
          expect(result.decision).toBe('reject');
          expect(result.reasons).toContain('RATE_LIMIT_EXCEEDED');
        },
      ),
      { numRuns: 200 },
    );
  });
});
