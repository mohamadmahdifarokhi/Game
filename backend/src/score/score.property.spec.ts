import fc from 'fast-check';
import {
  ScoreGateInput,
  ScoreRejectionReason,
  evaluateScoreGate,
} from './score.logic';

/**
 * Property-based tests for the pure score-submission validation gate
 * (Req 6.2, 6.3, 15.1, 15.2, 15.3, 15.4). The gate is an ordered pipeline:
 * unknown game -> bad signature/replay -> score out of range -> play time too
 * short. These properties exercise that ordering and the audit-recording flag
 * across arbitrary inputs, complementing the example-based unit tests.
 */

/**
 * Arbitrary for a (possibly absent) score range. When present, `min <= max`.
 * Absence models a known game whose range failed to resolve, which the gate
 * treats as out of range.
 */
const scoreRangeArb = fc.option(
  fc
    .tuple(
      fc.integer({ min: -1000, max: 1000 }),
      fc.integer({ min: 0, max: 2000 }),
    )
    .map(([min, span]) => ({ min, max: min + span })),
  { nil: undefined },
);

const scoreGateInputArb: fc.Arbitrary<ScoreGateInput> = fc.record({
  gameKnown: fc.boolean(),
  scoreRange: scoreRangeArb,
  minPlayTimeMs: fc.option(fc.integer({ min: 0, max: 10_000 }), {
    nil: undefined,
  }),
  score: fc.integer({ min: -2000, max: 4000 }),
  playTimeMs: fc.integer({ min: 0, max: 20_000 }),
  signatureValid: fc.boolean(),
  nonceAlreadyUsed: fc.boolean(),
});

describe('evaluateScoreGate (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 14: Score submission validation gate
  it('accepts iff the game is known, the signature is valid, the nonce is unused, the score is within range, and play time exceeds the minimum; otherwise rejects with the correctly-ordered reason and audit flag', () => {
    fc.assert(
      fc.property(scoreGateInputArb, (input) => {
        const result = evaluateScoreGate(input);

        const range = input.scoreRange;
        const minPlayTimeMs = input.minPlayTimeMs ?? 0;

        // Independent oracle for each ordered condition.
        const scoreInRange =
          range !== undefined &&
          input.score >= range.min &&
          input.score <= range.max;
        const playTimeOk = input.playTimeMs > minPlayTimeMs;
        const signatureOk = input.signatureValid && !input.nonceAlreadyUsed;

        const shouldAccept =
          input.gameKnown && signatureOk && scoreInRange && playTimeOk;

        // Acceptance holds exactly when every gate condition is satisfied.
        expect(result.ok).toBe(shouldAccept);

        if (result.ok) {
          return;
        }

        // Determine the expected reason from the ordered pipeline.
        let expectedReason: ScoreRejectionReason;
        if (!input.gameKnown) {
          expectedReason = 'UNKNOWN_GAME';
        } else if (!signatureOk) {
          expectedReason = 'BAD_SIGNATURE';
        } else if (!scoreInRange) {
          expectedReason = 'SCORE_OUT_OF_RANGE';
        } else {
          expectedReason = 'PLAYTIME_TOO_SHORT';
        }

        expect(result.reason).toBe(expectedReason);

        // UNKNOWN_GAME is a plain validation error and is not audited; every
        // other rejection records a rejected-score event.
        const expectedRecord = expectedReason !== 'UNKNOWN_GAME';
        expect(result.record).toBe(expectedRecord);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 14: Score submission validation gate
  it('records range, play-time, and signature rejections while leaving an unknown-game rejection unrecorded', () => {
    fc.assert(
      fc.property(scoreGateInputArb, (input) => {
        const result = evaluateScoreGate(input);
        if (result.ok) {
          return;
        }
        if (result.reason === 'UNKNOWN_GAME') {
          expect(result.record).toBe(false);
        } else {
          expect(result.record).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });
});
