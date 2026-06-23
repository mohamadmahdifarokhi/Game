import {
  ServerGameSession,
  canonicalSessionPayload,
  evaluateSessionGate,
  generateServerSeed,
  generateSessionSid,
  parseSessionId,
  signSessionId,
  verifySessionSignature,
} from './score.session';

/**
 * Unit tests for the pure server-authoritative session logic (task 5.7):
 * the ordered session-validation gate (INVALID_SESSION / SESSION_CONSUMED /
 * SESSION_MISMATCH, Req 6.2, 15.1) and the signed session-id helpers. Property
 * 31 (task 5.8) covers the gate across random inputs; these examples pin the
 * ordered-reason behaviour and edge cases.
 */
describe('signed session id helpers', () => {
  const secret = 'test-secret';
  const binding = {
    sid: 'abc123',
    playerId: 'player-1',
    gameId: 'tap-rush',
    issuedAt: 1_700_000_000_000,
  };

  it('builds the canonical payload as sid|playerId|gameId|issuedAt', () => {
    expect(canonicalSessionPayload(binding)).toBe(
      'abc123|player-1|tap-rush|1700000000000',
    );
  });

  it('round-trips a signed session id and verifies it against the binding', () => {
    const sessionId = signSessionId(binding, secret);
    expect(
      verifySessionSignature(sessionId, binding.playerId, binding.gameId, secret),
    ).toBe(true);
  });

  it('parses a signed session id into sid, issuedAt, and signature', () => {
    const sessionId = signSessionId(binding, secret);
    const parsed = parseSessionId(sessionId);
    expect(parsed).not.toBeNull();
    expect(parsed!.sid).toBe(binding.sid);
    expect(parsed!.issuedAt).toBe(binding.issuedAt);
  });

  it('rejects a token signed with a different secret', () => {
    const sessionId = signSessionId(binding, 'other-secret');
    expect(
      verifySessionSignature(sessionId, binding.playerId, binding.gameId, secret),
    ).toBe(false);
  });

  it('rejects a token whose bound player/game differs from what was signed', () => {
    const sessionId = signSessionId(binding, secret);
    // Verifying against a different binding (player) fails the signature.
    expect(
      verifySessionSignature(sessionId, 'player-2', binding.gameId, secret),
    ).toBe(false);
    expect(
      verifySessionSignature(sessionId, binding.playerId, 'other-game', secret),
    ).toBe(false);
  });

  it('rejects malformed tokens', () => {
    expect(parseSessionId('')).toBeNull();
    expect(parseSessionId('only.two')).toBeNull();
    expect(parseSessionId('a.notanumber.sig')).toBeNull();
    expect(
      verifySessionSignature('garbage', binding.playerId, binding.gameId, secret),
    ).toBe(false);
  });

  it('generates distinct random seeds and sids', () => {
    expect(generateServerSeed()).not.toBe(generateServerSeed());
    expect(generateSessionSid()).not.toBe(generateSessionSid());
  });
});

describe('evaluateSessionGate', () => {
  const now = 1_700_000_000_000;
  const session: ServerGameSession = {
    sessionId: 'signed-token',
    playerId: 'player-1',
    gameId: 'tap-rush',
    serverSeed: 'seed',
    issuedAt: now - 1000,
    expiresAt: now + 60_000,
  };
  const base = {
    session,
    signatureValid: true,
    consumed: false,
    playerId: 'player-1',
    gameId: 'tap-rush',
    now,
  };

  it('accepts a valid, unexpired, unused, matching session', () => {
    expect(evaluateSessionGate(base)).toEqual({ ok: true, session });
  });

  it('rejects a missing session as INVALID_SESSION', () => {
    expect(evaluateSessionGate({ ...base, session: null })).toEqual({
      ok: false,
      reason: 'INVALID_SESSION',
    });
  });

  it('rejects a tampered (bad signature) session as INVALID_SESSION', () => {
    expect(evaluateSessionGate({ ...base, signatureValid: false })).toEqual({
      ok: false,
      reason: 'INVALID_SESSION',
    });
  });

  it('rejects an expired session as INVALID_SESSION (now >= expiresAt)', () => {
    expect(
      evaluateSessionGate({ ...base, now: session.expiresAt }),
    ).toEqual({ ok: false, reason: 'INVALID_SESSION' });
  });

  it('rejects a consumed session as SESSION_CONSUMED', () => {
    expect(evaluateSessionGate({ ...base, consumed: true })).toEqual({
      ok: false,
      reason: 'SESSION_CONSUMED',
    });
  });

  it('rejects a session bound to a different player as SESSION_MISMATCH', () => {
    expect(evaluateSessionGate({ ...base, playerId: 'player-2' })).toEqual({
      ok: false,
      reason: 'SESSION_MISMATCH',
    });
  });

  it('rejects a session bound to a different game as SESSION_MISMATCH', () => {
    expect(evaluateSessionGate({ ...base, gameId: 'other-game' })).toEqual({
      ok: false,
      reason: 'SESSION_MISMATCH',
    });
  });

  it('checks validity before consumption (ordered pipeline)', () => {
    // Expired AND consumed -> INVALID_SESSION wins.
    expect(
      evaluateSessionGate({
        ...base,
        now: session.expiresAt,
        consumed: true,
      }),
    ).toMatchObject({ reason: 'INVALID_SESSION' });
  });

  it('checks consumption before binding mismatch (ordered pipeline)', () => {
    // Consumed AND mismatched -> SESSION_CONSUMED wins.
    expect(
      evaluateSessionGate({
        ...base,
        consumed: true,
        playerId: 'player-2',
      }),
    ).toMatchObject({ reason: 'SESSION_CONSUMED' });
  });
});
