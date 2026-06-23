import fc from 'fast-check';
import { generateJoinRef } from './match.logic';
import { MatchService } from './match.service';
import type { MultiplayerSessionRepository } from '../database';
import type { ScoreService } from '../score';

/**
 * Property-based test for unique multiplayer session join references
 * (Req 7.1, Property 18).
 *
 * Two complementary checks:
 *  1. {@link generateJoinRef} yields distinct tokens across many generations.
 *  2. {@link MatchService.createSession}, backed by an in-memory fake
 *     MultiplayerSessionRepository that mirrors the unique-`joinRef` index,
 *     produces a distinct `sessionId` + `joinRef` per create request, and each
 *     `joinRef` resolves via `findByJoinRef` to exactly its originating
 *     session.
 */

interface FakeSessionDoc {
  id: string;
  joinRef: string;
  gameId: string;
  maxPlayers: number;
  state: string;
  participants: { playerId: unknown; status: string }[];
}

/** Raised by the fake repo to mimic a Mongo duplicate-key (11000) error. */
class FakeDuplicateKeyError extends Error {
  readonly code = 11000;
}

/**
 * In-memory MultiplayerSessionRepository mirroring the unique-`joinRef`
 * contract (Req 7.1): a `create` whose `joinRef` already exists rejects with a
 * duplicate-key error; `findByJoinRef` resolves the single owning session.
 */
class FakeMultiplayerSessionRepository {
  readonly byJoinRef = new Map<string, FakeSessionDoc>();
  private nextId = 1;

  async create(session: {
    joinRef: string;
    gameId: string;
    maxPlayers: number;
    state: string;
    participants: { playerId: unknown; status: string }[];
  }): Promise<FakeSessionDoc> {
    if (this.byJoinRef.has(session.joinRef)) {
      throw new FakeDuplicateKeyError('duplicate joinRef');
    }
    const doc: FakeSessionDoc = {
      id: `session-${this.nextId++}`,
      joinRef: session.joinRef,
      gameId: session.gameId,
      maxPlayers: session.maxPlayers,
      state: session.state,
      participants: session.participants,
    };
    this.byJoinRef.set(doc.joinRef, doc);
    return doc;
  }

  async save(doc: FakeSessionDoc): Promise<FakeSessionDoc> {
    return doc;
  }

  async findByJoinRef(joinRef: string): Promise<FakeSessionDoc | null> {
    return this.byJoinRef.get(joinRef) ?? null;
  }
}

// A valid 24-hex-char ObjectId string for the host player.
const objectIdHex = fc
  .hexaString({ minLength: 24, maxLength: 24 })
  .map((s) => s.padEnd(24, '0').slice(0, 24));

const createRequest = fc.record({
  hostPlayerId: objectIdHex,
  gameId: fc.string({ minLength: 1, maxLength: 24 }),
  maxPlayers: fc.integer({ min: 2, max: 8 }),
});

describe('Multiplayer session join-reference uniqueness (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 18: Multiplayer session creation yields a unique join reference
  // **Validates: Requirements 7.1**
  it('generateJoinRef yields distinct tokens across many generations', () => {
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 500 }), (count) => {
        const refs = new Set<string>();
        for (let i = 0; i < count; i += 1) {
          refs.add(generateJoinRef());
        }
        expect(refs.size).toBe(count);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 18: Multiplayer session creation yields a unique join reference
  // **Validates: Requirements 7.1**
  it('createSession produces a distinct sessionId + joinRef per request, each resolving to its originating session', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(createRequest, { minLength: 1, maxLength: 25 }),
        async (requests) => {
          const repo = new FakeMultiplayerSessionRepository();
          // createSession never invokes the Score Service, so a stub whose
          // submitScore is never called satisfies the 2-arg constructor.
          const scoreServiceStub = {
            submitScore: async () => ({
              recorded: true,
              personalBest: 0,
              isNewBest: false,
            }),
          } as unknown as ScoreService;
          const service = new MatchService(
            repo as unknown as MultiplayerSessionRepository,
            scoreServiceStub,
          );

          const sessionIds = new Set<string>();
          const joinRefs = new Set<string>();
          const results: { sessionId: string; joinRef: string }[] = [];

          for (const req of requests) {
            const result = await service.createSession(req);
            sessionIds.add(result.sessionId);
            joinRefs.add(result.joinRef);
            results.push(result);
          }

          // Every sessionId and joinRef is distinct across all creates.
          expect(sessionIds.size).toBe(requests.length);
          expect(joinRefs.size).toBe(requests.length);

          // Each joinRef resolves to exactly its originating session.
          for (const { sessionId, joinRef } of results) {
            const resolved = await service.findByJoinRef(joinRef);
            expect(resolved).not.toBeNull();
            expect(resolved?.id).toBe(sessionId);
            expect(resolved?.joinRef).toBe(joinRef);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
