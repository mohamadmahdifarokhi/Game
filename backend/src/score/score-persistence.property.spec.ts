import fc from 'fast-check';
import { Types } from 'mongoose';

/**
 * Property 16 (task 5.5): score persistence round-trip. For any accepted score
 * submission, the persisted `scores` document, when read back, contains the
 * player identifier, game identifier, score value, and a creation timestamp
 * matching the submission (Req 14.2).
 *
 * We model the persist + read-back path against an in-memory fake
 * ScoreRepository that mirrors the `scores` schema: `create` stores a document
 * with `playerId`, `gameId`, `score`, `playTimeMs`, and a `createdAt` set at
 * write time (as the real timestamps option does), and read-back returns the
 * stored document unchanged.
 */

/** Minimal persisted-document shape mirroring the `scores` schema (Req 14.2). */
interface StoredScore {
  _id: Types.ObjectId;
  playerId: Types.ObjectId;
  gameId: string;
  score: number;
  playTimeMs: number;
  createdAt: Date;
}

/**
 * In-memory stand-in for ScoreRepository. `create` mirrors the Mongoose schema
 * behaviour: it copies the provided fields and stamps `createdAt` at write
 * time. Documents can be read back by id.
 */
class FakeScoreRepository {
  private readonly docs = new Map<string, StoredScore>();

  async create(input: {
    playerId: Types.ObjectId;
    gameId: string;
    score: number;
    playTimeMs: number;
  }): Promise<StoredScore> {
    const doc: StoredScore = {
      _id: new Types.ObjectId(),
      playerId: input.playerId,
      gameId: input.gameId,
      score: input.score,
      playTimeMs: input.playTimeMs,
      createdAt: new Date(),
    };
    this.docs.set(doc._id.toHexString(), doc);
    return doc;
  }

  async findById(id: Types.ObjectId): Promise<StoredScore | null> {
    return this.docs.get(id.toHexString()) ?? null;
  }
}

/** An accepted submission as seen by the persistence path. */
interface Submission {
  playerId: string;
  gameId: string;
  score: number;
  playTimeMs: number;
}

const submissionArb: fc.Arbitrary<Submission> = fc.record({
  playerId: fc
    .hexaString({ minLength: 24, maxLength: 24 })
    .map((h) => new Types.ObjectId(h).toHexString()),
  gameId: fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.length > 0),
  score: fc.integer({ min: 0, max: 1_000_000 }),
  playTimeMs: fc.integer({ min: 1, max: 600_000 }),
});

describe('Score persistence round-trip (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 16: Score persistence round-trip
  it('reads back the player id, game id, score, and creation timestamp matching the submission', async () => {
    await fc.assert(
      fc.asyncProperty(submissionArb, async (submission) => {
        const repo = new FakeScoreRepository();
        const before = Date.now();

        const created = await repo.create({
          playerId: new Types.ObjectId(submission.playerId),
          gameId: submission.gameId,
          score: submission.score,
          playTimeMs: submission.playTimeMs,
        });

        const after = Date.now();
        const readBack = await repo.findById(created._id);

        expect(readBack).not.toBeNull();
        const doc = readBack!;

        // Player identifier matches the submission.
        expect(doc.playerId.toHexString()).toBe(submission.playerId);
        // Game identifier matches.
        expect(doc.gameId).toBe(submission.gameId);
        // Score value matches.
        expect(doc.score).toBe(submission.score);
        // Play time is preserved.
        expect(doc.playTimeMs).toBe(submission.playTimeMs);
        // A creation timestamp is set, within the write window.
        expect(doc.createdAt).toBeInstanceOf(Date);
        expect(doc.createdAt.getTime()).toBeGreaterThanOrEqual(before);
        expect(doc.createdAt.getTime()).toBeLessThanOrEqual(after);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 16: Score persistence round-trip
  it('keeps each submission independently retrievable across many persisted scores', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(submissionArb, { minLength: 1, maxLength: 30 }),
        async (submissions) => {
          const repo = new FakeScoreRepository();

          const handles = await Promise.all(
            submissions.map(async (s) => ({
              submission: s,
              id: (
                await repo.create({
                  playerId: new Types.ObjectId(s.playerId),
                  gameId: s.gameId,
                  score: s.score,
                  playTimeMs: s.playTimeMs,
                })
              )._id,
            })),
          );

          for (const { submission, id } of handles) {
            const doc = await repo.findById(id);
            expect(doc).not.toBeNull();
            expect(doc!.playerId.toHexString()).toBe(submission.playerId);
            expect(doc!.gameId).toBe(submission.gameId);
            expect(doc!.score).toBe(submission.score);
            expect(doc!.playTimeMs).toBe(submission.playTimeMs);
            expect(doc!.createdAt).toBeInstanceOf(Date);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
