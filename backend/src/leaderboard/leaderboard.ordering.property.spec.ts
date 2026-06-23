import fc from 'fast-check';
import {
  RankableEntry,
  compareEntries,
  rankEntries,
  computeRequesterStanding,
} from './leaderboard.logic';

/**
 * Generates an arbitrary leaderboard entry. Scores and timestamps are drawn
 * from small-ish ranges so ties (equal scores / equal achievedAt) occur often
 * enough to exercise the ordering's secondary keys. playerIds come from a
 * bounded pool so the requester realistically appears among the entries.
 */
const entryArb: fc.Arbitrary<RankableEntry> = fc.record({
  playerId: fc.integer({ min: 1, max: 20 }).map((n) => `p${n}`),
  telegramId: fc.integer({ min: 1, max: 20 }),
  score: fc.integer({ min: 0, max: 50 }),
  achievedAt: fc
    .integer({ min: 0, max: 10_000_000 })
    .map((ms) => new Date(ms)),
  username: fc.option(fc.string({ maxLength: 12 }), { nil: undefined }),
});

/**
 * A set of entries with unique playerIds — leaderboard entries are keyed per
 * player, so a single player never appears twice in one ranking.
 */
const entriesArb = fc.uniqueArray(entryArb, {
  selector: (e) => e.playerId,
  maxLength: 20,
});

describe('Leaderboard global ordering and requester rank (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 22: Global leaderboard ordering and requester rank
  it('sorts entries by score descending and returns the requester rank equal to its 1-based position in the complete ordering', () => {
    fc.assert(
      fc.property(
        entriesArb,
        fc.integer({ min: 1, max: 20 }).map((n) => `p${n}`),
        (entries, requesterPlayerId) => {
          const ranked = rankEntries(entries);

          // Same multiset of entries — ranking neither drops nor invents rows.
          expect(ranked.length).toBe(entries.length);

          // (Req 9.1) Scores are non-increasing across the ordering.
          for (let i = 1; i < ranked.length; i++) {
            expect(ranked[i - 1].score).toBeGreaterThanOrEqual(
              ranked[i].score,
            );
          }

          // (Req 9.2, 9.3) Ranks are a contiguous 1..N sequence matching the
          // entry's position in the complete ordering.
          ranked.forEach((entry, index) => {
            expect(entry.rank).toBe(index + 1);
          });

          // (Req 9.2) The requester's reported rank equals its position within
          // the complete ordering (or null when it has no qualifying entry).
          const standing = computeRequesterStanding(ranked, requesterPlayerId);
          const pos = ranked.findIndex(
            (e) => e.playerId === requesterPlayerId,
          );
          if (pos === -1) {
            expect(standing).toBeNull();
          } else {
            expect(standing).not.toBeNull();
            expect(standing!.rank).toBe(pos + 1);
            expect(standing!.score).toBe(ranked[pos].score);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 22: Global leaderboard ordering and requester rank
  it('orders adjacent entries consistently with the total ordering relation', () => {
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const ranked = rankEntries(entries);
        for (let i = 1; i < ranked.length; i++) {
          // Each pair is ordered (<= 0) by the comparator that defines the
          // complete ordering used to assign ranks (Req 9.1).
          expect(compareEntries(ranked[i - 1], ranked[i])).toBeLessThanOrEqual(
            0,
          );
        }
      }),
      { numRuns: 100 },
    );
  });
});
