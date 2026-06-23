import fc from 'fast-check';
import { applyPersonalBest } from './score.logic';

/**
 * Property 15 (task 5.4): the personal best a player holds for a game is the
 * running maximum of their accepted scores. It advances only when a new score
 * strictly exceeds the prior best (Req 6.4); querying it returns that maximum
 * (Req 6.5). We drive {@link applyPersonalBest} as a fold over an arbitrary
 * sequence of accepted scores and assert the stored best equals
 * `Math.max(...sequence)`, and that submitting a score not exceeding the
 * current best never changes it.
 */

/**
 * Folds a sequence of accepted scores through applyPersonalBest, starting from
 * an optional prior best, returning the personal best after every submission.
 */
function foldPersonalBest(
  scores: number[],
  initialBest: number | null = null,
): { finalBest: number | null; afterEach: (number | null)[] } {
  let best = initialBest;
  const afterEach: (number | null)[] = [];
  for (const score of scores) {
    best = applyPersonalBest(best, score).personalBest;
    afterEach.push(best);
  }
  return { finalBest: best, afterEach };
}

const scoreArb = fc.integer({ min: 0, max: 1_000_000 });

describe('Personal best running maximum (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 15: Personal best is the running maximum
  it('stores a personal best equal to the maximum of the accepted score sequence', () => {
    fc.assert(
      fc.property(
        fc.array(scoreArb, { minLength: 1, maxLength: 50 }),
        (scores) => {
          const { finalBest } = foldPersonalBest(scores);
          expect(finalBest).toBe(Math.max(...scores));
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 15: Personal best is the running maximum
  it('is order-independent: the stored best equals the running maximum at every step', () => {
    fc.assert(
      fc.property(
        fc.array(scoreArb, { minLength: 1, maxLength: 50 }),
        (scores) => {
          const { afterEach } = foldPersonalBest(scores);
          for (let i = 0; i < scores.length; i++) {
            const runningMax = Math.max(...scores.slice(0, i + 1));
            expect(afterEach[i]).toBe(runningMax);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 15: Personal best is the running maximum
  it('never changes the best when submitting a score that does not exceed it', () => {
    fc.assert(
      fc.property(
        scoreArb,
        fc.integer({ min: 0, max: 1_000_000 }),
        (priorBest, delta) => {
          // A submission equal to or below the current best leaves it unchanged.
          const newScore = priorBest - delta; // <= priorBest
          const { personalBest, isNewBest } = applyPersonalBest(
            priorBest,
            newScore,
          );
          expect(personalBest).toBe(priorBest);
          expect(isNewBest).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 15: Personal best is the running maximum
  it('advances and flags a new best only when a score strictly exceeds the prior best', () => {
    fc.assert(
      fc.property(
        scoreArb,
        fc.integer({ min: 1, max: 1_000_000 }),
        (priorBest, increment) => {
          const newScore = priorBest + increment; // strictly greater
          const { personalBest, isNewBest } = applyPersonalBest(
            priorBest,
            newScore,
          );
          expect(personalBest).toBe(newScore);
          expect(isNewBest).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 15: Personal best is the running maximum
  it('with a prior best, the stored best equals the max of the prior best and the whole sequence', () => {
    fc.assert(
      fc.property(
        scoreArb,
        fc.array(scoreArb, { minLength: 0, maxLength: 50 }),
        (priorBest, scores) => {
          const { finalBest } = foldPersonalBest(scores, priorBest);
          expect(finalBest).toBe(Math.max(priorBest, ...scores));
        },
      ),
      { numRuns: 100 },
    );
  });
});
