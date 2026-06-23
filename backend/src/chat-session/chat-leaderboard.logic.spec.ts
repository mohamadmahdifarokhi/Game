import {
  ChatScoreSubmission,
  DEFAULT_PAGE_LIMIT,
  buildChatLeaderboard,
  compareChatEntries,
  rankChatSubmissions,
  reduceToBestPerPlayer,
} from './chat-leaderboard.logic';

/** Builds a submission with sensible defaults for terse fixtures. */
function sub(
  playerId: string,
  score: number,
  achievedAtMs: number,
): ChatScoreSubmission {
  return { playerId, score, achievedAt: new Date(achievedAtMs) };
}

describe('chat-leaderboard.logic', () => {
  describe('reduceToBestPerPlayer', () => {
    it('keeps one entry per distinct player', () => {
      const reduced = reduceToBestPerPlayer([
        sub('a', 10, 1),
        sub('a', 30, 2),
        sub('b', 20, 3),
      ]);
      expect(reduced).toHaveLength(2);
      const a = reduced.find((e) => e.playerId === 'a');
      expect(a?.score).toBe(30);
    });

    it('keeps the highest score for a player', () => {
      const reduced = reduceToBestPerPlayer([
        sub('a', 5, 1),
        sub('a', 50, 2),
        sub('a', 25, 3),
      ]);
      expect(reduced).toHaveLength(1);
      expect(reduced[0].score).toBe(50);
    });

    it('breaks score ties by the earliest achievement', () => {
      const reduced = reduceToBestPerPlayer([
        sub('a', 10, 200),
        sub('a', 10, 100),
      ]);
      expect(reduced[0].achievedAt.getTime()).toBe(100);
    });
  });

  describe('compareChatEntries', () => {
    it('orders by score descending', () => {
      expect(compareChatEntries(sub('a', 20, 1), sub('b', 10, 1))).toBeLessThan(
        0,
      );
    });

    it('breaks score ties by achievedAt ascending', () => {
      expect(
        compareChatEntries(sub('a', 10, 100), sub('b', 10, 200)),
      ).toBeLessThan(0);
    });
  });

  describe('rankChatSubmissions', () => {
    it('ranks distinct players by best score with 1-based ranks', () => {
      const ranked = rankChatSubmissions([
        sub('a', 10, 1),
        sub('b', 30, 2),
        sub('a', 25, 3),
        sub('c', 20, 4),
      ]);
      expect(ranked.map((e) => e.playerId)).toEqual(['b', 'a', 'c']);
      expect(ranked.map((e) => e.rank)).toEqual([1, 2, 3]);
      expect(ranked[1].score).toBe(25); // a's best
    });
  });

  describe('buildChatLeaderboard', () => {
    const submissions: ChatScoreSubmission[] = [
      sub('a', 50, 1),
      sub('b', 40, 2),
      sub('c', 30, 3),
      sub('d', 20, 4),
      sub('e', 10, 5),
    ];

    it('returns the full ranking when no pagination requested', () => {
      const page = buildChatLeaderboard(submissions);
      expect(page.total).toBe(5);
      expect(page.offset).toBe(0);
      expect(page.limit).toBe(DEFAULT_PAGE_LIMIT);
      expect(page.entries.map((e) => e.playerId)).toEqual([
        'a',
        'b',
        'c',
        'd',
        'e',
      ]);
    });

    it('paginates without gaps or duplicates across pages', () => {
      const page1 = buildChatLeaderboard(submissions, { offset: 0, limit: 2 });
      const page2 = buildChatLeaderboard(submissions, { offset: 2, limit: 2 });
      const page3 = buildChatLeaderboard(submissions, { offset: 4, limit: 2 });

      const seen = [
        ...page1.entries,
        ...page2.entries,
        ...page3.entries,
      ].map((e) => e.playerId);
      expect(seen).toEqual(['a', 'b', 'c', 'd', 'e']);
      // ranks remain global, not per-page
      expect(page2.entries.map((e) => e.rank)).toEqual([3, 4]);
    });

    it('reports the requester rank within the whole session', () => {
      const page = buildChatLeaderboard(submissions, {
        offset: 0,
        limit: 1,
        requesterPlayerId: 'd',
      });
      expect(page.requesterRank).toBe(4);
      expect(page.requesterEntry?.playerId).toBe('d');
      // 'd' is not in the first page but its rank is still reported
      expect(page.entries.map((e) => e.playerId)).toEqual(['a']);
    });

    it('returns null requester rank for a player with no submission', () => {
      const page = buildChatLeaderboard(submissions, {
        requesterPlayerId: 'zzz',
      });
      expect(page.requesterRank).toBeNull();
      expect(page.requesterEntry).toBeNull();
    });

    it('handles an empty session', () => {
      const page = buildChatLeaderboard([], { requesterPlayerId: 'a' });
      expect(page.total).toBe(0);
      expect(page.entries).toEqual([]);
      expect(page.requesterRank).toBeNull();
    });

    it('clamps negative offset/limit to zero', () => {
      const page = buildChatLeaderboard(submissions, {
        offset: -5,
        limit: -3,
      });
      expect(page.offset).toBe(0);
      expect(page.limit).toBe(0);
      expect(page.entries).toEqual([]);
    });
  });
});
