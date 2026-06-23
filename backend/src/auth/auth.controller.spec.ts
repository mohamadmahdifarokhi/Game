import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { AuthResponse } from '@tmg/shared-types';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { FriendsService, FriendsSyncResult } from './friends.service';
import type { ConfigService } from '../config';
import type { TelegramAuthDto } from './dto/telegram-auth.dto';
import type { VerifiedInitData } from './telegram-init-data';

/**
 * Unit tests for the `POST /auth/telegram` initData intake (Req 1.1).
 *
 * These verify the controller's intake contract end-to-end at the unit level:
 * it receives `{ initData }`, parses/validates it via {@link AuthService}, and
 * either returns `{ sessionToken, player }` (via {@link SessionService}) or
 * surfaces the expected error shapes. `AuthService` and `SessionService` are
 * faked so the test isolates the controller's request-handling logic.
 */

/** A captured call to the faked AuthService.validateInitData. */
type ValidateImpl = (initData: string) => VerifiedInitData;

class FakeAuthService {
  validateImpl: ValidateImpl = () => ({
    ok: true,
    authDate: 0,
    user: { id: 1 },
    fields: {},
  });
  lastInitData: string | undefined;

  validateInitData(initData: string): VerifiedInitData {
    this.lastInitData = initData;
    return this.validateImpl(initData);
  }
}

class FakeSessionService {
  response: AuthResponse = {
    sessionToken: 'tok',
    player: { id: 'player-1', telegramId: 1 },
  };
  lastUser: unknown;
  calls = 0;

  async createSessionForUser(user: unknown): Promise<AuthResponse> {
    this.calls += 1;
    this.lastUser = user;
    return this.response;
  }
}

class FakeFriendsService {
  result: FriendsSyncResult = { contacts: [] };
  lastArgs: { playerId: string; telegramId: number; rawContactIds: unknown } | undefined;
  calls = 0;

  async syncContacts(
    playerId: string,
    telegramId: number,
    rawContactIds: unknown,
  ): Promise<FriendsSyncResult> {
    this.calls += 1;
    this.lastArgs = { playerId, telegramId, rawContactIds };
    return this.result;
  }
}

class FakeConfigService {
  nodeEnv = 'development';
}

function makeController(): {
  controller: AuthController;
  auth: FakeAuthService;
  session: FakeSessionService;
  friends: FakeFriendsService;
  config: FakeConfigService;
} {
  const auth = new FakeAuthService();
  const session = new FakeSessionService();
  const friends = new FakeFriendsService();
  const config = new FakeConfigService();
  const controller = new AuthController(
    auth as unknown as AuthService,
    session as unknown as SessionService,
    friends as unknown as FriendsService,
    config as unknown as ConfigService,
  );
  return { controller, auth, session, friends, config };
}

describe('AuthController POST /auth/telegram intake', () => {
  it('parses initData and returns { sessionToken, player } on valid auth', async () => {
    const { controller, auth, session } = makeController();
    const verified: VerifiedInitData = {
      ok: true,
      authDate: 1700000000,
      user: { id: 42, username: 'gamer' },
      fields: {},
    };
    auth.validateImpl = () => verified;

    const result = await controller.authenticateTelegram({
      initData: 'auth_date=1700000000&user=%7B%22id%22%3A42%7D&hash=abc',
    });

    // The endpoint received and parsed the provided initData string.
    expect(auth.lastInitData).toBe(
      'auth_date=1700000000&user=%7B%22id%22%3A42%7D&hash=abc',
    );
    // It keyed the session off the verified user and returned the contract.
    expect(session.calls).toBe(1);
    expect(session.lastUser).toBe(verified.user);
    expect(result).toEqual({
      sessionToken: 'tok',
      player: { id: 'player-1', telegramId: 1 },
    });
  });

  it('rejects a missing body with MISSING_INIT_DATA (400)', async () => {
    const { controller, session } = makeController();

    await expect(
      controller.authenticateTelegram(
        undefined as unknown as TelegramAuthDto,
      ),
    ).rejects.toMatchObject({
      response: { error: 'MISSING_INIT_DATA' },
    });
    await expect(
      controller.authenticateTelegram(
        undefined as unknown as TelegramAuthDto,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(session.calls).toBe(0);
  });

  it('rejects a non-string initData with MISSING_INIT_DATA (400)', async () => {
    const { controller, session } = makeController();

    await expect(
      controller.authenticateTelegram({
        initData: 12345 as unknown as string,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.authenticateTelegram({
        initData: 12345 as unknown as string,
      }),
    ).rejects.toMatchObject({ response: { error: 'MISSING_INIT_DATA' } });
    expect(session.calls).toBe(0);
  });

  it('propagates INVALID_SIGNATURE (401) from validation', async () => {
    const { controller, auth, session } = makeController();
    auth.validateImpl = () => {
      throw new UnauthorizedException({ error: 'INVALID_SIGNATURE' });
    };

    await expect(
      controller.authenticateTelegram({ initData: 'tampered' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.authenticateTelegram({ initData: 'tampered' }),
    ).rejects.toMatchObject({ response: { error: 'INVALID_SIGNATURE' } });
    expect(session.calls).toBe(0);
  });

  it('propagates EXPIRED_AUTH_DATA (401) for stale data', async () => {
    const { controller, auth, session } = makeController();
    auth.validateImpl = () => {
      throw new UnauthorizedException({ error: 'EXPIRED_AUTH_DATA' });
    };

    await expect(
      controller.authenticateTelegram({ initData: 'stale' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      controller.authenticateTelegram({ initData: 'stale' }),
    ).rejects.toMatchObject({ response: { error: 'EXPIRED_AUTH_DATA' } });
    expect(session.calls).toBe(0);
  });

  it('rejects verified data without an embedded user as INVALID_SIGNATURE (401)', async () => {
    const { controller, auth, session } = makeController();
    auth.validateImpl = () => ({
      ok: true,
      authDate: 1700000000,
      user: undefined,
      fields: {},
    });

    await expect(
      controller.authenticateTelegram({ initData: 'no-user' }),
    ).rejects.toMatchObject({ response: { error: 'INVALID_SIGNATURE' } });
    expect(session.calls).toBe(0);
  });
});

describe('AuthController POST /auth/dev (development-only browser login)', () => {
  it('mints a session for a mock user when running in development', async () => {
    const { controller, session } = makeController();

    const result = await controller.authenticateDev({});

    expect(session.calls).toBe(1);
    expect(session.lastUser).toMatchObject({
      id: 999000001,
      username: 'devuser',
      first_name: 'Dev',
    });
    expect(result).toEqual({
      sessionToken: 'tok',
      player: { id: 'player-1', telegramId: 1 },
    });
  });

  it('honours provided mock user fields', async () => {
    const { controller, session } = makeController();

    await controller.authenticateDev({
      telegramId: 555,
      username: 'alice',
      firstName: 'Alice',
    });

    expect(session.lastUser).toMatchObject({
      id: 555,
      username: 'alice',
      first_name: 'Alice',
    });
  });

  it('is forbidden (403) outside development', async () => {
    const { controller, session, config } = makeController();
    config.nodeEnv = 'production';

    await expect(controller.authenticateDev({})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(controller.authenticateDev({})).rejects.toMatchObject({
      response: { error: 'DEV_AUTH_DISABLED' },
    });
    expect(session.calls).toBe(0);
  });
});
