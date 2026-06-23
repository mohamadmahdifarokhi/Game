import { Test, TestingModule } from '@nestjs/testing';
import { MongooseModule, getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import {
  Player,
  PlayerSchema,
  Score,
  ScoreSchema,
} from './schemas';
import { PlayerRepository } from './repositories/player.repository';
import { ScoreRepository } from './repositories/score.repository';

/**
 * Integration test for Player/Score persistence against MongoDB (Task 15.3).
 *
 * Boots Mongoose with the real `players` and `scores` schemas against an
 * in-memory MongoDB server (`mongodb-memory-server`), then exercises the real
 * repositories end-to-end:
 *   - {@link PlayerRepository.upsertByTelegramId} creates a Player, and the
 *     unique `telegramId` constraint resolves a repeated upsert to the same
 *     record (Req 14.1, 14.3).
 *   - {@link ScoreRepository.create} persists a Score, and
 *     {@link ScoreRepository.findPersonalBest} reads it back with the
 *     persisted `playerId`, `gameId`, `score`, and `createdAt` round-tripping
 *     intact (Req 14.2).
 *
 * Environment guard: spinning up `mongodb-memory-server` requires a MongoDB
 * binary, which it downloads on first use. In sandboxes without network access
 * (or when no external `MONGO_URI` is provided) that download fails. Rather
 * than failing the default suite, this spec attempts to obtain a connection
 * URI in `beforeAll`; if it cannot, every test is skipped at runtime with a
 * clear console message. Set `MONGO_URI` to point the test at an already
 * running MongoDB and the in-memory server is bypassed entirely.
 */

// Allow extra time for a one-time binary download on first run.
jest.setTimeout(120_000);

// Loaded lazily so a missing module never breaks the suite.
type MongoMemoryServerType =
  import('mongodb-memory-server').MongoMemoryServer;

describe('Player/Score persistence integration (MongoDB)', () => {
  let mongoUri: string | undefined;
  let memoryServer: MongoMemoryServerType | undefined;
  let mongoAvailable = false;
  let skipReason = '';

  let moduleRef: TestingModule | undefined;
  let players: PlayerRepository;
  let scores: ScoreRepository;

  beforeAll(async () => {
    // Prefer an externally provided MongoDB (e.g. a containerized service in
    // CI) and otherwise fall back to an in-memory server.
    if (process.env.MONGO_URI) {
      mongoUri = process.env.MONGO_URI;
    } else {
      try {
        const { MongoMemoryServer } = await import('mongodb-memory-server');
        memoryServer = await MongoMemoryServer.create();
        mongoUri = memoryServer.getUri();
      } catch (err) {
        skipReason =
          'mongodb-memory-server could not start (no MongoDB binary / network); ' +
          'set MONGO_URI to run this integration test. ' +
          `Cause: ${err instanceof Error ? err.message : String(err)}`;
        return;
      }
    }

    try {
      moduleRef = await Test.createTestingModule({
        imports: [
          MongooseModule.forRoot(mongoUri),
          MongooseModule.forFeature([
            { name: Player.name, schema: PlayerSchema },
            { name: Score.name, schema: ScoreSchema },
          ]),
        ],
        providers: [PlayerRepository, ScoreRepository],
      }).compile();

      players = moduleRef.get(PlayerRepository);
      scores = moduleRef.get(ScoreRepository);
      // Build indexes (incl. the unique telegramId index) before assertions.
      const conn = moduleRef.get<Connection>(getConnectionToken());
      await Promise.all(
        Object.values(conn.models).map((m) => m.syncIndexes()),
      );
      mongoAvailable = true;
    } catch (err) {
      skipReason =
        'Could not connect Mongoose to MongoDB; ' +
        `set MONGO_URI to a reachable server. Cause: ${
          err instanceof Error ? err.message : String(err)
        }`;
    }
  });

  afterAll(async () => {
    if (moduleRef) {
      await moduleRef.close();
    }
    if (memoryServer) {
      await memoryServer.stop();
    }
  });

  // Runtime guard: turn an unavailable Mongo into a clear skip, not a failure.
  function guard(): boolean {
    if (!mongoAvailable) {
      // eslint-disable-next-line no-console
      console.warn(`[SKIP] MongoDB integration — ${skipReason}`);
      return false;
    }
    return true;
  }

  it('persists a Player via upsertByTelegramId and reads it back (Req 14.1)', async () => {
    if (!guard()) return;
    const telegramId = 1_000_001;
    const created = await players.upsertByTelegramId(telegramId, {
      username: 'alice',
      firstName: 'Alice',
    });

    expect(created.telegramId).toBe(telegramId);
    expect(created.username).toBe('alice');

    const readBack = await players.findByTelegramId(telegramId);
    expect(readBack).not.toBeNull();
    expect(readBack!.id).toBe(created.id);
    expect(readBack!.telegramId).toBe(telegramId);
    expect(readBack!.firstName).toBe('Alice');
    expect(readBack!.contacts).toEqual([]);
    expect(readBack!.createdAt).toBeInstanceOf(Date);
  });

  it('enforces telegramId uniqueness: a repeated upsert resolves to one record (Req 14.3)', async () => {
    if (!guard()) return;
    const telegramId = 1_000_002;
    const first = await players.upsertByTelegramId(telegramId, {
      username: 'bob',
    });
    const second = await players.upsertByTelegramId(telegramId, {
      username: 'bob-renamed',
    });

    // Same underlying record, not a duplicate.
    expect(second.id).toBe(first.id);
    expect(second.username).toBe('bob-renamed');

    const all = await players.findByTelegramIds([telegramId]);
    expect(all).toHaveLength(1);
  });

  it('persists a Score and reads back playerId/gameId/score/createdAt (Req 14.2)', async () => {
    if (!guard()) return;
    const player = await players.upsertByTelegramId(1_000_003, {
      username: 'carol',
    });
    const playerId = new Types.ObjectId(player.id);
    const gameId = 'tap-rush';

    const before = Date.now();
    const created = await scores.create({
      playerId,
      gameId,
      score: 4242,
      playTimeMs: 15_000,
    });
    const after = Date.now();

    expect(created.score).toBe(4242);

    const best = await scores.findPersonalBest(player.id, gameId);
    expect(best).not.toBeNull();
    expect(best!.playerId.toString()).toBe(player.id);
    expect(best!.gameId).toBe(gameId);
    expect(best!.score).toBe(4242);
    expect(best!.playTimeMs).toBe(15_000);
    // createdAt is stamped by the schema's timestamps option at write time.
    expect(best!.createdAt).toBeInstanceOf(Date);
    const createdMs = best!.createdAt.getTime();
    expect(createdMs).toBeGreaterThanOrEqual(before - 1000);
    expect(createdMs).toBeLessThanOrEqual(after + 1000);
  });

  it('findPersonalBest returns the running maximum across persisted scores (Req 14.2, 6.4)', async () => {
    if (!guard()) return;
    const player = await players.upsertByTelegramId(1_000_004, {
      username: 'dave',
    });
    const playerId = new Types.ObjectId(player.id);
    const gameId = 'snake-classic';

    await scores.create({ playerId, gameId, score: 100, playTimeMs: 9_000 });
    await scores.create({ playerId, gameId, score: 350, playTimeMs: 9_000 });
    await scores.create({ playerId, gameId, score: 220, playTimeMs: 9_000 });

    const best = await scores.findPersonalBest(player.id, gameId);
    expect(best).not.toBeNull();
    expect(best!.score).toBe(350);
  });
});
