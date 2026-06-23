import { describe, expect, it } from 'vitest';
import { TokenStore, type StorageLike } from './token-store';

/** In-memory StorageLike for deterministic, isolated tests. */
function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('TokenStore token attachment (Req 1.6, 1.7)', () => {
  it('attaches Authorization: Bearer header once a token is set', () => {
    const store = new TokenStore({ storage: memoryStorage() });
    store.set('abc.def.ghi');

    const headers = store.authHeader({ 'Content-Type': 'application/json' });

    expect(headers.Authorization).toBe('Bearer abc.def.ghi');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('omits the Authorization header when no token is held', () => {
    const store = new TokenStore({ storage: memoryStorage() });

    const headers = store.authHeader({ 'Content-Type': 'application/json' });

    expect(headers).not.toHaveProperty('Authorization');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('exposes the token for the WebSocket auth payload', () => {
    const store = new TokenStore({ storage: memoryStorage() });
    expect(store.wsAuth()).toEqual({});

    store.set('ws-token');
    expect(store.wsAuth()).toEqual({ token: 'ws-token' });
  });

  it('mirrors the token to persistent storage and rehydrates on construction', () => {
    const storage = memoryStorage();
    const first = new TokenStore({ storage });
    first.set('persisted-token');

    const second = new TokenStore({ storage });
    expect(second.get()).toBe('persisted-token');
    expect(second.authHeader().Authorization).toBe('Bearer persisted-token');
  });

  it('clears the token from memory and storage', () => {
    const storage = memoryStorage();
    const store = new TokenStore({ storage });
    store.set('to-be-cleared');

    store.clear();

    expect(store.has()).toBe(false);
    expect(store.get()).toBeNull();
    expect(new TokenStore({ storage }).get()).toBeNull();
  });

  it('does not mutate the provided base headers object', () => {
    const store = new TokenStore({ storage: memoryStorage() });
    store.set('t');
    const base = { 'Content-Type': 'application/json' };

    store.authHeader(base);

    expect(base).not.toHaveProperty('Authorization');
  });

  it('survives a storage backend that throws', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };

    const store = new TokenStore({ storage: throwing });
    expect(() => store.set('x')).not.toThrow();
    // In-memory token remains authoritative even when persistence fails.
    expect(store.authHeader().Authorization).toBe('Bearer x');
  });
});
