import fc from 'fast-check';
import { RankableEntry, rankEntries } from './leaderboard.logic';

/**
 * Generates entries with a deliberately small score domain so equal-score
 * groups (the case tie-breaking governs) are common. achievedAt is drawn from
 * a modest range so earlier/later distinctions arise within those groups.
 */
const entryArb: fc.Arbitrary<RankableEntry> = fc.record({
  playerId: fc.integer({ min: 1, max: 30 }).map((n) => `p${n}`),
  telegramId: fc.integer({ min: 1, max: 30 }),
  // Tiny score range => frequent ties.
  score: fc.integer({ min: 0, max: 3 }),
  achievedAt: fc.integer({ min: 0, max: 1_000 }).map((ms) => new Date(ms)),
});

const entriesArb = fc.uniqueArray(entryArb, {
  selector: (e) => e.playerId,
  minLength: 2,
  maxLength: 25,
});

describe('Leaderboard tie-breaking by earliest achievement (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 23: Leaderboard tie-breaking by earliest achievement
  it('ranks the earlier achievedAt ahead among players sharing the same score', () => {
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const ranked = rankEntries(entries);

        for (let i = 0; i < ranked.length; i++) {
          for (let j = i + 1; j < ranked.length; j++) {
            const earlier = ranked[i];
            const later = ranked[j];
            // (Req 9.5) Within an equal-score group, anyone ranked ahead must
            // have an achievedAt no later than those ranked behind them.
            if (earlier.score === later.score) {
              expect(earlier.achievedAt.getTime()).toBeLessThanOrEqual(
                later.achievedAt.getTime(),
              );
            }
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 23: Leaderboard tie-breaking by earliest achievement
  it('gives the strictly-earlier achiever the smaller (higher) rank when scores tie', () => {
    fc.assert(
      fc.property(entriesArb, (entries) => {
        const ranked = rankEntries(entries);
        const rankByPlayer = new Map(
          ranked.map((e) => [e.playerId, e.rank]),
        );

        for (let i = 0; i < entries.length; i++) {
          for (let j = 0; j < entries.length; j++) {
            const a = entries[i];
            const b = entries[j];
            // (Req 9.5) Equal score, a achieved strictly earlier than b =>
            // a receives the smaller rank.
            if (
              a.score === b.score &&
              a.achievedAt.getTime() < b.achievedAt.getTime()
            ) {
              expect(rankByPlayer.get(a.playerId)!).toBeLessThan(
                rankByPlayer.get(b.playerId)!,
              );
            }
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
