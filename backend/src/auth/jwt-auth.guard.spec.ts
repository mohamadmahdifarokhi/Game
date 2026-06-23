import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard, AuthenticatedUser } from './jwt-auth.guard';
import { issueSessionToken } from './session-token';

const JWT_SECRET = 'test-secret';

function makeGuard(): JwtAuthGuard {
  const config = { jwtSecret: JWT_SECRET } as never;
  return new JwtAuthGuard(config);
}

interface TestRequest {
  headers?: Record<string, unknown>;
  user?: AuthenticatedUser;
}

function makeContext(request: TestRequest): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: <T>() => request as T,
    }),
  } as ExecutionContext;
}

describe('JwtAuthGuard', () => {
  it('allows a request with a valid Bearer token and attaches user', () => {
    const guard = makeGuard();
    const token = issueSessionToken('player-1', 12345, JWT_SECRET);
    const request: TestRequest = {
      headers: { authorization: `Bearer ${token}` },
    };

    const allowed = guard.canActivate(makeContext(request));

    expect(allowed).toBe(true);
    expect(request.user).toEqual({ playerId: 'player-1', telegramId: 12345 });
  });

  it('accepts the lower- and capitalized header keys', () => {
    const guard = makeGuard();
    const token = issueSessionToken('player-2', 777, JWT_SECRET);
    const request: TestRequest = {
      headers: { Authorization: `Bearer ${token}` },
    };

    expect(guard.canActivate(makeContext(request))).toBe(true);
    expect(request.user?.playerId).toBe('player-2');
  });

  it('rejects a request with no Authorization header', () => {
    const guard = makeGuard();
    const request: TestRequest = { headers: {} };

    expect(() => guard.canActivate(makeContext(request))).toThrow(
      new UnauthorizedException('INVALID_SESSION'),
    );
  });

  it('rejects a malformed Authorization header (no Bearer scheme)', () => {
    const guard = makeGuard();
    const token = issueSessionToken('player-1', 1, JWT_SECRET);
    const request: TestRequest = { headers: { authorization: token } };

    expect(() => guard.canActivate(makeContext(request))).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a token signed with a different secret', () => {
    const guard = makeGuard();
    const token = issueSessionToken('player-1', 1, 'wrong-secret');
    const request: TestRequest = {
      headers: { authorization: `Bearer ${token}` },
    };

    expect(() => guard.canActivate(makeContext(request))).toThrow(
      new UnauthorizedException('INVALID_SESSION'),
    );
    expect(request.user).toBeUndefined();
  });

  it('rejects an expired token', () => {
    const guard = makeGuard();
    const issuedAt = 1_000_000;
    const token = issueSessionToken('player-1', 1, JWT_SECRET, {
      now: issuedAt,
      ttlSeconds: 60,
    });
    // Token is valid at issue time, but verifySessionToken uses real `now`,
    // which is far past issuedAt + 60s, so it is expired.
    const request: TestRequest = {
      headers: { authorization: `Bearer ${token}` },
    };

    expect(() => guard.canActivate(makeContext(request))).toThrow(
      new UnauthorizedException('INVALID_SESSION'),
    );
  });

  it('rejects an empty Bearer token', () => {
    const guard = makeGuard();
    const request: TestRequest = {
      headers: { authorization: 'Bearer ' },
    };

    expect(() => guard.canActivate(makeContext(request))).toThrow(
      UnauthorizedException,
    );
  });
});
