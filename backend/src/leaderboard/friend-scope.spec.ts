import { computeFriendScopedRanking } from './friend-scope';

/** Minimal stand-in for a leaderboard entry carrying a denormalized telegramId. */
interface Entry {
  telegramId: number;
  bestScore: number;
}

/** Builds entries already sorted by the global ordering (score desc). */
const entry = (telegramId: number, bestScore: number): Entry => ({
  telegramId,
  bestScore,
});

const telegramIdOf = (e: Entry) => e.telegramId;

describe('computeFriendScopedRanking', () => {
  it('restricts membership to the requester and their platform-using contacts (Req 10.1)', () => {
    // Global ranking: 50 > 40 > 30 > 20 > 10
    const ranked = [
      entry(100, 50), // stranger
      entry(1, 40), // requester
      entry(200, 30), // stranger
      entry(2, 20), // contact
      entry(3, 10), // contact
    ];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2, 3],
      telegramIdOf,
    });

    expect(result.ranking.map((r) => r.entry.telegramId)).toEqual([1, 2, 3]);
    // No stranger leaks into the scoped board.
    expect(
      result.ranking.every((r) => [1, 2, 3].includes(r.entry.telegramId)),
    ).toBe(true);
  });

  it('reassigns 1-based ranks within the scope preserving global order', () => {
    const ranked = [
      entry(100, 99),
      entry(2, 40), // contact, globally 2nd
      entry(1, 30), // requester, globally 3rd
      entry(3, 10), // contact, globally 4th
    ];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2, 3],
      telegramIdOf,
    });

    expect(result.ranking).toEqual([
      { rank: 1, entry: entry(2, 40) },
      { rank: 2, entry: entry(1, 30) },
      { rank: 3, entry: entry(3, 10) },
    ]);
  });

  it('reports the requester rank within the friend scope (Req 10.2)', () => {
    const ranked = [entry(2, 40), entry(1, 30), entry(3, 10)];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2, 3],
      telegramIdOf,
    });

    expect(result.requesterRank).toBe(2);
    expect(result.requesterInRanking).toBe(true);
  });

  it('returns the requester alone when no contacts qualify (Req 10.3)', () => {
    const ranked = [entry(100, 99), entry(1, 30), entry(200, 5)];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [],
      telegramIdOf,
    });

    expect(result.ranking).toEqual([{ rank: 1, entry: entry(1, 30) }]);
    expect(result.requesterRank).toBe(1);
    expect(result.requesterInRanking).toBe(true);
  });

  it('excludes contacts that are not registered players (absent from ranked entries)', () => {
    // Contact 9 has no leaderboard entry -> not a member.
    const ranked = [entry(1, 30), entry(2, 20)];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2, 9],
      telegramIdOf,
    });

    expect(result.ranking.map((r) => r.entry.telegramId)).toEqual([1, 2]);
  });

  it('places the requester after scoped scorers when they have no recorded score (Req 10.2)', () => {
    // Requester (1) has no entry; two contacts do.
    const ranked = [entry(2, 40), entry(3, 20)];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2, 3],
      telegramIdOf,
    });

    expect(result.ranking.map((r) => r.entry.telegramId)).toEqual([2, 3]);
    expect(result.requesterInRanking).toBe(false);
    expect(result.requesterRank).toBe(3);
  });

  it('returns an empty ranking and rank 1 when neither requester nor contacts have scores', () => {
    const ranked = [entry(100, 50), entry(200, 10)];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2, 3],
      telegramIdOf,
    });

    expect(result.ranking).toEqual([]);
    expect(result.requesterInRanking).toBe(false);
    expect(result.requesterRank).toBe(1);
  });

  it('collapses duplicate entries for the same telegram id to the first (best) occurrence', () => {
    // Input sorted score desc: contact 2 appears twice (best first).
    const ranked = [
      entry(2, 40),
      entry(1, 35),
      entry(2, 15), // stale duplicate for the same contact
    ];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [2],
      telegramIdOf,
    });

    expect(result.ranking).toEqual([
      { rank: 1, entry: entry(2, 40) },
      { rank: 2, entry: entry(1, 35) },
    ]);
  });

  it('treats the requester as a member even if duplicated in the contacts list', () => {
    const ranked = [entry(1, 30)];

    const result = computeFriendScopedRanking(ranked, {
      requesterTelegramId: 1,
      contactTelegramIds: [1, 1],
      telegramIdOf,
    });

    expect(result.ranking).toEqual([{ rank: 1, entry: entry(1, 30) }]);
    expect(result.requesterRank).toBe(1);
  });
});
