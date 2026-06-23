import fc from 'fast-check';
import { mergeBest, BestCandidate } from './leaderboard.logic';

/**
 * Property test for conflict-free concurrent leaderboard updates (Req 18.3,
 * task 17.7). Concurrent score submissions that target the same
 * `(player, bucket)` entry are modeled as a sequence of {@link BestCandidate}s
 * arriving in an arbitrary order. The repository persists the winner via atomic
 * conditional upserts whose decision is the pure, commutative/associative
 * {@link mergeBest}. This test asserts that folding the submissions in ANY
 * order — i.e. every permutation of arrival — converges to the same winning
 * entry as applying them serially, so no update is lost or double-counted.
 */

/** A single concurrent submission targeting one (player, bucket) entry. */
interface Submission extends BestCandidate {
  /** The (player, bucket) key this submission targets. */
  key: string;
}

const submissionArb: fc.Arbitrary<Submission> = fc.record({
  // Small key domain so multiple submissions collide on the same entry, which
  // is exactly where lost/double-counted updates would surface.
  key: fc.integer({ min: 1, max: 4 }).map((n) => `pb${n}`),
  // Small score range => frequent score ties (where earliest achievedAt wins).
  bestScore: fc.integer({ min: 0, max: 5 }),
  achievedAt: fc.integer({ min: 0, max: 1_000 }).map((ms) => new Date(ms)),
});

const submissionsArb = fc.array(submissionArb, { minLength: 1, maxLength: 20 });

/** Strips the routing key, leaving the comparable best-score candidate. */
const toCandidate = (s: Submission): BestCandidate => ({
  bestScore: s.bestScore,
  achievedAt: s.achievedAt,
});

/**
 * Folds a list of submissions per (player, bucket) using mergeBest, returning a
 * map of key -> winning candidate. This mirrors how the leaderboard converges a
 * batch of concurrent writes for distinct entries.
 */
function fold(submissions: readonly Submission[]): Map<string, BestCandidate> {
  const result = new Map<string, BestCandidate>();
  for (const s of submissions) {
    const existing = result.get(s.key);
    result.set(s.key, mergeBest(existing, toCandidate(s)));
  }
  return result;
}

/** Deterministic, order-independent expected winner for one entry's submissions. */
function expectedWinner(group: readonly Submission[]): BestCandidate {
  const maxScore = Math.max(...group.map((s) => s.bestScore));
  const earliestAtMax = Math.min(
    ...group
      .filter((s) => s.bestScore === maxScore)
      .map((s) => s.achievedAt.getTime()),
  );
  return { bestScore: maxScore, achievedAt: new Date(earliestAtMax) };
}

/** A Fisher–Yates shuffle driven by fast-check so permutations are reproducible. */
function permute<T>(items: readonly T[], swaps: readonly number[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = swaps[i] !== undefined ? swaps[i] % (i + 1) : i;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const sameWinner = (a: BestCandidate, b: BestCandidate): boolean =>
  a.bestScore === b.bestScore &&
  a.achievedAt.getTime() === b.achievedAt.getTime();

describe('Concurrent leaderboard integrity (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 38: Concurrent score submissions to one leaderboard produce a final ranking equal to applying them serially.
  it('converges to the serial winner regardless of submission arrival order', () => {
    fc.assert(
      fc.property(
        submissionsArb,
        // Swap indices to derive arbitrary permutations (concurrent orderings).
        fc.array(fc.nat(), { minLength: 20, maxLength: 20 }),
        fc.array(fc.nat(), { minLength: 20, maxLength: 20 }),
        (submissions, swapsA, swapsB) => {
          // The reference outcome: deterministic max-score / earliest-at-max
          // winner per (player, bucket), independent of any ordering.
          const keys = new Set(submissions.map((s) => s.key));
          const reference = new Map<string, BestCandidate>();
          for (const key of keys) {
            reference.set(
              key,
              expectedWinner(submissions.filter((s) => s.key === key)),
            );
          }

          // Fold the submissions in three different arrival orders.
          const serial = fold(submissions);
          const orderA = fold(permute(submissions, swapsA));
          const orderB = fold(permute(submissions, swapsB));

          expect(serial.size).toBe(keys.size);

          for (const key of keys) {
            const ref = reference.get(key)!;
            // (Req 18.3) Every arrival order yields the analytic winner: the
            // max score with the earliest achievement at that score. No update
            // is lost (winner is reachable) or double-counted (idempotent max).
            expect(sameWinner(serial.get(key)!, ref)).toBe(true);
            expect(sameWinner(orderA.get(key)!, ref)).toBe(true);
            expect(sameWinner(orderB.get(key)!, ref)).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 38: Concurrent score submissions to one leaderboard produce a final ranking equal to applying them serially.
  it('is idempotent: replaying an already-merged submission never changes the winner', () => {
    fc.assert(
      fc.property(submissionsArb, (submissions) => {
        const once = fold(submissions);
        // Re-applying every submission a second time (a duplicate delivery, the
        // classic double-count hazard) must not move any winner (Req 18.3).
        const replayed = fold([...submissions, ...submissions]);

        const keys = new Set(submissions.map((s) => s.key));
        for (const key of keys) {
          expect(sameWinner(replayed.get(key)!, once.get(key)!)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
