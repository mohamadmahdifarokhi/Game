import { tapRushRule, reactionTimeRule } from '@tmg/shared-types';
import type { InputLog } from '@tmg/shared-types';
import {
  evaluateReplayGate,
  isInputTimingConsistent,
} from './replay.logic';

/**
 * Unit tests for the pure replay-validation logic (task 5.9). Covers the
 * timing-consistency rule and the recompute-vs-claim gate for both deterministic
 * rules. The exhaustive cross-input behaviour is exercised by the property test
 * (Property 32, task 5.10).
 */
describe('isInputTimingConsistent', () => {
  it('accepts an empty log', () => {
    expect(isInputTimingConsistent([], 1000)).toBe(true);
  });

  it('accepts a monotonic non-decreasing log within play time', () => {
    const log: InputLog = [
      { t: 0, type: 'tap', value: 1 },
      { t: 10, type: 'tap', value: 2 },
      { t: 10, type: 'tap', value: 2 },
      { t: 999, type: 'tap', value: 0 },
    ];
    expect(isInputTimingConsistent(log, 1000)).toBe(true);
  });

  it('rejects a log with a decreasing timestamp', () => {
    const log: InputLog = [
      { t: 50, type: 'tap', value: 1 },
      { t: 49, type: 'tap', value: 2 },
    ];
    expect(isInputTimingConsistent(log, 1000)).toBe(false);
  });

  it('rejects an event past the engine-measured play time', () => {
    const log: InputLog = [{ t: 1500, type: 'tap', value: 1 }];
    expect(isInputTimingConsistent(log, 1000)).toBe(false);
  });

  it('rejects negative or non-finite timestamps', () => {
    expect(isInputTimingConsistent([{ t: -1 }], 1000)).toBe(false);
    expect(isInputTimingConsistent([{ t: Number.NaN }], 1000)).toBe(false);
  });
});

describe('evaluateReplayGate', () => {
  const seed = 'abc123';

  it('accepts an honest tap-rush submission (recomputed === claimed)', () => {
    const log: InputLog = [
      { t: 0, type: 'tap', value: 1 },
      { t: 100, type: 'tap', value: 2 },
      { t: 200, type: 'tap', value: 3 },
    ];
    const claimedScore = tapRushRule(seed, log);
    const result = evaluateReplayGate({
      rule: tapRushRule,
      serverSeed: seed,
      inputLog: log,
      claimedScore,
      playTimeMs: 1000,
    });
    expect(result.ok).toBe(true);
    expect(result.recomputedScore).toBe(claimedScore);
  });

  it('rejects a tampered (inflated) claimed score', () => {
    const log: InputLog = [
      { t: 0, type: 'tap', value: 1 },
      { t: 100, type: 'tap', value: 2 },
    ];
    const honest = tapRushRule(seed, log);
    const result = evaluateReplayGate({
      rule: tapRushRule,
      serverSeed: seed,
      inputLog: log,
      claimedScore: honest + 999,
      playTimeMs: 1000,
    });
    expect(result.ok).toBe(false);
    expect(result.recomputedScore).toBe(honest);
  });

  it('rejects an inconsistent input log without trusting it (recomputed null)', () => {
    const log: InputLog = [
      { t: 100, type: 'tap', value: 1 },
      { t: 50, type: 'tap', value: 2 },
    ];
    const result = evaluateReplayGate({
      rule: tapRushRule,
      serverSeed: seed,
      inputLog: log,
      claimedScore: 0,
      playTimeMs: 1000,
    });
    expect(result.ok).toBe(false);
    expect(result.recomputedScore).toBeNull();
  });

  it('honours an explicit tolerance band', () => {
    const log: InputLog = [{ t: 10, type: 'tap', value: 0 }];
    const honest = reactionTimeRule(seed, log);
    const result = evaluateReplayGate({
      rule: reactionTimeRule,
      serverSeed: seed,
      inputLog: log,
      claimedScore: honest + 1,
      playTimeMs: 5000,
      tolerance: 1,
    });
    expect(result.ok).toBe(true);
  });
});
