import { SessionStore } from './session.store';
import type { ServerGameSession } from './score.session';

/**
 * Unit tests for the TTL-backed open-session store (task 5.7). Verifies put/get
 * round-trip, single-use consumption semantics, and lazy expiry eviction.
 */
describe('SessionStore', () => {
  const now = 1_700_000_000_000;

  function makeSession(overrides: Partial<ServerGameSession> = {}): ServerGameSession {
    return {
      sessionId: 'token',
      playerId: 'player-1',
      gameId: 'tap-rush',
      serverSeed: 'seed',
      issuedAt: now,
      expiresAt: now + 60_000,
      ...overrides,
    };
  }

  it('stores and resolves an open session by sid', () => {
    const store = new SessionStore();
    const session = makeSession();
    store.put('sid-1', session);
    expect(store.get('sid-1', now)).toEqual(session);
  });

  it('returns null for an unknown sid', () => {
    const store = new SessionStore();
    expect(store.get('missing', now)).toBeNull();
  });

  it('evicts and returns null once the session has expired', () => {
    const store = new SessionStore();
    const session = makeSession({ expiresAt: now + 1000 });
    store.put('sid-1', session);
    expect(store.get('sid-1', now)).toEqual(session);
    expect(store.get('sid-1', now + 1000)).toBeNull();
    // Subsequent lookups stay null (evicted).
    expect(store.get('sid-1', now + 500)).toBeNull();
  });

  it('marks a session consumed but keeps it resolvable until expiry', () => {
    const store = new SessionStore();
    const session = makeSession();
    store.put('sid-1', session);
    expect(store.isConsumed('sid-1')).toBe(false);

    store.consume('sid-1');
    expect(store.isConsumed('sid-1')).toBe(true);
    // Still resolvable so a replay surfaces as SESSION_CONSUMED, not INVALID.
    expect(store.get('sid-1', now)).toEqual(session);
  });

  it('clears the consumed marker once the session expires', () => {
    const store = new SessionStore();
    const session = makeSession({ expiresAt: now + 1000 });
    store.put('sid-1', session);
    store.consume('sid-1');

    // Trigger sweep past expiry.
    expect(store.get('sid-1', now + 1000)).toBeNull();
    expect(store.isConsumed('sid-1')).toBe(false);
  });
});
