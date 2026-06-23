import fc from 'fast-check';
import type { LeaderboardRange } from '@tmg/shared-types';
import { isWithinRange, rangeBucket } from './leaderboard.logic';

/** Dates spanning a few years around the epoch and around "now" in ms. */
const dateArb = fc
  .integer({ min: 0, max: 4_000_000_000_000 })
  .map((ms) => new Date(ms));

const rangeArb: fc.Arbitrary<LeaderboardRange> = fc.constantFrom(
  'daily',
  'weekly',
  'alltime',
);

describe('Leaderboard time-range filtering (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 24: Leaderboard time-range filtering
  it('treats an entry as within range exactly when it shares the range bucket of now (all-time is unbounded)', () => {
    fc.assert(
      fc.property(rangeArb, dateArb, dateArb, (range, achievedAt, now) => {
        const within = isWithinRange(range, achievedAt, now);

        if (range === 'alltime') {
          // (Req 9.4) All-time imposes no bound — every entry qualifies.
          expect(within).toBe(true);
        } else {
          // (Req 9.4) A daily/weekly entry qualifies iff it falls in the same
          // calendar window (bucket) as now.
          const sameBucket =
            rangeBucket(range, achievedAt) === rangeBucket(range, now);
          expect(within).toBe(sameBucket);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 24: Leaderboard time-range filtering
  it('always considers an entry within its own window for every range', () => {
    fc.assert(
      fc.property(rangeArb, dateArb, (range, date) => {
        // (Req 9.4) An entry is within the window anchored at its own
        // achievement time for daily, weekly, and all-time alike.
        expect(isWithinRange(range, date, date)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 24: Leaderboard time-range filtering
  it('confines a daily entry within range to the same UTC calendar day as now', () => {
    fc.assert(
      fc.property(dateArb, dateArb, (achievedAt, now) => {
        if (isWithinRange('daily', achievedAt, now)) {
          expect(achievedAt.getUTCFullYear()).toBe(now.getUTCFullYear());
          expect(achievedAt.getUTCMonth()).toBe(now.getUTCMonth());
          expect(achievedAt.getUTCDate()).toBe(now.getUTCDate());
        }
      }),
      { numRuns: 100 },
    );
  });
});
