import { SessionService } from './session.service';
import { verifySessionToken } from './session-token';
import type { TelegramUser } from './telegram-init-data';

interface FakePlayer {
  id: string;
  telegramId: number;
  username?: string;
  firstName?: string;
  photoUrl?: string;
}

/**
 * In-memory PlayerRepository that mirrors the unique-`telegramId` upsert
 * semantics: a second upsert for the same Telegram id resolves to the same
 * record rather than creating a new one (Req 14.3).
 */
class FakePlayerRepository {
  private byTelegramId = new Map<number, FakePlayer>();
  private nextId = 1;
  upsertCalls = 0;

  async upsertByTelegramId(
    telegramId: number,
    update: Partial<FakePlayer>,
  ): Promise<FakePlayer> {
    this.upsertCalls += 1;
    const existing = this.byTelegramId.get(telegramId);
    if (existing) {
      const merged = { ...existing, ...update, telegramId, id: existing.id };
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

const JWT_SECRET = 'test-secret';

function makeService(repo: FakePlayerRepository): SessionService {
  const config = { jwtSecret: JWT_SECRET } as never;
  return new SessionService(repo as never, config);
}

const user: TelegramUser = {
  id: 12345,
  username: 'gamer',
  first_name: 'Ada',
  photo_url: 'https://example.com/a.jpg',
};

describe('SessionService.createSessionForUser', () => {
  it('upserts a player and returns the player DTO mapped from the document', async () => {
    const repo = new FakePlayerRepository();
    const service = makeService(repo);

    const { player } = await service.createSessionForUser(user);

    expect(repo.upsertCalls).toBe(1);
    expect(player).toEqual({
      id: 'player-1',
      telegramId: 12345,
      username: 'gamer',
      firstName: 'Ada',
      photoUrl: 'https://example.com/a.jpg',
    });
  });

  it('issues a Session_Token that verifies against the configured secret', async () => {
    const repo = new FakePlayerRepository();
    const service = makeService(repo);

    const { sessionToken, player } = await service.createSessionForUser(user);

    const result = verifySessionToken(sessionToken, JWT_SECRET);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.claims.sub).toBe(player.id);
      expect(result.claims.tid).toBe(user.id);
    }
  });

  it('rejects a token verified against a different secret', async () => {
    const repo = new FakePlayerRepository();
    const service = makeService(repo);

    const { sessionToken } = await service.createSessionForUser(user);

    expect(verifySessionToken(sessionToken, 'wrong-secret').ok).toBe(false);
  });

  it('resolves a repeated auth for the same Telegram id to the one existing record', async () => {
    const repo = new FakePlayerRepository();
    const service = makeService(repo);

    const first = await service.createSessionForUser(user);
    const second = await service.createSessionForUser({
      ...user,
      username: 'renamed',
    });

    // Same identity, one record (Req 1.5, 14.3).
    expect(second.player.id).toBe(first.player.id);
    expect(second.player.telegramId).toBe(first.player.telegramId);
    // Mutable profile fields are refreshed on re-auth.
    expect(second.player.username).toBe('renamed');
  });

  it('only writes provided profile fields to the upsert', async () => {
    const repo = new FakePlayerRepository();
    const spy = jest.spyOn(repo, 'upsertByTelegramId');
    const service = makeService(repo);

    await service.createSessionForUser({ id: 999 });

    expect(spy).toHaveBeenCalledWith(999, {});
  });
});
