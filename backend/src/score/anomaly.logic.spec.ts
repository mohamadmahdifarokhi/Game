import type { InputLog } from '@tmg/shared-types';
import {
  DEFAULT_ANOMALY_THRESHOLDS,
  countSubHumanIntervals,
  countSubmissionsInWindow,
  evaluateAnomaly,
  exceedsRateLimit,
  exceedsScoreJump,
  exceedsScoreRate,
  hasSubHumanReactions,
  resolveThresholds,
  scorePerSecond,
} from './anomaly.logic';

/**
 * Unit tests for the pure heuristic anomaly detection logic (task 5.11,
 * Req 15.1–15.4): per-player rate limiting, impossible score-per-second,
 * sub-human sustained reaction times, and score-jump-vs-history, plus the
 * combined `evaluateAnomaly` scoring/decision. Property 33 (task 5.12) covers
 * these across random inputs; these examples pin the threshold boundaries and
 * the flag-vs-reject decision semantics.
 */

describe('resolveThresholds', () => {
  it('returns the defaults when no overrides are given', () => {
    expect(resolveThresholds()).toEqual(DEFAULT_ANOMALY_THRESHOLDS);
  });

  it('overrides only the provided fields', () => {
    const resolved = resolveThresholds({ maxScorePerSecond: 5 });
    expect(resolved.maxScorePerSecond).toBe(5);
    expect(resolved.rateLimitMaxSubmissions).toBe(
      DEFAULT_ANOMALY_THRESHOLDS.rateLimitMaxSubmissions,
    );
  });
});

describe('countSubmissionsInWindow', () => {
  it('counts only timestamps inside (now - windowMs, now]', () => {
    const now = 10_000;
    const window = 1_000;
    // 9_000 is the exclusive cutoff; 9_001..10_000 count, 9_000 and earlier do not.
    const timestamps = [8_000, 9_000, 9_001, 9_500, 10_000, 10_001];
    expect(countSubmissionsInWindow(timestamps, now, window)).toBe(3);
  });

  it('returns 0 for a non-array input', () => {
    expect(
      countSubmissionsInWindow(undefined as unknown as number[], 1, 1),
    ).toBe(0);
  });
});

describe('exceedsRateLimit', () => {
  const now = 60_000;
  const window = 60_000;

  it('counts the in-flight submission alongside prior ones', () => {
    // 2 prior in-window + this 1 = 3; max 3 -> not exceeded.
    expect(exceedsRateLimit([30_000, 45_000], now, window, 3)).toBe(false);
    // 3 prior in-window + this 1 = 4 > 3 -> exceeded.
    expect(exceedsRateLimit([30_000, 45_000, 50_000], now, window, 3)).toBe(
      true,
    );
  });

  it('ignores submissions outside the window', () => {
    // Two old timestamps fall outside the window; only the in-flight one counts.
    expect(exceedsRateLimit([-100, 0], now, window, 1)).toBe(false);
  });
});

describe('scorePerSecond', () => {
  it('computes points per second', () => {
    expect(scorePerSecond(100, 2_000)).toBe(50);
  });

  it('is Infinity for a positive score with non-positive play time', () => {
    expect(scorePerSecond(10, 0)).toBe(Infinity);
    expect(scorePerSecond(10, -5)).toBe(Infinity);
  });

  it('is 0 for a zero score with non-positive play time', () => {
    expect(scorePerSecond(0, 0)).toBe(0);
  });
});

describe('exceedsScoreRate', () => {
  it('flags a rate above the configured max', () => {
    expect(exceedsScoreRate(2_000, 1_000, 1_000)).toBe(true); // 2000/s > 1000
  });

  it('does not flag a rate at or below the max', () => {
    expect(exceedsScoreRate(1_000, 1_000, 1_000)).toBe(false); // exactly 1000/s
  });
});

describe('countSubHumanIntervals / hasSubHumanReactions', () => {
  const min = 100;

  it('counts gaps strictly below the human floor', () => {
    // first input at 50 (sub), gaps: 50->90 (40, sub), 90->300 (210, ok).
    const log: InputLog = [{ t: 50 }, { t: 90 }, { t: 300 }];
    expect(countSubHumanIntervals(log, min)).toBe(2);
  });

  it('ignores zero-gap (simultaneous) events', () => {
    const log: InputLog = [{ t: 200 }, { t: 200 }];
    expect(countSubHumanIntervals(log, min)).toBe(0);
  });

  it('requires a sustained run to flag', () => {
    const fast: InputLog = Array.from({ length: 5 }, (_, i) => ({
      t: 10 * (i + 1),
    }));
    expect(hasSubHumanReactions(fast, min, 5)).toBe(true);
    expect(hasSubHumanReactions(fast, min, 6)).toBe(false);
  });

  it('returns 0 for an empty or missing log', () => {
    expect(countSubHumanIntervals([], min)).toBe(0);
    expect(countSubHumanIntervals(undefined, min)).toBe(0);
  });
});

describe('exceedsScoreJump', () => {
  const threshold = 1_000;
  const factor = 5;

  it('never flags when there is no prior best', () => {
    expect(exceedsScoreJump(1_000_000, null, threshold, factor)).toBe(false);
  });

  it('requires both the absolute delta AND the factor to be exceeded', () => {
    // delta 1200 > 1000 but 3200 <= 2000*5 -> not a jump (factor not exceeded).
    expect(exceedsScoreJump(3_200, 2_000, threshold, factor)).toBe(false);
    // delta 2000 > 1000 AND 2100 > 100*5 -> jump.
    expect(exceedsScoreJump(2_100, 100, threshold, factor)).toBe(true);
  });

  it('uses the absolute threshold alone when prior best is zero/negative', () => {
    expect(exceedsScoreJump(1_001, 0, threshold, factor)).toBe(true);
    expect(exceedsScoreJump(1_000, 0, threshold, factor)).toBe(false);
  });
});

describe('evaluateAnomaly', () => {
  const baseInput = {
    score: 100,
    playTimeMs: 10_000,
    personalBest: 90 as number | null,
    recentSubmissionTimestamps: [] as number[],
    now: 1_000_000,
  };

  it('accepts clean, legitimate play with anomalyScore 0', () => {
    const result = evaluateAnomaly(baseInput);
    expect(result).toEqual({ decision: 'accept', anomalyScore: 0, reasons: [] });
  });

  it('rejects when the rate limit is exceeded (hard limit)', () => {
    const ts = Array.from({ length: 10 }, (_, i) => baseInput.now - i * 100);
    const result = evaluateAnomaly({
      ...baseInput,
      recentSubmissionTimestamps: ts,
    });
    expect(result.decision).toBe('reject');
    expect(result.reasons).toContain('RATE_LIMIT_EXCEEDED');
    expect(result.anomalyScore).toBe(1);
  });

  it('flags an impossible score rate without rejecting', () => {
    const result = evaluateAnomaly({
      ...baseInput,
      score: 1_000_000,
      playTimeMs: 100,
      personalBest: null,
    });
    expect(result.decision).toBe('flag');
    expect(result.reasons).toContain('IMPOSSIBLE_SCORE_RATE');
  });

  it('flags sustained sub-human reactions without rejecting', () => {
    const inputLog: InputLog = Array.from({ length: 6 }, (_, i) => ({
      t: 10 * (i + 1),
    }));
    const result = evaluateAnomaly({
      ...baseInput,
      score: 50,
      personalBest: null,
      inputLog,
    });
    expect(result.decision).toBe('flag');
    expect(result.reasons).toContain('SUBHUMAN_REACTION');
  });

  it('flags a score jump versus the player history', () => {
    const result = evaluateAnomaly({
      ...baseInput,
      score: 100_000,
      playTimeMs: 600_000, // keep the rate plausible so only the jump fires
      personalBest: 100,
    });
    expect(result.decision).toBe('flag');
    expect(result.reasons).toEqual(['SCORE_JUMP']);
  });

  it('caps the combined anomalyScore at 1', () => {
    const inputLog: InputLog = Array.from({ length: 6 }, (_, i) => ({
      t: 10 * (i + 1),
    }));
    const result = evaluateAnomaly({
      ...baseInput,
      score: 1_000_000,
      playTimeMs: 100,
      personalBest: 100,
      inputLog,
    });
    expect(result.anomalyScore).toBeLessThanOrEqual(1);
    expect(result.decision).toBe('flag');
  });
});
