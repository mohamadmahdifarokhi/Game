import { evaluateJoin, generateJoinRef } from './match.logic';

describe('evaluateJoin (Req 7.2, 7.3)', () => {
  it('accepts a join when the session exists, is in LOBBY, and is below capacity', () => {
    expect(
      evaluateJoin({
        found: true,
        state: 'LOBBY',
        participantCount: 1,
        maxPlayers: 4,
      }),
    ).toEqual({ ok: true });
  });

  it('denies with NOT_FOUND when the joinRef does not resolve to a session', () => {
    expect(evaluateJoin({ found: false })).toEqual({
      ok: false,
      reason: 'NOT_FOUND',
    });
  });

  it('denies with STARTED when the session is IN_PROGRESS', () => {
    expect(
      evaluateJoin({
        found: true,
        state: 'IN_PROGRESS',
        participantCount: 1,
        maxPlayers: 4,
      }),
    ).toEqual({ ok: false, reason: 'STARTED' });
  });

  it('denies with STARTED when the session is RESOLVED', () => {
    expect(
      evaluateJoin({
        found: true,
        state: 'RESOLVED',
        participantCount: 1,
        maxPlayers: 4,
      }),
    ).toEqual({ ok: false, reason: 'STARTED' });
  });

  it('denies with FULL when a LOBBY session is at capacity', () => {
    expect(
      evaluateJoin({
        found: true,
        state: 'LOBBY',
        participantCount: 4,
        maxPlayers: 4,
      }),
    ).toEqual({ ok: false, reason: 'FULL' });
  });

  it('prefers STARTED over FULL when a non-LOBBY session is also full', () => {
    expect(
      evaluateJoin({
        found: true,
        state: 'IN_PROGRESS',
        participantCount: 4,
        maxPlayers: 4,
      }),
    ).toEqual({ ok: false, reason: 'STARTED' });
  });

  it('accepts the last open seat (count strictly below max)', () => {
    expect(
      evaluateJoin({
        found: true,
        state: 'LOBBY',
        participantCount: 3,
        maxPlayers: 4,
      }),
    ).toEqual({ ok: true });
  });
});

describe('generateJoinRef (Req 7.1)', () => {
  it('produces a non-empty url-safe token', () => {
    const ref = generateJoinRef();
    expect(ref).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(ref.length).toBeGreaterThan(0);
  });

  it('produces distinct references across many generations', () => {
    const refs = new Set<string>();
    for (let i = 0; i < 1000; i += 1) {
      refs.add(generateJoinRef());
    }
    expect(refs.size).toBe(1000);
  });
});
