import fc from 'fast-check';
import { SessionService } from './session.service';
import type { TelegramUser } from './telegram-init-data';

/**
 * Property-based test for player identity uniqueness (Req 1.5, 14.3).
 *
 * Drives {@link SessionService.createSessionForUser} repeatedly with the same
 * Telegram user id (and arbitrarily varying profile fields) against an
 * in-memory PlayerRepository that mirrors the unique-`telegramId` upsert
 * semantics: a second upsert for the same id resolves to the same record. The
 * property asserts that across any such sequence exactly one Player record
 * exists for that id and the issued player identity is stable.
 */

interface FakePlayer {
  id: string;
  telegramId: number;
  username?: string;
  firstName?: string;
  photoUrl?: string;
}

/**
 * In-memory PlayerRepository mirroring the unique-`telegramId` upsert
 * contract: the first upsert for a Telegram id inserts a new record; every
 * subsequent upsert for that same id resolves to (and updates) the existing
 * record, never creating a second one (Req 14.3).
 */
class FakePlayerRepository {
  readonly byTelegramId = new Map<number, FakePlayer>();
  private nextId = 1;

  async upsertByTelegramId(
    telegramId: number,
    update: Partial<FakePlayer>,
  ): Promise<FakePlayer> {
    const existing = this.byTelegramId.get(telegramId);
    if (existing) {
      const merged: FakePlayer = {
        ...existing,
        ...update,
        telegramId,
        id: existing.id,
      };
      this.byTelegramId.set(telegramId, merged);
      return merged;
    }
    const created: FakePlayer = {
      ...update,
      telegramId,
      id: `player-${this.nextId++}`,
    };
    this.byTelegramId.set(telegramId, created);
    return created;
  }
}

function makeService(repo: FakePlayerRepository): SessionService {
  const config = { jwtSecret: 'test-secret' } as never;
  return new SessionService(repo as never, config);
}

// A bounded telegram id; integers comfortably within JS safe range.
const telegramId = fc.integer({ min: 1, max: 9_999_999_999 });

// An arbitrary profile variant for the same user across re-authentications.
const profileVariant = fc.record(
  {
    username: fc.option(fc.string({ maxLength: 16 }), { nil: undefined }),
    first_name: fc.option(fc.string({ maxLength: 16 }), { nil: undefined }),
    photo_url: fc.option(fc.webUrl(), { nil: undefined }),
  },
  { requiredKeys: [] },
);

describe('Player identity uniqueness (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 3: Player identity is unique per Telegram id.
  it('keeps exactly one stable Player record across repeated authentications for the same Telegram id', async () => {
    await fc.assert(
      fc.asyncProperty(
        telegramId,
        fc.array(profileVariant, { minLength: 1, maxLength: 12 }),
        async (id, variants) => {
          const repo = new FakePlayerRepository();
          const service = makeService(repo);

          const ids = new Set<string>();
          const telegramIds = new Set<number>();

          for (const variant of variants) {
            const user: TelegramUser = { id, ...variant };
            const { player } = await service.createSessionForUser(user);
            ids.add(player.id);
            telegramIds.add(player.telegramId);
          }

          // Exactly one Player record exists, keyed by the Telegram id.
          expect(repo.byTelegramId.size).toBe(1);
          expect(repo.byTelegramId.has(id)).toBe(true);

          // The identity returned to callers is stable across the sequence:
          // one player id, one telegram id, both matching the input id.
          expect(ids.size).toBe(1);
          expect(telegramIds.size).toBe(1);
          expect([...telegramIds][0]).toBe(id);
        },
      ),
      { numRuns: 100 },
    );
  });
});
