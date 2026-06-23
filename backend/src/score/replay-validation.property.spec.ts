import fc from 'fast-check';
import { tapRushRule, TAP_RUSH_LANES } from '@tmg/shared-types';
import type { InputLog } from '@tmg/shared-types';
import {
  evaluateReplayGate,
  isInputTimingConsistent,
} from './replay.logic';

/**
 * Property-based tests for replay-mode score validation (task 5.10, Req 6.2,
 * 15.1, 15.2). Property 32 is the anti-cheat heart of the deterministic path:
 * the server re-runs the shared {@link tapRushRule} from `serverSeed` +
 * `inputLog` and accepts only when the honest, recomputed score is claimed and
 * the input timing is internally consistent. Any tampered score or input log
 * fails to reproduce and is rejected.
 *
 * The generators below build a valid, timing-consistent `tap-rush` input log
 * inside an engine-measured play window so the honest triple is always
 * acceptable; tampering arbitraries then mutate exactly one dimension (score or
 * log) so each rejection is attributable.
 */

/** A modest play window so timestamps stay comfortably bounded. */
const PLAY_TIME_MS = 100_000;

/**
 * A single timing-consistent tap event: a lane index in `[0, TAP_RUSH_LANES)`
 * (so some taps score under the seed) and a timestamp within the play window.
 * Timestamps are assembled into a non-decreasing log by the caller.
 */
const laneArb = fc.integer({ min: 0, max: TAP_RUSH_LANES - 1 });

/**
 * A valid, timing-consistent tap-rush input log: events carry an in-range lane
 * and strictly sorted non-negative timestamps within the play window, so
 * {@link isInputTimingConsistent} accepts it by construction.
 */
const validLogArb: fc.Arbitrary<InputLog> = fc
  .uniqueArray(fc.integer({ min: 0, max: PLAY_TIME_MS }), {
    minLength: 0,
    maxLength: 24,
  })
  .chain((timestamps) => {
    const sorted = [...timestamps].sort((a, b) => a - b);
    if (sorted.length === 0) {
      return fc.constant<InputLog>([]);
    }
    return fc
      .array(laneArb, { minLength: sorted.length, maxLength: sorted.length })
      .map((lanes) =>
        sorted.map((t, i) => ({ t, type: 'tap', value: lanes[i] })),
      );
  });

/** Server seeds drawn from a mix of hex and arbitrary strings. */
const seedArb = fc.oneof(
  fc.hexaString({ minLength: 1, maxLength: 24 }),
  fc.string({ minLength: 1, maxLength: 24 }),
);

describe('replay validation (Property 32)', () => {
  // Feature: telegram-mini-game-platform, Property 32: For replay-mode games, a recomputed score from (serverSeed, inputLog) matches an honest client and any tampered score or input log is rejected.
  it('accepts the honest (serverSeed, inputLog, recomputed score) triple', () => {
    fc.assert(
      fc.property(seedArb, validLogArb, (serverSeed, inputLog) => {
        const honestScore = tapRushRule(serverSeed, inputLog);
        const result = evaluateReplayGate({
          rule: tapRushRule,
          serverSeed,
          inputLog,
          claimedScore: honestScore,
          playTimeMs: PLAY_TIME_MS,
        });
        expect(result.ok).toBe(true);
        expect(result.recomputedScore).toBe(honestScore);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 32: For replay-mode games, a recomputed score from (serverSeed, inputLog) matches an honest client and any tampered score or input log is rejected.
  it('rejects any claimed score that differs from the recomputed value (beyond tolerance)', () => {
    fc.assert(
      fc.property(
        seedArb,
        validLogArb,
        // A non-zero delta so the claimed score genuinely diverges.
        fc.integer({ min: 1, max: 100_000 }),
        fc.boolean(),
        (serverSeed, inputLog, delta, inflate) => {
          const honestScore = tapRushRule(serverSeed, inputLog);
          const claimedScore = inflate
            ? honestScore + delta
            : honestScore - delta;
          const result = evaluateReplayGate({
            rule: tapRushRule,
            serverSeed,
            inputLog,
            claimedScore,
            playTimeMs: PLAY_TIME_MS,
          });
          // Default tolerance is 0, so any difference is rejected, but the
          // recomputed value is still surfaced for auditing.
          expect(result.ok).toBe(false);
          expect(result.recomputedScore).toBe(honestScore);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 32: For replay-mode games, a recomputed score from (serverSeed, inputLog) matches an honest client and any tampered score or input log is rejected.
  it('rejects a timing-tampered input log (reordered or out-of-bounds timestamps) without trusting it', () => {
    // Only logs with at least 2 distinct timestamps can be reordered into an
    // out-of-order log, so require a non-trivial log here.
    const nonTrivialLogArb = validLogArb.filter(
      (log) => log.length >= 2 && log[0].t !== log[log.length - 1].t,
    );
    fc.assert(
      fc.property(
        seedArb,
        nonTrivialLogArb,
        fc.constantFrom<'reorder' | 'outOfBounds'>('reorder', 'outOfBounds'),
        (serverSeed, inputLog, tamper) => {
          let tampered: InputLog;
          if (tamper === 'reorder') {
            // Reverse so the first timestamp exceeds the second -> decreasing.
            tampered = [...inputLog].reverse();
          } else {
            // Push the final event past the engine-measured play time.
            tampered = inputLog.map((e, i) =>
              i === inputLog.length - 1 ? { ...e, t: PLAY_TIME_MS + 1 } : e,
            );
          }

          // The tampered log is no longer timing-consistent...
          expect(isInputTimingConsistent(tampered, PLAY_TIME_MS)).toBe(false);

          // ...so even claiming the honest score is rejected, and the log is
          // not trusted enough to replay (recomputedScore === null).
          const honestScore = tapRushRule(serverSeed, inputLog);
          const result = evaluateReplayGate({
            rule: tapRushRule,
            serverSeed,
            inputLog: tampered,
            claimedScore: honestScore,
            playTimeMs: PLAY_TIME_MS,
          });
          expect(result.ok).toBe(false);
          expect(result.recomputedScore).toBeNull();
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 32: For replay-mode games, a recomputed score from (serverSeed, inputLog) matches an honest client and any tampered score or input log is rejected.
  it('rejects a content-tampered input log when its recomputed score no longer matches the honest claim', () => {
    // A log whose mutation changes the score: require at least one tap so a
    // lane flip can alter the seeded match count.
    const scoringLogArb = validLogArb.filter((log) => log.length >= 1);
    fc.assert(
      fc.property(
        seedArb,
        scoringLogArb,
        fc.nat(),
        (serverSeed, inputLog, mutIndex) => {
          const honestScore = tapRushRule(serverSeed, inputLog);
          const i = mutIndex % inputLog.length;
          // Mutate one event's lane to a different value (still in range),
          // keeping timestamps valid so only the *content* changes.
          const mutated: InputLog = inputLog.map((e, idx) =>
            idx === i
              ? {
                  ...e,
                  value: ((e.value ?? 0) + 1) % TAP_RUSH_LANES,
                }
              : e,
          );

          // The mutated log is still timing-consistent (timestamps untouched).
          expect(isInputTimingConsistent(mutated, PLAY_TIME_MS)).toBe(true);

          const mutatedScore = tapRushRule(serverSeed, mutated);
          const result = evaluateReplayGate({
            rule: tapRushRule,
            serverSeed,
            inputLog: mutated,
            // Claim the honest score for the *original* log.
            claimedScore: honestScore,
            playTimeMs: PLAY_TIME_MS,
          });
          // The gate recomputes from the mutated log; it accepts iff the
          // recompute still happens to equal the honest claim, and rejects
          // whenever the mutation actually changed the score.
          if (mutatedScore === honestScore) {
            expect(result.ok).toBe(true);
          } else {
            expect(result.ok).toBe(false);
          }
          expect(result.recomputedScore).toBe(mutatedScore);
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 32: For replay-mode games, a recomputed score from (serverSeed, inputLog) matches an honest client and any tampered score or input log is rejected.
  it('isInputTimingConsistent accepts monotonic-within-playTime logs and rejects out-of-order/out-of-bounds ones', () => {
    fc.assert(
      fc.property(validLogArb, (inputLog) => {
        // By construction the generated log is monotonic and bounded.
        expect(isInputTimingConsistent(inputLog, PLAY_TIME_MS)).toBe(true);

        if (inputLog.length >= 2 && inputLog[0].t !== inputLog[1].t) {
          // Swapping the first two distinct timestamps breaks monotonicity.
          const swapped: InputLog = [
            inputLog[1],
            inputLog[0],
            ...inputLog.slice(2),
          ];
          expect(isInputTimingConsistent(swapped, PLAY_TIME_MS)).toBe(false);
        }

        if (inputLog.length >= 1) {
          // An event beyond the play window is out of bounds.
          const outOfBounds: InputLog = [
            ...inputLog,
            { t: PLAY_TIME_MS + 1, type: 'tap', value: 0 },
          ];
          expect(isInputTimingConsistent(outOfBounds, PLAY_TIME_MS)).toBe(
            false,
          );
        }
      }),
      { numRuns: 200 },
    );
  });
});
