import fc from 'fast-check';
import {
  ChatRankedEntry,
  ChatScoreSubmission,
  buildChatLeaderboard,
  rankChatSubmissions,
} from './chat-leaderboard.logic';

/** A submission with an arbitrary player, score, and achievement time. */
const submissionArb: fc.Arbitrary<ChatScoreSubmission> = fc.record({
  playerId: fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.length > 0),
  score: fc.integer({ min: 0, max: 1_000_000 }),
  achievedAt: fc
    .integer({ min: 0, max: 4_000_000_000_000 })
    .map((ms) => new Date(ms)),
});

/** An arbitrary set of submissions (players may repeat, scores/times may tie). */
const submissionsArb: fc.Arbitrary<ChatScoreSubmission[]> = fc.array(
  submissionArb,
  { minLength: 0, maxLength: 80 },
);

/** Asserts the ranking is a valid total order by (score desc, achievedAt asc). */
function assertOrdered(ranked: ChatRankedEntry[]): void {
  for (let i = 1; i < ranked.length; i += 1) {
    const prev = ranked[i - 1];
    const curr = ranked[i];
    // score descending
    expect(prev.score).toBeGreaterThanOrEqual(curr.score);
    if (prev.score === curr.score) {
      // tie broken by achievedAt ascending
      expect(prev.achievedAt.getTime()).toBeLessThanOrEqual(
        curr.achievedAt.getTime(),
      );
    }
    // ranks are dense and 1-based
    expect(prev.rank).toBe(i);
    expect(curr.rank).toBe(i + 1);
  }
  if (ranked.length > 0) {
    expect(ranked[0].rank).toBe(1);
  }
}

describe('chat-scoped ranking and pagination (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 37: Chat-scoped rankings are correctly ordered, paginated without gaps or duplicates, and report the requester rank.
  it('orders by (score desc, achievedAt asc) over best-per-player', () => {
    fc.assert(
      fc.property(submissionsArb, (submissions) => {
        const ranked = rankChatSubmissions(submissions);
        assertOrdered(ranked);

        // One entry per distinct player.
        const ids = ranked.map((e) => e.playerId);
        expect(new Set(ids).size).toBe(ids.length);
        const distinct = new Set(submissions.map((s) => s.playerId));
        expect(ranked).toHaveLength(distinct.size);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 37: Chat-scoped rankings are correctly ordered, paginated without gaps or duplicates, and report the requester rank.
  it('paginates with no gaps or duplicates, reproducing the full ordering', () => {
    fc.assert(
      fc.property(
        submissionsArb,
        fc.integer({ min: 1, max: 25 }),
        (submissions, pageSize) => {
          const full = rankChatSubmissions(submissions);

          // Walk every consecutive page and concatenate the entries.
          const collected: ChatRankedEntry[] = [];
          for (let offset = 0; offset < full.length; offset += pageSize) {
            const page = buildChatLeaderboard(submissions, {
              offset,
              limit: pageSize,
            });

            // Page metadata is faithful to the request.
            expect(page.offset).toBe(offset);
            expect(page.limit).toBe(pageSize);
            expect(page.total).toBe(full.length);
            // A page holds at most `limit` entries.
            expect(page.entries.length).toBeLessThanOrEqual(pageSize);

            collected.push(...page.entries);
          }

          // Concatenated pages reproduce the complete ordering exactly: same
          // length (no gaps, no duplicates) and identical entry-by-entry.
          expect(collected).toHaveLength(full.length);
          expect(collected.map((e) => e.playerId)).toEqual(
            full.map((e) => e.playerId),
          );
          expect(collected.map((e) => e.rank)).toEqual(full.map((e) => e.rank));
          // Ranks across the concatenation are strictly sequential.
          collected.forEach((entry, index) => {
            expect(entry.rank).toBe(index + 1);
          });
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 37: Chat-scoped rankings are correctly ordered, paginated without gaps or duplicates, and report the requester rank.
  it('reports requesterRank as the requester position in the complete ordering, or null when absent', () => {
    fc.assert(
      fc.property(
        submissionsArb,
        fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.length > 0),
        fc.nat({ max: 100 }),
        fc.integer({ min: 0, max: 25 }),
        (submissions, requesterPlayerId, offset, limit) => {
          const page = buildChatLeaderboard(submissions, {
            offset,
            limit,
            requesterPlayerId,
          });

          const full = rankChatSubmissions(submissions);
          const position = full.findIndex(
            (e) => e.playerId === requesterPlayerId,
          );

          if (position === -1) {
            // Requester has no submission: rank/entry are null (Req 17.4).
            expect(page.requesterRank).toBeNull();
            expect(page.requesterEntry).toBeNull();
          } else {
            // requesterRank equals the 1-based position in the complete
            // ordering, independent of which page the requester falls on.
            expect(page.requesterRank).toBe(position + 1);
            expect(page.requesterEntry?.playerId).toBe(requesterPlayerId);
            expect(page.requesterEntry?.rank).toBe(position + 1);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
