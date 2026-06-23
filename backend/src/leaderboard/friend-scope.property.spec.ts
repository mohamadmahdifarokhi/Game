import fc from 'fast-check';
import { computeFriendScopedRanking } from './friend-scope';

/** Minimal leaderboard entry carrying a denormalized telegramId (as the real entries do). */
interface Entry {
  telegramId: number;
  achievedAt: number;
}

const telegramIdOf = (e: Entry) => e.telegramId;

/**
 * Generates a globally-ranked set of entries (already in `(score desc,
 * achievedAt asc)` order — order is irrelevant to the scoping invariants under
 * test, so any sequence is a valid global ranking), a requester telegram id,
 * and a set of contact telegram ids. Telegram ids are drawn from a small pool
 * so requester/contacts realistically overlap with the registered entries.
 */
const scenarioArb = fc
  .record({
    entries: fc.array(
      fc.record({
        telegramId: fc.integer({ min: 1, max: 12 }),
        achievedAt: fc.nat({ max: 1_000_000 }),
      }),
      { maxLength: 30 },
    ),
    requesterTelegramId: fc.integer({ min: 1, max: 12 }),
    contactTelegramIds: fc.uniqueArray(fc.integer({ min: 1, max: 12 }), {
      maxLength: 12,
    }),
  })
  .map(({ entries, requesterTelegramId, contactTelegramIds }) => ({
    entries,
    requesterTelegramId,
    // The requester is never their own contact in the persisted model.
    contactTelegramIds: contactTelegramIds.filter(
      (id) => id !== requesterTelegramId,
    ),
  }));

describe('computeFriendScopedRanking (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 25: Friend leaderboard membership and rank
  it('scopes membership to requester + registered contacts, reports the requester rank, and returns only the requester when there are no contacts', () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const { entries, requesterTelegramId, contactTelegramIds } = scenario;

        const result = computeFriendScopedRanking(entries, {
          requesterTelegramId,
          contactTelegramIds,
          telegramIdOf,
        });

        const allowed = new Set<number>(contactTelegramIds);
        allowed.add(requesterTelegramId);
        const registered = new Set(entries.map((e) => e.telegramId));

        // (Req 10.1) Every scoped entry's player belongs to {requester} ∪ contacts
        // AND is registered (has an input entry).
        for (const { entry } of result.ranking) {
          const id = entry.telegramId;
          expect(allowed.has(id)).toBe(true);
          expect(registered.has(id)).toBe(true);
        }

        // Ranks are a contiguous 1..N sequence in input order (no gaps/dupes).
        result.ranking.forEach(({ rank }, index) => {
          expect(rank).toBe(index + 1);
        });

        // (Req 10.2) The requester's reported rank equals their scoped position.
        const requesterPos = result.ranking.findIndex(
          (r) => r.entry.telegramId === requesterTelegramId,
        );
        if (requesterPos !== -1) {
          expect(result.requesterInRanking).toBe(true);
          expect(result.requesterRank).toBe(requesterPos + 1);
        } else {
          expect(result.requesterInRanking).toBe(false);
          // Sorts after every scoped scorer.
          expect(result.requesterRank).toBe(result.ranking.length + 1);
        }

        // (Req 10.3) With no platform contacts, the leaderboard contains only
        // the requester (when the requester is a registered player).
        if (contactTelegramIds.length === 0) {
          const ids = result.ranking.map((r) => r.entry.telegramId);
          if (registered.has(requesterTelegramId)) {
            expect(ids).toEqual([requesterTelegramId]);
          } else {
            expect(ids).toEqual([]);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
