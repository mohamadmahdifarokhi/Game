import fc from 'fast-check';
import {
  ChatScoreSubmission,
  rankChatSubmissions,
  reduceToBestPerPlayer,
} from './chat-leaderboard.logic';

/**
 * Minimal in-memory stand-in for the append-only chat score collection.
 * `recordScore` appends every accepted submission as its own row (Req 17.2) and
 * `findRanked` returns all recorded rows, mirroring how the real repository
 * never drops or collapses submissions at write time.
 */
class FakeChatScoreStore {
  private readonly rows: ChatScoreSubmission[] = [];

  recordScore(submission: ChatScoreSubmission): void {
    this.rows.push({ ...submission });
  }

  findAll(): ChatScoreSubmission[] {
    return [...this.rows];
  }

  get size(): number {
    return this.rows.length;
  }
}

/** A submission from a player identified by `playerId`. */
function submissionArb(playerId: string): fc.Arbitrary<ChatScoreSubmission> {
  return fc.record({
    playerId: fc.constant(playerId),
    score: fc.integer({ min: 0, max: 1_000_000 }),
    achievedAt: fc
      .integer({ min: 0, max: 4_000_000_000_000 })
      .map((ms) => new Date(ms)),
  });
}

/**
 * An arbitrary set of submissions from an arbitrary number of distinct players.
 * Each distinct playerId submits at least one score; some submit several so the
 * best-per-player reduction is also exercised.
 */
const distinctPlayerSubmissionsArb: fc.Arbitrary<{
  submissions: ChatScoreSubmission[];
  distinctPlayerIds: string[];
}> = fc
  .uniqueArray(fc.string({ minLength: 1, maxLength: 16 }).filter((s) => s.length > 0), {
    minLength: 1,
    maxLength: 60,
  })
  .chain((playerIds) =>
    fc
      .tuple(
        ...playerIds.map((id) =>
          fc.array(submissionArb(id), { minLength: 1, maxLength: 4 }),
        ),
      )
      .map((perPlayer) => ({
        submissions: perPlayer.flat(),
        distinctPlayerIds: playerIds,
      })),
  );

describe('chat-session unbounded participation (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 36: A chat session accepts and ranks score submissions from an arbitrary number of distinct players without dropping any submission.
  it('records every accepted submission and ranks all distinct players without dropping any', () => {
    fc.assert(
      fc.property(distinctPlayerSubmissionsArb, ({ submissions, distinctPlayerIds }) => {
        // The order of arrival should not matter for intake.
        const store = new FakeChatScoreStore();
        for (const submission of submissions) {
          store.recordScore(submission);
        }

        // No accepted submission is dropped at the storage layer: every row
        // that went in is still present (Req 17.2).
        const recorded = store.findAll();
        expect(recorded).toHaveLength(submissions.length);
        expect(store.size).toBe(submissions.length);

        // Every distinct player that submitted appears in the ranking, exactly
        // once each (best-per-player), regardless of how many players there are
        // (Req 17.1, 17.3).
        const ranked = rankChatSubmissions(recorded);
        const rankedPlayerIds = ranked.map((entry) => entry.playerId);

        expect(ranked).toHaveLength(distinctPlayerIds.length);
        expect(new Set(rankedPlayerIds).size).toBe(distinctPlayerIds.length);
        for (const id of distinctPlayerIds) {
          expect(rankedPlayerIds).toContain(id);
        }

        // The ranking ranks distinct players, not raw submissions, so its size
        // matches the distinct-player reduction of the recorded rows.
        expect(ranked).toHaveLength(reduceToBestPerPlayer(recorded).length);
      }),
      { numRuns: 100 },
    );
  });
});
